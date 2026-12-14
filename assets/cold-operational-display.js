const shellReadEndpoints = new Set([
    'gnc_comm_inbox','get_my_app_permissions_v1','get_my_erp_sync_progress_v23116','inventory_read',
    'gnc_get_sync_revision_pulse','get_sync_revision_pulse','gnc_read_farm_snapshot_revision','get_my_dataset_revisions_v1'
]);
function isEnterpriseShellRead(operation) {
    if (operation?.readOnly === false) return false;
    const endpoint = String(operation?.rpcName || operation?.action || '').replace(/^prod_/,'');
    return shellReadEndpoints.has(endpoint) || endpoint === 'navigation_preferences' && operation.mode === 'get';
}
function isShellReadTransportFailure(error) {
    return !Number(error?.status || error?.httpStatus || 0) &&
        (['AbortError','TimeoutError','NetworkError','TypeError'].includes(error?.name)
            || ['REQUEST_ABORTED','TRANSPORT_TIMEOUT','ABORT_ERR'].includes(error?.code));
}
function isEnterpriseShellNoise(operation,error,lifecycle) {
    if (!isEnterpriseShellRead(operation) || !isShellReadTransportFailure(error)) return false;
    return ['view_navigation','superseded_poll'].includes(error?.reason)
        || lifecycle.unloading || lifecycle.offline || lifecycle.waking || lifecycle.recovered === true;
}
function classifyWatchdogEnvelope(event) {
    if (/^UNHANDLED_(JS_EXCEPTION|PROMISE_REJECTION)$/.test(event.event_type)) {
        return {failure_class:'uncaught_js',severity:'P0'};
    }
    const text = String(event.error_message || '');
    const status = Number(text.match(/\bHTTP[\s=_]+([45][0-9]{2})\b/i)?.[1]);
    const operation = String(event.suspected_functions?.[0] || '');
    if (/(?:^|_)(?:save|complete|upload|assign|upsert|release)(?:_|$)/i.test(operation) || /SAVE_FAILED|MUTATION_FAILED/.test(text)) {
        return {failure_class:'mutation',severity:'P0'};
    }
    if (status >= 400 && status < 500) return {failure_class:'permission_or_request',severity:'P0'};
    if (status >= 500) return {failure_class:'server',severity:'P0'};
    return {failure_class:'runtime',severity:'P1'};
}

function shellAbort(reason) {
    return Object.assign(new DOMException('Shell read cancelled.','AbortError'),{reason});
}

function shellRetryDelay(delay,signal) {
    return new Promise((resolve,reject)=>{
        const cancel = () => {
            clearTimeout(timer);
            reject(shellAbort(signal.reason));
        };
        const timer = setTimeout(()=>{
            signal.removeEventListener('abort',cancel);
            resolve();
        },delay);
        signal.addEventListener('abort',cancel,{once:true});
    });
}

function activeShellLifecycle(env,state,now) {
    return {unloading:state.unloading,offline:env.navigator?.onLine===false,
        waking:now()<state.wakeUntil,hidden:env.document?.hidden===true};
}

async function dispatchShellPoll(task) {
    const {entry,operation,run,observe,random,wait,lifecycle} = task;
    if (entry.signal.aborted) throw shellAbort(entry.signal.reason);
    observe('READ_BEGIN');
    try {
        return await readShellResponse(entry,run);
    } catch (error) {
        const status = lifecycle();
        if (entry.signal.aborted) throw shellAbort(entry.signal.reason);
        if (isEnterpriseShellNoise(operation,error,{...status,waking:false}) || status.hidden && isShellReadTransportFailure(error)) {
            throw shellAbort('background_lifecycle');
        }
        if (!isShellReadTransportFailure(error)) throw error;
        observe('READ_RETRY');
        await wait(300 + Math.floor(random()*401),entry.signal);
        if (entry.signal.aborted) throw shellAbort(entry.signal.reason);
        return finishShellPollRetry(task);
    }
}

async function readShellResponse(entry,run) {
    const response = await run(entry.signal);
    if (entry.signal.aborted) throw shellAbort(entry.signal.reason);
    return response;
}

async function finishShellPollRetry({entry,operation,run,lifecycle,observe}) {
    try {
        return await readShellResponse(entry,run);
    } catch (error) {
        if (entry.signal.aborted || isEnterpriseShellNoise(operation,error,lifecycle())) throw shellAbort(entry.signal.reason);
        if (!isShellReadTransportFailure(error)) throw error;
        observe('READ_FAILED');
        throw Object.assign(new Error('Shell poll exhausted.'),{code:'SHELL_POLL_EXHAUSTED'});
    }
}
function createShellPollController(env,{now=Date.now,random=Math.random,wait=shellRetryDelay,observe=()=>{}} = {}) {
    const flights = new Map();
    const state = {unloading:false,wakeUntil:0};
    const lifecycle = () => activeShellLifecycle(env,state,now);
    function cancelRoute(reason = 'view_navigation') {
        for (const entry of flights.values()) {
            if (entry.routeBound || reason !== 'view_navigation') entry.controller.abort(reason);
        }
    }
    function read(key,operation,run,{allowed,signal,routeBound=true} = {}) {
        const status = lifecycle();
        if (!allowed?.() || status.unloading || status.offline || status.hidden || signal?.aborted) {
            return Promise.reject(shellAbort(signal?.reason || 'background_lifecycle'));
        }
        const existing = flights.get(key);
        if (existing && !existing.signal.aborted) return existing.promise;
        const controller = new AbortController();
        const start = now();
        const entry = {controller,routeBound,signal:signal ? AbortSignal.any([signal,controller.signal]) : controller.signal};
        entry.promise = dispatchShellPoll({entry,operation,run,observe,random,wait,lifecycle}).then(value=>{
            observe('READ_OK',now()-start);
            return value;
        }).finally(()=>{
            if (flights.get(key) === entry) flights.delete(key);
        });
        flights.set(key,entry);
        return entry.promise;
    }
    const wake = () => {
        state.unloading=false;
        state.wakeUntil=now()+2500;
        observe('WAKE');
    };
    const unload = () => {state.unloading=true;cancelRoute('unload');};
    env.addEventListener?.('pagehide',unload);
    env.addEventListener?.('beforeunload',()=>cancelRoute('unload'));
    env.addEventListener?.('pageshow',wake);
    env.addEventListener?.('offline',()=>{observe('OFFLINE');cancelRoute('offline');});
    env.addEventListener?.('online',()=>{observe('ONLINE');wake();});
    env.document?.addEventListener?.('visibilitychange',()=>{
        if (!env.document.hidden) wake();
        else cancelRoute('superseded_poll');
    });
    return {read,cancelRoute};
}
function describeAgMetricShellRead(path,method,body) {
    if (method !== 'POST' || typeof body !== 'string' || body.length > 12000) return null;
    const rpcName = path.match(/^\/rest\/v1\/rpc\/([a-z_0-9]+)$/)?.[1];
    if (!rpcName && !/^\/functions\/v1\/prod-app-api\/?$/.test(path)) return null;
    try {
        const data = JSON.parse(body);
        if (!rpcName && !(data.action === 'navigation_preferences' && data.operation === 'get'
          || data.action === 'inventory_read' && data.operation === 'master_page')) return null;
        const operation = {rpcName,action:data.action,mode:data.operation,farm:data.p_farm || data.p_farm_code || data.params?.farm_code};
        return isEnterpriseShellRead(operation) ? operation : null;
    } catch { return null; }
}

function canSendAgMetricShellRead(operation) {
    if (!nativeAuthSessionActive || !nativeAuthProfile?.id || !currentUser) return false;
    const endpoint = String(operation.rpcName || operation.action).replace(/^prod_/,'');
    if (endpoint === 'gnc_comm_inbox') return bloomscapesCommAccess('messages') === true;
    if (endpoint === 'get_my_erp_sync_progress_v23116') return canViewDashboardSyncStatus() || hasActiveManualSync();
    if (operation.farm && !getBloomscapesAllowedFarms().includes(operation.farm)) return false;
    if (endpoint !== 'inventory_read') return true;
    return ['drive','av','inventory','docks','request','managers'].some(view=>canAccessView(view));
}

function quotaSession() {
    if (typeof nativeAuthSessionActive==='undefined' || !nativeAuthSessionActive || !nativeAuthProfile?.id || !currentUser) return '';
    return JSON.stringify([getSupabaseReadIdentityScope(),getBloomscapesFarm()]);
}

function signedQuotaRead({identity,url,request:source,current},send) {
    const recovery=window.GncAutonomousRecovery;
    if (!identity || !recovery?.read || !url.pathname.startsWith('/rest/v1/') || !['GET','HEAD'].includes(source.method)) return send;
    const checked=request=>{
        if (!current() || request.signal.aborted) throw shellAbort('superseded_poll');
        const guarded=request.referrerPolicy==='no-referrer' && request.redirect==='error';
        return send(guarded ? request : new Request(request,{referrerPolicy:'no-referrer',redirect:'error'}));
    };
    return (input,options)=>recovery.read(new Request(input,options),undefined,checked);
}

function primeFarmWindow(session,index) {
    const {context}=session;
    const keys={master:'ph_master_inventory',requests:'ph_requests_pending',soc:'ph_soc_master',suspendTag:'ph_suspend_tags'};
    const adapters=context.adapters.concat(context.backgroundAdapters || []);
    for (const adapter of adapters) {
        if (!adapter.id.startsWith('core:')) continue;
        const key=adapter.id.slice(5);
        if (!index[keys[key]]?.count || getDatasetRenderRowCount(key)) continue;
        if (session.current()) void warmColdOperationalDisplayAdapter(adapter,context);
    }
}

function withFarmWindow(operation) {
    const store=window.AgMetricQuota?.snapshots;
    try {
        const session=store && farmWindowSession();
        if (session?.current()) operation(store,session);
    } catch (error) {
        window.GncRuntimeWatchdog?.capture?.(error,'snapshot-window');
    }
}

function quotaBoundTransport(url,request,send) {
    const quota=window.AgMetricQuota;
    if (!quota || url.pathname.startsWith('/auth/')) return send;
    const owner=quotaSession();
    const signed=owner && typeof nativeAuthAccessToken==='string' && nativeAuthAccessToken
        && request.headers.get('authorization')==='Bearer '+nativeAuthAccessToken;
    const normalize=typeof normalizeStoragePublicUrl==='function' ? normalizeStoragePublicUrl : window.AgDataStorageGuard?.normalize;
    const onMutation=()=>{
        if (signed && !document.hidden) void window.BloomscapesBatteryGovernor?.wake('access');
    };
    const context={url,request,normalize,identity:signed ? owner : '',onMutation,current:()=>owner===quotaSession()};
    return quota.transport(context,signedQuotaRead(context,send));
}

async function readQuotaWatermark(farm,signal) {
    const client=getSupabaseBrowserClient();
    const lifetime=AbortSignal.any([signal,AbortSignal.timeout(4500)]);
    const {data,error}=await client.rpc('gnc_get_sync_revision_pulse',{p_farm_code:farm,p_include_quota:true})
        .abortSignal(lifetime);
    if (signal.aborted) throw shellAbort('superseded_poll');
    if (error) throw error;
    return data;
}

function checkShellRevision(signal,run,force) {
    const quota=window.AgMetricQuota;
    const owner=quotaSession();
    if (!quota || !owner) return run(signal);
    const farm=getBloomscapesFarm();
    const view=getCurrentVisibleViewId();
    const current=()=>owner===quotaSession() && view===getCurrentVisibleViewId() && !document.hidden;
    const refresh=async (active,pulse)=>{
        withFarmWindow((store,session)=>store.prime(session,primeFarmWindow));
        const result=await run(active);
        if (result===true && pulse && current() && !active.aborted) {
            withFarmWindow((store,session)=>store.checkpoint(session,pulse,collectFarmWindow));
        }
        if (current() && !active.aborted && typeof signalProductionLiveSync==='function') {
            signalProductionLiveSync('quota-revision',0);
        }
        return result;
    };
    return quota.check({owner,farm,view,signal,force,read:readQuotaWatermark,refresh,current});
}

function quotaPreferenceRead(operation,run) {
    const quota=window.AgMetricQuota;
    if (operation.action!=='navigation_preferences' || operation.mode!=='get' || !quota) return run;
    const scope=quotaSession();
    return active=>quota.preferences(scope,()=>run(active));
}

if (typeof window !== 'undefined' && document.documentElement.hasAttribute('data-agmetric-shadow')) {
    const polls = createShellPollController(window,{observe:(code,duration)=>window.GncRuntimeWatchdog?.trackEnterpriseBreadcrumb?.('transport',code,duration)});
    window.addEventListener('agmetric:logout',()=>{
        window.AgMetricQuota?.invalidate();
        window.AgMetricQuota?.snapshots?.retire(nativeAuthProfile?.id || nativeAuthSessionUserId);
    });
    window.GncEnterpriseShellPoll = Object.freeze({
        prime:()=>withFarmWindow((store,session)=>store.prime(session,primeFarmWindow)),
        rememberRoster:users=>withFarmWindow((store,session)=>store.roster(session,users)),
        cancelRoute:polls.cancelRoute,
        transport:quotaBoundTransport,
        revision:checkShellRevision,
        describe:describeAgMetricShellRead,
        request(operation,key,signal,run) {
            const owner = getSupabaseReadIdentityScope();
            // Farm snapshot and Home unread badge reads remain owned by the signed session across routes.
            const sessionRead = /^(?:prod_)?(?:get_my_app_permissions_v1|gnc_read_farm_snapshot_revision|gnc_comm_inbox)$/.test(operation.rpcName || '');
            const id = JSON.stringify([owner,sessionRead?'session':getCurrentVisibleViewId(),key]);
            const read=quotaPreferenceRead(operation,run);
            return polls.read(id,operation,read,{signal,routeBound:!sessionRead,
                allowed:()=>owner===getSupabaseReadIdentityScope() && canSendAgMetricShellRead(operation)}).then(response=>response.clone());
        }
    });
}

const coldOperationalDisplayReads = new Map();
const coldOperationalDisplayKeys = new Set(['master', 'requests', 'suspendTag', 'soc']);
function ensureColdOperationalHydration(viewId = '', docksVisit = null) {
    if (!canUseProductionLiveSync() || !['home', 'drive', 'av', 'docks', 'request', 'managers', 'detail'].includes(viewId)) return;
    const keys = ['master', 'requests', 'suspendTag', 'warehouseAssignedItems'];
    if (!usesScopedProductionSoc()) keys.push('soc');
    keys.forEach(key => { void hydrateColdSource(key, docksVisit); });
}
async function hydrateColdSource(key = '', docksVisit = null) {
    const owner = resetPendingRowPatchesForOwner();
    if (!key || docksVisit?.aborted || !canUseProductionLiveSync()) return false;
    const state = getDatasetState(key);
    if (state.fullLoaded && state.rowCompleteness === 'complete'
        && (state.expectedRowCount === 0 || getDatasetRenderRowCount(key) > 0)) return true;
    const current = coldSourceHydrations.get(key);
    if (current && (!current.docksVisit || current.docksVisit === docksVisit)) return current;
    const promise = ensureDatasetLoaded(key, 'full', { bypassLiveSyncCoordinator: true,
        force: getDatasetRenderRowCount(key) === 0, preserveRequestedMode: true, retryOnCancellation: true,
        retainOnGenerationChange: true, ...(docksVisit ? { docksVisit, signal: docksVisit } : {}) })
        .then(loaded => {
            if (docksVisit?.aborted || owner !== getSupabaseReadIdentityScope()) return false;
            if (loaded) {
                replayHydratedRowPatches();
                rebuildMasterInventoryIndexes();
                invalidateResolvedViewStateCaches({ preserveAvPreparation: true });
                TRACKED_VIEW_IDS.forEach(markViewDirty);
                if (key === 'requests' || key === 'suspendTag') paintFooterRequestBadgeOnly();
                scheduleProductionLiveSyncRender(true);
            }
            return loaded;
        }).catch(() => false).finally(() => {
            if (coldSourceHydrations.get(key) === promise) coldSourceHydrations.delete(key);
        });
    Object.defineProperty(promise, 'ownerIdentity', { value: owner, configurable: true });
    Object.defineProperty(promise, 'docksVisit', { value: docksVisit });
    coldSourceHydrations.set(key, promise);
    return promise;
}

function isColdOperationalDisplayCurrent(key, context, replaceForeignMaster = false) {
    const prior = key==='master' && productionDisplayMasterReceipt;
    const foreign = replaceForeignMaster && (!prior || prior.readScope!==context.readIdentity);
    return context.readIdentity === getSupabaseReadIdentityScope()
        && context.dataPermissionVersion === String(appAccessSnapshotState.snapshot?.dataPermissionVersion || '')
        && !document.hidden && !hasConfirmedCurrentAccountRevocation()
        && (foreign || !getDatasetState(key).fullLoaded && getDatasetRenderRowCount(key) === 0);
}

async function readColdOperationalDisplay(adapter, key, context) {
    const read = candidate => readProductionDisplaySnapshot(candidate, { contractVersion: 1, scope: context.scope,
        adapterId: candidate.id, cacheKey: candidate.cacheKey, dataPermissionVersion: context.dataPermissionVersion });
    const saved = await read(adapter);
    if (saved || key !== 'master' || !isColdOperationalDisplayCurrent(key, context)) return saved;
    const alternate = createProductionCoreLiveAdapter(key, adapter.projection === 'full' ? 'browse' : 'full');
    return read(alternate);
}

function applyColdOperationalDisplay(key, saved, context, replaceForeignMaster = false) {
    if (!saved?.payload || saved.rowCompleteness !== 'complete' || !saved.rowCount
        || !isColdOperationalDisplayCurrent(key, context, replaceForeignMaster) || hasProductionLiveSyncDraft()) return false;
    processAndLoadData({ ...saved.payload, _fromCache: true, _verifiedLiveSync: true });
    if (key === 'master') {
        if (replaceForeignMaster) publishFarmMasterDisplayCoverage(saved);
        productionDisplayMasterReceipt = { rows: fullInventory, readScope: context.readIdentity,
            permission: context.dataPermissionVersion };
    }
    if (key === 'requests' || key === 'suspendTag') paintFooterRequestBadgeOnly();
    scheduleProductionLiveSyncRender(true, { cachedPreview: true });
    return true;
}

function publishFarmMasterDisplayCoverage(saved) {
    const fieldCoverage = saved.fieldCoverage==='full' ? 'full' : 'browse';
    Object.assign(getDatasetState('master'),{
        initialLoaded:true,fullLoaded:fieldCoverage==='full',fieldCoverage,rowCompleteness:'complete',
        expectedRowCount:saved.rowCount,firstPagePreviewLoaded:false,
        liveVerifiedScope:'',liveVerifiedPermission:'',liveVerifiedRevision:''
    });
}

function warmColdOperationalDisplayAdapter(adapter, context) {
    const key = adapter.id.startsWith('core:') ? adapter.id.slice(5) : '';
    if (!coldOperationalDisplayKeys.has(key) || key === 'soc' && usesScopedProductionSoc()
        || !isColdOperationalDisplayCurrent(key, context)) return false;
    const owner = JSON.stringify([context.readIdentity, context.dataPermissionVersion]);
    const previous = coldOperationalDisplayReads.get(key);
    if (previous?.owner === owner) return previous.promise;
    const task = { owner, promise: readColdOperationalDisplay(adapter, key, context)
        .then(saved => applyColdOperationalDisplay(key, saved, context))
        .catch(error => { window.GncRuntimeWatchdog?.capture?.(error, 'operational-display-cache'); return false; })
        .finally(() => { if (coldOperationalDisplayReads.get(key) === task) coldOperationalDisplayReads.delete(key); }) };
    coldOperationalDisplayReads.set(key, task);
    return task.promise;
}
function warmColdOperationalDisplay() {
    if (!canUseProductionLiveSync()) return false;
    const context = getProductionLiveSyncContext();
    if (!context.visible || !context.authenticated || context.accessDenied || !context.dataPermissionVersion) return false;
    return Promise.all(context.adapters.concat(context.backgroundAdapters)
        .map(adapter => warmColdOperationalDisplayAdapter(adapter, context)));
}
