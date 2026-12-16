const loadedInventoryDatasetKeys = Object.freeze({
    "data": "master",
    "avOpenData": "avOpen",
    "requestsData": "requests",
    "requestHistoryData": "requestHistory",
    "salesCreditsData": "salesCredits",
    "inventoryEditRequestsData": "inventoryEditRequests",
    "reservesData": "reserves",
    "customerRepMapData": "customerRepMap",
    "socData": "soc",
    "suspendTagData": "suspendTag",
    "salesOfficeData": "salesOffice",
    "flyerFolderRowsData": "flyerRows",
    "flyerFolderHistoryData": "flyerHistory",
    "growerScoutReportsData": "growerScoutReports",
    "growerScoutAssetsData": "growerScoutAssets",
    "warehouseAssignedItemsData": "warehouseAssignedItems",
    "cavData": "cav",
    "cavAvBlankKeysData": "cavAvBlankKeys",
    "avHotPriceKeysData": "avHotPriceKeys",
    "avNotesData": "avNotes"
});

function prepareLoadedInventoryPublication(res) {
    const preparedMasterAtEntry = Array.isArray(res.data) ? getCurrentPreparedMasterRows(res.data) : null;
    const preparedDataAtEntry = preparedMasterAtEntry ? res.data : null;
    if (preparedDataAtEntry) {
        const payloadWithoutPreparedData = { ...res };
        delete payloadWithoutPreparedData.data;
        res = { ...redactEvalSensitiveData(payloadWithoutPreparedData), data: preparedDataAtEntry };
    } else res = redactEvalSensitiveData(res);
    if (res._fromCache === true) [res.data, res.requestsData, preparedMasterAtEntry?.avOpenRows]
        .forEach(rows => (Array.isArray(rows) ? rows : []).forEach(clearCardLocationOnHandReceipt));
    const hasKey = (key) => Object.prototype.hasOwnProperty.call(res, key);
    const hasMaster = hasKey('data');
    // Master publication stamps after invalidating the preceding snapshot.
    if (res._verifiedLiveSync === true && !hasMaster) {
        const receiptScope = String(res._locOnHandReceiptScope || '');
        const receiptPermission = String(res._locOnHandReceiptPermission || '');
        const receiptRevision = String(res._locOnHandReceiptRevision || '');
        acceptCardLocationOnHandSourceReceipt(receiptScope, receiptPermission, receiptRevision);
        [res.data, res.requestsData, preparedMasterAtEntry?.avOpenRows]
            .forEach(rows => (Array.isArray(rows) ? rows : []).forEach(row => stampCardLocationOnHandReceipt(row, receiptScope, receiptPermission, receiptRevision)));
    }
    const changedDatasetKeys = Object.entries(loadedInventoryDatasetKeys).filter(([key]) => hasKey(key)).map(([, key]) => key);
    return {res, hasMaster, preparedMasterAtEntry, changedDatasetKeys};
}

function hydrateLoadedRequestEvalMeta(item) {
    if (!hasEvalTaskRequestMeta(item)) return;
    hydrateEvalTaskRequestRowFromMeta(item);
    normalizeRowPhotoFields(item);
    buildSearchIndex(item);
}

function hydrateLoadedRequestRow(item) {
    hydrateBloomscapesMissingRequestStock(item);
    if (!item.DOM_ID) item.DOM_ID = 'req_' + item.UNIQUE_ID;
    item.REQ_STATUS = normalizeRequestStatus(firstNonEmptyValue(item.REQ_STATUS, item.req_status, item.STATUS, 'Pending')) || 'Pending';
    item.REQ_ARCHIVED = item.REQUEST_HISTORY ? false : (item.REQ_ARCHIVED === true || item.REQ_ARCHIVED === 1
        || item.REQ_ARCHIVED === '1' || String(item.REQ_ARCHIVED || '').trim().toLowerCase() === 'true');
    hydrateLoadedRequestEvalMeta(item);
    const masterItem = item.REQUEST_HISTORY ? null : findLinkedMasterRow(item);
    if (!masterItem) {
        normalizeRowPhotoFields(item);
        buildSearchIndex(item);
        return mergeRequestLiveCanonicalEvidence(item);
    }
    syncMasterFieldsToRequestRow(masterItem, item);
    item.APP_TAB_ASSIGNMENT = firstNonEmptyValue(item.APP_TAB_ASSIGNMENT, masterItem.APP_TAB_ASSIGNMENT);
    hydrateLoadedRequestEvalMeta(item);
    return mergeRequestLiveCanonicalEvidence(item);
}

function publishLoadedRequestInventory(res, hasMaster) {
    const hasRequests = Object.hasOwn(res, 'requestsData');
    if (!hasRequests && !Object.hasOwn(res, 'requestHistoryData') && !(hasMaster && requestsInventory.length)) return;
    const activeSource = hasRequests ? reconcileIncomingRequestRows(res.requestsData || [])
        : (requestsInventory || []).filter(item => item && !item.REQUEST_HISTORY);
    const rows = mergeRequestRowsWithHistory(activeSource, requestHistoryInventory);
    requestsInventory = rows.map(hydrateLoadedRequestRow).filter(item => isEvalScopedDataRowVisibleToCurrentUser(item));
    applyPendingRequestArchives();
    invalidateRequestViewResolvedCaches();
    updateFooterRequestBadge();
    requestViewLiveSyncSignature = buildRequestLiveSyncSignature(requestsInventory);
    if (!res._verifiedLiveSync && currentUser && canAccessView('request') && navigator.onLine !== false && !document.hidden) {
        syncAlwaysOnRequestData(getRequestViewLiveSyncInterval({ alwaysOn: true, allowHealthyRealtime: true }));
    }
    if (hasRequests && !res._verifiedLiveSync) triggerRequestRealtimeUiRefresh(0);
}

function finishLoadedInventoryPublication(res, hasMaster, changedDatasetKeys, clearOps) {
    if (clearOps.length) persistMasterAvRuleClearOps(clearOps);
    if (changedDatasetKeys.length) {
        rebuildDetailLookupIndexes();
        invalidateResolvedViewStateCaches({ preserveAvPreparation: res._verifiedLiveSync === true
            && !Object.keys(getPendingEditsCache()).length && !clearOps.length });
        applyLocalEdits();
        applyPendingRequestArchives();
        if (!res._verifiedLiveSync) refreshAffectedViews(changedDatasetKeys);
        scheduleTaskHotCacheWarmup('dataset-change', hasMaster ? 90 : 160);
        if (!res._verifiedLiveSync && changedDatasetKeys.includes('requests')) flushPendingRequestArchives().catch(() => {});
    }
    updateDashboardSyncSummary();
}

/** Publish the canonical loaded dataset projection. @param {object} payload @returns {void} */
function processAndLoadData(payload) {
    if (!payload) return;
    const {res, hasMaster, preparedMasterAtEntry, changedDatasetKeys} = prepareLoadedInventoryPublication(payload);
    if (Object.hasOwn(res, 'avNotesData')) {
        avNotesDb = res.avNotesData || [];
        invalidateAvNotesCommonNameIndex();
    }
    const clearOps = hasMaster ? publishLoadedMasterInventory(res, preparedMasterAtEntry) : [];
    publishLoadedAvInventory(res, hasMaster, changedDatasetKeys);
    publishLoadedInventoryLookups(res);
    publishLoadedRequestInventory(res, hasMaster);
    publishLoadedOfficeInventory(res, hasMaster);
    publishLoadedDockInventory(res, hasMaster);
    publishLoadedReserveInventory(res, hasMaster);
    publishLoadedCustomerInventory(res);
    finishLoadedInventoryPublication(res, hasMaster, changedDatasetKeys, clearOps);
    if (hasMaster || changedDatasetKeys.includes('avOpen')) restoreBloomCartSelection();
    if (hasMaster || changedDatasetKeys.includes('warehouseAssignedItems')) refreshVisibleEvalOverview();
    rememberBloomscapesFarmPublication(true);
    if (hasMaster && globalThis.GncCustomDriveReports && canAccessView('drive')) {
        void globalThis.GncCustomDriveReports.get().thresholds()?.load();
    }
}

let publishedFarmSocScope = '';

function publishPreparedFarmSoc(snapshot) {
    const scope = getSupabaseReadIdentityScope();
    if (Array.isArray(snapshot.soc)) {
        socInventory = snapshot.soc;
        socRawSourceRows = snapshot.socRaw;
        socRawSourceRowsReady = true;
    } else if (publishedFarmSocScope && publishedFarmSocScope !== scope) {
        socInventory = [];
        socRawSourceRows = [];
        socRawSourceRowsReady = false;
        Object.assign(getDatasetState('soc'),{initialLoaded:false,fullLoaded:false,rowCompleteness:'none',expectedRowCount:null});
    }
    publishedFarmSocScope = scope;
}

let publishedFarmReserveScope = '';

function publishPreparedFarmReserves(snapshot) {
    const scope = getSupabaseReadIdentityScope();
    const state = getDatasetState('reserves');
    if (Array.isArray(snapshot.reserves)) {
        reservesInventory = snapshot.reserves;
    } else if (publishedFarmReserveScope !== scope) {
        reservesInventory = [];
        Object.assign(state,{initialLoaded:false,fullLoaded:false,rowCompleteness:'none',expectedRowCount:null});
    }
    publishedFarmReserveScope = scope;
}

/** Publish a verified farm snapshot. @param {object} snapshot @returns {void} */
function publishPreparedBloomscapesFarm(snapshot) {
    const state = getManagerAssignedColumnState();
    fullInventory = snapshot.inventory;
    publishPreparedFarmSoc(snapshot);
    publishPreparedFarmReserves(snapshot);
    if (Array.isArray(snapshot.cav)) {
        const rows = formatFetchedRows(snapshot.cav,'ph_cav_import');
        publishLoadedCustomerInventory({cavData:rows,cavAvBlankKeysData:rows});
    }
    warehouseAssignedItemsInventory = snapshot.assigned;
    avOpenInventory = snapshot.av;
    suspendSocDisplayIdentity = getSuspendSocDisplayIdentity();
    state.fullInventory = fullInventory;
    state.defaultOwnersByCode = snapshot.defaultOwnersByCode;
    state.itemcodeDefaultOwners = state.defaultOwnersByCode;
    state.defaultOwnersCheckedAt = Date.now();
    managerEvalAssignmentSelection.clear();
    clearWarehouseAssignedItemCaches();
    installMasterInventoryIndexMaps(snapshot.indexes);
    // Each row receipt is checked against this gate, its exact farm scope and live revision.
    acceptedLocOnHandAggregateReceipt.valid = false;
    invalidateMasterDerivedInventories();
    invalidateResolvedViewStateCaches();
    if (snapshot.owners) publishBloomscapesOwnerIndex(state,snapshot.owners,snapshot.assignedMap);
    else state.bloomscapesOwners = {farm:snapshot.farm,epoch:state.dataEpoch,owner:getSupabaseReadIdentityScope(),index:snapshot.assignedMap};
    const datasets = [['master',fullInventory],['warehouseAssignedItems',warehouseAssignedItemsInventory]];
    if (Array.isArray(snapshot.reserves)) datasets.push(['reserves',reservesInventory]);
    if (Array.isArray(snapshot.soc)) datasets.push(['soc',socInventory]);
    for (const [key,rows] of datasets) {
        Object.assign(getDatasetState(key),{initialLoaded:true,fullLoaded:true,rowCompleteness:'complete',fieldCoverage:'full',
            expectedRowCount:rows.length,lastLoadedAt:new Date(snapshot.loadedAt).toISOString()});
    }
    productionDisplayMasterReceipt = {rows:fullInventory,readScope:getSupabaseReadIdentityScope(),
        permission:String(appAccessSnapshotState.snapshot?.dataPermissionVersion || '')};
    snapshot.reportEpoch = resolvedViewStateEpoch;
    pruneBloomscapesFarmInventoryCaches();
    scheduleCanonicalInventoryPrewarm();
}

/** Retain the current scoped projection. @param {object} snapshot @param {boolean} [invalidateDrive] @returns {void} */
function captureBloomscapesFarmPublication(snapshot,invalidateDrive=false) {
    const state = getManagerAssignedColumnState();
    const cached = state.bloomscapesOwners;
    if (invalidateDrive || snapshot.inventory!==fullInventory || snapshot.reportEpoch!==resolvedViewStateEpoch) snapshot.reportTabs=null;
    if (invalidateDrive || snapshot.inventory!==fullInventory) snapshot.driveProjection = null;
    const completeSoc = getDatasetState('soc').fullLoaded && socRawSourceRowsReady;
    Object.assign(snapshot,{inventory:fullInventory,soc:completeSoc ? socInventory : null,
        reserves:getDatasetState('reserves').fullLoaded ? reservesInventory : null,
        assigned:warehouseAssignedItemsInventory,av:avOpenInventory,socRaw:completeSoc ? socRawSourceRows : null,
        defaultOwnersByCode:state.defaultOwnersByCode,
        assignedMap:cached?.farm===snapshot.farm && cached.epoch===state.dataEpoch ? cached.index : null});
    snapshot.indexes = {byId:masterInventoryById,lookup:masterInventoryLookup,byItemCode:masterInventoryByItemCode,
        byLocation:state.inventoryByLocationMap,byExactKey:state.inventoryByExactKeyMap || new Map(),
        byItemLoc:masterInventoryByNormalizedItemLocation,byItemLocationOnHand:masterInventoryByItemLocationOnHand,
        byNormalizedItemLocation:masterInventoryByNormalizedItemLocation,byItemPrefix:state.inventoryByItemPrefixMap};
    scheduleBloomscapesWarmAssignments(snapshot);
}
