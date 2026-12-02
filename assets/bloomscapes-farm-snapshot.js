const FARM_SNAPSHOT_PAGE_SIZE = 1000;
const INTERACTIVE_SOC_READ_WIDTH = 3;
const FARM_INVENTORY_PAGE_SIZE = 500;
const FARM_INVENTORY_RETRY_SIZE = 250;
const FARM_INVENTORY_READ_WIDTH = 3;
const FARM_INVENTORY_PAGE_DEADLINE_MS = 10000;

function bloomscapesFarmSnapshotSignal(background) {
    return background ? background.signal() : window.BloomscapesBatteryGovernor.viewSignal();
}

/** @param {string} farm Farm code. @param {object} [background] Farm flight. @returns {Promise<string>} Confirmed snapshot revision. */
async function readBloomscapesFarmRevision(farm,background) {
    if (background) await background.checkpoint();
    const signal = bloomscapesFarmSnapshotSignal(background);
    const revisionRead = getSupabaseBrowserClient().rpc('gnc_read_farm_snapshot_revision',{p_farm:farm}).abortSignal(signal);
    const statusRead = readBloomscapesFarmPage('gnc_00_core_erp_sync_status',
        'select=target_key,last_synced_at&farm_code=eq.'+farm+'&order=target_key.asc',false,signal,background,farm);
    const [{data,error},status] = await Promise.all([revisionRead,statusRead]);
    if (error) throw error;
    if (data?.farm_code!==farm || typeof data.revision!=='string') throw new Error('Farm revision scope was not confirmed.');
    if (!status) throw new Error('ERP snapshot revision was not confirmed.');
    return JSON.stringify([data.revision,status.rows]);
}

/** @param {string} farm Farm code. @param {Function} assertCurrent Scope assertion. @param {object} [background] Farm flight. @param {Function} [publishOwners] Verified owner receipt publisher. @param {object} [master] Verified master checkpoint. @returns {Promise<object>} Complete farm snapshot. */
async function readBloomscapesFarmSnapshot(farm,assertCurrent,background,publishOwners,master) {
    if (background) await background.checkpoint();
    const [lastSyncRevisionAt,revision] = await Promise.all([
        readBatteryRevisionPulse(farm,bloomscapesFarmSnapshotSignal(background)),readBloomscapesFarmRevision(farm,background)
    ]);
    assertCurrent();
    const [,table,column,order] = getErpFarmReadContracts(farm)[0];
    const readInventory = () => readBloomscapesFarmTable(table,column,order,farm,assertCurrent,undefined,background);
    const inventory = master ? await master.load({revision,lastSyncRevisionAt,readInventory,
        readRevision:()=>readBloomscapesFarmRevision(farm,background)}) : await readInventory();
    assertCurrent();
    const [entries,owners] = await Promise.all([
        readBloomscapesFarmSnapshotTables(farm,assertCurrent,background),
        readVerifiedBloomscapesFarmOwners(farm,revision,assertCurrent,background,publishOwners)
    ]);
    assertCurrent();
    const confirmedRevision = await readBloomscapesFarmRevision(farm,background);
    assertCurrent();
    if (confirmedRevision!==revision) throw farmSnapshotRevisionChanged();
    return {farm,revision,lastSyncRevisionAt,inventory,...Object.fromEntries(entries),owners};
}

function farmSnapshotRevisionChanged() {
    return Object.assign(new Error('Inventory was updated during the snapshot read.'),{code:'FARM_SNAPSHOT_REVISION_CHANGED'});
}

async function readVerifiedBloomscapesFarmOwners(farm,revision,assertCurrent,background,publish) {
    if (typeof appAccessSnapshotLoadPromise !== 'undefined' && appAccessSnapshotLoadPromise) {
        await appAccessSnapshotLoadPromise;
    }
    assertCurrent();
    const saved = publish && reusableBloomscapesOwnerReceipt(farm,revision);
    if (saved) return saved;
    const owners = await readBloomscapesAssignedOwnerSnapshot(farm,bloomscapesFarmSnapshotSignal(background),background);
    assertCurrent();
    publish?.(farm,owners,revision);
    return owners;
}

async function readBloomscapesFarmSnapshotTables(farm,assertCurrent,background) {
    const contracts = getErpFarmReadContracts(farm).filter(([key])=>!['inventory','assigned','defaults'].includes(key));
    const read = async ([key,table,column,order])=>[key,await readBloomscapesFarmTable(table,column,order,farm,assertCurrent,undefined,background)];
    const completed = [];
    for (let index=0;index<contracts.length;index++) {
        completed.push(await read(contracts[index]));
        if (index + 1 < contracts.length) await new Promise(resolve=>setTimeout(resolve,150));
    }
    return completed;
}

/** @param {string} farm Farm code. @param {AbortSignal} [signal] Cancellation signal. @param {object} [background] Farm flight. @returns {Promise<object>} Verified owner snapshot. */
async function readBloomscapesAssignedOwnerSnapshot(farm,signal,background) {
    if (!bloomscapesFarmState.confirmed) throw new DOMException('Session farm is not confirmed.','AbortError');
    if (background) await background.checkpoint();
    const active = background?.signal() || signal;
    const permission = getPassiveNativeReadPermissionVersion();
    return runDedupeSupabaseRead('farm-assigned-owners:'+farm+':'+permission,
        ({signal: shared}) => fetchBloomscapesAssignedOwners(farm,shared),{signal:active,maxAttempts:1,retainOnGenerationChange:true});
}

async function fetchBloomscapesAssignedOwners(farm,signal) {
    const headers = getPassiveNativeAuthRequestHeaders() || await getNativeAuthRequestHeaders();
    if (!headers?.Authorization) throw nativeSessionRecoveryError();
    signal.throwIfAborted();
    const rpc = 'gnc_read_assigned_owner_snapshot';
    const send = authorization => window.GncDatabase.fetchRpc(SUPABASE_URL,rpc,{
        method:'POST',headers:authorization,body:JSON.stringify({p_farm:farm}),signal,
        cache:'no-store',referrerPolicy:'no-referrer'
    },10000,rpc);
    const response = await sendPassiveNativeRead(send,headers,signal);
    if (!response.ok) throw await createSupabaseReadResponseError(response,'Farm assigned owners unavailable');
    const data = await response.json();
    if (data?.farm!==farm || !Array.isArray(data.defaults) || !Array.isArray(data.blocks) || !Array.isArray(data.overrides)) {
        throw new Error('Farm owner snapshot was not confirmed.');
    }
    return data;
}

async function readBloomscapesFarmTable(table,column,order,farm,assertCurrent,signal = window.BloomscapesBatteryGovernor.viewSignal(),background) {
    if (table==='ph_master_inventory' || table==='gnc_all_master_inventory') {
        return readBloomscapesFarmInventory(table,column,order,farm,assertCurrent,signal,background);
    }
    const read = (offset,start=offset,after) => readBloomscapesFarmPage(table,
        erpFarmReadQuery(table,column,order,farm,start,FARM_SNAPSHOT_PAGE_SIZE,after),offset===0,signal,background,farm);
    assertCurrent();
    const first = await read(0);
    assertCurrent();
    const total = first?.total;
    if (!Number.isSafeInteger(total) || total < 0 || total > 100000 || !isCompleteFarmSnapshotPage(first,0,total)) {
        throw new Error('Farm snapshot count was not confirmed.');
    }
    const rows = first.rows;
    for (let offset=FARM_SNAPSHOT_PAGE_SIZE;offset<total;) {
        const width = table === 'gnc_all_soc_master' && !background?.isSpeculative() ? INTERACTIVE_SOC_READ_WIDTH : 1;
        const count = Math.min(width,Math.ceil((total-offset)/FARM_SNAPSHOT_PAGE_SIZE));
        const offsets = Array.from({length:count},(_,index)=>offset+index*FARM_SNAPSHOT_PAGE_SIZE);
        const after = order==='unique_id' && rows.at(-1)?.unique_id;
        const pages = await Promise.all(offsets.map((next,index)=>read(next,after ? index*FARM_SNAPSHOT_PAGE_SIZE : next,after)));
        assertCurrent();
        if (!pages.every((page,index)=>isCompleteFarmSnapshotPage(page,offsets[index],total))) {
            throw new Error('Complete farm snapshot could not be verified; previous inventory retained.');
        }
        for (const page of pages) rows.push(...page.rows);
        offset += count * FARM_SNAPSHOT_PAGE_SIZE;
    }
    return rows;
}

async function readBloomscapesFarmInventory(table,column,order,farm,assertCurrent,signal,background) {
    const scope = {table,column,order,farm,assertCurrent,signal,background};
    const [first] = await readBloomscapesInventoryBatch(scope,[[0,FARM_INVENTORY_PAGE_SIZE,true]]);
    const total = first.page?.total;
    if (!Number.isSafeInteger(total) || total<0 || total>100000 || !isCompleteFarmSnapshotPage(first.page,0,total,first.limit)) {
        throw new Error('Farm snapshot count was not confirmed.');
    }
    const rows = first.page.rows;
    let size = first.limit;
    while (rows.length<total) {
        const width = background?.isSpeculative() ? 1 : FARM_INVENTORY_READ_WIDTH;
        const count = Math.min(width,Math.ceil((total-rows.length)/size));
        const ranges = Array.from({length:count},(_,index)=>{
            const offset = rows.length + index*size;
            return [offset,Math.min(size,total-offset),false];
        });
        const pages = await readBloomscapesInventoryBatch(scope,ranges);
        assertCurrent();
        for (const {page} of pages) rows.push(...page.rows);
        if (pages.some(page=>page.reduced)) size = FARM_INVENTORY_RETRY_SIZE;
    }
    return rows;
}

async function readBloomscapesInventoryBatch(scope,ranges) {
    scope.assertCurrent();
    await scope.background?.checkpoint();
    const active = scope.background?.signal() || scope.signal;
    const batch = new AbortController(), signal = active ? AbortSignal.any([active,batch.signal]) : batch.signal;
    const current = captureBloomscapesFarmPageOwner(scope.farm,signal);
    try {
        const pages = await Promise.all(ranges.map(range=>readBloomscapesInventoryRange(scope,range,signal,current)));
        scope.assertCurrent();
        return pages;
    } finally {
        batch.abort();
    }
}

async function readBloomscapesInventoryRange(scope,[offset,limit,count],signal,current) {
    const {table,column,order,farm,assertCurrent,background} = scope;
    const read = (start,size)=>fetchBloomscapesInventoryPage(table,erpFarmReadQuery(table,column,order,farm,start,size),count,signal);
    try {
        const page = await read(offset,limit);
        if (!count) assertBloomscapesInventoryRange(page,limit);
        return {page,limit};
    } catch (error) {
        assertCurrent();
        if (!current() || background?.isSpeculative() || !isRetryableFarmReadTransport(error)) throw error;
        const size = Math.min(FARM_INVENTORY_RETRY_SIZE,limit);
        const page = await read(offset,size);
        if (!current()) throw staleSupabaseReadScopeError();
        if (count) return {page,limit:size};
        assertBloomscapesInventoryRange(page,size);
        if (size===limit) return {page,limit};
        const rest = await read(offset+size,limit-size);
        if (!current()) throw staleSupabaseReadScopeError();
        assertBloomscapesInventoryRange(rest,limit-size);
        return {page:{rows:[...page.rows,...rest.rows]},limit,reduced:true};
    }
}

async function fetchBloomscapesInventoryPage(table,query,count,signal) {
    const deadline = AbortSignal.timeout(FARM_INVENTORY_PAGE_DEADLINE_MS);
    const active = signal ? AbortSignal.any([signal,deadline]) : deadline;
    try {
        return await fetchDirectPostgrestReadPage(table,query,{count,signal:active},false);
    } catch (error) {
        signal?.throwIfAborted();
        if (!deadline.aborted) throw error;
        throw Object.assign(new Error('Farm inventory page timed out.'),{code:'TRANSPORT_TIMEOUT',cause:error});
    }
}

function captureBloomscapesFarmPageOwner(farm,signal) {
    const identity=getSupabaseReadIdentityScope(),epoch=nativeAuthRecoveryEpoch;
    const permission=appAccessSnapshotState.snapshot?.dataPermissionVersion || '';
    return ()=>!signal?.aborted && nativeAuthSessionActive && epoch===nativeAuthRecoveryEpoch
        && identity===getSupabaseReadIdentityScope() && permission===(appAccessSnapshotState.snapshot?.dataPermissionVersion || '')
        && farm===getBloomscapesFarm() && getBloomscapesAllowedFarms().includes(farm);
}

async function readBloomscapesFarmPage(table,query,count,signal,background,farm) {
    if (background) await background.checkpoint();
    const activeSignal = background ? background.signal() : signal;
    const current = captureBloomscapesFarmPageOwner(farm,activeSignal);
    const read = () => fetchDirectPostgrestReadPage(table,query,{count,signal:background ? background.signal() : signal},false);
    try { return await read(); }
    catch (error) {
        if (activeSignal?.aborted) {
            const promoted = background?.signal();
            if (!promoted || promoted === activeSignal) activeSignal.throwIfAborted();
            await background.checkpoint();
            return read();
        }
        if (background && error.code==='DATASET_READ_SCOPE_CHANGED') {
            await background.checkpoint();
            return read();
        }
        if (!isRetryableFarmReadTransport(error) || background?.isSpeculative() || !current()
            || error.status===401 || error.status===403) throw error;
        const page=await read();
        if (!current()) throw staleSupabaseReadScopeError();
        return page;
    }
}

/** @param {object} error Read error. @returns {boolean} Whether the read failed transiently. */
function isRetryableFarmReadTransport(error) {
    if (error?.name === 'AbortError' || [401,403].includes(Number(error?.status))) return false;
    return error?.code === 'TRANSPORT_TIMEOUT' || (!Number(error?.status) && /failed to fetch|networkerror|load failed/i.test(error?.message || ''));
}

const bloomscapesReferenceColumns = {
    ph_item_cpb:'itemcode,cpb,cpb_source',
    ph_location_beds:'locationcode,total_beds,reserved_2027_beds'
};

async function readBloomscapesReferencePages(client,table,signal) {
    const [identity] = bloomscapesReferenceColumns[table].split(',');
    const rows = [];
    for (let offset=0;offset<20000;offset+=1000) {
        let query = client.from(table).select(bloomscapesReferenceColumns[table]).order(identity);
        if (table === 'ph_location_beds') query = query.eq('active',true).eq('bay','000');
        const page = bloomscapesData(await query.range(offset,offset+999).abortSignal(signal));
        rows.push(...page);
        if (page.length < 1000) return rows;
    }
    throw new Error('Reference snapshot exceeds its read limit.');
}

async function readBloomscapesScheduleSummary(client,farm,signal) {
    const table = 'gnc_10_ph_production_schedule';
    const [count,latest] = await Promise.all([
        client.from(table).select('row_id',{count:'exact',head:true}).eq('farm_code',farm).abortSignal(signal),
        client.from(table).select('import_id,imported_at,source_file_name').eq('farm_code',farm)
            .order('imported_at',{ascending:false}).limit(1).abortSignal(signal)
    ]);
    if (count.error || !Number.isSafeInteger(count.count)) throw count.error || new Error('Schedule summary count unavailable.');
    return {count:count.count,latest:bloomscapesData(latest)[0] || null};
}

async function readBloomscapesReferenceSnapshot(farm,withCapacity) {
    const {client,owner} = await requireBloomscapesSession();
    const signal = AbortSignal.timeout(15000);
    const replies = await Promise.allSettled([
        readBloomscapesScheduleSummary(client,farm,signal),
        withCapacity ? readBloomscapesReferencePages(client,'ph_item_cpb',signal) : null,
        withCapacity ? readBloomscapesReferencePages(client,'ph_location_beds',signal) : null
    ]);
    await requireBloomscapesOwner(owner);
    const value = index=>replies[index].status === 'fulfilled' ? replies[index].value : null;
    return {scheduleSummary:value(0),cpb:value(1),beds:value(2)};
}
