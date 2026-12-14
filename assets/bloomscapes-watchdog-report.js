const shellReadEndpoints = new Set([
    'gnc_comm_inbox','get_my_app_permissions_v1','get_my_erp_sync_progress_v23116','inventory_read',
    'gnc_get_sync_revision_pulse','get_sync_revision_pulse','gnc_read_farm_snapshot_revision','get_my_dataset_revisions_v1'
]);

/** @param {object} operation Normalized operation. @returns {boolean} Whether this is a background read with no write effect. */
function isEnterpriseShellRead(operation) {
    if (operation?.readOnly === false) return false;
    const endpoint = String(operation?.rpcName || operation?.action || '').replace(/^prod_/,'');
    return shellReadEndpoints.has(endpoint) || endpoint === 'navigation_preferences' && operation.mode === 'get';
}

/** @param {object} error Failure metadata. @returns {boolean} Whether the read has no HTTP response. */
function isShellReadTransportFailure(error) {
    return !Number(error?.status || error?.httpStatus || 0) &&
        (['AbortError','TimeoutError','NetworkError','TypeError'].includes(error?.name)
            || ['REQUEST_ABORTED','TRANSPORT_TIMEOUT','ABORT_ERR'].includes(error?.code));
}

/** @param {object} operation Request metadata. @param {object} error Failure. @param {object} lifecycle Browser lifecycle.
 * @returns {boolean} Whether the background event is expected lifecycle noise. */
function isEnterpriseShellNoise(operation,error,lifecycle) {
    if (!isEnterpriseShellRead(operation) || !isShellReadTransportFailure(error)) return false;
    return ['view_navigation','superseded_poll'].includes(error?.reason)
        || lifecycle.unloading || lifecycle.offline || lifecycle.waking || lifecycle.recovered === true;
}

/** @param {object} event Previous Watchdog envelope. @returns {object} Bounded failure class and priority. */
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

const breadcrumbCodes = new Set([
    'VIEW_CHANGE','READ_BEGIN','READ_OK','READ_RETRY','READ_FAILED','WRITE_FAILED','WAKE','OFFLINE','ONLINE','UNLOAD'
]);
const minuteMs = 60000;
const fingerprintWindowMs = 5 * minuteMs;

/** @param {Function} [now] Clock in milliseconds. @returns {object} Bounded metadata, cleared on account change. */
function createWatchdogBreadcrumbLedger(now = Date.now) {
    const trail = [];
    return {
        track(category,summary,duration = 0) {
            if (!breadcrumbCodes.has(summary) || !['navigation','transport','lifecycle'].includes(category)) return;
            trail.push({timestamp:now(),category,summary,duration_ms:Math.max(0,Math.min(120000,Math.round(Number(duration)||0)))});
            if (trail.length > 10) trail.shift();
        },
        snapshot:()=>trail.slice()
    };
}

/** @param {Function} [now] Clock in milliseconds. @returns {object} Rate budget for a single signed-in session. */
function createWatchdogReportBudget(now = Date.now) {
    const fingerprints = new Map();
    let minutes = [];
    return {
        admit(key) {
            const time = now();
            minutes = minutes.filter(last => time-last < minuteMs);
            const count = fingerprints.get(key) || {last:-Infinity,suppressed:0};
            if (minutes.length >= 10 || time-count.last < fingerprintWindowMs) {
                count.suppressed = Math.min(99999,count.suppressed+1);
                updateWatchdogBudgetKey(fingerprints,key,count);
                return null;
            }
            minutes.push(time);
            updateWatchdogBudgetKey(fingerprints,key,{last:time,suppressed:0});
            return count.suppressed;
        }
    };
}

function updateWatchdogBudgetKey(fingerprints,key,count) {
    fingerprints.delete(key);
    fingerprints.set(key,count);
    if (fingerprints.size > 200) fingerprints.delete(fingerprints.keys().next().value);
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

/** @param {object} env Browser lifecycle. @param {object} [options] Clock, wait and telemetry adapters.
 * @returns {object} Account-fenced, coalesced controller. */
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

/** @param {string} path Resolved native endpoint. @param {string} method HTTP method. @param {unknown} body Request body.
 * @returns {object|null} Read-only background operation metadata. */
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
    return quota.transport({url,request,normalize,identity:signed ? owner : '',onMutation,current:()=>owner===quotaSession()},send);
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
    const refresh=async active=>{
        const result=await run(active);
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
    window.GncEnterpriseShellPoll = Object.freeze({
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

const WATCHDOG_RETRY_MS = 300000;
let watchdogReportInFlight = false;
let watchdogTransportBackoff = { owner: '', failures: 0, retryNotBefore: 0 };

function watchdogSessionError(code) {
    return Object.assign(new Error(code), { code });
}

function visibleWatchdogSession() {
    return document.visibilityState === 'visible' && navigator.onLine !== false;
}

function watchdogNativeOwner(username) {
    const current = String(currentUser || '').trim().toLowerCase();
    const profileId = String(nativeAuthProfile?.id || '');
    if (!nativeAuthSessionActive || !profileId || username !== current || nativeAuthSessionUserId !== profileId) return '';
    return JSON.stringify([username, profileId, nativeAuthRecoveryEpoch]);
}

async function sendNativeWatchdogReport(event, headers) {
    const transportEvent = window.GncRuntimeWatchdog.toTransportEvent?.(event) || event;
    const body = JSON.stringify({p_event:transportEvent});
    if (new TextEncoder().encode(body).length > 15000) throw watchdogSessionError('WATCHDOG_REPORT_TOO_LARGE');
    const response = await fetchWithTimeout(SUPABASE_URL + '/rest/v1/rpc/record_bloomscapes_watchdog_event', {
        method: 'POST',
        cache: 'no-store',
        keepalive: true,
        referrerPolicy: 'no-referrer',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body
    }, 5000, 'Runtime watchdog telemetry');
    if (!response.ok) throw watchdogSessionError('WATCHDOG_REPORT_HTTP_' + response.status);
    const receipt = await response.json();
    if (receipt?.ok !== true) throw watchdogSessionError('WATCHDOG_REPORT_UNCONFIRMED');
    return receipt;
}

function tryNativeWatchdogUnload(username,event) {
    const owner = watchdogNativeOwner(username);
    if (!owner || watchdogReportInFlight || navigator.onLine === false) return;
    const headers = getPassiveNativeAuthRequestHeaders();
    if (!headers?.apikey || !/^Bearer\s+\S+$/i.test(String(headers.Authorization || ''))) return;
    watchdogReportInFlight = true;
    void sendNativeWatchdogReport(event,headers).catch(()=>false).finally(()=>{watchdogReportInFlight=false;});
}

function watchdogEngineRevision() {
    const href = document.querySelector('link[rel="preload"][href*="live-app-runtime-"]')?.getAttribute('href');
    const revision = href ? new URL(href,location.href).searchParams.get('rev') : '';
    return /^[a-f0-9]{40}$/.test(revision || '') ? revision : null;
}

function flushEnterpriseWatchdogOnExit(state,session,username) {
    if (state.reportGeneration === state.reportFlushGeneration || !state.reportQueue.length) return;
    const now = Date.now();
    state.runtimeReportTimes = state.runtimeReportTimes.filter(time=>now-time < 60000);
    if (state.runtimeReportTimes.length >= 10) return;
    const event = state.reportQueue[0];
    if (event.username !== state.username || state.reportQueueOwner !== state.username) return;
    state.runtimeReportTimes.push(now);
    session.breadcrumbs.track('lifecycle','UNLOAD');
    const repeats = event.dataset_revisions_snapshot?.watchdog_enterprise?.suppressed_repeat_count || 0;
    tryNativeWatchdogUnload(username,session.enrich(event,repeats));
}

function createEnterpriseWatchdogSession(username,owner) {
    const breadcrumbs = createWatchdogBreadcrumbLedger();
    const budget = createWatchdogReportBudget();
    return {
        owner,breadcrumbs,budget,
        unloadReport(state) { flushEnterpriseWatchdogOnExit(state,this,username); },
        enrich(event,suppressed) {
            const classification = classifyWatchdogEnvelope(event);
            const metadata = {...classification,breadcrumbs:breadcrumbs.snapshot(),suppressed_repeat_count:suppressed,
                active_view:event.view_id,app_version:event.app_version,user_role:event.normalized_role,git_commit:watchdogEngineRevision()};
            return {...event,severity:classification.severity==='P0'?'high':event.severity,
                dataset_revisions_snapshot:{...event.dataset_revisions_snapshot,watchdog_enterprise:metadata}};
        }
    };
}

async function reportWatchdogEvent(username, event) {
    if (!visibleWatchdogSession()) throw watchdogSessionError('WATCHDOG_REPORT_PAUSED');
    const owner = watchdogNativeOwner(username);
    if (!owner) throw watchdogSessionError('WATCHDOG_SESSION_NOT_READY');
    if (watchdogReportInFlight) throw watchdogSessionError('WATCHDOG_REPORT_IN_FLIGHT');
    if (watchdogTransportBackoff.owner !== owner) watchdogTransportBackoff = { owner, failures: 0, retryNotBefore: 0 };
    const backoff = watchdogTransportBackoff;
    if (Date.now() < backoff.retryNotBefore) throw watchdogSessionError('WATCHDOG_REPORT_BACKOFF');
    watchdogReportInFlight = true;
    try {
        const headers = await getNativeAuthRequestHeaders();
        if (watchdogNativeOwner(username) !== owner || !/^Bearer\s+\S+$/i.test(String(headers?.Authorization || ''))) {
            throw watchdogSessionError('WATCHDOG_SESSION_CHANGED');
        }
        if (!visibleWatchdogSession()) throw watchdogSessionError('WATCHDOG_REPORT_PAUSED');
        const receipt = await deliverWatchdogReport(event, headers, backoff);
        if (watchdogNativeOwner(username) !== owner) throw watchdogSessionError('WATCHDOG_SESSION_CHANGED');
        return receipt;
    } finally {
        watchdogReportInFlight = false;
    }
}

async function deliverWatchdogReport(event, headers, backoff) {
    try {
        const receipt = await sendNativeWatchdogReport(event, headers);
        backoff.failures = 0;
        backoff.retryNotBefore = 0;
        return receipt;
    } catch (error) {
        backoff.failures = Math.min(backoff.failures + 1, 3);
        backoff.retryNotBefore = Date.now() + WATCHDOG_RETRY_MS * 2 ** (backoff.failures - 1);
        throw error;
    }
}

/** @returns {boolean} Whether the authenticated session configured its Watchdog reporter. */
function configureRuntimeWatchdogForCurrentSession() {
    runAfterShellInteractive(syncRuntimeWatchdogHeaderVisibility, 0);
    const username = String(currentUser || '').trim().toLowerCase();
    const role = String(currentRole || '').trim();
    if (!username || !role || typeof window.GncRuntimeWatchdog?.configure !== 'function') return false;
    const owner = watchdogNativeOwner(username);
    if (owner) window.GncRuntimeWatchdog.configureEnterprise?.(()=>createEnterpriseWatchdogSession(username,owner),owner);
    window.GncRuntimeWatchdog.configure({
        memoryOnly: true,
        durableRuntimeErrors: true,
        getAvPhotoAudit: () => getAvCrossSeasonPhotoAudit(),
        recoverAvPhotoScope() {
            avResolvedBaseStateKey = '';
            avSharedFilteredRowsCacheKey = '';
            scheduleAVRender(0);
        },
        getExcelFilterAudit: () => getInventoryExcelParityAudit(),
        recoverExcelFilters() {
            for (const scope of getInventoryExcelState.cache?.scopes?.keys() || []) mountInventoryExcelFilters(scope);
        },
        filenameOrderValid: () => dashboardFilenameTimestamp('x-20200020261105202001.xlsx') === '20261105202000'
            && dashboardFilenameTimestamp('x-06383320261105063834.xlsx') > dashboardFilenameTimestamp('x-14383320261104143833.xlsx'),
        recoverFilenameOrder: () => refreshDashboardSyncMetadata(),
        recoverDocks() {
            if (getCurrentVisibleViewId() === 'docks') renderDocks();
        },
        getDocksSuspendAudit: () => getDocksSuspendSyncAudit(),
        getQueueAudit: root => getWatchdogQueueAudit(root),
        queueAtRoot: () => requestViewLevel === 0,
        recountQueue: paintFooterRequestBadgeOnly,
        recoverRead: () => queueVisibleDatasetCatchup(0),
        username,
        role,
        getSubModule: () => getCurrentVisibleViewId() === 'managers' ? activeHomeTab : '',
        reportEvent: event => reportWatchdogEvent(username, event)
    });
    return true;
}
