const breadcrumbCodes = new Set([
    'VIEW_CHANGE','READ_BEGIN','READ_OK','READ_RETRY','READ_FAILED','WRITE_FAILED','WAKE','OFFLINE','ONLINE','UNLOAD'
]);
const minuteMs = 60000;
const fingerprintWindowMs = 5 * minuteMs;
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

// Recovery stays with the caller's authenticated session and canonical write queue.
function recoverableAsset(env, raw) {
    const url = new URL(raw, env.origin);
    if (url.origin !== env.origin || url.username || url.password || url.hash) return null;
    if (!/^\/assets\/[\w.-]+\.m?js$/.test(url.pathname)) return null;
    if (!env.version || url.searchParams.get('v') !== env.version) return null;
    return url;
}

async function removeStaleEntry(env, url) {
    if (!env.caches) return;
    const prefix = 'agdata-v' + env.version + '-';
    const names = await env.caches.keys();
    const current = names.filter(name => name.startsWith(prefix));
    if (current.length !== 1) return;
    const cache = await env.caches.open(current[0]);
    await cache.delete(url.href);
}

function loadRecoverableChunk(env, attempted, raw, load) {
    const owner = env.owner();
    return load(raw).catch(async error => {
        const url = recoverableAsset(env, raw);
        const reason = String(error?.name) + ' ' + String(error?.message);
        if (!url || !/ChunkLoadError|dynamically imported module|loading chunk|module script failed/i.test(reason)) throw error;
        if (!owner || owner !== env.owner() || !env.online() || attempted.has(url.href) || attempted.size >= 24) throw error;
        attempted.add(url.href);
        try {
            await removeStaleEntry(env, url);
        } catch (failure) {
            env.failure(failure, 'asset-cache');
        }
        if (owner !== env.owner() || !env.online()) throw error;
        // A new module-map key avoids a cached import rejection without changing the network URL.
        url.hash = 'retry';
        return load(url.href);
    });
}

function authenticatedRead(env, request) {
    const url = new URL(request.url);
    if (url.origin !== env.project || !url.pathname.startsWith('/rest/v1/')) return false;
    if (!['GET', 'HEAD'].includes(request.method)) return false;
    const bearer = request.headers.get('authorization');
    return bearer && bearer === env.authorization();
}

function renewReadHeaders(env, state, owner, bearer) {
    if (state.flight?.owner === owner) return state.flight.promise;
    const live = env.authorization();
    if (live && live !== bearer) return Promise.resolve({Authorization:live});
    const promise = env.refresh().finally(() => {
        if (state.flight?.promise === promise) state.flight = null;
    });
    state.flight = {owner, promise};
    return promise;
}

async function authorizedRead(env, state, request, options, send) {
    const owner = env.owner();
    const eligible = owner && authenticatedRead(env, request);
    const first = await send(request, options);
    if (!eligible || first.status !== 401 || owner !== env.owner() || !env.online() || request.signal.aborted) return first;
    const bearer = request.headers.get('authorization');
    const refreshed = await renewReadHeaders(env, state, owner, bearer);
    if (owner !== env.owner() || !refreshed?.Authorization || refreshed.Authorization === bearer) return first;
    if (request.signal.aborted || !env.online() || refreshed.Authorization !== env.authorization()) return first;
    const headers = new Headers(request.headers);
    headers.set('authorization', refreshed.Authorization);
    return send(new Request(request, {headers}), options);
}

async function healSnapshot(env, task) {
    const owner = env.owner();
    const active = () => owner && owner === env.owner() && task.current();
    if (!active() || !env.online() || !task.prior || task.prior === task.watermark) return false;
    const rows = await task.pull();
    if (!active() || !Array.isArray(rows)) return false;
    // Compare and replace the caller's exact farm/dataset only after the fresh read.
    if (!await task.replace(task.prior, rows) || !active()) return false;
    try {
        await env.receipt(task.farm, task.watermark, task.dataset);
    } catch (error) {
        env.failure(error, 'snapshot-receipt');
    }
    return true;
}

function enqueueDeadPointer(env, pending, event) {
    const data = event.data;
    if (!env.worker?.controller || event.source !== env.worker.controller) return;
    if (data?.type !== 'AGDATA_STORAGE_FAILURE' || data.status !== 404) return;
    const url = URL.parse(data.url);
    if (!url || url.origin !== env.project || url.username || url.password) return;
    if (!/^\/storage\/v1\/object\/public\/[\w-]+\/.+/.test(url.pathname)) return;
    const owner = env.owner();
    if (!owner || pending.size >= 64 || pending.has(url.href)) return;
    pending.add(url.href);
    env.idle(() => {
        if (env.owner() === owner) env.dropPointer(url.href);
    });
}

async function withScannerFallback(env, scan, history) {
    const owner = env.owner();
    if (!owner) throw Error('Signed-in scanner required');
    try {
        if (!env.online()) return history();
        return await scan();
    } catch (error) {
        if (owner !== env.owner() || error?.name === 'AbortError' || [401,403].includes(error?.status)) throw error;
        return history(error);
    }
}
function createAutonomousSelfHealer(env) {
    const state = {flight:null};
    const attempted = new Set();
    const pending = new Set();
    const onStorage = event => enqueueDeadPointer(env, pending, event);
    env.worker?.addEventListener('message', onStorage);
    return Object.freeze({
        read:(request, options, send) => authorizedRead(env, state, request, options, send),
        module:(url, load) => loadRecoverableChunk(env, attempted, url, load),
        snapshot:task => healSnapshot(env, task),
        scan:(scan, history) => withScannerFallback(env, scan, history),
        dispose:() => env.worker?.removeEventListener('message', onStorage)
    });
}
function normalizedWatchdogKey(event) {
    if (event.dataset_revisions_snapshot?.drive_command?.revision) return event.fingerprint;
    const message = String(event.error_message || '').toLowerCase().slice(0,3000)
        .replace(/https?:\/\/[^\s]+/g, '<url>')
        .replace(/\b[a-f0-9]{8}-[a-f0-9-]{27,}\b/g, '<id>')
        .replace(/\b\d{4,}\b/g, '#').replace(/\s+/g, ' ').trim();
    return [event.event_type, event.view_id, event.sub_module, message].join('|').slice(0,500);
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
    const fingerprint = normalizedWatchdogKey(transportEvent);
    const body = JSON.stringify({p_event:{...transportEvent, fingerprint}});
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

let runtimeRecoveryOwner = '';

function invalidateAvPhotoProjection() {
    avResolvedBaseStateKey = '';
    avSharedFilteredRowsCacheKey = '';
    if (getCurrentVisibleViewId() === 'av') scheduleAVRender(0);
}

async function sendSnapshotRepair(username, owner, farm, watermark, dataset) {
    const headers = getPassiveNativeAuthRequestHeaders();
    if (!headers?.Authorization || watchdogNativeOwner(username) !== owner || !visibleWatchdogSession()) return;
    const response = await fetchWithTimeout(SUPABASE_URL + '/rest/v1/rpc/prod_record_snapshot_recovery_v3161', {
        method:'POST', headers, cache:'no-store', referrerPolicy:'no-referrer',
        body:JSON.stringify({p_farm_code:farm, p_watermark:watermark, p_dataset:dataset})
    }, 3000, 'Snapshot recovery');
    if (!response.ok) throw watchdogSessionError('SNAPSHOT_RECOVERY_HTTP_' + response.status);
    const result = await response.json();
    if (!result.ok && result.reason !== 'revision_changed') throw watchdogSessionError('SNAPSHOT_UNCONFIRMED');
}

function installRuntimeRecovery(username, owner) {
    if (owner === runtimeRecoveryOwner) return;
    runtimeRecoveryOwner = owner;
    window.GncAutonomousRecovery?.dispose();
    if (!owner) {
        delete window.GncAutonomousRecovery;
        return;
    }
    window.GncAutonomousRecovery = createAutonomousSelfHealer({
        owner:() => watchdogNativeOwner(username) === owner ? owner : '',
        authorization:() => {
            const token = readCachedNativeAuthSession(true)?.access_token;
            return token ? 'Bearer ' + token : '';
        },
        refresh:() => getNativeAuthRequestHeaders(true),
        online:() => navigator.onLine !== false,
        origin:location.origin, project:new URL(SUPABASE_URL).origin, version:APP_VERSION,
        worker:navigator.serviceWorker,
        get caches() { return window.caches; },
        idle:callback => runAfterShellInteractive(callback, 0),
        dropPointer:url => {
            if (window.AgDataStorageGuard?.blocked(url)) invalidateAvPhotoProjection();
        },
        receipt:(farm, watermark, dataset) => sendSnapshotRepair(username, owner, farm, watermark, dataset),
        failure:(error, scope) => window.GncRuntimeWatchdog?.capture?.(error, scope)
    });
}
function configureRuntimeWatchdogForCurrentSession() {
    runAfterShellInteractive(syncRuntimeWatchdogHeaderVisibility, 0);
    const username = String(currentUser || '').trim().toLowerCase();
    const role = String(currentRole || '').trim();
    if (!username || !role || typeof window.GncRuntimeWatchdog?.configure !== 'function') return false;
    const owner = watchdogNativeOwner(username);
    installRuntimeRecovery(username, owner);
    if (owner) window.GncRuntimeWatchdog.configureEnterprise?.(()=>createEnterpriseWatchdogSession(username,owner),owner);
    window.GncRuntimeWatchdog.configure({
        memoryOnly: true,
        durableRuntimeErrors: true,
        getAvPhotoAudit: () => getAvCrossSeasonPhotoAudit(),
        recoverAvPhotoScope:invalidateAvPhotoProjection,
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
