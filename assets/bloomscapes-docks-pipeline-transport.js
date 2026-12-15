const dockHandoffRpc = Object.freeze({
    send_to_tagging:'prod_handoff_drop_to_tagging_v1',
    tag:'prod_complete_drop_tagging_v1',
    mta_done:'prod_resolve_mta_drop_gate_v1',
    mta_yes:'prod_resolve_mta_drop_gate_v1',
    mta_no:'prod_resolve_mta_drop_gate_v1',
    racks:'prod_update_drop_loading_and_racks_v1',
    complete_loading:'prod_update_drop_loading_and_racks_v1'
});

/** @param {string} farm Active authorized farm. @param {object} query Exact Docks stage and drop query. @returns {Promise<object>} Handoff groups or drop receipt. */
async function readDockDropHandoff(farm,query) {
    const {client,owner} = await requireBloomscapesSession();
    const page = bloomscapesData(await client.rpc('prod_read_dock_handoff_v1',{p_farm:farm,p_view:query.view,p_input:query}));
    await requireBloomscapesOwner(owner);
    if (!page || !Array.isArray(page.rows) || !Array.isArray(page.groups)) throw Error('Docks handoff was unavailable.');
    return page;
}

/** @param {string} farm Farm. @param {string} action Command. @param {object} data Bound drop. @returns {object} RPC inputs. */
function dockHandoffCommandArgs(farm,action,data) {
    const {id,record,racks} = data;
    if (action.startsWith('mta_')) return {p_farm:farm,p_dock:record.dock_number,p_trip:record.trip_number,
        p_stop:record.stop_number,p_mta:action === 'mta_done' ? null : action === 'mta_yes'};
    if (action === 'racks' || action === 'complete_loading') {
        return {p_farm:farm,p_id:id,p_racks:racks,p_loaded:action==='complete_loading'};
    }
    return {p_farm:farm,p_id:id};
}

/** @param {string} farm Current farm. @param {string} action User action. @param {object} data Bound drop and rack values.
 * @returns {Promise<object>} Confirmed handoff receipt. */
async function writeDockDropHandoff(farm,action,data) {
    const name = dockHandoffRpc[action];
    if (!name) throw Error('Unknown Docks handoff action.');
    const {client,owner} = await requireBloomscapesSession();
    const receipt = bloomscapesData(await client.rpc(name,dockHandoffCommandArgs(farm,action,data)));
    await requireBloomscapesOwner(owner);
    if (receipt?.farm_code !== farm || !receipt.trip_number || !Number.isInteger(receipt.stop_number)) {
        throw Error('The Docks handoff response did not match this drop.');
    }
    if (action === 'complete_loading' && (receipt.dock_number !== data.record?.dock_number
        || receipt.trip_number !== data.record?.trip_number || receipt.stop_number !== data.record?.stop_number
        || receipt.drop_status !== 'loaded' || !receipt.loaded_at)) {
        throw Error('The server did not confirm loading for this drop.');
    }
    return receipt;
}

/** @param {string} farm Authorized farm. @param {Function} current Account/farm fence. @param {Function} receive Confirmed state receiver.
 * @returns {Promise<Function>} Releases the single farm subscription. */
async function subscribeDockDropHandoffs(farm,current,receive) {
    const {client,owner} = await requireBloomscapesSession();
    await requireBloomscapesOwner(owner);
    if (!current()) return () => {};
    const channel = client.channel('agmetric-dock-handoffs:'+farm);
    const cleanupChannel = () => {
        void client.removeChannel(channel).catch(error=>window.GncRuntimeWatchdog?.capture?.(error,{action:'dock_handoff_cleanup'}));
    };
    const {data:{subscription}} = client.auth.onAuthStateChange(event => {
        if (event === 'SIGNED_OUT') queueMicrotask(() => {
            subscription.unsubscribe();
            cleanupChannel();
        });
    });
    channel.on('postgres_changes',{event:'*',schema:'public',table:'prod_dock_drop_handoff',filter:'farm_code=eq.'+farm},
        payload => { if (current() && payload.new?.farm_code === farm) receive(payload.new,payload.old); }).subscribe();
    return () => {
        subscription.unsubscribe();
        cleanupChannel();
    };
}

async function requestDockPipeline(farm, action, input) {
    const {client,owner} = await requireBloomscapesSession();
    const payload = {p_farm:farm,p_action:action,p_input:input};
    const receipt = operationalRpcIsReplaySafe('gnc_dock_pipeline',payload)
        ? await supabaseRpc('gnc_dock_pipeline',payload,{timeoutMs:12000})
        : bloomscapesData(await client.rpc('gnc_dock_pipeline',payload));
    await requireBloomscapesOwner(owner);
    if (receipt?.ok !== true || receipt.farm_code !== farm || receipt.action !== action
        || action === 'list' && (!Array.isArray(receipt.rows) || !Array.isArray(receipt.groups))
        || input.id && (receipt.id !== input.id || receipt.updated < 1)) {
        throw new Error('The Docks response did not match the requested work.');
    }
    return receipt;
}

async function readDockPipelineList(farm, query, current) {
    const first = await requestDockPipeline(farm,'list',query);
    if (first.rows.length <= 40 || !Object.hasOwn(query,'stopnumber')) return first;
    const rows = first.rows.slice(0,40);
    for (let offset = rows.length; current() && offset < first.summary?.total; offset = rows.length) {
        const next = await requestDockPipeline(farm,'list',{...query,offset});
        if (next.summary?.total !== first.summary?.total || next.summary?.completed !== first.summary?.completed) {
            throw new Error('The Docks stop changed while loading. Refresh to see the latest orders.');
        }
        rows.push(...next.rows.slice(0,40));
        if (next.rows.length <= 40) break;
    }
    if (new Set(rows.map(row => row.unique_id)).size !== rows.length) {
        throw new Error('The Docks stop changed while loading. Refresh to see the latest orders.');
    }
    return {...first,rows};
}

async function readDockPipelineTeam(farm) {
    const {client,owner} = await requireBloomscapesSession();
    const receipt = bloomscapesData(await client.rpc('gnc_dock_pipeline_team',{p_farm:farm}));
    await requireBloomscapesOwner(owner);
    if (receipt?.farm_code !== farm || !Array.isArray(receipt.people)) throw new Error('Dock roster is unavailable.');
    return receipt.people;
}

async function requestDockPipelineSettings(type, subject, patch = null) {
    const {client,owner} = await requireBloomscapesSession();
    const receipt = bloomscapesData(await client.rpc('gnc_dock_pipeline_settings',{
        p_type:type,p_subject:subject,p_patch:patch
    }));
    await requireBloomscapesOwner(owner);
    if (receipt?.subject_type !== type || receipt.subject_key !== subject || !receipt.permissions) {
        throw new Error('The Dock access response did not match the selected account or role.');
    }
    return receipt;
}
