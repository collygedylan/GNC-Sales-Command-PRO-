/** @param {string[]} codes Exact item codes. @returns {string} PostgREST item-code filter. */
function suspendItemCodeFilter(codes) {
    if (!Array.isArray(codes) || !codes.length || codes.length>32) throw Error('Invalid item read batch.');
    return 'in.('+codes.map(code=>JSON.stringify(String(code))).join(',')+')';
}

/** @param {string|string[]} itemCode Exact inventory item codes. @param {object} options Read constraints. @returns {Promise<object[]>} Complete exact-item rows. */
async function fetchDirectMasterInventoryItemRows(itemCode = '', options = {}) {
    const codes=Array.isArray(itemCode) ? itemCode : [String(itemCode || '').trim()].filter(Boolean);
    if (!codes.length) return [];
    const requested=new Set(codes), rows=[];
    const safeItemCode=codes.length===1 ? codes[0] : '';
    const readPage=opts=>safeItemCode ? fetchDirectMasterInventoryPage({ projection: 'full', itemCode: safeItemCode }, 100, 0, opts)
        : fetchDirectMasterInventoryPage({projection:'full',itemCodes:codes},500,0,opts);
    let afterUniqueId='';
    for (let pageNumber=0;pageNumber<100;pageNumber++) {
        if (options.signal?.aborted) throw Object.assign(new Error('Inventory item read cancelled.'),{code:'REQUEST_ABORTED'});
        const page=await readPage(afterUniqueId ? {...options,afterUniqueId} : options);
        validateInventoryReadProjection(page,{projection:'full'});
        if (page.rows.some(row=>!requested.has(String(row.itemcode || '').trim()))) throw Error('Inventory item response escaped its exact filter.');
        rows.push(...page.rows);
        if (page.rows.length<page.limit) {
            return verifyCompleteMasterItemRows(rows);
        }
        const next=String(page.rows.at(-1)?.unique_id || '').trim();
        if (!next || next===afterUniqueId) throw Error('Inventory item keyset boundary was invalid.');
        afterUniqueId=next;
        await yieldToUiFrame();
    }
    throw Error('Inventory item response exceeded the safe page limit.');
}

function verifyCompleteMasterItemRows(rows) {
    const ids=rows.map(row=>String(row.unique_id || '').trim());
    if (ids.some(id=>!id) || new Set(ids).size !== ids.length) throw Error('Inventory item rows could not be verified.');
    return rows;
}

async function readSuspendItemNotePages(codes,farm,signal) {
    if (globalThis.window?.document?.documentElement?.hasAttribute('data-agmetric-shadow')) {
        return readBoundedSuspendItemNotes(codes,farm,signal);
    }
    const fields='unique_id,warehouse_id,itemcode,locationcode,lotcode,spec,caliper,match,loc_match_qty,av_note,pick_note,comments,photo_link,photo_name,locationnote,last_updated,date_completed,photo_date,photos,photo_url';
    const query=new URLSearchParams({select:fields,warehouse_id:'eq.'+farm,itemcode:suspendItemCodeFilter(codes),
        order:'unique_id.asc',limit:'500'});
    const requested=new Set(codes), rows=[];
    for (let page=0;page<100;page++) {
        query.set('offset',String(page*500));
        const result=await fetchAuthenticatedSupabaseReadPage('ph_location_sales_notes',query.toString(),{signal});
        if (!Array.isArray(result?.rows) || result.rows.some(row=>row.warehouse_id!==farm || !requested.has(row.itemcode))) {
            throw Error('Location evidence escaped the requested farm or items.');
        }
        rows.push(...result.rows);
        if (result.rows.length<500) return rows;
    }
    throw Error('Location evidence exceeded the safe page limit.');
}

async function readBoundedSuspendItemNotes(codes,farm,signal) {
    const scoped = captureBloomscapesFarmPageOwner(farm,signal);
    const current = () => { if (!scoped()) throw staleSupabaseReadScopeError(); };
    const requested = new Set(codes);
    const read = async (after, _offset, limit) => {
        const rows = await readFarmLocationNotePage(farm,codes,after,limit,signal);
        if (rows.some(row => row.warehouse_id !== farm || !requested.has(row.itemcode))) {
            throw Error('Location evidence escaped the requested farm or items.');
        }
        return rows;
    };
    return readOperationalKeyset(read, {size:500, current});
}

/** @param {string[]} codes Exact item codes. @param {string} farm Active farm code. @returns {Promise<object>} Master rows and location evidence. */
async function readSuspendItemBatch(codes,farm) {
    const hasLocalMaster=hasCompleteRequestOptionSnapshot();
    const local=code=>getRequestSharedInventoryOptionRows({ITEMCODE:code}).filter(row=>getRequestItemCodeOptionItemCode(row)===code);
    const request={retainOnGenerationChange:true,signal:null,maxAttempts:1};
    const key=JSON.stringify([farm,codes]);
    const readMaster=({signal})=>fetchDirectMasterInventoryItemRows(codes,{signal});
    const master=hasLocalMaster ? codes.flatMap(local) : codes.length===1 ? fetchRequestItemCodeOptionRowsFromSupabase(codes[0])
        : runDedupeSupabaseRead('suspend-master:'+key,readMaster,request);
    const notes=runDedupeSupabaseRead('suspend-location-evidence:'+key,({signal})=>readSuspendItemNotePages(codes,farm,signal),request)
        .catch(error=>({error}));
    const [rows,evidence]=await Promise.all([master,notes]);
    return {rows,evidence,hasLocalMaster};
}

const blockWalkCommands = Object.freeze({
    status:'prod_list_block_walk_status_v1', read:'prod_read_block_walk_v1', save:'prod_save_block_walk_v1',
    review:'prod_review_block_walk_v1', finish:'prod_finish_block_walk_v1'
});

/** @param {string} action Allowed Block Walk operation. @param {object} block Physical block identity.
 * @param {object} fields Command-specific data. @param {AbortSignal} [signal] Departing read lifetime. @returns {Promise<object>} Current durable scope receipt. */
async function runBlockWalkCommand(action,block,fields = {},signal) {
    const rpc = blockWalkCommands[action];
    if (!rpc) throw Error('Unknown Block Walk operation.');
    const {client,owner} = await requireBloomscapesSession();
    const params = action==='status' ? {p_farm:'10-PH'} : {p_farm:'10-PH',p_alpha:block.alpha,p_number:block.number,...fields};
    const request=client.rpc(rpc,params);
    const result = bloomscapesData(await (signal ? request.abortSignal(signal) : request));
    await requireBloomscapesOwner(owner);
    if (!result || typeof result !== 'object') throw Error('Block Walk receipt is unavailable.');
    return result;
}

/** @returns {boolean} Whether the effective production account requires the Sales Rep inventory projection. */
function useProductionSalesRepInventoryFields() {
    if (typeof window === 'undefined' || !window.document?.documentElement?.hasAttribute('data-agmetric-shadow')) return false;
    const preview = typeof borrowedHelpPreview === 'function' ? borrowedHelpPreview() : null;
    const profileRole = typeof nativeAuthProfile !== 'undefined' ? nativeAuthProfile?.role : '';
    const role = String(preview?.role || profileRole || '').toLowerCase().replace(/[^a-z]/g, '');
    return role === 'rep' || role === 'salesrep';
}

function scopedMasterInventoryColumns(columns, restricted = useProductionSalesRepInventoryFields()) {
    if (!restricted || !Array.isArray(columns)) return columns;
    const partyFields = new Set([
        'salesrepid', 'salesrepname', 'customeridentityid', 'customername',
        'consigneeidentityid', 'consigneename', 'consigneecity', 'consigneestate', 'consigneezip',
        'customersku', 'consigneeaddress_1', 'consigneeaddress_2',
        'ncr_requested_by_username', 'ncr_requested_by_display', 'ncr_requested_by_email',
    ]);
    return columns.filter(column => !partyFields.has(column.toLowerCase()));
}

function scopeMasterInventorySelect(queryString) {
    const query = new URLSearchParams(String(queryString || '').replace(/^\?/, ''));
    const requested = (query.get('select') || '*').split(',').map(field => field.trim());
    const contract = window.AgMetricInventoryList;
    const fields = requested.includes('*') ? (contract?.readColumns || contract?.physicalColumns) : requested;
    if (!fields?.length || fields.some(field => !/^[a-z_][a-z0-9_]*$/i.test(field))) {
        throw new Error('Inventory read requires an explicit column projection.');
    }
    const columns = scopedMasterInventoryColumns(fields, true);
    if (!columns.length) throw new Error('Inventory read requires an authorized column.');
    query.set('select', columns.join(','));
    return query.toString();
}

/** @param {string} table Physical table. @param {string} query Authorized projection.
 * @param {object} options Read options. @param {boolean} fallback Public read eligibility.
 * @returns {Promise<object>} Parsed page shared only by identical background revision reads. */
function sharedFarmPage(table,query,options,fallback) {
    const {count,inventoryCsvColumns,preferAnon,timeoutMs,signal} = options;
    const key = JSON.stringify([table,query,fallback,count,inventoryCsvColumns,preferAnon,timeoutMs,
        getPassiveNativeReadPermissionVersion(),nativeAuthRecoveryEpoch,getBloomscapesFarm()]);
    const cohort = signal ? getProductionLiveSyncReadSignalKey(signal) : '';
    return runDedupeSupabaseRead('revision-page:'+key+cohort, flight =>
        fetchDirectPostgrestReadPage(table,query,{...options,signal:flight.signal},fallback),
        {signal,explicitRetry:options.explicitRetry});
}

/** @param {string} table Relation. @param {string} query Filters. @param {object} options Options.
 * @param {boolean} fallback Allow anonymous reads. @returns {Promise<object>} Scoped result. */
async function readFarmPostgrestPage(table, query, options, fallback) {
    const master = ['ph_master_inventory', 'gnc_all_master_inventory'].includes(table);
    const restricted = master && useProductionSalesRepInventoryFields();
    const page = await fetchDirectPostgrestReadPage(table, restricted ? scopeMasterInventorySelect(query) : query, options, fallback);
    if (master && restricted !== useProductionSalesRepInventoryFields()) throw staleSupabaseReadScopeError();
    return page;
}

/**
 * @param {string} table Canonical relation.
 * @param {string} queryString PostgREST selection and filters.
 * @param {object} options Read transport options.
 * @returns {Promise<object>} The authorized relation page.
 */
async function fetchAuthenticatedSupabaseReadPage(table, queryString = '', options = {}) {
    const safeTable = normalizeAppTableName(table);
    const farmRead=bloomscapesFarmReadContract(safeTable,getBloomscapesFarm());
    if (farmRead) {
        const query=new URLSearchParams(String(queryString || '').replace(/^\?/,''));
        if (farmRead.code) query.set(farmRead.column,'eq.'+farmRead.code);
        return readFarmPostgrestPage(farmRead.table,query.toString(),options,false);
    }
    if (safeTable === 'ph_customer_consignee_sales_reps' && !hasAuthenticatedOperationalReadIdentity()) {
        throw Object.assign(new Error('Customer mappings load after an authenticated session is ready.'), { code: 'DATASET_AUTH_REQUIRED' });
    }
    if (safeTable === 'ph_master_inventory' && /^\s*select=filename,last_updated(?:&|$)/i.test(String(queryString || ''))) {
        const freshness = await requestInventoryRead('source_freshness', {}, { signal: options.signal, timeoutMs: options.timeoutMs, label: 'Drive source freshness' });
        const hasFreshness = freshness && typeof freshness === 'object' && (freshness.filename != null || freshness.last_updated != null);
        const row = hasFreshness ? freshness : null;
        return { rows: row ? [row] : [], total: row ? 1 : 0, authSource: 'app-api' };
    }
    if (isDirectPostgrestReadTable(safeTable)) {
        return await readFarmPostgrestPage(safeTable, queryString, options, true);
    }
    if (getAuthorizedDatasetRead(safeTable)) {
        const params = new URLSearchParams(String(queryString || '').replace(/^\?/, ''));
        const requestedLimit = Math.max(1, Math.min(500, Number(params.get('limit')) || 500));
        const requestedOffset = Math.max(0, Number(params.get('offset')) || 0);
        return await requestAuthorizedDatasetReadPage(safeTable, queryString, requestedLimit, requestedOffset, options);
    }
    if (getAvReadDataset(safeTable, queryString)) return requestAvReadPage(safeTable, queryString, options);
    if (safeTable === 'ph_master_inventory') throw new Error('Raw browser inventory reads are disabled; use inventory_read operations.');
    const opts = options && typeof options === 'object' ? options : {};
    const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || SUPABASE_READ_TIMEOUT_MS);
    if (opts.signal?.aborted) throw Object.assign(new Error(`${safeTable} read cancelled.`), { code: 'REQUEST_ABORTED' });
    const direct = await readFarmPostgrestPage(safeTable, queryString, opts, false);
    if (direct) return direct;
    if (nativeReadRequiresRls()) throw nativeSessionRecoveryError();

    const rows = await runAppApiSupabaseWrite(safeTable, 'GET', null, String(queryString || '').trim(), { timeoutMs, signal: opts.signal });
    if (!Array.isArray(rows)) throw new Error(`${safeTable} returned an invalid row response; previous verified data was retained.`);
    return {
        rows,
        total: null,
        authSource: 'app-api'
    };
}

function bloomscapesFarmReadContract(table,farm) {
    if (['ph_inventory_row_assignments','ph_itemcode_default_owners','ph_dock_item_status'].includes(table)) {
        return {table,column:'farm_code',code:farm};
    }
    if (table==='ph_warehouse_assigned_items') return {table:'gnc_all_warehouse_assigned_items',column:'warehousei',code:farm.slice(0,2)};
    if (farm==='10-PH') return null;
    if (!['60-HL','20-TX','40-NC'].includes(farm)) throw new Error('Invalid inventory farm scope.');
    const contracts={
        ph_master_inventory:['gnc_all_master_inventory','warehousei'],
        ph_soc_master:['gnc_all_soc_master','warehouseid'],
        ph_reserves:['gnc_all_reserves','warehouseid'],
        ph_cav_import:['gnc_all_cav_import','warehouseid']
    };
    const contract=contracts[table];
    if (!contract) return null;
    return {table:contract[0],column:contract[1],code:farm.slice(0,2)};
}

/**
 * @param {object} params Inventory projection and exact filters.
 * @param {number} limit Maximum rows in this page.
 * @param {number} offset Starting offset.
 * @param {object} options Source and cancellation constraints.
 * @returns {Promise<object>} The native inventory page and its actual field coverage.
 */
async function fetchDirectMasterInventoryPage(params = {}, limit = INITIAL_PAGE_LIMIT, offset = 0, options = {}) {
    const projection = String(params.projection || '').trim().toLowerCase();
    const contract = window.AgMetricInventoryList;
    const restricted = useProductionSalesRepInventoryFields();
    const columns = scopedMasterInventoryColumns(projection === 'full'
        ? (contract?.readColumns || contract?.physicalColumns) : contract?.columns, restricted);
    if (!['browse', 'full'].includes(projection) || !Array.isArray(columns) || !columns.length) {
        throw new Error('Direct inventory projection is unavailable.');
    }
    const safeLimit = Math.max(1, Math.min(5000, Math.floor(Number(limit) || INITIAL_PAGE_LIMIT)));
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const afterUniqueId = String(options.afterUniqueId || '').trim();
    const itemCode = String(params.itemCode || '').trim();
    const pageBoundary = afterUniqueId
        ? `unique_id=gt.${encodeURIComponent(afterUniqueId)}`
        : `offset=${safeOffset}`;
    const itemFilter = params.itemCodes?.length ? '&itemcode='+encodeURIComponent(suspendItemCodeFilter(params.itemCodes))
        : itemCode ? `&itemcode=eq.${encodeURIComponent(itemCode)}` : '';
    const exactUid = String(params.uniqueId || '').trim();
    const uidFilter = exactUid ? '&unique_id=eq.' + encodeURIComponent(exactUid) : '';
    const seasonFilter = params.dataset === 'avOpen' ? '&season=in.(F1,S1,U1,U2)' : '';
    const query = `select=${columns.join(',')}&order=unique_id.asc&limit=${safeLimit}&${pageBoundary}${itemFilter}${uidFilter}${seasonFilter}`;
    const page = await fetchAuthenticatedSupabaseReadPage('ph_master_inventory', query, {
        timeoutMs: Number(options.timeoutMs) || SUPABASE_READ_TIMEOUT_MS,
        count: false,
        inventoryCsvColumns: columns,
        signal: options.signal
    });
    if (restricted !== useProductionSalesRepInventoryFields()) throw staleSupabaseReadScopeError();
    const total = exactUid && !safeOffset ? page.rows.length : page.total == null ? null : Number(page.total);
    return {
        rows: page.rows,
        total: Number.isFinite(total) ? total : null,
        offset: safeOffset,
        limit: safeLimit,
        hasMore: Number.isFinite(total) ? safeOffset + page.rows.length < total : page.rows.length === safeLimit,
        projection,
        fieldCoverage: projection,
        columns: columns.slice()
    };
}

/**
 * @param {string} operation Canonical inventory read operation.
 * @param {object} params Read criteria.
 * @param {number} limit Maximum rows in this page.
 * @param {number} offset Starting offset.
 * @param {object} options Source and cancellation constraints.
 * @returns {Promise<object>} The authorized inventory page and coverage receipt.
 */
async function fetchInventoryReadPage(operation, params = {}, limit = INITIAL_PAGE_LIMIT, offset = 0, options = {}) {
    const safeLimit = Math.max(1, Math.min(1000, Math.floor(Number(limit) || INITIAL_PAGE_LIMIT)));
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const exactLookup = params.dataset === 'lookup' && !!String(params.uniqueId || '').trim() && nativeAuthSessionActive;
    if (operation === 'master_page' && (['master','avopen'].includes(String(params.dataset || '').trim().toLowerCase()) || exactLookup)
        && ['browse', 'full'].includes(String(params.projection || '').trim().toLowerCase())) {
        return fetchDirectMasterInventoryPage(params, limit, safeOffset, options);
    }
    const scopedParams = operation==='master_page' ? bloomscapesInventoryReadParameters(params) : params;
    const result = await requestInventoryRead(operation, { ...scopedParams, limit: safeLimit, offset: safeOffset }, options);
    if (!result || !Array.isArray(result.rows)) throw new Error('Inventory data returned an invalid page; verified cached rows were retained.');
    validateInventoryReadProjection(result, params);
    const total = result.total === null || result.total === undefined ? null : Number(result.total);
    return { rows: result.rows, total: Number.isFinite(total) ? total : null, offset: safeOffset, limit: safeLimit, hasMore: result.hasMore === true,
        projection: String(result.projection || params.projection || '').trim(),
        fieldCoverage: String(result.fieldCoverage || '').trim(),
        columns: Array.isArray(result.columns) ? result.columns.slice() : [] };
}

function bloomscapesInventoryReadParameters(params) {
    const contract = window.AgMetricInventoryList;
    const columns = params.projection==='full' ? contract?.readColumns || contract?.physicalColumns
        : params.projection==='browse' ? contract?.columns : null;
    return {...params,farm_code:getBloomscapesFarm(),...(columns ? {columns} : {})};
}

function validateInventoryReadProjection(result = {}, params = {}) {
    const requested = String(params?.projection || '').trim().toLowerCase();
    if (!['browse', 'full'].includes(requested)) return true;
    const contract = window.AgMetricInventoryList;
    const expectedColumns = scopedMasterInventoryColumns(requested === 'full'
        ? (contract?.readColumns || contract?.physicalColumns) : contract?.columns);
    const actual = Array.isArray(result?.columns) ? result.columns.map((column) => String(column || '').trim().toLowerCase()).sort() : [];
    const expected = Array.isArray(expectedColumns) ? expectedColumns.map((column) => String(column || '').trim().toLowerCase()).sort() : [];
    if (String(result?.projection || '').trim().toLowerCase() !== requested
        || String(result?.fieldCoverage || '').trim().toLowerCase() !== requested
        || !expected.length || actual.length !== expected.length
        || actual.some((column, index) => !column || column !== expected[index])) {
        throw new Error(`${requested === 'full' ? 'Full' : 'Browse'} inventory field coverage was missing or invalid; the partial snapshot was discarded.`);
    }
    return true;
}
