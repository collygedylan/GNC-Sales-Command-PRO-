/** @param {object} raw @param {Function} assertCurrent @param {Function} [checkpoint] @returns {Promise<object>} Prepared farm inventory. */
function prepareBloomscapesFarmMaster(raw,assertCurrent,checkpoint) {
    const identity = JSON.parse(getSupabaseReadIdentityScope());
    identity[identity.length-1] = raw.farm;
    return prepareProductionMasterSnapshot(raw.inventory,{identity:JSON.stringify(identity),assertCurrent,checkpoint,
        includeRawRows:false,isolatedRows:typeof usesScopedProductionSoc === 'function' && usesScopedProductionSoc()});
}

/** @param {object} raw @param {string} owner @param {Function} assertCurrent @param {Function} checkpoint @param {boolean} publishEarly @param {object} [masterCheckpoint] @returns {Promise<object>} Prepared snapshot. */
async function prepareBloomscapesFarmPublication(raw,owner,assertCurrent,checkpoint,publishEarly=true,masterCheckpoint) {
    const prepared = masterCheckpoint || await prepareBloomscapesFarmMaster(raw,assertCurrent,checkpoint);
    assertCurrent();
    if (checkpoint) await checkpoint();
    const inventory = prepared.payload.data;
    const master = preparedMasterRows.get(inventory);
    const indexes = master?.indexMaps;
    if (!indexes?.byItemCode || !indexes.byId) throw new Error('Farm inventory indexes were not prepared.');
    indexes.byItemPrefix = buildMasterInventoryPrefixIndex(indexes.byItemCode);
    indexes.lookup = window.AgMetricQueueInventory.createIndex(inventory.flatMap(row=>row.__physicalInventoryRows || [row]));
    if (publishEarly && !masterCheckpoint) publishEarlyBloomscapesInventory(raw,prepared);
    const resolveMaster = row=>resolveCanonicalInventoryTarget(row,indexes.byId,indexes.byItemCode);
    const socRaw = [], reservesRaw = [];
    const soc = Array.isArray(raw.soc) ? await prepareBloomscapesSupportRows(raw.soc,'soc',resolveMaster,assertCurrent,checkpoint,socRaw) : null;
    const reserves = Array.isArray(raw.reserves)
        ? await prepareBloomscapesSupportRows(raw.reserves,'reserves',resolveMaster,assertCurrent,checkpoint,reservesRaw) : null;
    if (checkpoint) await checkpoint();
    const {assigned,assignedMap,defaultOwnersByCode} = prepareBloomscapesFarmOwners(raw);
    const driveProjection = prepareBloomscapesDriveProjection(inventory);
    const reportTabs = collectInventoryReportTabs(inventory,raw.farm,resolveMaster);
    assertCurrent();
    return {owner,farm:raw.farm,revision:raw.revision,lastSyncRevisionAt:raw.lastSyncRevisionAt,inventory,soc,reserves,assigned,assignedMap,defaultOwnersByCode,
        cav:raw.cav,purchaseOrders:raw.purchaseOrders || [],owners:raw.owners,indexes,av:master.avOpenRows,
        socRaw,reservesRaw:reserves ? reservesRaw : null,driveProjection,reportTabs,loadedAt:Date.now()};
}

function prepareBloomscapesFarmOwners(raw) {
    const defaults = raw.owners ? expandBloomscapesOwnerDefaults(raw.owners) : raw.defaults;
    const overrides = raw.owners ? expandBloomscapesOwnerOverrides(raw.owners) : raw.assigned;
    const assignedMap = buildBloomscapesAssignmentIndex(raw.farm,overrides,defaults);
    const defaultOwnersByCode = new Map(defaults.map(row=>[buildManagerEvalAssignmentKey(row.itemcode_normalized),row]));
    const assigned = raw.owners ? deriveBloomscapesFarmAssignedRows(raw.inventory,assignedMap,defaultOwnersByCode)
        : formatFetchedRows(raw.assigned,'ph_inventory_row_assignments').map(normalizeWarehouseAssignedItemRow).filter(Boolean);
    return {assigned,assignedMap,defaultOwnersByCode};
}

/** @returns {object} The assignment index scoped to the current farm and owner. */
function getBloomscapesAssignmentIndex() {
    const state = getManagerAssignedColumnState();
    const cached = state.bloomscapesOwners;
    const farm = getBloomscapesFarm();
    const owner = getSupabaseReadIdentityScope();
    const sameScope = cached?.owner===owner && cached.farm===farm;
    if (sameScope && cached.index && cached.epoch===state.dataEpoch) return cached.index;
    const overrides = sameScope ? cached.overrides : null;
    const rows = overrides || warehouseAssignedItemsInventory || [];
    const index = buildBloomscapesAssignmentIndex(farm,rows,(state.defaultOwnersByCode || new Map()).values());
    state.bloomscapesOwners = {farm,epoch:state.dataEpoch,owner,index,overrides,
        overrideKey:sameScope ? cached.overrideKey : null,receipt:sameScope ? cached.receipt : null};
    return index;
}

/** @param {object} state @param {object} snapshot @param {object} index @returns {void} */
function publishBloomscapesOwnerIndex(state, snapshot, index) {
    const overrides = expandBloomscapesOwnerOverrides(snapshot);
    state.bloomscapesOwners = {farm:snapshot.farm,epoch:state.dataEpoch,owner:getSupabaseReadIdentityScope(),
        index:index || buildBloomscapesAssignmentIndex(snapshot.farm,overrides,state.defaultOwnersByCode.values()),
        overrides,overrideKey:JSON.stringify([snapshot.blocks,snapshot.overrides])};
}

/** @param {string} farm @param {object} owners @param {string} revision @returns {void} */
function publishVerifiedBloomscapesOwners(farm,owners,revision) {
    if (farm!==getBloomscapesFarm()) return;
    const state = getManagerAssignedColumnState();
    const defaults = expandBloomscapesOwnerDefaults(owners);
    state.defaultOwnersByCode = new Map(defaults.map(row=>[buildManagerEvalAssignmentKey(row.itemcode_normalized),row]));
    state.itemcodeDefaultOwners = state.defaultOwnersByCode;
    state.defaultOwnersCheckedAt = Date.now();
    clearWarehouseAssignedItemCaches();
    publishBloomscapesOwnerIndex(state,owners);
    state.bloomscapesOwners.receipt = {owners,revision,permission:getPassiveNativeReadPermissionVersion()};
    if (activeReqTab === 'suspend-tag' && isViewVisible('request')) scheduleRequestRender(0,44,true);
}

/** @param {string} farm @param {string} revision @returns {object|undefined} */
function reusableBloomscapesOwnerReceipt(farm,revision) {
    const saved = getManagerAssignedColumnState().bloomscapesOwners;
    const receipt = saved?.receipt;
    if (saved?.farm===farm && saved.owner===getSupabaseReadIdentityScope() && receipt?.revision===revision
        && receipt.permission===getPassiveNativeReadPermissionVersion()) return receipt.owners;
}

function deriveBloomscapesFarmAssignedRows(inventory,index,defaults) {
    return inventory.map((row,position)=>{
        const ledger = defaults.get(buildManagerEvalAssignmentKey(row.itemcode || row.ITEMCODE));
        const assignedto = resolveIndexedBloomscapesOwner(row,index);
        const scope = getBloomscapesIndexedOwnerOverride(row,index);
        return normalizeWarehouseAssignedItemRow({
            ...row,master_unique_id:row.unique_id || row.UNIQUE_ID,assignedto,
            default_assignedto:ledger?.assignedto ?? '',default_revision:ledger?.revision ?? 0,
            zone_override_active:!!scope,assignment_reason:scope ? (row.assignment_reason || 'zone_zoe') : assignedto ? 'itemcode_default' : 'unassigned'
        },position);
    }).filter(Boolean);
}

async function prepareBloomscapesSupportRows(rows,kind,resolveMaster,assertCurrent,checkpoint,rawProjection) {
    const prepared = [], yieldIfNeeded = createMasterPreparationYieldController(assertCurrent);
    const table=kind==='soc' ? 'ph_soc_master' : 'ph_reserves';
    for (let offset=0;offset<rows.length;offset+=128) {
        assertCurrent();
        const batch = formatFetchedRows(rows.slice(offset,offset+128),table,offset);
        if (rawProjection) rawProjection.push(...batch);
        const next = kind==='soc' ? hydrateDockSourceRows(cloneDockSourceRows(batch),resolveMaster)
            : batch.map((row,index)=>hydrateReserveInventoryRow(row,offset+index,resolveMaster));
        prepared.push(...next);
        const pause = yieldIfNeeded(batch.length);
        if (pause) {
            await pause;
            if (checkpoint) await checkpoint();
        }
    }
    return prepared;
}

function publishEarlyBloomscapesInventory(raw,prepared) {
    if (raw.farm!==getBloomscapesFarm()) return false;
    const context = getProductionLiveSyncContext();
    return applyColdOperationalDisplay('master',{payload:prepared.payload,
        fieldCoverage:'full',rowCompleteness:'complete',rowCount:raw.inventory.length},context,true);
}


/** @param {string} farm Scoped farm. @param {object[]} rows First inventory page.
 * @param {Function} assertCurrent Farm flight fence. @returns {Promise<void>} Preview publication.
 */
async function previewFarmDrivePage(farm,rows,assertCurrent) {
    if (farm!==getBloomscapesFarm() || getCurrentVisibleViewId()!=='drive' || getDatasetRenderRowCount('master')) return;
    const current = getProductionLiveSyncContext();
    const prepared = await prepareBloomscapesFarmMaster({farm,inventory:rows},assertCurrent);
    assertCurrent();
    publishDriveFirstPage({rowCount:prepared.rowCount,fieldCoverage:'full',payload:prepared.payload},current);
}

/** @param {boolean} display Whether Drive is entering now. @returns {void} Initiates or joins the first farm page. */
function warmColdDriveFirstPage(display = true) {
    if (getDatasetRenderRowCount('master') || !nativeAuthSessionActive || !canAccessView('drive')
        || !document.documentElement.hasAttribute('data-agmetric-shadow')) return;
    const farm = getBloomscapesFarm();
    if (farm !== '10-PH' || !bloomscapesFarmState.confirmed) return;
    const cache = getBloomscapesFarmCache();
    const entry = cache.masters.get(farm) || {};
    const owner = JSON.stringify([getSupabaseReadIdentityScope(),getPassiveNativeReadPermissionVersion()]);
    if (entry.viewport?.owner !== owner) {
        const viewport = {owner,prepared:prepareCachedDriveFirstPage(farm,cache.owner)};
        entry.viewport = viewport;
        cache.masters.set(farm,entry);
        void viewport.prepared.catch(error=>handleDriveFirstPageFailure(cache,farm,viewport,error));
    }
    const viewport = entry.viewport;
    if (!display || viewport.rendering) return;
    viewport.rendering = true;
    void viewport.prepared.then(({prepared,assertCurrent})=>{
        assertCurrent();
        return publishDriveFirstPage({...prepared,fieldCoverage:'full'},getProductionLiveSyncContext());
    }).catch(error=>handleDriveFirstPageFailure(cache,farm,viewport,error))
        .finally(()=>{viewport.rendering = false;});
}

function handleDriveFirstPageFailure(cache,farm,viewport,error) {
    const entry = cache.masters.get(farm);
    if (entry?.viewport !== viewport) return;
    delete entry.viewport;
    if (error?.name !== 'AbortError' && error?.code !== 'DATASET_READ_SCOPE_CHANGED') {
        reportHandledRuntimeIssue('drive-first-page',error.message);
    }
}

async function prepareCachedDriveFirstPage(farm,owner) {
    const {rows,assertCurrent} = await readCachedDriveFirstPage(farm,owner);
    const prepared = await prepareBloomscapesFarmMaster({farm,inventory:rows},assertCurrent);
    return {prepared,assertCurrent};
}

async function readCachedDriveFirstPage(farm,owner) {
    const current = captureBloomscapesFarmPageOwner(farm);
    const saved = await readBloomscapesIndexedDriveViewport(farm,owner);
    const assertCurrent = () => { if (!current()) throw staleSupabaseReadScopeError(); };
    assertCurrent();
    return saved ? {rows:saved.inventory,assertCurrent} : readColdDriveFirstPage(farm);
}

function readColdDriveFirstPage(farm) {
    const permission = getPassiveNativeReadPermissionVersion();
    return runDedupeSupabaseRead('cold-drive-first:'+JSON.stringify([farm,permission]),async ({signal}) => {
        const current = captureBloomscapesFarmPageOwner(farm,signal);
        const assertCurrent = () => { if (!current()) throw staleSupabaseReadScopeError(); };
        const [,table,column,order] = getErpFarmReadContracts(farm)[0];
        const query = erpFarmReadQuery(table,column,order,farm,0,OPERATIONAL_FIRST_PAGE_SIZE);
        const page = await readFarmSnapshotPage(table,query,false,farm,signal);
        assertCurrent();
        return {rows:page?.rows || [],assertCurrent};
    },{retainOnGenerationChange:true,maxAttempts:1});
}

/** @param {object} value Prepared first Drive page. @param {object} context Verified visible scope. @returns {boolean} Whether it rendered. */
function publishDriveFirstPage(value, context) {
    const view = getCurrentVisibleViewId();
    if (context.view!=='drive' || view!=='drive' || !context.visible || !context.authenticated || context.accessDenied
        || context.readIdentity !== getSupabaseReadIdentityScope() || hasProductionLiveSyncDraft()
        || !value.rowCount || getDatasetRenderRowCount('master') > 0) return false;
    const state = getDatasetState('master');
    if (state.fullLoaded) return false;
    Object.assign(state, {initialLoaded:true, firstPagePreviewLoaded:true, rowCompleteness:'partial',
        fieldCoverage:value.fieldCoverage});
    processAndLoadData({...value.payload, _verifiedLiveSync:true, _fromCache:true});
    invalidateResolvedViewStateCaches();
    scheduleProductionLiveSyncRender(true, {cachedPreview:true});
    return true;
}
