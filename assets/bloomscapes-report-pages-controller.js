function indexManagerEvalReport2Membership(api,assignmentModel) {
    const rowKeyByRow = new Map();
    assignmentModel.rows.forEach((row, sourceIndex) => {
        if (row && typeof row === 'object') {
            try {
                Object.defineProperty(row, '__evalReport2SourceIndex', { value: sourceIndex, enumerable: false, configurable: false });
            } catch {
                row.__evalReport2SourceIndex = sourceIndex;
            }
        }
        const itemCode = getManagerEvalReport2ItemCode(row);
        if (itemCode) {
            if (!managerEvalReport2Cache.rowsByItemCode.has(itemCode)) managerEvalReport2Cache.rowsByItemCode.set(itemCode, []);
            managerEvalReport2Cache.rowsByItemCode.get(itemCode).push(row);
        }
        const rowKey = getManagerEvalReport2RowKey(row, sourceIndex);
        rowKeyByRow.set(row, rowKey);
        managerEvalReport2Cache.rowByKey.set(rowKey, row);
    });
    managerEvalReport2Cache.reportMembershipByKey = new Map();
    api.REPORT_IDS.forEach((reportId) => {
        const reportRows = Array.isArray(managerEvalReport2Cache.reports[reportId]) ? managerEvalReport2Cache.reports[reportId] : [];
        reportRows.forEach((row, reportIndex) => {
            const key = rowKeyByRow.get(row) || getManagerEvalReport2RowKey(row, reportIndex);
            if (!managerEvalReport2Cache.reportMembershipByKey.has(key)) managerEvalReport2Cache.reportMembershipByKey.set(key, new Set());
            managerEvalReport2Cache.reportMembershipByKey.get(key).add(reportId);
        });
    });
}

/** @param {string} key Current inventory and settings revision. @returns {Promise<object|null>} Shared index refresh. */
function scheduleManagerEvalReport2Index(key) {
    const state = managerEvalReport2LoadState;
    const owner = getSupabaseReadIdentityScope();
    const generation = managerModuleReadGeneration;
    if (state.promise && state.owner === owner && state.indexKey === key && state.generation === generation) return state.promise;
    const current = () => state.promise === promise && owner === getSupabaseReadIdentityScope()
        && generation === managerModuleReadGeneration && canViewManagerEvalReports2();
    const promise = buildManagerEvalReport2IndexAsync().then(index => {
        if (!current() || key !== getManagerEvalReport2CacheKeyValue()) return null;
        return index;
    }).catch(() => {
        if (!current() || key !== getManagerEvalReport2CacheKeyValue()) return null;
        state.error = 'The latest report could not be prepared. Refresh to retry.';
        reportSemanticHealthEvent('eval_report_2_load_failed','eval_reports_2','EVAL_REPORT_2_LOAD_FAILED',{});
        return managerEvalReport2Cache;
    }).finally(() => {
        if (state.promise !== promise) return;
        const render = current();
        state.promise = null;
        state.loading = false;
        if (render) scheduleManagersRender(true);
    });
    Object.assign(state,{owner,indexKey:key,generation,loading:true,error:'',promise});
    return promise;
}

/** @param {object} api Classifier. @param {string} cacheKey Revision. @param {object} season Report periods. @returns {object} Index for small snapshots. */
function classifyManagerEvalReport2Snapshot(api,cacheKey,season) {
    const startedAt = performance.now();
    const assignmentModel = api.buildAuthoritativeAssignmentModel(fullInventory, warehouseAssignedItemsInventory, { assignmentContract: 'inventory-row-assignments-v1' });
    managerEvalReport2Cache = api.classifyScriptCompatibleRows(assignmentModel.rows, {
        currentSeason:season.currentSeason,
        currentSalesYear:season.currentSalesYear,
        nextSeason:season.nextTarget.season,
        nextSalesYear:season.nextTarget.salesYear,
        settings: managerEvalReportSettings,
        now: new Date()
    });
    managerEvalReport2Cache.assignedToOptions = assignmentModel.assignedToOptions;
    managerEvalReport2Cache.assignmentStats = {
        assignmentCount: assignmentModel.assignmentCount,
        matchedCount: assignmentModel.matchedCount,
        unassignedCount: assignmentModel.unassignedCount
    };
    managerEvalReport2Cache.allRows = assignmentModel.rows;
    managerEvalReport2Cache.rowsByItemCode = new Map();
    managerEvalReport2Cache.rowByKey = new Map();
    indexManagerEvalReport2Membership(api,assignmentModel);
    managerEvalReport2CacheKey = cacheKey;
    prepareManagerEvalReport2GroupLookups(managerEvalReport2Cache);
    reconcileManagerEvalReport2Navigation();
    const elapsed = performance.now() - startedAt;
    if (elapsed > 500) {
        reportSemanticHealthEvent('eval_report_2_classification_slow', 'eval_reports_2', 'EVAL_REPORT_2_CLASSIFICATION_SLOW', {
            affected_count: fullInventory.length,
            duration_bucket: Math.ceil(elapsed / 250) * 250
        });
    }
    return managerEvalReport2Cache;
}

let reportPagesModulePromise = null;

/** @returns {Promise<object>} Versioned report module with one recoverable import retry. */
function loadReportPagesModule() {
    if (!reportPagesModulePromise) {
        const moduleUrl = new URL('./assets/report-pages.js?v=' + encodeURIComponent(APP_VERSION), document.baseURI);
        const load = href => import(href);
        const recovery = globalThis.GncAutonomousRecovery;
        const pending = recovery ? recovery.module(moduleUrl.href,load) : load(moduleUrl.href);
        reportPagesModulePromise = pending.catch(error => {
            reportPagesModulePromise = null;
            throw error;
        });
    }
    return reportPagesModulePromise;
}

function isManagerReportSurfaceAllowed(surface) {
    if (surface === 'eval1') return canViewManagerEvalReports();
    if (surface === 'eval2') return canViewManagerEvalReports2();
    if (surface === 'assigned-items') return canViewAssignedItemsExport();
    if (surface === 'season-priority') return canViewManagerSeasonPriority();
    if (surface === 'approval') return isManagerApprovalTab(activeHomeTab);
    return canAccessView('low-stock');
}

function stampManagerReportLocationReceipts(values, scope, permission, revision) {
    if (!Array.isArray(values)) return;
    for (const value of values) {
        if (!value || typeof value !== 'object') continue;
        if (Object.prototype.hasOwnProperty.call(value, 'loc_on_hand') || Object.prototype.hasOwnProperty.call(value, 'LOC_ON_HAND')) {
            stampCardLocationOnHandReceipt(value, scope, permission, revision);
        }
        stampManagerReportLocationReceipts(value.rows, scope, permission, revision);
        stampManagerReportLocationReceipts(value.reportRows, scope, permission, revision);
        if (value.representativeRow) stampManagerReportLocationReceipts([value.representativeRow], scope, permission, revision);
    }
}

function prepareManagerReportPageResponse(data, scope, permission) {
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const revisionRow = rows.find(row => row?.loc_on_hand_revision || row?.LOC_ON_HAND_REVISION);
    const inventoryRevision = String(data.inventoryRevision || revisionRow?.loc_on_hand_revision
        || rows.find(row => row?.LOC_ON_HAND_REVISION)?.LOC_ON_HAND_REVISION || '');
    if (inventoryRevision && acceptCardLocationOnHandSourceReceipt(scope, permission, inventoryRevision)) {
        stampManagerReportLocationReceipts(rows, scope, permission, inventoryRevision);
    }
    return data.inventoryRevision
        ? { ...data, metadata: { ...(data.metadata || {}), inventoryRevision: String(data.inventoryRevision) } }
        : data;
}

async function readManagerReportPage(query, signal) {
    const local = typeof getManagerEvalReport1ExcelPage === 'function' ? getManagerEvalReport1ExcelPage(query) : null;
    if (local) return local;
    const scope = getSupabaseReadIdentityScope();
    const permission = String(appAccessSnapshotState.snapshot?.dataPermissionVersion || '');
    const response = await postAppFunctionJson(APP_API_FUNCTION_URL,
        query ? { action: 'report_read_v2', query } : { action: 'report_read_v2', operation: 'capabilities' },
        { signal, label: 'Report data', timeoutMs: SUPABASE_READ_TIMEOUT_MS });
    if (scope !== getSupabaseReadIdentityScope()) throw staleSupabaseReadScopeError();
    if (window.GncUserAccessControl?.getSelfState?.().denied === true || nativeAuthProfile?.active === false
        || nativeAuthProfile?.disabled_at != null) {
        throw Object.assign(new Error('Access to this report has been revoked.'), { status: 403, code: 'FORBIDDEN' });
    }
    if (!response?.ok || !response.data) {
        throw Object.assign(new Error(response?.error || 'Report data is unavailable.'), {
            status: Number(response?.status || 503), code: String(response?.code || '')
        });
    }
    return prepareManagerReportPageResponse(response.data, scope, permission);
}

function clearManagerReportPageState() {
    managerReportScopedRows.clear();
    managerReportVisibleRows.clear();
    managerEvalReport2Cache = null;
    managerEvalReport2CacheKey = '';
    managerPagedLocationBase = '';
    managerPagedLocationScroll.clear();
    managerReportGridFilters.clear();
    managerEvalReport2SelectedItemsByKey.clear();
    managerEvalReport2EditsByRowKey.clear();
    managerEvalReport2DetailItemKey = '';
    managerEvalAssignmentSelection.clear();
    resetManagerEvalReport2ProgressiveRowsState();
}

function onManagerReportPageReady() {
    signalProductionLiveSync('report-capabilities', 0);
    if (getCurrentVisibleViewId() === 'managers') scheduleManagersRender(true);
    else if (isViewVisible('low-stock')) scheduleLowStockRender();
}

function applyManagerEvalReportPageMetadata(state) {
    if (state.revision) {
        getManagerEvalReports2Api()?.browseSeedRows(state.metadata);
        managerEvalReport2Cache = createPagedManagerEvalIndex(state);
        managerEvalReport2CacheKey = state.revision;
    }
    managerEvalReport2LoadState.lastSourceUpdatedAt = state.metadata.latestSourceUpdatedAt || '';
    const progressive = managerEvalReport2ProgressiveRowsState;
    const incomingRevision = String(state.expectedRevision || state.revision || '');
    if (progressive && progressive.owner === getSupabaseReadIdentityScope() && progressive.revision
        && incomingRevision && incomingRevision !== progressive.revision && !progressive.refreshing) {
        void refreshManagerEvalReport2ProgressiveRows(progressive);
    }
}

function onManagerReportPageMetadata(surface, state) {
    if (state.metadata.settings) managerEvalReportSettings = { ...managerEvalReportSettings, ...state.metadata.settings };
    if (surface === 'eval2') applyManagerEvalReportPageMetadata(state);
    if (surface.startsWith('eval') && isViewVisible('managers')) scheduleManagersRender(true);
}

function onManagerReportPageState(surface, state) {
    if (surface !== 'eval2') return;
    managerEvalReport2LoadState.loading = state.loading && !state.page;
    managerEvalReport2LoadState.error = state.error;
    if (state.page) managerEvalReport2LoadState.lastLoadedAt = new Date().toISOString();
    syncManagerEvalReport2SelectionUi();
    const progressive = managerEvalReport2ProgressiveRowsState;
    if (progressive && progressive.owner === getSupabaseReadIdentityScope() && progressive.rows.length
        && !state.page && !state.loading && !state.error && !progressive.refreshing) {
        void refreshManagerEvalReport2ProgressiveRows(progressive);
    }
    if (!state.revision && isViewVisible('managers')) scheduleManagersRender(true);
}

/** @returns {object} Scope-bound controller for authorized manager report pages. */
function createManagerReportPageController() {
    return GncReportPagesLive.createController({
        scope: getSupabaseReadIdentityScope,
        // Read-only page sessions survive permission refresh; mutation and freshness receipts keep their permission hashes.
        permission: getSupabaseReadIdentityScope,
        variant: surface => surface === 'approval' ? activeHomeTab : '',
        allowed: isManagerReportSurfaceAllowed,
        serverAuthorizedSurfaces: nativeAuthSessionActive?[]:['eval2'],
        loadModule: loadReportPagesModule,
        onSuspend: () => managerReportVisibleRows.clear(),
        onClear: clearManagerReportPageState,
        transport: readManagerReportPage,
        onReady: onManagerReportPageReady,
        onMetadata: onManagerReportPageMetadata,
        onState: onManagerReportPageState
    });
}

/** @param {string} surface Report key. @returns {boolean} Whether the page controller owns this view. */
function useManagerReportPages(surface) {
    if (nativeAuthSessionActive) return false;
    if (!window.GncReportPagesLive || !currentUser) return false;
    if (surface === 'eval2') return canViewManagerEvalReports2();
    return getManagerReportPageController().enabled(surface);
}

async function loadNativeManagerEvalReport2(state,force) {
    const owner = getSupabaseReadIdentityScope();
    const generation = managerModuleReadGeneration;
    if (force || !isDatasetLoaded('master','full')) await ensureDatasetLoaded('master','full');
    if (owner !== getSupabaseReadIdentityScope() || generation !== managerModuleReadGeneration || !canViewManagerEvalReports2()) return null;
    if (state.error && state.indexKey && state.owner === owner && !force
        && state.indexKey === getManagerEvalReport2CacheKeyValue()) return managerEvalReport2Cache;
    state.error = '';
    if (!state.promise) state.loading = false;
    const index = getManagerEvalReport2Index();
    if (state.promise) return state.promise;
    scheduleManagersRender(true);
    return index;
}

/** @param {boolean} [force] Refresh the evaluation report. @returns {Promise<object|null>} Authorized report or last snapshot. */
async function loadManagerEvalReports2(force = false) {
    if (!canViewManagerEvalReports2()) return null;
    const state = managerEvalReport2LoadState;
    if (nativeAuthSessionActive) return loadNativeManagerEvalReport2(state,force);
    if (typeof window === 'undefined' || !window.GncReportPagesLive) {
        state.error = 'Reports report data is not available right now.';
        state.loading = false;
        scheduleManagersRender(true);
        return managerEvalReport2Cache;
    }
    const controller = getManagerReportPageController();
    const pageState = controller.state('eval2');
    const query = buildManagerReportPageQuery('eval2');
    if (pageState.pendingKey === JSON.stringify(query) && pageState.promise) {
        await pageState.promise;
        return getManagerEvalReport2Index();
    }
    if (!force && pageState.error) return getManagerEvalReport2Index();
    const progressive = managerEvalReport2ProgressiveRowsState;
    if (force && progressive && progressive.owner === getSupabaseReadIdentityScope()
        && JSON.stringify(progressive.query) === JSON.stringify(query)) {
        void refreshManagerEvalReport2ProgressiveRows(progressive);
        scheduleManagersRender(true);
        return getManagerEvalReport2Index();
    }
    if (force && pageState.page) {
        void controller.initialize('eval2', true);
        controller.refresh('eval2');
        scheduleManagersRender(true);
        return getManagerEvalReport2Index();
    }
    state.loading = !getManagerEvalReport2BrowsePage(query);
    state.error = '';
    const page = await controller.load(query, force);
    if (!page) state.error = pageState.error || 'Reports report data is not available right now.';
    state.loading = false;
    scheduleManagersRender(true);
    return getManagerEvalReport2Index();
}
