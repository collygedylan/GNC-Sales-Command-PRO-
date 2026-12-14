function refreshOptionalRequestQueueData(reason, options) {
    void refreshActiveRequestQueueSideData(reason || 'request-force-refresh', {
        force: options.force === true,
        allowWhileInteractive: true,
        minIntervalMs: REQUEST_QUEUE_SIDE_REFRESH_MIN_INTERVAL_MS
    }).catch(error => window.GncRuntimeWatchdog?.capture?.(error, 'requestQueueSideData'));
}

let pendingRequestDeliveryRead = null;

/** @param {object[]} pendingRows Rows currently rendered in Que. @returns {void} Refreshes exact visible delivery status. */
function refreshVisiblePendingRequestDelivery(pendingRows) {
    if (typeof isBloomscapesDriveTour === 'function' && isBloomscapesDriveTour()) return;
    if (activeReqTab !== 'pending' || !isViewVisible('request') || navigator.onLine === false) return;
    const owner = getSupabaseReadIdentityScope();
    if (pendingRequestDeliveryRead?.owner === owner && (pendingRequestDeliveryRead.inFlight
        || Date.now() - pendingRequestDeliveryRead.startedAt < REQUEST_QUEUE_SIDE_REFRESH_MIN_INTERVAL_MS)) return;
    const ids = pendingRows.slice(0, 40).map(getItemUniqueId).filter(Boolean);
    if (!ids.length) return;
    const read = { owner, startedAt: Date.now(), inFlight: true, navigationSeq: navTransitionSeq,
        signal: productionLiveSyncNavigation.signal, ids: new Set(ids) };
    pendingRequestDeliveryRead = read;
    void readPendingRequestDelivery(read).finally(() => { read.inFlight = false; });
}

async function readPendingRequestDelivery(read) {
    try {
        const result = await postAppFunctionJson(APP_API_FUNCTION_URL, {
            action: 'dataset_read', dataset: 'request_queue', requestDeliveryStatus: true,
            params: { limit: read.ids.size, filters: [{ field: 'unique_id', op: 'in', value: [...read.ids] }] }
        }, { timeoutMs: 1800, signal: read.signal, label: 'Request delivery status' });
        if (!result?.ok || !Array.isArray(result.data?.rows) || read.signal.aborted
            || read.owner !== getSupabaseReadIdentityScope() || !isCurrentNavigationTransition(read.navigationSeq, 'request')) return;
        applyPendingRequestDeliveryRows(read.ids, result.data.rows);
    } catch {
        // Delivery reads are optional. The authorized pending snapshot owns membership.
    }
}

function applyPendingRequestDeliveryRows(ids, statuses) {
    const byId = new Map(statuses.filter(status => ids.has(status.request_id)).map(status => [status.request_id, status]));
    for (const row of requestsInventory) {
        const status = byId.get(getItemUniqueId(row));
        if (!status || !isRequestPendingVisible(row)) continue;
        row.DELIVERY_STATUS = row.delivery_status = status.delivery_status;
        row.DELIVERY_ATTEMPT_COUNT = row.delivery_attempt_count = status.delivery_attempt_count;
        row.DELIVERY_DISPLAY_STATE = row.delivery_display_state = status.delivery_display_state;
    }
}

/** @param {object} row Pending request row. @returns {object} Row with canonical matching evidence. */
function mergeRequestLiveCanonicalEvidence(row) {
    if (!row || row.REQUEST_HISTORY || hasConfirmedRequestCompletion(row)) return row;
    const canonical = resolveCanonicalInventoryRow(row);
    if (!canonical || !canonicalInventorySameLot(row,canonical)) return row;
    const merged = {...row};
    const aliases = {REQ_SPEC:'SPEC',REQ_CALIPER:'CALIPER',REQ_MATCH:'MATCH',REQ_PICK:'PICK',
        REQ_PHOTO_LINK:'PHOTO_LINK',REQ_PHOTO_NAME:'PHOTO_NAME',AV_NOTE:'AV_NOTE'};
    for (const [key,source] of Object.entries(aliases)) {
        const own = merged[key] ?? merged[key.toLowerCase()];
        const evidence = canonical[source] ?? canonical[source.toLowerCase()];
        if (String(own ?? '').trim() || evidence == null || String(evidence).trim() === '') continue;
        merged[key] = merged[key.toLowerCase()] = evidence;
    }
    return applyActiveDetailEvaluationDraft(merged,row);
}

/** @param {string} selectFields Requested projection. @param {object} options Read and navigation options. @returns {Promise<object[]>} Authorized rows and read metadata. */
async function fetchActiveRequestLiveRows(selectFields = '*', options = {}) {
            const salesRep = () => typeof isBloomscapesDriveTour === 'function' && isBloomscapesDriveTour();
            if (salesRep()) {
                const rows = [];
                Object.defineProperty(rows,'requestReadMeta',{value:{authoritative:false,retained:true}});
                return rows;
            }
            // Legacy request/footer reads share the same document lifetime as
            // verified reads. Reload cancellation is not a missing-view error.
            const signal = options.signal || productionLiveSyncNavigation.signal;
            const requireActiveDocument = () => {
                if (signal.aborted || salesRep()) throw Object.assign(new Error('Request queue read cancelled.'), { code: 'REQUEST_ABORTED' });
            };
            requireActiveDocument();
            const query = buildActiveRequestLiveRowsQuery(selectFields);
            const requestOwner = getSupabaseReadIdentityScope();
            const requestSequence = (fetchActiveRequestLiveRows.sequence || 0) + 1;
            fetchActiveRequestLiveRows.sequence = requestSequence;
            const readOptions = { ...(options && typeof options === 'object' ? options : {}), force_fresh:true, cache:'no-store', signal };
            try {
                const rows = await fetchAllSupabaseRows(ACTIVE_REQUEST_TABLE, query, readOptions);
                requireActiveDocument();
                if (requestOwner !== getSupabaseReadIdentityScope()) throw Object.assign(new Error('Request owner changed.'), {code:'REQUEST_ABORTED'});
                Object.defineProperty(rows, 'requestReadMeta', {value:{owner:requestOwner,sequence:requestSequence,authoritative:selectFields === '*'},configurable:true});
                return rows;
            } catch (error) {
                requireActiveDocument();
                if (error && error.code === 'REQUEST_ABORTED') throw error;
                if (requestOwner !== getSupabaseReadIdentityScope()) throw Object.assign(new Error('Request owner changed.'), {code:'REQUEST_ABORTED'});
                if (error?.code === 'NATIVE_SESSION_RECOVERY_REQUIRED' || isOperationalTransientError(error)) {
                    queueRequestForceRefreshRetry('retained-request-read');
                } else window.GncRuntimeWatchdog?.capture?.(error, 'fetchActiveRequestLiveRows:canonicalPending');
                const retained = (Array.isArray(requestsInventory) ? requestsInventory : []).filter(row => row && !row.REQUEST_HISTORY);
                Object.defineProperty(retained,'requestReadMeta',{value:{owner:requestOwner,sequence:requestSequence,authoritative:false,retained:true}});
                return retained;
            }
        }

/** @param {string} folder Completed Request folder. @returns {object} Deferred delivery state owned by the server. */
function deferRequestFolderCompletionDelivery(folder) {
    return {sent:false,skipped:true,reason:String(folder || '').trim() ? 'server_folder_completion_owner' : 'missing_folder'};
}


/** @param {string} reason Refresh origin. @param {object} options Lifecycle and retry options. @returns {Promise<boolean>} Whether the refresh was applied. */
async function forceRefreshRequestsForView(reason = 'request-view', options = {}) {
            if (typeof isBloomscapesDriveTour === 'function' && isBloomscapesDriveTour()) return false;
            const navigationSeq = navTransitionSeq;
            const safeOptions = options && typeof options === 'object' ? options : {};
            if (isRequestViewReadTerminalForCurrentIdentity() && safeOptions.manualRetry !== true) return false;
            if (safeOptions.manualRetry === true) {
                clearSupabaseReadTerminalDenialsForIdentity();
                requestViewTerminalReadIdentityScope = '';
                clearRequestViewReadFailure();
            }
            if (!currentUser || navigator.onLine === false) return false;
            if (requestViewForceRefreshInFlight) return true;
            const readCooldown = requestViewReadCooldownRemaining();
            if (readCooldown > 0) return false;
            const retryIfInteractive = () => {
                if (safeOptions.allowWhileInteractive || !shouldDeferInteractiveBackgroundWork()) return false;
                queueRequestInteractiveRefresh(reason, safeOptions);
                return true;
            };
            if (retryIfInteractive()) return false;
            const now = Date.now();
            const minInterval = Math.max(0, Number(safeOptions.minIntervalMs ?? REQUEST_VIEW_FORCE_REFRESH_MIN_INTERVAL_MS) || 0);
            if (!safeOptions.force && lastRequestViewForceRefreshAt && (now - lastRequestViewForceRefreshAt) < minInterval) return false;
            requestViewForceRefreshInFlight = true;
            lastRequestViewForceRefreshAt = now;
            try {
                const nativeAdapter = getNativeForegroundRequestRefreshAdapter();
                if (nativeAdapter) return await refreshNativeRequestRows(nativeAdapter,reason,safeOptions,navigationSeq);
                const rows = await fetchActiveRequestLiveRows('*', { force_fresh: true, cache: 'no-store' });
                if (rows.requestReadMeta?.retained || retryIfInteractive()) return false;
                return await commitRefreshedRequestRows(rows,reason,safeOptions,navigationSeq);
            } catch (error) {
                recordRequestViewReadFailure(error);
                return false;
            } finally {
                requestViewForceRefreshInFlight = false;
            }
        }

async function refreshNativeRequestRows(nativeAdapter, reason, safeOptions, navigationSeq) {

                    const owner = getProductionLiveSyncContext();
                    const didRefresh = await productionLiveSyncCoordinator.ensure(nativeAdapter,
                        safeOptions.force === true || safeOptions.manualRetry === true);
                    const currentOwner = getProductionLiveSyncContext();
                    const currentAdapter = getNativeForegroundRequestRefreshAdapter();
                    if (!didRefresh || !isCurrentNavigationTransition(navigationSeq, 'request') || owner.scope !== currentOwner.scope
                        || owner.dataPermissionVersion !== currentOwner.dataPermissionVersion
                        || owner.view !== currentOwner.view || owner.viewKey !== currentOwner.viewKey || !currentAdapter
                        || nativeAdapter.cacheKey !== currentAdapter.cacheKey) return false;
                    // The coordinator owns snapshot validation, cache commits and
                    // rendering. Reapplying its rows through the legacy path can
                    // cancel a verified preview and rebuild the same list twice.
                    refreshOptionalRequestQueueData(reason, safeOptions);
                    return true;
                }

async function commitRefreshedRequestRows(rows, reason, safeOptions, navigationSeq) {
                const formattedRows = buildDatasetPayload('requests', rows).requestsData;
                requestViewRetryAttempts = 0;
                clearRequestViewReadFailure();
                if (requestViewForceRefreshRetryTimer) clearTimeout(requestViewForceRefreshRetryTimer);
                requestViewForceRefreshRetryTimer = null;
                if (requestViewInteractiveRefreshTimer) clearTimeout(requestViewInteractiveRefreshTimer);
                requestViewInteractiveRefreshTimer = null;
                processAndLoadData({ requestsData: formattedRows });
                const state = getDatasetState('requests');
                state.initialLoaded = true;
                state.fullLoaded = true;
                state.lastLoadedAt = new Date().toISOString();
                requestViewLiveSyncSignature = buildRequestLiveSyncSignature(requestsInventory);
                updateFooterRequestBadge();
                markViewDirty('request');
                markViewDirty('reports');
                if (isCurrentNavigationTransition(navigationSeq, 'request')) queueInteractiveViewRender('request', false, true, 0, REQUEST_REALTIME_UI_DELAY_MS);
                if (isCurrentNavigationTransition(navigationSeq, 'reports')) queueInteractiveViewRender('reports', false, true, 0, 180);
                persistCurrentCache(false, reason);
                refreshOptionalRequestQueueData(reason, safeOptions);
                return true;
}

/** Append the bounded authenticated item lookup to the current read cohort.
 * @param {string} itemCode Item identity.
 * @param {object[]} target Current rows to extend.
 * @returns {Promise<boolean>} Whether the remote lookup settled successfully.
 */
async function appendRequestItemCodeOptionRemoteRows(itemCode, target) {
    try {
        const itemRows = await fetchRequestItemCodeOptionRowsFromSupabase(itemCode, { pageSize: 100, maxRows: 2500 });
        target.push(...itemRows);
        return true;
    } catch (lookupError) {
        if (isSupabaseReadTerminalDenial(lookupError)) throw lookupError;
        console.warn('Request AV option itemcode lookup failed', lookupError);
        return false;
    }
}

/** Apply canonical options while retaining same-account owner and metric evidence.
 * @param {object} state Current keyed option state.
 * @param {object} cohort Source rows, read outcome and exact owner.
 * @returns {void}
 */
function applyScopedRequestItemCodeOptions(state, { rawRows, sharedRows, forceRefresh, primaryLookupSucceeded, owner }) {
    state.cachedRows = [];
    state.cachedSignature = '';
    const retainedRows = forceRefresh ? sharedRows : [...sharedRows, ...(Array.isArray(state.rows) ? state.rows : [])];
    const formattedRows = formatFetchedRows(forceRefresh ? [...rawRows, ...retainedRows] : [...retainedRows, ...rawRows], 'ph_master_inventory').map((row, index) => {
        const uid = String(firstNonEmptyValue(row && row.UNIQUE_ID, row && row.unique_id, '') || '').trim();
        row.DOM_ID = row.DOM_ID || `reqopt_${uid || index}`;
        return buildSearchIndex(normalizeRowPhotoFields(row));
    });
    const mergedRows = new Map();
    const currentPermission = String(appAccessSnapshotState.snapshot?.dataPermissionVersion || '');
    const acceptedMetricRevision = (row) => {
        const scope = String(firstNonEmptyValue(row?.LOC_ON_HAND_RECEIPT_SCOPE, row?.loc_on_hand_receipt_scope, '') || '');
        const permission = String(firstNonEmptyValue(row?.LOC_ON_HAND_RECEIPT_PERMISSION, row?.loc_on_hand_receipt_permission, '') || '');
        const revision = String(firstNonEmptyValue(row?.LOC_ON_HAND_RECEIPT_REVISION, row?.loc_on_hand_receipt_revision, '') || '').trim();
        const aggregateRevision = String(firstNonEmptyValue(row?.LOC_ON_HAND_REVISION, row?.loc_on_hand_revision, '') || '').trim();
        if (scope !== owner || permission !== currentPermission || !/^\d+$/.test(revision) || revision !== aggregateRevision) return null;
        return BigInt(revision);
    };
    formattedRows.forEach((row) => {
        const identity = getRequestItemCodeOptionMasterId(row) || getRequestItemCodeOptionExactKey(row);
        if (!identity) return;
        const existing = mergedRows.get(identity);
        if (!existing) { mergedRows.set(identity, row); return; }
        const incomingRevision = acceptedMetricRevision(row);
        const existingRevision = acceptedMetricRevision(existing);
        if (incomingRevision !== null && (existingRevision === null || incomingRevision > existingRevision)) mergedRows.set(identity, row);
    });
    if (mergedRows.size || !retainedRows.length && (!forceRefresh || primaryLookupSucceeded)
        || forceRefresh && primaryLookupSucceeded) state.rows = Array.from(mergedRows.values());
    state.rowsRevision = (Number(state.rowsRevision) || 0) + 1;
    state.loaded = true;
    state.error = '';
}

/** Capture a failed options read only for the same item and account.
 * @param {object} state Current keyed option state.
 * @param {object} failedRead Exact item, state key, owner and error captured by the read.
 * @returns {void}
 */
function recordScopedRequestItemCodeOptionError(state, { item, safeStateKey, owner, error }) {
    if (requestItemCodeOptionState.key !== safeStateKey || owner !== getSupabaseReadIdentityScope()) return;
    state.denied = isSupabaseReadTerminalDenial(error);
    if (state.denied) {
        state.rows = [];
        state.cachedRows = [];
        state.cachedSignature = '';
        state.error = 'AV option access is unavailable for this account.';
    } else {
        state.error = getRequestItemCodeOptionRows(item).length ? '' : 'AV options are temporarily unavailable. Reopen to retry.';
    }
    state.loaded = true;
}

/** Close the current options read and schedule an authorized queued metric revision.
 * @param {object} state Current keyed option state.
 * @param {string} safeStateKey Exact key at read start.
 * @param {string} owner Read scope at read start.
 * @param {boolean} forceRefresh Whether the read was forced.
 * @returns {void}
 */
function settleRequestItemCodeOptionLoad(state, safeStateKey, owner, forceRefresh) {
    if (requestItemCodeOptionState.key === safeStateKey && owner === getSupabaseReadIdentityScope()) {
        state.loading = false;
        if (forceRefresh && acceptedLocOnHandAggregateReceipt?.valid === true
            && acceptedLocOnHandAggregateReceipt.scope === getSupabaseReadIdentityScope()
            && acceptedLocOnHandAggregateReceipt.permission === String(appAccessSnapshotState.snapshot?.dataPermissionVersion || '')) {
            state.metricRefreshRevision = String(acceptedLocOnHandAggregateReceipt.revision || state.metricRefreshRevision || '');
        }
        const pendingMetricRevision = String(state.metricRefreshPendingRevision || '').trim();
        state.metricRefreshPendingRevision = '';
        if (pendingMetricRevision && requestItemCodeOptionState === state) {
            scheduleStaleRequestOptionMetricRefresh(activeItem, state, pendingMetricRevision);
        }
        if (String(activeDetailTab || '').trim().toLowerCase() === 'this-location') {
            renderRequestThisLocationPanel(activeItem, activeDetailSourceView || lastView || '', { skipLoad: true });
        } else {
            renderRequestMatchingInventoryOptions(activeItem, activeDetailSourceView || lastView || '', { skipLoad: true });
        }
    }
}
