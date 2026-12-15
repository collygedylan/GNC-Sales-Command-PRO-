/** @param {object} plan Dataset read plan. @param {object} options View read options. @returns {Promise<object>} Staged row snapshot. */
function stageProductionCoreRows(plan,options) {
    const signal = options.docksVisit ? docksReadSignal(options.docksVisit,options.signal) : options.signal;
    return withProductionLiveSyncSignal(signal,transport=>readProductionCoreRows(plan,options,transport));
}

async function readProductionCoreRows({key,definition,projection,query,pageConcurrency},options,signal) {
    const preparationScope = key === 'master' ? getSupabaseReadIdentityScope() : '';
    const preparationPermission = key === 'master'
        ? String(appAccessSnapshotState.snapshot?.dataPermissionVersion || '') : '';
    const preparationSeason = key === 'master' ? currentMasterPreparationSeasonKey() : '';
    const isAvOpenPreview = key === 'master' && typeof getCurrentVisibleViewId === 'function'
        && getCurrentVisibleViewId() === 'av' && activeAVTab === 'open';
    const readOptions = {
        docksVisit:options.docksVisit,
        signal,
        onFirstPage: options.preview ? (rows,meta)=>previewProductionCoreRows(rows,meta,{key,signal,isAvOpenPreview,
            preparationScope,preparationPermission,preparationSeason,preview:options.preview}) : null
    };
    const rows = key === 'master'
        ? await fetchAllInventoryReadRows('master_page', { dataset: 'master', projection }, {
            ...readOptions, requireComplete: true, limit: 1000,
            ...(options.preview && isAvOpenPreview ? { firstPageLimit: 200 } : {}), pageConcurrency
        })
        : await readProductionSupportRows(key,definition.table,query,readOptions);
    if (!Array.isArray(rows)) throw new Error(`${key} returned an invalid data snapshot.`);
    const fieldCoverage = key === 'master' ? String(rows.readMeta?.fieldCoverage || '') : 'full';
    const columns = key === 'master' ? (rows.readMeta?.columns || []) : [];
    if (key === 'master') validateInventoryReadProjection({ projection, fieldCoverage, columns }, { projection });
    const snapshot = key === 'master'
        ? await prepareProductionMasterSnapshot(rows, { signal, identity: preparationScope,
            permissionVersion: preparationPermission, seasonKey: preparationSeason })
        : prepareProductionSupportSnapshot(key,rows);
    return { key, rawRows: snapshot.rawRows, payload: snapshot.payload, rowCount: snapshot.rowCount, projection, fieldCoverage, columns,
        rowCompleteness: 'complete',
        hlOrderInventory: key === 'master' && canUseHlOrder()
            ? { rows, rowCompleteness: 'complete', owner: captureHlOrderOwnership() } : null };
}

function prepareProductionSupportSnapshot(key,rows) {
    const ownedOrders = usesScopedProductionSoc() && ['reserves','soc'].includes(key);
    // Formatting returns new display rows. Reuse this read's detached wire rows for IndexedDB.
    const rawRows = ownedOrders ? rows : JSON.parse(JSON.stringify(rows));
    return {rawRows,payload:buildDatasetPayload(key,rows),rowCount:rows.length};
}

const ORDER_FIELDS = [
    'unique_id,concat,last_updated,assignedto,date_completed,dock_photo_link,dock_photo_name,dock_spec,dock_caliper,dock_note',
    'contsize,warehouseid,warehousename,isreserve,salesrepid,salesrepname,nationalaccount,idgroup,customeridentityid,customername',
    'consigneeidentityid,consigneename,consigneecity,consigneestate,consigneezip,tripnumber,stopnumber,zonecode,tagcode',
    'transactionnumber,purchaseordernumber,extunitprice,ordertotal,requestdate,stagename,step,customersku,printedcontainercode',
    'lotcode,locationcode,descriptorcode,itemcode,plantgroupcode,sortnamevariety,containersort,qualitycode,commonname',
    'quantityordered,quantityshipped,listprice,unitprice,handlingchargeperitem,taggingchargeperitem,combinedprice,freightrateperitem',
    'landed,retailprice,holdstopcode,holdstopreason,salesnote,fnsalesnote,picknote,planstart,generalloadinstr,invoicedate',
    'consigneeaddress_1,consigneeaddress_2,shiptotelephone_1,okloadinstructions,dock,equiv_unit,equiv_uom,wingdingunits,dropweight',
    'brand,requestdateweek,carrier,suspend,suspend_to,qa_code,grower,priority,ptronhand,ptrreviewed,ptravailable,season_supply',
    's_lts,itemspec,season,mcstatus,hz,intercopo,insurancegroup,si_lts,a_lts,ai_lts,si_available,holdstopenddate,salesnote_1',
    'spec,caliper,pic_note,sales_note,av_note,photo_link,photo_name,flyer_cat,flyer_title,flyer_inst,flyer_assigned,flyer_notes',
    'flyer_photo_link,flyer_photo_name,flyer_completed,initial_ptr,loc_match_qty,end_cap_folder,end_cap_qty,end_cap_level,match',
    'dock_num,source,desigitem,desigcust,desigloc,filename'
].join(',');
const SOC_FIELDS = [
    'suspend_candidate_group,suspend_candidate_state,suspend_order_quantity,suspend_origin_uid,photo_url,pick_note,status,stop',
    'drop_number,itemcode_canonical,common_name,location,saleyear,pri,qty,ordered_qty,plan_start,consignee,customer,salesrep,sales_rep',
    'loc_photo_match,match_pct,eval_user,completed,suspend_completed,locationcodeshipchange,cancel_reason'
].join(',');
const RESERVE_FIELDS = 'assigned_to,item,size,container,location,lot,nationalaccountidgroup,national_account_idgroup,sortname,landedretailprice';
const productionOrderSelections = {ph_soc_master:ORDER_FIELDS+','+SOC_FIELDS,ph_reserves:ORDER_FIELDS+','+RESERVE_FIELDS};

/** @param {string} table Logical source. @param {string} query Existing selection and role filters. @returns {string} Bounded selection. */
function scopedProductionOrderQuery(table,query) {
    if (!Object.hasOwn(productionOrderSelections,table)) return query;
    const select = productionOrderSelections[table];
    const params = new URLSearchParams(query);
    if (!params.has('select') || params.get('select') === '*') params.set('select',select);
    return params.toString();
}

function readProductionSupportRows(key,table,query,options) {
    if (key === 'requests') return fetchActiveRequestLiveRows('*',options);
    if (['reserves','soc'].includes(key) && usesScopedProductionSoc()) {
        return readScopedProductionOrderRows(table,query,options.signal);
    }
    return fetchAllSupabaseRows(table,query,{...options,...(key === 'suspendTag' ? {count:true,requireComplete:true} : {})});
}

/** @param {string} table Authorized order relation. @param {string} query Role filters. @param {AbortSignal} signal View lifetime. @returns {Promise<object[]>} Complete farm-scoped snapshot. */
function readScopedProductionOrderRows(table,query,signal) {
    const farm = getBloomscapesFarm();
    const owner = getSupabaseReadIdentityScope();
    const permission = getPassiveNativeReadPermissionVersion();
    const current = () => {
        signal?.throwIfAborted();
        if (owner !== getSupabaseReadIdentityScope() || permission !== getPassiveNativeReadPermissionVersion()) {
            throw staleSupabaseReadScopeError();
        }
    };
    const relation = table === 'ph_reserves' ? 'gnc_all_reserves' : 'gnc_all_soc_master';
    const scopedQuery = scopedProductionOrderQuery(table,query);
    const read = async (after,_offset,limit) => {
        if (_offset) throw new RangeError('Order reads require a unique-ID cursor.');
        const params = new URLSearchParams(scopedQuery);
        params.set('warehouseid','eq.'+farm.slice(0,2));
        params.set('order','unique_id.asc');
        params.set('limit',String(limit));
        if (after) params.set('unique_id','gt.'+after);
        const page = await fetchDirectPostgrestReadPage(relation,params.toString(),{signal,count:false},false);
        return page?.rows;
    };
    return readOperationalKeyset(read,{size:OPERATIONAL_BULK_PAGE_SIZE,current});
}

async function previewProductionCoreRows(rows,meta,{key,signal,isAvOpenPreview,preparationScope,preparationPermission,preparationSeason,preview}) {
    const previewRows = isAvOpenPreview ? rows.slice(0, 200) : rows;
    const previewSnapshot = key === 'master'
        ? await prepareProductionMasterSnapshot(previewRows, { signal, identity: preparationScope,
            permissionVersion: preparationPermission, seasonKey: preparationSeason, includeRawRows: false })
        : { payload: buildDatasetPayload(key, JSON.parse(JSON.stringify(previewRows))), rowCount: previewRows.length };
    return preview({ key, payload: previewSnapshot.payload, rowCount: previewSnapshot.rowCount,
        partial: true, rowCompleteness: 'partial', projection: meta.projection,
        fieldCoverage: meta.fieldCoverage, columns: meta.columns });
}

/** @param {object} plan Legacy dataset read plan. @returns {Promise<object[]>} Authorized rows. */
async function fetchLegacyDatasetRows(plan) {
    const {key,definition,wantsFull,options,query,limit,fetchAll,firstPage} = plan;
    if (key === 'master' || key === 'avOpen') {
        const params = {dataset:key,projection:wantsFull ? 'full' : 'browse'};
        if (wantsFull || fetchAll) return fetchAllInventoryReadRows('master_page',params,{...firstPage,limit:5000,pageConcurrency:8,requireComplete:true});
        const page = await fetchInventoryReadPage('master_page',params,Math.min(limit,500),0,{...firstPage,label:'Inventory rows'});
        Object.defineProperty(page.rows,'readMeta',{value:{projection:page.projection,fieldCoverage:page.fieldCoverage,columns:page.columns},enumerable:false});
        return page.rows;
    }
    if (key === 'requests') return fetchActiveRequestLiveRows('*',options);
    if ((wantsFull || fetchAll) && ['reserves','soc'].includes(key) && usesScopedProductionSoc()) {
        return readScopedProductionOrderRows(definition.table,query,firstPage.signal);
    }
    if (wantsFull || fetchAll) return fetchAllSupabaseRows(definition.table,query,{
        ...firstPage,...(options.retainOnGenerationChange === true ? {retainOnGenerationChange:true} : {})
    });
    return fetchSupabasePage(definition.table,query,limit,0,firstPage);
}

/** @param {object} error Read error. @returns {boolean} Whether the read failed transiently. */
function isRetryableFarmReadTransport(error) {
    if (error?.name === 'AbortError' || [401,403].includes(Number(error?.status))
        || ['REQUEST_ABORTED','DATASET_READ_SCOPE_CHANGED','FARM_SNAPSHOT_SCOPE_CHANGED'].includes(error?.code)) return false;
    return ['TRANSPORT_TIMEOUT','57014'].includes(error?.code)
        || [500,502,503,504,546].includes(Number(error?.status))
        || (!Number(error?.status) && /failed to fetch|networkerror|load failed/i.test(error?.message || ''));
}

async function readWholeSupabaseTable(table,query,options) {
    const {signal}=options;
    if (signal?.aborted) throw Object.assign(new Error('Queued data snapshot read cancelled.'),{code:'REQUEST_ABORTED'});
    const started=beginInternalPerfMeasure();
    const requested=getFullDatasetPageLimit(table), concurrency=getFullDatasetPageConcurrency(table);
    startGlobalProgress();
    try {
        const first=await fetchSupabaseRowsPage(table,query,requested,0,options);
        signal?.throwIfAborted();
        const rows=[...(first.rows || [])], total=first.total;
        const snapshot={rows,pages:rows.length ? 1 : 0};
        if (rows.length) await continueTableSnapshot(snapshot,{table,query,total,requested,concurrency,options});
        signal?.throwIfAborted();
        incrementInternalPerfCounter('datasetFetchPages:'+table,snapshot.pages);
        recordInternalPerfDuration('datasetFetchDurations',started,table);
        if (options.requireComplete) verifyTableSnapshot(rows,total);
        return rows;
    } finally {
        stopGlobalProgress();
    }
}

async function continueTableSnapshot(snapshot,{table,query,total,requested,concurrency,options}) {
    const rows=snapshot.rows;
    await offerFirstTablePage(rows,table,query,total,requested,options);
    const capped=rows.length<requested && (total!=null && total>rows.length || rows.length>=1000);
    const limit=capped ? rows.length : requested;
    const batch=offsets=>fetchSupabaseRowsPageBatch(table,query,limit,offsets,concurrency,options);
    const append=page=>appendTableSnapshotPage(snapshot,page);
    if (total!=null) await readCountedTablePages(rows.length,total,limit,batch,append);
    else if (rows.length>=limit || table==='ph_master_inventory') await readUncountedTablePages(rows.length,limit,concurrency,batch,append);
}

function appendTableSnapshotPage(snapshot,page) {
    if (!page.rows?.length) return;
    for (const row of page.rows) snapshot.rows.push(row);
    snapshot.pages++;
}

async function offerFirstTablePage(rows,table,query,total,limit,options) {
    if (typeof options.onFirstPage==='function') {
        try { await options.onFirstPage(rows.slice(),{table,query,total,limit,loaded:rows.length}); }
        catch (error) {
            if (options.signal?.aborted) throw error;
            console.warn('First page render hydration failed.',error);
        }
    }
    await yieldToUiFrame();
}

async function readCountedTablePages(start,total,limit,batch,append) {
    if (start>=total) return;
    const offsets=[];
    for (let offset=limit;offset<total;offset+=limit) offsets.push(offset);
    for (const page of await batch(offsets)) append(page);
}

async function readUncountedTablePages(start,limit,concurrency,batch,append) {
    let offset=start;
    for (;;) {
        const offsets=Array.from({length:concurrency},(_,index)=>offset+index*limit);
        const pages=await batch(offsets);
        if (!pages.length) return;
        for (const page of pages) {
            append(page);
            if ((page.rows?.length || 0)<limit) return;
            offset=page.offset+limit;
        }
    }
}

function verifyTableSnapshot(rows,total) {
    const ids=rows.map(row=>String(row.unique_id || '').trim());
    if (total==null || total!==rows.length || ids.some(id=>!id) || new Set(ids).size!==ids.length) {
        throw new Error('Complete source rows could not be verified. Retry the report.');
    }
}

/**
 * @param {Function} send Authorized HTTP request.
 * @param {object} headers Current native authorization headers.
 * @param {AbortSignal} signal Caller cancellation signal.
 * @returns {Promise<Response>} Response for the same account and permission epoch.
 */
async function sendPassiveNativeRead(send, headers, signal) {
    const owner = getSupabaseReadIdentityScope();
    const epoch = nativeAuthRecoveryEpoch;
    const permission = getPassiveNativeReadPermissionVersion();
    const current = () => !signal?.aborted && epoch === nativeAuthRecoveryEpoch && owner === getSupabaseReadIdentityScope()
        && permission === getPassiveNativeReadPermissionVersion();
    if (!current()) throw staleSupabaseReadScopeError();
    let response = await send(headers);
    if (response.status === 401 && headers?.Authorization && current()) {
        const failure = await response.clone().json().catch(() => null);
        if (current() && ['PGRST301','PGRST303','AUTH_REQUIRED'].includes(failure?.code)) {
            const passive = getPassiveNativeAuthRequestHeaders();
            const latest = passive?.Authorization !== headers.Authorization ? passive : null;
            const refreshed = latest || await getNativeAuthRequestHeaders(true);
            if (refreshed?.Authorization && current()) response = await send(refreshed);
        }
    }
    if (!current()) throw staleSupabaseReadScopeError();
    return response;
}

function getPassiveNativeReadPermissionVersion() {
    return typeof appAccessSnapshotState === 'undefined' ? '' : appAccessSnapshotState.snapshot?.dataPermissionVersion || '';
}

/** @param {string} text CSV response body. @param {string|null} range HTTP Content-Range. @returns {boolean} Whether PostgREST confirmed an empty CSV page. */
function isEmptyInventoryCsvPage(text, range) {
    return (text === '\n' || text === '\r\n') && (range === '*/*' || range === '*/0');
}

function decodeDirectReadBody(text, headers, columns) {
    if (!text) return [];
    if (!columns || !String(headers?.get?.('Content-Type') || '').toLowerCase().includes('text/csv')) return JSON.parse(text);
    if (isEmptyInventoryCsvPage(text, headers.get('Content-Range'))) return [];
    return window.AgMetricInventoryList.decodeCsvRows(text, columns);
}

/** @param {string} table Logical relation. @returns {boolean} Whether anonymous fallback is forbidden. */
function requiresAuthenticatedTableRead(table) {
    return ['ph_itemcode_default_owners','ph_requests_pending','ph_active_request','ph_active_suspend',
        'ph_request_queue_live_rows','ph_active_request_live_rows','ph_master_inventory','ph_customer_consignee_sales_reps',
        'ph_soc_master','ph_cav_import','ph_warehouse_assigned_items'].includes(table) || table === WAREHOUSE_ASSIGNED_ITEMS_TABLE;
}

/**
 * @param {string} table Operational relation.
 * @param {string} queryString PostgREST projection and filters.
 * @param {object} options Page count, format and cancellation options.
 * @param {boolean} allowAnonFallback Whether this relation permits public reads.
 * @returns {Promise<object|null>} Authorized rows, count and authentication source.
 */
async function fetchDirectPostgrestReadPage(table, queryString = '', options = {}, allowAnonFallback = false) {
    const safeTable = normalizeAppTableName(table);
    const authenticatedOnlyTable = requiresAuthenticatedTableRead(safeTable);
    if (authenticatedOnlyTable && !hasAuthenticatedOperationalReadIdentity()) {
        throw Object.assign(new Error(`${safeTable} read requires the active authenticated account.`), { code: 'DATASET_AUTH_REQUIRED' });
    }
    const opts = options && typeof options === 'object' ? options : {};
    const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || SUPABASE_READ_TIMEOUT_MS);
    const nativeHeaders = safeTable === 'ph_cav_import'
        ? getPassiveNativeAuthRequestHeaders() || await getNativeAuthRequestHeaders()
        : opts.preferAnon === true ? null : getPassiveNativeAuthRequestHeaders();
    if (opts.signal?.aborted) throw Object.assign(new Error(`${safeTable} read cancelled.`), { code: 'REQUEST_ABORTED' });
    if (!nativeHeaders && authenticatedOnlyTable) throw nativeSessionRecoveryError();
    if (!nativeHeaders && !allowAnonFallback) return null;
    const headers = nativeHeaders ? { ...nativeHeaders } : {
        apikey: SUPABASE_KEY,
        Authorization: 'Bearer ' + SUPABASE_KEY,
        'Content-Type': 'application/json'
    };
    headers['Cache-Control'] = 'private, no-store';
    if (opts.count === true) headers.Prefer = 'count=exact';
    const inventoryCsvColumns = safeTable === 'ph_master_inventory' && Array.isArray(opts.inventoryCsvColumns)
        && window.GncDatabase.supportsInventoryCsv === true
        && typeof window.AgMetricInventoryList?.decodeCsvRows === 'function' ? opts.inventoryCsvColumns : null;
    if (inventoryCsvColumns) headers.Accept = 'text/csv';
    const send = (authorization) => window.GncDatabase.fetchTable(SUPABASE_URL, safeTable, String(queryString || '').trim(), {
        method: 'GET', headers: { ...headers, ...authorization }, signal: opts.signal, cache:'no-store', referrerPolicy:'no-referrer'
    }, timeoutMs, `${safeTable} direct read`);
    const response = nativeHeaders && safeTable !== 'ph_cav_import'
        ? await sendPassiveNativeRead(send,nativeHeaders,opts.signal) : await send(nativeHeaders);
    if (!response.ok) throw Object.assign(await createSupabaseReadResponseError(response, 'Supabase direct read failed'),
        {tableName:safeTable,status:response.status});
    const validated = response.__gncValidatedData;
    if (Array.isArray(validated) && response.body && !response.bodyUsed && !response.body.locked) {
        // The validation clone has already read the stream. Release the unused original branch.
        await response.body.cancel();
    }
    const rows = Array.isArray(validated) ? validated
        : inventoryCsvColumns || response.status === 204
            ? decodeDirectReadBody(await response.text(), response.headers, inventoryCsvColumns)
            : await response.json();
    if (!Array.isArray(rows)) throw new Error(`${safeTable} returned an invalid row response; previous verified data was retained.`);
    return { rows, total: parseSupabaseContentRangeTotal(response), authSource: nativeHeaders ? 'native' : 'anon' };
}

/**
 * @param {string} table Operational relation.
 * @param {string} query PostgREST selection.
 * @param {object} options Request deadline and cancellation options.
 * @returns {Promise<Array>} Rows from the deduplicated read.
 */
async function readLegacySupabaseRows(table, query, options) {
    const readKey = `legacy:${table}:${String(query || '').trim()}`;
    try {
        return await runDedupeSupabaseRead(readKey, ({signal}) => readLegacySupabasePages(table,query,options,signal),
            { signal:options?.signal || null });
    } catch (error) {
        console.warn(`Supabase read failed for ${table}.`,error);
        throw error;
    }
}

async function readLegacySupabasePages(table,query,options,signal) {
    const headers = getPassiveNativeAuthRequestHeaders();
    const owner = getSupabaseReadIdentityScope();
    const permission = getPassiveNativeReadPermissionVersion();
    if (!headers && nativeReadRequiresRls()) throw nativeSessionRecoveryError();
    if (signal?.aborted) throw Object.assign(new Error(`${table} read cancelled.`), { code:'REQUEST_ABORTED' });
    const timeoutMs = Math.max(1000,Number(options?.timeoutMs) || SUPABASE_READ_TIMEOUT_MS);
    startGlobalProgress();
    try {
        if (headers && table==='ph_app_users') return await fetchNativeAppUserDirectory(headers,query,timeoutMs,signal || null);
        const rows = [];
        for (let offset=0;;offset=rows.length) {
            if (signal?.aborted || owner!==getSupabaseReadIdentityScope()
                || permission!==getPassiveNativeReadPermissionVersion()) throw staleSupabaseReadScopeError();
            const limit = 1000;
            const pageQuery = query ? `${query}&limit=${limit}&offset=${offset}` : `limit=${limit}&offset=${offset}`;
            const page = headers
                ? await sendLegacySupabasePage(table,pageQuery,getPassiveNativeAuthRequestHeaders() || headers,signal,timeoutMs)
                : await runAppApiSupabaseWrite(table,'GET',null,pageQuery,{timeoutMs,signal});
            if (!Array.isArray(page) || !page.length) return rows;
            rows.push(...page);
            if (page.length<limit) return rows;
        }
    } finally {
        stopGlobalProgress();
    }
}

async function sendLegacySupabasePage(table,query,headers,signal,timeoutMs) {
    return runWithFullJitter(async attempt => {
        const send = authorization => window.GncDatabase.fetchTable(SUPABASE_URL,table,query,{
            method:'GET',headers:{...authorization,'x-retry-count':String(attempt)},signal
        },timeoutMs,`${table} read`);
        const response = await sendPassiveNativeRead(send,headers,signal);
        if (!response.ok) throw await createSupabaseReadResponseError(response,'Supabase read failed');
        const text = await response.text();
        return text ? JSON.parse(text) : [];
    },0,500,8000);
}
