function getDockOrderBusinessKey(row = {}) {
    const value = (...keys) => firstDockNonEmpty(...keys.map(key=>row[key]));
    const origin = value('SUSPEND_ORIGIN_UID','suspend_origin_uid','ORIG_LINE_KEY','orig_line_key');
    const uid = value('UNIQUE_ID','unique_id');
    if (origin && uid) return JSON.stringify(['soc',origin,uid]);
    const code = String(value('ITEMCODE','itemcode')).trim().toUpperCase().replace(/[.]+$/, '');
    const dock = normalizeDockViewDockKey(value('DOCK','dock','DOCK_NUM','dock_num'));
    const drop = normalizeDockViewStopKey(value('STOPNUMBER','stopnumber','STOP','stop','DROP_NUMBER','drop_number','DROP','drop'));
    const location = String(value('LOCATIONCODE','locationcode','LOCATION','location')).trim().toUpperCase();
    if (!code || dock === 'Unassigned' || drop === 'Unassigned') return '';
    const quantity = Number(String(value('QUANTITYORDERED','quantityordered','QTY','qty','ORDERED_QTY','ordered_qty') || 0).replace(/,/g,''));
    const group = ['CUSTOMERNAME','CONSIGNEENAME','SALESREPNAME','LOTCODE'].map(key=>
        String(value(key,key.toLowerCase(),key.replace(/NAME$/,''),key.toLowerCase().replace(/name$/,''))).trim().toUpperCase());
    return JSON.stringify([dock,drop,code,location,...group,Number.isFinite(quantity)?quantity:0]);
}

/** Select active Docks orders while the full SOC dataset loads.
 * @param {Array} items Available order rows.
 * @returns {Array} Rows used to render the Docks board.
 */
function dockScopedOrderSource(items) {
    if (typeof getCurrentVisibleViewId !== 'function' || getCurrentVisibleViewId() !== 'docks'
        || typeof isDatasetLoaded !== 'function' || isDatasetLoaded('soc','full')) return items;
    const hasAssigned = items.some(row=>normalizeDockViewDockKey(firstNonEmptyValue(
        row.DOCK,row.dock,row.DOCK_NUM,row.dock_num,'')) !== 'Unassigned' && bloomscapesFarmRowIsVisible(row));
    if (hasAssigned) return items;
    const board = currentBloomscapesDockBoard();
    return board?.tags.length ? dockBrowseRowsFromBoard(board) : items;
}

function firstDockValue(row, keys) {
    return firstDockNonEmpty(...keys.map(key => row[key]));
}

/**
 * @param {string} [value] Raw suspend status.
 * @returns {string} Uppercase status with word separators normalized.
 */
function normalizeDockSuspendRequestValue(value = '') {
    return String(value || '').trim().toUpperCase().replace(/[\s_-]+/g, ' ');
}

/**
 * @param {object} [item] Dock order row.
 * @returns {string} Normalized suspend status from its first populated alias.
 */
function getDockSuspendValue(item = null) {
    return normalizeDockSuspendRequestValue(firstDockValue(item || {}, ['SUSPEND', 'suspend', 'Suspend']));
}

/**
 * @param {object} [item] Source order row.
 * @returns {boolean} Whether the row is suspended on an assigned dock and remains open.
 */
function isDockSuspendDcRequestSource(item = null) {
    if (!item || !['SUSPEND', 'SUSPENDED'].includes(getDockSuspendValue(item))) return false;
    const dock = firstDockValue(item, ['DOCK_NUM', 'dock_num', 'DOCK', 'dock']);
    const closed = item.suspend_completed === true || item.SUSPEND_COMPLETED === true || item.completed === true;
    const candidate = String(item.suspend_candidate_state || item.SUSPEND_CANDIDATE_STATE || '').toLowerCase();
    const status = String(item.status || item.STATUS || '').toLowerCase();
    return normalizeDockViewDockKey(dock) !== 'Unassigned' && !closed
        && !['approved', 'rejected', 'replaced', 'denied', 'canceled', 'cancelled'].includes(candidate)
        && !['complete', 'completed', 'deleted'].includes(status);
}

/**
 * @param {object} [item] Order or mirrored request.
 * @returns {boolean} Whether its origin, tag, or request identity ties it to a dock suspension.
 */
function isDockSuspendDcRequestMirrorRow(item = null) {
    if (!item) return false;
    const text = (...keys) => String(firstDockValue(item, keys) || '').trim().toLowerCase();
    const isSuspendTag = item.IS_SUSPEND_TAG === true || item.is_suspend_tag === true
        || ['true', '1', 'yes'].includes(text('IS_SUSPEND_TAG', 'is_suspend_tag'));
    const uniqueId = String(firstDockValue(item, ['UNIQUE_ID', 'unique_id']) || '').trim();
    return isSuspendTag || text('REQUEST_TYPE', 'request_type') === 'suspend_tag' || isDockSuspendDcRequestSource(item)
        || item.DOCK_SUSPEND_DC_REQUEST === true
        || String(item.DOCK_SUSPEND_DC_REQUEST || '').trim().toLowerCase() === 'true'
        || /^dock_suspend_dc_/i.test(uniqueId) || !!(item.DOCK_SUSPEND_SOURCE_UID || item.dock_suspend_source_uid)
        || (text('SOURCE_TABLE', 'source_table') === 'ph_soc_master' && text('REQUEST_SOURCE', 'request_source') === 'docks');
}

const pullerTiers = Object.freeze(['NONE','SP','ESP']);
const shippingKeys = Object.freeze({
    ph_puller_profiles:'username',
    ph_puller_units:'unit_number',
    ph_puller_daily_shifts:'id',
    ph_puller_shift_events:'id',
    ph_puller_load_lines:'id'
});

function pullerTier(value) {
    return pullerTiers.indexOf(String(value ?? '').trim().toUpperCase() || 'NONE');
}

/** @param {string} puller Logged-in puller tier. @param {string} required Required line tier. @returns {boolean} Whether it can be pulled. */
function canPullerPullSpecialCode(puller,required) {
    const tier = pullerTier(required);
    return tier>=0 && pullerTier(puller)>=tier;
}

function weightNumber(value) {
    if (value==null || String(value).trim()==='') return null;
    const number = Number(String(value).replaceAll(',',''));
    return Number.isFinite(number) && number>=0 ? number : null;
}

/** @param {object} line Canonical SOC or split line. @param {object} inventory Exact master inventory row. @returns {number|null} WingDing units. */
function computeLineWingdingTotal(line,inventory) {
    const quantity = weightNumber(line.allocated_qty ?? line.quantityordered ?? line.QUANTITYORDERED);
    const factor = weightNumber(line.wingding_units_per_qty ?? line.wingding_units ?? line.wingdingunits ?? line.WINGDINGUNITS)
        ?? weightNumber(inventory?.wingdingunits ?? inventory?.WINGDINGUNITS);
    return quantity==null || factor==null || !Number.isFinite(quantity*factor) ? null : quantity*factor;
}

/** @returns {object} Verified transport context for the selected farm. */
async function openShippingServiceScope() {
    const key = getSupabaseReadIdentityScope(), farm = getBloomscapesFarm();
    if (!usesScopedProductionSoc() || borrowedHelpPreview() || !farm) throw Error('Shipping access is unavailable.');
    const session = await requireBloomscapesSession();
    const scope = {client:session.client, owner:session.owner, key, farm};
    await verifyShippingServiceScope(scope);
    return scope;
}

/** @param {object} scope Existing transport context. @returns {Promise<void>} Confirms unchanged actor and farm. */
async function verifyShippingServiceScope(scope) {
    await requireBloomscapesOwner(scope.owner);
    if (scope.key!==getSupabaseReadIdentityScope() || scope.farm!==getBloomscapesFarm() || borrowedHelpPreview()) {
        throw staleSupabaseReadScopeError();
    }
}

/** @param {object} scope Current account and farm. @param {object} request Relation, cursor and filters. @returns {Promise<Array>} Confirmed rows. */
async function readShippingServicePage(scope,{table,key,after,filters={},signal}) {
    await verifyShippingServiceScope(scope);
    let page = scope.client.from(table).select('*').eq('farm_code',scope.farm).order(key).limit(100);
    if (after!=null) page = page.gt(key,after);
    for (const [column,value] of Object.entries(filters)) page = page.eq(column,value);
    if (signal) page = page.abortSignal(signal);
    const {data,error} = await page;
    await verifyShippingServiceScope(scope);
    if (error) throw error;
    if (!Array.isArray(data) || data.some(row=>row.farm_code!==scope.farm)) throw Error('Shipping read returned the wrong farm.');
    return data;
}

/** @param {object} scope Current account and farm. @param {string} table Roster or assignment relation.
 * @param {object} options Cursor and request signal. @returns {Promise<Array>} Confirmed rows. */
function readPullerPage(scope,table,{after,signal}={}) {
    const key = Object.hasOwn(shippingKeys,table) && shippingKeys[table];
    if (!key) throw Error('Unknown puller relation.');
    return readShippingServicePage(scope,{table,key,after,signal});
}

async function runPullerCommand(scope,rpc,input) {
    await verifyShippingServiceScope(scope);
    const {data,error} = await scope.client.rpc(rpc,{...input,p_farm:scope.farm});
    await verifyShippingServiceScope(scope);
    if (error) throw error;
    if (data?.farm_code!==scope.farm || data.shift_id!==input.p_shift || data.command_id!==input.p_command_id) {
        throw Error('The server did not confirm this puller shift.');
    }
    return data;
}

/** @param {object} scope Current account and farm. @param {object} command Unit swap with its durable identity. @returns {Promise<object>} Confirmed swap. */
async function swapPullerUnit(scope,{shift,oldUnit,newUnit,markDown,commandId}) {
    const receipt = await runPullerCommand(scope,'swap_puller_unit_v1',{p_shift:shift,p_old_unit:oldUnit,
        p_new_unit:newUnit,p_mark_down:markDown,p_command_id:commandId});
    if (receipt.unit_number!==newUnit || !Number.isSafeInteger(receipt.moved_lines)) throw Error('The unit swap could not be confirmed.');
    return receipt;
}

/** @param {object} scope Current account and farm. @param {object} command Helper change with its durable identity. @returns {Promise<object>} Confirmed assignment. */
async function reassignPullerHelper(scope,{shift,oldHelper,newHelper,split,commandId}) {
    const receipt = await runPullerCommand(scope,'reassign_puller_helper_v1',{p_shift:shift,p_old_helper:oldHelper,
        p_new_helper:newHelper,p_helper_split_pct:split,p_command_id:commandId});
    if (receipt.helper_username!==newHelper) throw Error('The helper assignment could not be confirmed.');
    return receipt;
}
/** @param {object} scope Signed account and farm. @param {string} table Editable setup relation.
 * @param {object} fields Exact setup fields. @param {string} identity Unique conflict key. @returns {Promise<object>} Confirmed saved row. */
async function saveShippingSetup(scope,table,fields,identity) {
    await verifyShippingServiceScope(scope);
    const requested = Object.fromEntries(Object.entries(fields).filter(([,value])=>value!==undefined));
    const {data,error} = await scope.client.from(table).upsert({...requested,farm_code:scope.farm},{onConflict:identity})
        .select().single();
    await verifyShippingServiceScope(scope);
    if (error) throw error;
    if (data?.farm_code!==scope.farm || Object.entries(requested).some(([key,value])=>data[key]!==value)) {
        throw Error('The server did not confirm the requested shipping setup.');
    }
    return data;
}

/** @param {object} scope Signed account and farm. @param {object} profile Editable roster attributes. @returns {Promise<object>} Confirmed profile. */
function savePullerProfile(scope,{username,puller_number,puller_code,is_dedicated_puller,active_today_override,default_helper_split_pct}) {
    return saveShippingSetup(scope,'ph_puller_profiles',{username,puller_number,puller_code,is_dedicated_puller,
        active_today_override,default_helper_split_pct},'farm_code,username');
}

/** @param {object} scope Signed account and farm. @param {object} unit Editable fleet attributes. @returns {Promise<object>} Confirmed unit. */
function savePullerUnit(scope,{unit_number,max_wingding_units,status,notes}) {
    return saveShippingSetup(scope,'ph_puller_units',{unit_number,max_wingding_units,status,notes},'farm_code,unit_number');
}

/** @param {object} scope Verified account and farm. @param {string} rpc Shipping or Tag Room command RPC.
 * @param {string} operation Allowed command name. @param {object} input Exact target and values.
 * @param {string} commandId Stable UUID for this command. @returns {Promise<object>} Durable receipt. */
async function runShippingWorkflowCommand(scope,rpc,operation,input,commandId) {
    await verifyShippingServiceScope(scope);
    const {data,error} = await scope.client.rpc(rpc,{
        p_farm:scope.farm,p_operation:operation,p_command_id:commandId,p_input:input
    });
    await verifyShippingServiceScope(scope);
    if (error) throw error;
    if (data?.farm_code!==scope.farm || data.command_id!==commandId || data.operation!==operation) {
        throw Error('The server did not confirm this command.');
    }
    return data;
}

const pullerWorkflowTargets = Object.freeze({
    'save-unit':['unit_number','unit_number'],
    'save-profile':['username','username'],
    'save-shift':['puller_username','puller_username'],
    'assign-line':['soc_row_key','order_line_key'],
    'claim-line':['soc_row_key','order_line_key'],
    'advance-line':['id','line_id']
});

/** @param {object} scope Verified account and farm. @param {string} operation Setup, roster, assignment or progress command.
 * @param {object} input Exact target and values. @param {string} commandId Stable command UUID.
 * @returns {Promise<object>} Matching committed receipt. */
async function runPullerWorkflowCommand(scope,operation,input,commandId) {
    if (!Object.hasOwn(pullerWorkflowTargets,operation)) throw Error('Unknown shipping command.');
    const [receiptKey,inputKey] = pullerWorkflowTargets[operation];
    const receipt = await runShippingWorkflowCommand(scope,'prod_shipping_command_v1',operation,input,commandId);
    if (receipt[receiptKey]!==input[inputKey]) throw Error('The server confirmed a different shipping target.');
    return receipt;
}

/** @param {object} scope Verified account and farm. @param {string} view Pulling or Tagging.
 * @param {object} options Keyset cursor, exact route and request lifetime. @returns {Promise<Array>} Active operational lines. */
async function readShippingWorkPage(scope,view,{after='',dock=null,trip=null,stop=null,signal,board=false}={}) {
    await verifyShippingServiceScope(scope);
    const pulling = view==='pulling' && !board;
    let request = pulling ? scope.client.rpc('prod_shipping_pull_queue_page_v1',{p_farm:scope.farm,p_after:after || null})
        : scope.client.rpc('prod_shipping_work_page_v1',{p_farm:scope.farm,p_view:view,p_after:after,p_dock:dock,p_trip:trip,p_stop:stop});
    if (signal) request = request.abortSignal(signal);
    const {data,error} = await request;
    await verifyShippingServiceScope(scope);
    if (error) throw error;
    if (!Array.isArray(data) || data.some(row=>row.farm_code!==scope.farm || !row.order_line_key)) {
        throw Error('The server returned an invalid workflow page.');
    }
    return data;
}

/** @param {object} scope Confirmed shipping scope. @param {string[]} keys Exact line IDs.
 * @param {AbortSignal} signal Visit cancellation. @returns {Promise<Map>} Consignee states by physical line. */
async function readShippingBoardStates(scope,keys,signal) {
    await verifyShippingServiceScope(scope);
    const states=new Map();
    const batchSize=40;
    for (let index=0;index<keys.length;index+=batchSize) {
        signal?.throwIfAborted();
        const batch=keys.slice(index,index+batchSize);
        const {data,error}=await scope.client.from('prod_gnc_all_soc_master').select('unique_id,consigneestate')
            .eq('warehouseid',scope.farm.slice(0,2)).in('unique_id',batch).abortSignal(signal);
        await verifyShippingServiceScope(scope);
        if (error) throw error;
        for (const row of data||[]) states.set(row.unique_id,row.consigneestate);
    }
    return states;
}

const dockUrgencyStages = Object.freeze({
    'LIVE DRIVER':1,'DRIVER WAITING':1,'LOADING NOW':1,LOADING:1,
    'DROP TRAILER':2,READY:2,STAGE:2,STAGED:2,'HOLD TRAILER':4,HOLD:5,'DO NOT PULL':5,COMPLETE:5
});

function shippingNumber(part) {
    return /^\d{1,6}$/.test(part) ? Number(part) : 999999;
}

/** @param {object} line Signed Shipping or native order row. @returns {Array} Comparable Dock and Drop urgency. */
function computeDockDropUrgencyRank(line) {
    if (Array.isArray(line.pull_urgency)) return line.pull_urgency;
    const date = String(line.plan_start ?? line.plan_start_date ?? line.PLANSTART ?? '9999-12-31');
    const dock = String(line.dock_number ?? line.dock ?? '').replace(/^dock\s*/i,'');
    const stop = String(line.stop_number ?? line.stopnumber ?? '').replace(/^(drop|stop)\s*/i,'');
    const location = String(line.assigned_locationcode ?? line.locationcode ?? '');
    const [alpha,block] = location.toUpperCase().split('.');
    const tier = dockUrgencyStages[String(line.dock_status ?? '').trim().toUpperCase()] ?? 3;
    const release = Date.parse(line.released_at);
    return [date,tier,shippingNumber(dock),dock,shippingNumber(stop),stop,
        Number.isFinite(release) ? -release / 1000 : 0,alpha,Number(block) || 0,location,
        String(line.order_line_key ?? line.soc_row_key ?? line.pull_tag_id ?? '')];
}

/** @param {object} left Exact order row. @param {object} right Exact order row. @returns {number} Earlier urgency first. */
function compareDockDropUrgency(left,right) {
    const lhs = computeDockDropUrgencyRank(left);
    const rhs = computeDockDropUrgencyRank(right);
    for (const [index,value] of lhs.entries()) {
        if (value !== rhs[index]) return value < rhs[index] ? -1 : 1;
    }
    return 0;
}

/** @param {object} line Trusted order row. @returns {boolean} Whether a non-false physical pull location is available. */
function isShippingPullLocationReady(line) {
    const location = String(line.locationcode ?? line.LOCATIONCODE ?? '').trim();
    const assigned = String(line.assigned_locationcode ?? '').trim();
    const state = String(line.suspend_candidate_state ?? '').toLowerCase();
    const suspended = Boolean(line.suspend || line.suspend_to || line.suspend_key || line.suspend_origin_uid || line.split_id || state);
    if (!location || location==='0.00.111' || line.suspend || line.suspend_to || state==='option' || state==='candidate') return false;
    return !suspended && line.completed_for_pulling!==true
        || line.completed_for_pulling===true && assigned===location;
}

/** @param {object} line Signed order and split evidence. @returns {string} Release label for the exact confirmed Dock and Drop. */
function shippingSuspendReleaseLabel(line) {
    const dock = line.dock_number ?? line.dock;
    const drop = line.stop_number ?? line.stopnumber;
    return line.completed_for_pulling===true && isShippingPullLocationReady(line) && dock && drop
        ? 'RELEASED FROM SUSPEND · DOCK '+dock+' DROP '+drop : '';
}

const fieldTaggingPreviewSize=24;
const fieldTaggingPreviewColumns=[
    'unique_id','itemcode','commonname','contsize','locationcode','lotcode','warehouse_id','season','saleyear',
    'tagcode','formattedupc'
].join(',');

function normalizeFieldTagItem(value) {
    const text=String(value ?? '').trim().toUpperCase();
    if (/^\d{6}\.\d{3}\.\d$/.test(text)) return text.replaceAll('.','');
    return /^\d{8,9}$/.test(text) ? text.padStart(10,'0') : text;
}

/** @param {object} row Canonical Drive inventory. @returns {object} Identity shared with the field tag receipt. */
function fieldTaggingInventoryKey(row) {
    const {locationCode,lotCode}=window.AgMetricQueueInventory.identity(row);
    return {farm_code:bloomscapesRowFarm(row),itemcode:normalizeFieldTagItem(row.ITEMCODE ?? row.itemcode),
        locationcode:locationCode,lotcode:lotCode};
}

/** @param {object} key Normalized field lot. @returns {string} Stable lookup key across duplicate Drive sub-rows. */
function fieldTaggingKey(key) {
    return JSON.stringify([key.farm_code,key.itemcode,key.locationcode,key.lotcode]);
}

async function verifyFieldTaggingScope(scope) {
    await requireBloomscapesOwner(scope.owner);
    if (!canOpenFieldTagging() || scope.key!==getSupabaseReadIdentityScope() || scope.farm!==getBloomscapesFarm()) {
        throw staleSupabaseReadScopeError();
    }
}

/** @returns {Promise<object>} Signed farm scope for status reads and writes. */
async function openFieldTaggingScope() {
    const key=getSupabaseReadIdentityScope(),farm=getBloomscapesFarm();
    const session=await requireBloomscapesSession();
    const scope={client:session.client,owner:session.owner,key,farm};
    await verifyFieldTaggingScope(scope);
    return scope;
}

/** @param {boolean} preview Whether the view needs a cold inventory slice. @param {AbortSignal} signal Route lifetime.
 * @returns {Promise<object>} Current signed entry data. */
async function readFieldTaggingEntry(preview,signal) {
    const scope=await openFieldTaggingScope();
    const [statuses,rows]=await Promise.all([
        readFieldTaggingRows(scope,signal),preview ? readFieldTaggingInventoryPreview(scope,signal) : null
    ]);
    return {scope,statuses,rows};
}

/** @param {object} scope Signed farm. @param {AbortSignal} signal Route lifetime. @returns {Promise<object[]>} Authorized canonical inventory preview. */
async function readFieldTaggingInventoryPreview(scope,signal) {
    const {data,error}=await scope.client.from('prod_gnc_effective_inventory').select(fieldTaggingPreviewColumns)
        .eq('warehouse_id',scope.farm).eq('is_drive_row',true).order('unique_id').limit(fieldTaggingPreviewSize)
        .abortSignal(signal);
    await verifyFieldTaggingScope(scope);
    if (error) throw error;
    if (!Array.isArray(data) || data.length>fieldTaggingPreviewSize
        || data.some(row=>row.warehouse_id!==scope.farm || !row.unique_id)) {
        throw Error('Field tagging inventory could not be verified.');
    }
    return data.filter(row=>row.itemcode && row.locationcode && row.lotcode);
}

/** @param {object} scope Signed farm. @param {AbortSignal} signal Scoped route lifetime. @returns {Promise<Map>} Confirmed lot statuses. */
async function readFieldTaggingRows(scope,signal) {
    const statuses=new Map();
    let after;
    for (let index=0;index<51;index++) {
        let query=scope.client.from('v_ph_field_tagging_status')
            .select('id,farm_code,itemcode,locationcode,lotcode,field_tagged').eq('farm_code',scope.farm).order('id').limit(500);
        if (after) query=query.gt('id',after);
        const {data,error}=await query.abortSignal(signal);
        await verifyFieldTaggingScope(scope);
        if (error) throw error;
        if (!Array.isArray(data) || data.some(row=>row.farm_code!==scope.farm || typeof row.field_tagged!=='boolean')) {
            throw Error('Field tagging status could not be verified.');
        }
        for (const row of data) statuses.set(fieldTaggingKey(row),row.field_tagged);
        if (data.length<500) return statuses;
        after=data.at(-1).id;
    }
    throw Error('Field tagging status exceeded the supported farm read size.');
}

let pendingFieldTaggingEntry;

/** @returns {void} Starts one bounded signed entry read while the Tagging hub opens. */
function warmFieldTaggingEntry() {
    if (pendingFieldTaggingEntry) return;
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(6500)]);
    pendingFieldTaggingEntry={controller,key:getSupabaseReadIdentityScope(),farm:getBloomscapesFarm(),started:Date.now(),
        request:readFieldTaggingEntry(true,signal).catch(error=>({error}))};
}

/** @returns {void} Cancels a read whose Tagging hub was abandoned. */
function releaseWarmedFieldTaggingEntry() {
    pendingFieldTaggingEntry?.controller.abort('view_navigation');
    pendingFieldTaggingEntry=null;
}

/** @param {object} request Signed account, farm, and whether a preview is needed. @param {AbortSignal} signal Active route.
 * @returns {Promise<object>} Authorized statuses and the initial lot slice. */
async function takeFieldTaggingEntry({key,farm,preview},signal) {
    const pending=pendingFieldTaggingEntry;
    pendingFieldTaggingEntry=null;
    if (!pending) return readFieldTaggingEntry(preview,signal);
    if (pending.key===key && pending.farm===farm && Date.now()-pending.started<5000) {
        signal.addEventListener('abort',()=>pending.controller.abort(signal.reason),{once:true});
        const result=await pending.request;
        if (result.scope) return result;
    }
    pending.controller.abort('view_navigation');
    return readFieldTaggingEntry(preview,signal);
}

/** @param {object} scope Signed farm. @param {object} key Exact lot key. @param {boolean} tagged Desired durable status.
 * @returns {Promise<boolean>} Matching acknowledged status. */
async function setFieldTaggingStatus(scope,key,tagged) {
    await verifyFieldTaggingScope(scope);
    if (key.farm_code!==scope.farm) throw Error('Choose a lot in the active farm.');
    const input={p_farm_code:scope.farm,p_itemcode:key.itemcode,p_locationcode:key.locationcode,
        p_lotcode:key.lotcode,p_field_tagged:tagged};
    const {data,error}=await scope.client.rpc('set_field_tagging_status_v1',input).abortSignal(AbortSignal.timeout(12000));
    await verifyFieldTaggingScope(scope);
    if (error) throw error;
    const receipt=Array.isArray(data) && data.length===1 ? data[0] : data;
    if (!receipt || fieldTaggingKey(receipt)!==fieldTaggingKey(key) || receipt.field_tagged!==tagged) {
        throw Error('The server confirmed a different field tag status.');
    }
    return receipt.field_tagged;
}

/** @param {object} scope Signed account and farm. @param {string} suspendKey Exact canonical tag key.
 * @param {object} options Cursor and request signal. @returns {Promise<Array>} Receipted split child rows. */
function readCompletedSuspendSplits(scope,suspendKey,{after,signal}={}) {
    if (!suspendKey) throw Error('An exact Suspend Tag is required.');
    const filters = {suspend_key:suspendKey,completed_for_pulling:true};
    return readShippingServicePage(scope,{table:'ph_suspend_tag_splits',key:'id',after,filters,signal});
}

/** @param {object} scope Signed account and farm. @param {object} options Dock, cursor and request signal. @returns {Promise<Array>} Confirmed status rows. */
function readTagRoomPage(scope,{dock,after,signal}={}) {
    const filters = dock ? {dock_number:dock} : {};
    return readShippingServicePage(scope,{table:'ph_tag_room_status',key:'order_line_key',after,filters,signal});
}

/** @param {object} scope Signed account and farm. @param {AbortSignal} signal Request cancellation. @returns {Promise<object>} Farm settings. */
async function readTagRoomSettings(scope,signal) {
    const [settings] = await readShippingServicePage(scope,{table:'ph_tag_room_settings',key:'farm_code',signal});
    return settings ?? {farm_code:scope.farm,require_formatted_upc:false};
}
/** @param {object} scope Signed account and farm. @param {boolean} requireFormattedUpc Manager's requested setting. @returns {Promise<object>} Confirmed settings. */
function saveTagRoomSettings(scope,requireFormattedUpc) {
    return saveShippingSetup(scope,'ph_tag_room_settings',{require_formatted_upc:requireFormattedUpc},'farm_code');
}

/** @param {object} scope Verified account and farm. @param {string} operation Progress action or settings edit.
 * @param {object} input Exact dock, trip, stop and optional line, or manager settings.
 * @param {string} commandId Stable command UUID. @returns {Promise<object>} Matching committed receipt. */
async function runTagRoomWorkflowCommand(scope,operation,input,commandId) {
    const receipt = await runShippingWorkflowCommand(scope,'prod_tag_room_command_v1',operation,input,commandId);
    if (operation==='save-settings' && receipt.require_formatted_upc===input.require_formatted_upc) return receipt;
    const sameRoute = ['dock_number','trip_number','stop_number'].every(key=>receipt[key]===input[key]);
    const keys = receipt.rows?.map(row=>row.order_line_key);
    const sameLine = !input.order_line_key || (keys?.length===1 && keys[0]===input.order_line_key);
    if (!sameRoute || !sameLine || !keys?.length) throw Error('The server confirmed a different Tag Room target.');
    return receipt;
}

async function readDockSplitBatch(scope,ids,signal) {
    let query = scope.client.from('ph_suspend_tag_splits').select('farm_code,soc_row_key,ordered_qty,allocated_qty,is_short,completed_for_pulling')
        .eq('farm_code',scope.farm).eq('completed_for_pulling',true).in('soc_row_key',ids);
    if (signal) query = query.abortSignal(signal);
    const {data,error} = await query;
    await verifyShippingServiceScope(scope);
    if (error) throw error;
    const valid = Array.isArray(data) && data.every(row=>row.farm_code===scope.farm && ids.includes(row.soc_row_key)
        && row.completed_for_pulling===true);
    if (!valid || new Set(data.map(row=>row.soc_row_key)).size!==data.length) {
        throw Error('Dock split receipt selection could not be confirmed.');
    }
    return data;
}

/** @param {object} scope Signed account and farm. @param {string[]} ids Physical SOC line IDs.
 * @param {AbortSignal} signal Read lifetime. @returns {Promise<object[]>} Confirmed split evidence. */
async function readDockSplitReceipts(scope,ids,signal) {
    await verifyShippingServiceScope(scope);
    const rows = [];
    for (let start=0;start<ids.length;start+=60) {
        signal?.throwIfAborted();
        rows.push(...await readDockSplitBatch(scope,ids.slice(start,start+60),signal));
    }
    return rows;
}

// Pending commands are scoped to the authenticated session. Only RPC receipts enter SOC history.
const pendingDockFulfillments = new Map();

function dockFulfillmentOrigin(row) {
    return String(row.suspend_origin_uid || row.SUSPEND_ORIGIN_UID || getDockSuspendDcRequestSourceUid(row));
}

function dockFulfillmentPreviewRow(source, allocation, uid, origin) {
    const qty = allocation.qty;
    const original = source.orig_itemcode || source.ORIG_ITEMCODE || source.ITEMCODE || source.itemcode;
    const fields = {
        unique_id:uid, suspend_origin_uid:origin, orig_line_key:origin, orig_itemcode:original,
        subbed_from_itemcode:original === allocation.itemcode ? '' : original,
        suspend_candidate_state:'fulfilled', suspend:null, suspend_to:null, suspend_completed:true,
        itemcode:allocation.itemcode, locationcode:allocation.locationcode, lotcode:allocation.lotcode,
        description:allocation.description, commonname:allocation.description,
        qty, quantityordered:qty, order_qty:qty, ordered_qty:qty, dom_id:uid
    };
    const aliases = Object.fromEntries(Object.entries(fields).map(([key,value])=>[key.toUpperCase(),value]));
    return {...source,...fields,...aliases};
}

/** @param {object[]} rows Current SOC browse rows. @param {string} owner Signed scope. @returns {object[]} Rows for display. */
function projectPendingDockFulfillments(rows, owner) {
    if (!pendingDockFulfillments.size) return rows;
    const scoped = [...pendingDockFulfillments.values()].filter(entry=>entry.owner === owner);
    if (!scoped.length) return rows;
    const origins = new Set(scoped.map(entry=>entry.origin));
    return rows.filter(row=>!origins.has(dockFulfillmentOrigin(row))).concat(scoped.flatMap(entry=>entry.rows));
}

function invalidateDockFulfillmentPreview() {
    docksScopedItemsCacheKey = '';
    markViewDirty('docks');
    if (isViewVisible('docks')) scheduleDocksRender(0);
    renderPendingSuspendPullAllocations();
}

/** @param {object} source Exact Suspend row. @param {object[]} allocations Ordered candidates. @param {string} requestId Command ID.
 * @returns {object} Scoped preview and confirmation owner. */
function beginSuspendFulfillmentDocksProjection(source, allocations, requestId) {
    const owner = getSupabaseReadIdentityScope();
    const origin = dockFulfillmentOrigin(source);
    const rows = allocations.map((allocation,index)=>dockFulfillmentPreviewRow(source,allocation,
        index ? 'sfill:'+requestId+':'+(index+1) : origin,origin));
    const pending = {owner,origin,rows};
    pendingDockFulfillments.set(requestId,pending);
    invalidateDockFulfillmentPreview();
    function release() {
        if (pendingDockFulfillments.get(requestId) !== pending) return false;
        pendingDockFulfillments.delete(requestId);
        if (owner !== getSupabaseReadIdentityScope()) return false;
        invalidateDockFulfillmentPreview();
        return true;
    }
    return {
        confirm(receipt) {
            if (!receipt?.ok || receipt.command_id !== requestId || receipt.origin_uid !== origin) return false;
            if (!release()) return false;
            const changed = new Map((receipt.rows || []).map(row=>[row.unique_id,row]));
            for (const row of receipt.dock_rows) changed.set(row.unique_id,row);
            applySuspendCandidateRows([...changed.values()],{close:true});
            publishPhPullDockStatus('10-PH',owner);
            refreshMountedSuspendPullQueue(owner);
            return true;
        },
        rollback:release
    };
}

const dockSplitFlights = new Set();

async function loadDockSplitReceipts(key,dock,drop,ids) {
    dockSplitFlights.add(key);
    try {
        const scope = await openShippingServiceScope();
        const signal = productionLiveSyncNavigation.signal;
        await readScopedSecondarySnapshot(key,()=>readDockSplitReceipts(scope,ids,signal));
        if (!signal.aborted && isViewVisible('docks') && selectedDockNum===dock && selectedDockStop===drop
            && scope.key===getSupabaseReadIdentityScope()) scheduleDocksRender(0);
    } catch(error) {
        if (!['AbortError','DATASET_READ_SCOPE_CHANGED','REQUEST_ABORTED'].includes(error.code || error.name)) {
            globalThis.reportHandledRuntimeIssue?.('dockSplitReceipts',error.code || 'DOCK_SPLIT_READ_FAILED');
        }
    } finally {
        dockSplitFlights.delete(key);
    }
}

/** @param {object[]} rows Visible exact drop rows. @returns {Map} Confirmed quantity evidence by SOC line. */
function getDockSplitReceiptIndex(rows) {
    if (!usesScopedProductionSoc() || getBloomscapesFarm()!=='10-PH' || borrowedHelpPreview()) return new Map();
    const exactRows = rows.filter(row=>(row.SUSPEND_CANDIDATE_STATE || row.suspend_candidate_state)==='fulfilled');
    const ids = [...new Set(exactRows.map(row=>getDockSuspendDcRequestSourceUid(row)).filter(Boolean))].sort();
    if (!ids.length) return new Map();
    const dock = selectedDockNum, drop = selectedDockStop;
    const key = 'dock-split-receipts:'+JSON.stringify([getSupabaseReadIdentityScope(),dock,drop,getDatasetLoadSignature('soc'),ids]);
    const saved = peekScopedSecondarySnapshot(key);
    if (saved) return new Map(saved.map(row=>[row.soc_row_key,row]));
    if (!dockSplitFlights.has(key)) void loadDockSplitReceipts(key,dock,drop,ids);
    return new Map();
}

/** @param {object|undefined} split Confirmed split receipt. @returns {string} Numeric quantity and optional shortage badge. */
function formatDockSplitQuantity(split) {
    if (split?.completed_for_pulling!==true || !Number.isSafeInteger(split.allocated_qty) || !Number.isSafeInteger(split.ordered_qty)
        || split.allocated_qty<=0 || split.allocated_qty>split.ordered_qty) return '';
    const badge = split.is_short === true ? ' <strong class="dock-split-short">SHORT</strong>' : '';
    return split.allocated_qty+' / '+split.ordered_qty+badge;
}

/** @param {object} row Authorized Dock order. @returns {object} Display projection until a pull location is chosen. */
function projectUnchosenDockSuspendOrder(row) {
    const state = String(row.SUSPEND_CANDIDATE_STATE || row.suspend_candidate_state || '').toLowerCase();
    const location = String(row.LOCATIONCODE || row.locationcode || '').trim();
    const released = ['fulfilled','approved'].includes(state) || row.completed_for_pulling === true;
    const waiting = location === '0.00.111' || ['SUSPEND','SUSPENDED'].includes(getDockSuspendValue(row));
    if (released || !waiting) return row;
    const originalItem = row.ORIG_ITEMCODE || row.orig_itemcode || row.ITEMCODE || row.itemcode;
    return {...row, __dockChoosingLocation:true, ITEMCODE:originalItem, itemcode:originalItem,
        ITEMCODE_CANONICAL:originalItem, itemcode_canonical:originalItem,
        LOCATIONCODE:'0.00.111', locationcode:'0.00.111', LOTCODE:'', lotcode:'',
        PICKNOTE:'', picknote:'', __dockInventoryUid:''};
}

const chicagoDate = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
const millisecondsPerDay = 86400000;
const planStartFields = ['PLANSTART','planstart','plan_start','PLAN_START','PlanStart','Plan Start','plan_start_date','PLAN_START_DATE'];

function calendarDate(year,month,day) {
    const check = new Date(Date.UTC(year,month-1,day));
    if (check.getUTCFullYear()!==year || check.getUTCMonth()!==month-1 || check.getUTCDate()!==day) return '';
    return String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
}

function chicagoCalendarDate(date) {
    if (!Number.isFinite(date.getTime())) return '';
    const parts = Object.fromEntries(chicagoDate.formatToParts(date).map(({type,value})=>[type,value]));
    return parts.year+'-'+parts.month+'-'+parts.day;
}

function excelCalendarDate(raw) {
    const serial = Math.floor(Number(raw));
    if (serial<1 || serial===60 || serial>2958465) return '';
    const offset = serial<60 ? 25568 : 25569;
    return new Date((serial-offset)*millisecondsPerDay).toISOString().slice(0,10);
}

function planCalendarDate(raw) {
    if (raw instanceof Date) return chicagoCalendarDate(raw);
    const value = String(raw ?? '').trim();
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?=$|\s)/.exec(value);
    if (us) return calendarDate(Number(us[3])+(us[3].length===2?2000:0),Number(us[1]),Number(us[2]));
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?=$|[Tt\s])/.exec(value);
    if (iso) return calendarDate(Number(iso[1]),Number(iso[2]),Number(iso[3]));
    return /^\d{1,7}(?:\.\d+)?$/.test(value) ? excelCalendarDate(value) : '';
}

/** @param {unknown} rawPlanStart Source calendar value. @param {Date} referenceDate Reference time. @returns {boolean} Whether the plan date has passed. */
function isPlanStartBeforeToday(rawPlanStart,referenceDate = new Date()) {
    const today = chicagoCalendarDate(referenceDate);
    const planned = planCalendarDate(rawPlanStart);
    return Boolean(today && planned && planned<today);
}

/** @param {object} row Authorized order row. @returns {unknown} First populated plan date. */
function operationalPlanStart(row) {
    for (const source of [row,row?.SNAPSHOT]) {
        const value = planStartFields.map(key=>source?.[key]).find(date=>date!=null && String(date).trim()!=='');
        if (value!==undefined) return value;
    }
    return undefined;
}

/** @param {Array} rows Authorized order rows. @param {Date} referenceDate Reference time. @param {Function} dateValue Date selector. @returns {Array} Current or undated rows. */
function activePlanStartRows(rows,referenceDate = new Date(),dateValue = operationalPlanStart) {
    const today = chicagoCalendarDate(referenceDate);
    if (!today) return rows;
    return rows.filter(row=>{
        const planned = planCalendarDate(dateValue(row));
        return !planned || planned>=today;
    });
}

function dockPlanField(row,keys) {
    const value = keys.map(key=>row?.[key]).find(field=>String(field ?? '').trim());
    return String(value ?? '').trim().toUpperCase();
}

function dockPlanNumber(row) {
    return dockPlanField(row,['DOCK_NUM','DOCK','dock','dock_number']).replace(/^DOCK\s+/,'').replace(/^0+(?=\d)/,'');
}

function dockPlanTrip(row) {
    return dockPlanField(row,['TRIPNUMBER','TRIP_NUM','tripnumber','trip','trip_number']);
}

function dockPlanStop(row) {
    return dockPlanField(row,['STOPNUMBER','DROP','stopnumber','stop_number']).replace(/^0+(?=\d)/,'');
}

function dockPlanUid(row) {
    return dockPlanField(row,['UNIQUE_ID','unique_id','soc_row_key','SOC_ORDER_KEY']);
}

function dockPlanKey(row,level) {
    return JSON.stringify([dockPlanNumber(row),level && dockPlanTrip(row),level && dockPlanStop(row)]);
}

/** @param {object} page Authorized pipeline page. @param {Array} source Scoped SOC rows. @param {number} level Current drill. @param {Date} referenceDate Reference time. @returns {object} Visible rows and indexed groups. */
function scopedDockPlanStartRows(page,source,level,referenceDate = new Date()) {
    const {rows = [],groups = []} = page || {};
    const valid = new Set(activePlanStartRows(source,referenceDate));
    const dates = new Map(source.map(row=>[dockPlanUid(row),operationalPlanStart(row)]).filter(([key])=>key));
    const counts = new Map();
    for (const row of source) {
        const key = dockPlanKey(row,level);
        if (!counts.has(key)) counts.set(key,{total:0,active:0});
        const count = counts.get(key);
        count.total++;
        if (valid.has(row)) count.active++;
    }
    return {
        rows:activePlanStartRows(rows,referenceDate,row=>operationalPlanStart(row) ?? dates.get(dockPlanUid(row))),
        groups:groups.map((group,index)=>{
            const count = counts.get(dockPlanKey(group,level));
            if (!count || count.total<Number(group.rows) || count.active) return {group,index};
            return null;
        }).filter(Boolean)
    };
}

/** Build the per-farm key for one physical dock item.
 * @param {string} uniqueId
 * @param {string} farm
 * @returns {string}
 */
function bloomscapesDockProgressKey(uniqueId,farm=getBloomscapesFarm()) {
    const uid = normalizeDockItemUniqueId(uniqueId);
    return uid ? farm+':'+uid : '';
}

let dockReceiptIndex;

function indexDockReceipts(rows) {
    const farm = getBloomscapesFarm();
    const revision = JSON.stringify([getSupabaseReadIdentityScope(),farm,getDatasetLoadSignature('soc'),dockWorkflowStateEpoch]);
    if (dockReceiptIndex?.revision===revision && dockReceiptIndex.map===dockItemProgressByUid) return;
    const previous = new Map(), identities = new Map(), aliases = new Map();
    for (const [key,value] of dockItemProgressByUid) {
        if (!key.startsWith(farm+':') || !value.checker) continue;
        const alias = dockReceiptAlias(key.slice(farm.length+1));
        previous.set(alias,previous.has(alias) ? null : key);
    }
    for (const row of rows) {
        const uid = dockStageUid(row);
        if (!uid || bloomscapesRowFarm(row,farm)!==farm) continue;
        const identity = dockReceiptIdentity(row,farm,uid);
        if (!identity) continue;
        const alias = dockReceiptAlias(uid);
        aliases.set(alias,aliases.has(alias) ? null : uid);
        identities.set(uid,identity);
    }
    for (const [alias,uid] of aliases) {
        const saved = previous.get(alias);
        if (!uid || !saved || !/^DOCK_\d+-\d+-\d+-\d+-/.test(alias)) continue;
        const key = bloomscapesDockProgressKey(uid,farm);
        if (!dockItemProgressByUid.has(key)) dockItemProgressByUid.set(key,dockItemProgressByUid.get(saved));
    }
    dockReceiptIndex = {revision,map:dockItemProgressByUid,identities,farm};
}

function dockReceiptStorageKey(uid,exact) {
    const index = dockReceiptIndex;
    if (!index || index.map!==dockItemProgressByUid || index.farm!==getBloomscapesFarm()) return exact;
    return index.identities.get(uid) || exact;
}

let dockSuspendAuditCache;

function readDockSuspendAuditTotals() {
    const tags=Array.isArray(suspendTagInventory) ? suspendTagInventory : [];
    const revision=JSON.stringify([getDockSuspendDcSourceRowLookupRevision(socInventory),getDatasetLoadSignature('suspendTag'),
        resolvedViewStateEpoch,dockWorkflowStateEpoch,tags.length,socInventory.length]);
    const prior=dockSuspendAuditCache;
    if (prior?.revision===revision && prior.tags===tags && prior.orders===socInventory) return prior.totals;
    const ids=new Set(),keys=new Set();
    let duplicates=0,resurrected=0,mismatches=0;
    const orders=new Map(socInventory.map(row=>[getDockSuspendDcRequestSourceUid(row),row]));
    for(const row of tags) {
        const uid=getDockSuspendDcRequestSourceUid(row),key=getDockOrderBusinessKey(row);
        if(ids.has(uid) || key && keys.has(key)) duplicates++;
        ids.add(uid);if(key)keys.add(key);
        if(isPhysicalSuspendTagClosed(row)) resurrected++;
        const order=orders.get(uid);
        if(order && String(order.LOCATIONCODE || order.locationcode || '').trim()!==String(row.LOCATIONCODE || row.locationcode || '').trim()) mismatches++;
    }
    const totals={duplicates,resurrected,mismatches};
    dockSuspendAuditCache={revision,tags,orders:socInventory,totals};
    return totals;
}
/** Return the maximum number of groups to show for a dock browse level. @param {string} key @returns {number|undefined} */
function dockBrowsePageLimit(key) {
    return {'docks-main':4,'docks-stops':16,'docks-stop-items':8}[key];
}
/** Identify the selected dock page by its level, farm, label and search.
 * @param {string} key
 * @param {string} label
 * @param {string} search
 * @returns {string}
 */
function dockBrowsePageKey(key,label,search) {
    return [key,label,getBloomscapesFarm(),search].join('|');
}
/** Resolve the dock rows visible in the current farm's display snapshot. @returns {Array} */
function getBloomscapesDockBrowseSource() {
    const snapshot = dockIssueDataLoaded ? getDockResolvedState() : {
        rows:Array.isArray(socInventory) ? socInventory : [],
        cacheKey:`dock-fast:${getDatasetLoadSignature('soc')}:${dockWorkflowStateEpoch}`
    };
    const rows = getScopedDocksItems(snapshot.rows,`dock-display:${snapshot.cacheKey}`);
    if (usesScopedProductionSoc()) indexDockReceipts(rows);
    return usesScopedProductionSoc() && getBloomscapesFarm() === '10-PH'
        ? rows.map(row=>dockStageSuspended(row) ? projectUnchosenDockSuspendOrder(row) : row) : rows;
}

/** @returns {Array} Current and undated rows from the authorized Docks browse snapshot. */
function getActiveBloomscapesDockBrowseRows() {
    return activePlanStartRows(getBloomscapesDockBrowseSource(),new Date(),getDockCardPlanStartValue);
}

function expectedDockPageGroups() {
    const source=getActiveBloomscapesDockBrowseRows();
    const scoped=usesScopedProductionSoc();
    const rows=applyDockStructuredFilters(scoped ? visibleDockWork(source) : source,true);
    const root=dockViewLevel===0;
    const selected=normalizeDockViewDockKey(selectedDockNum);
    const groups=root ? rows.map(row=>normalizeDockViewDockKey(row.DOCK_NUM))
        : rows.filter(row=>normalizeDockViewDockKey(row.DOCK_NUM)===selected).map(row=>normalizeDockViewStopKey(row.STOPNUMBER));
    const ids=new Set(groups);
    const key=root ? 'docks-main' : 'docks-stops';
    const limit=dockBrowsePageLimit(key);
    if (ids.size<=limit) return ids;
    const label=root ? 'Select a Dock' : formatDockViewDockLabel(selectedDockNum)+' › Select a Drop';
    const sorted=root && scoped ? orderedDockBrowseCards(rows).cards.map(card=>card.dockNum)
        : [...ids].sort((a,b)=>root ? sortBloomscapesDockLabels(a,b) : sortBloomscapesDockLabels(b,a));
    return new Set(getClientBrowsePage('docks',dockBrowsePageKey(key,label,''),sorted,limit).rows);
}
/** Compare the visible Suspend cards with their source and hierarchy totals. @returns {object} */
function getDocksSuspendSyncAudit() {
    const container=document.getElementById('docks-content');
    const mounted=!isBloomscapesDriveTour() && isViewVisible('docks') && container && !String(document.getElementById('docks-search')?.value || '').trim()
        && !Object.hasOwn(container.dataset || {},'dockPipelineActive')
        && dockViewMode!=='mistakes' && dockViewMode!=='dropoff';
    const pending=!!(mounted && (ensureViewRenderState('docks').dirty || container.dataset?.activeChunkRenderKey
        || container.querySelector('[aria-busy="true"],[data-loading="true"]')));
    const selector=dockViewLevel===0?'data-docks-dock-card':dockViewLevel===1?'data-docks-drop-card':'data-docks-stop-card';
    const nodes=mounted ? [...container.querySelectorAll('['+selector+']')] : [];
    const shown=nodes.map(node=>node.getAttribute(selector));
    const uniqueShown=new Set(shown);
    const expected=mounted && !pending && dockViewLevel<2 ? expectedDockPageGroups() : null;
    return {...readDockSuspendAuditTotals(),duplicateCards:shown.length-uniqueShown.size,
        hierarchyMismatch:expected!==null && (uniqueShown.size!==expected.size || shown.some(id=>!expected.has(id))),pending};
}

function readLegacyDockItemProgress(uniqueId = '') {
    const normalizedUid = bloomscapesDockProgressKey(uniqueId);
    if (!normalizedUid) return getDefaultDockItemProgress();
    try {
        const key = dockReceiptStorageKey(uniqueId,normalizedUid);
        const saved = localStorage.getItem('gnc_dock_item_' + key);
        const legacy = !saved && key!==normalizedUid ? localStorage.getItem('gnc_dock_item_' + normalizedUid) : null;
        return normalizeDockItemProgress(JSON.parse(saved || legacy || '{}'));
    } catch {
        return getDefaultDockItemProgress();
    }
}
/** Normalize and cache one physical item's dock progress.
 * @param {string} uniqueId
 * @param {object|null} progress
 * @returns {object}
 */
function cacheDockItemProgress(uniqueId = '', progress = null) {
    const normalizedUid = bloomscapesDockProgressKey(uniqueId);
    if (!normalizedUid) return getDefaultDockItemProgress();
    const normalized = normalizeDockItemProgress(progress);
    dockItemProgressByUid.set(normalizedUid, normalized);
    try {
        const key = 'gnc_dock_item_' + dockReceiptStorageKey(uniqueId,normalizedUid);
        if (globalThis.AgMetricAuthStorage) globalThis.AgMetricAuthStorage.setJSON(key,normalized);
        else localStorage.setItem(key,JSON.stringify(normalized));
    } catch (error) {
        if (!isPendingEditsQuotaError(error) && error?.name !== 'SecurityError') throw error;
        globalThis.GncRuntimeWatchdog?.trackEnterpriseBreadcrumb?.('transport','WRITE_FAILED');
    }
    invalidateDockWorkflowResolvedState();
    return normalized;
}
/** Read the normalized progress for one physical dock item. @param {string} uniqueId @returns {object} */
function getDockItemProgress(uniqueId = '') {
    const normalizedUid = bloomscapesDockProgressKey(uniqueId);
    if (!normalizedUid) return getDefaultDockItemProgress();
    if (dockItemProgressByUid.has(normalizedUid)) return normalizeDockItemProgress(dockItemProgressByUid.get(normalizedUid));
    const legacy = readLegacyDockItemProgress(uniqueId);
    dockItemProgressByUid.set(normalizedUid, legacy);
    return legacy;
}

/** Invalidate resolved dock projections after a workflow change. @returns {void} */
function invalidateDockWorkflowResolvedState() {
    dockWorkflowStateEpoch += 1;
    docksScopedItemsCacheKey = '';
    docksScopedItemsCache = null;
    dockResolvedStateCacheKey = '';
    dockResolvedStateCache = null;
    dockDisplayInventory = [];
    dockDisplayInventoryById = new Map();
    dockDisplayInventoryBySourceUid = new Map();
    dockFilterStateCacheKey = '';
    dockFilterStateCache = null;
    dockIssueSourceRowsCacheKey = '';
    dockIssueSourceRowsById = new Map();
    dockIssueSourceRowsByCurrentUid = new Map();
    dockIssueSourceRowsByMatchKey = new Map();
}

function getLatestSocImportFileWatermark(rows = socRawSourceRows, sourceFreshness = null) {
    if (sourceFreshness && sourceFreshness.loaded === true) {
        const filename = String(firstNonEmptyValue(sourceFreshness.filename, sourceFreshness.FILENAME, '') || '').trim();
        const timestamp = getValidIsoTimestamp(firstNonEmptyValue(sourceFreshness.lastUpdated, sourceFreshness.last_updated, sourceFreshness.LAST_UPDATED, ''));
        const timestampMs = timestamp ? Date.parse(timestamp) : -1;
        return timestampMs >= 0 && filename ? { filename, lastUpdated: timestamp, timestampMs } : { filename: '', lastUpdated: '', timestampMs: -1 };
    }
    let latest = { filename: '', lastUpdated: '', timestampMs: -1, filenameToken: '' };
    let previousFile, previousTime;
    (Array.isArray(rows) ? rows : []).forEach((row) => {
        const filename = String(firstNonEmptyValue(row && row.FILENAME, row && row.filename, row && row.FILE_NAME, row && row.file_name, '') || '').trim();
        if (!filename) return;
        const time = firstNonEmptyValue(row && row.LAST_UPDATED, row && row.last_updated, '');
        if (filename === previousFile && time === previousTime) return;
        previousFile = filename;
        previousTime = time;
        const timestamp = getValidIsoTimestamp(time);
        const timestampMs = timestamp ? Date.parse(timestamp) : -1;
        if (timestampMs < 0) return;
        const filenameToken = dashboardFilenameTimestamp(filename, timestamp);
        if (filenameToken > latest.filenameToken || (filenameToken === latest.filenameToken && timestampMs > latest.timestampMs)) {
            latest = { filename, lastUpdated: timestamp, timestampMs, filenameToken };
        }
    });
    return { filename: latest.filename, lastUpdated: latest.lastUpdated, timestampMs: latest.timestampMs };
}

let suspendSocWatermarkReceipt;
/** Return the SOC import watermark for the published Suspend rows.
 * @param {Array} rows
 * @param {object|null} freshness
 * @returns {object}
 */
function publishedSuspendSocWatermark(rows, freshness) {
    if (freshness?.loaded) return getLatestSocImportFileWatermark(rows, freshness);
    const revision = getDatasetLoadSignature('soc');
    const owner = getSupabaseReadIdentityScope();
    const cached = suspendSocWatermarkReceipt;
    if (cached?.rows === rows && cached.owner === owner && cached.revision === revision
        && cached.count === rows.length && cached.epoch === resolvedViewStateEpoch) return cached.value;
    const value = getLatestSocImportFileWatermark(rows);
    suspendSocWatermarkReceipt = {rows, revision, owner, count:rows.length, epoch:resolvedViewStateEpoch, value};
    return value;
}
