async function fetchDetachedReclassResponse(url, options, timeoutMs, label) {
    const { signal, ...request } = options;
    if (signal?.aborted) throw Object.assign(new Error(label + ' was not started.'), { code: 'REQUEST_ABORTED' });
    let timer;
    try {
        const response = fetch(url, { ...request, keepalive: false, referrerPolicy: 'no-referrer' });
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error(label + ' confirmation timed out.'),
                { code: 'TRANSPORT_TIMEOUT', outcomeUncertain: true })), timeoutMs);
        });
        return await Promise.race([response, deadline]);
    } finally {
        clearTimeout(timer);
    }
}

function isDirectOperationalTransport(url) {
    const target = String(url?.url || url);
    return target.startsWith(SUPABASE_URL + '/')
        || target === APP_API_FUNCTION_URL || target.startsWith(APP_API_FUNCTION_URL + '?');
}

async function consumeOperationalPageResponse(url, options, response, signal) {
    const target = String(url?.url || url);
    const contentType = response.headers?.get('content-type') || '';
    const storageDownload = target.startsWith(SUPABASE_URL + '/storage/v1/object/') && /^(GET|HEAD)$/i.test(options.method || 'GET');
    const structured = !storageDownload && isDirectOperationalTransport(url) && /\bjson\b/i.test(contentType)
        || target.startsWith(SUPABASE_URL + '/rest/v1/') && /\bcsv\b/i.test(contentType);
    if (!structured) return {response, complete:!response.body};
    await response.clone().arrayBuffer();
    if (signal.aborted) throw Object.assign(new Error('Database response cancelled.'), {code:'REQUEST_ABORTED'});
    return {response, complete:true};
}

async function fetchTimedTransport(url, options, timeoutMs, photoTimeout, consumeResponse) {
    let rejectAbort;
    const interrupted = new Promise((_, reject) => { rejectAbort = reject; });
    const deadline = createOperationalFetchDeadline(timeoutMs, {signal:options.signal, onInterrupt:rejectAbort,
        visibleTimeout:photoTimeout ? startVisiblePhotoTimeout : null});
    let retainBodyDeadline = false;
    const request = {...options, signal:deadline.signal, referrerPolicy:'no-referrer'};
    const pending = (async () => {
        const response = await (isDirectOperationalTransport(url)
            ? fetch(url, request)
            : window.GncLoginTrace?.fetch(url, request) ?? fetch(url, request));
        reportSupabaseAccessFailure(url, options, response, isDirectOperationalTransport(url));
        if (consumeResponse) return consumeResponse(response, deadline.signal);
        const result = await consumeOperationalPageResponse(url, options, response, deadline.signal);
        retainBodyDeadline = isDirectOperationalTransport(url) && !result.complete;
        return result.response;
    })();
    try {
        return await Promise.race([pending, interrupted]);
    } finally {
        if (!retainBodyDeadline) deadline.stop();
    }
}

function operationalFetchFailure(error, url, options, label, timeoutMs) {
    const cancelled = options.signal?.aborted && options.signal.reason?.name !== 'TimeoutError';
    if (cancelled || error?.name === 'AbortError') {
        return Object.assign(new Error(`${label} cancelled.`), {name:'AbortError',code:'REQUEST_ABORTED'});
    }
    const operation = describeWatchdogRequest(url, options);
    if (error?.name !== 'TimeoutError') {
        return error && typeof error === 'object' ? Object.assign(error, operation) : error;
    }
    const quiet = typeof isBackgroundWatchdogDrop === 'function' && isBackgroundWatchdogDrop(error, operation);
    if (!isRecoverableRequestRead(url, options) && !options.recoverableRpcAttempt && !quiet
        && !/watchdog|Suspend Tag/i.test(label)) {
        window.GncRuntimeWatchdog?.observeError?.(operation, 'TIMEOUT', false, 'RPC_FAILURE');
    }
    return Object.assign(new Error(`${label} timed out after ${Math.ceil(timeoutMs / 1000)}s`),
        operation, {code:'TRANSPORT_TIMEOUT'});
}
async function fetchWithTimeout(url, options = {}, timeoutMs = SUPABASE_WRITE_TIMEOUT_MS, label = 'Request', consumeResponse) {
    options = normalizeObservedFetchOptions(url,options,describeWatchdogRequest);
    if (isDirectOperationalTransport(url)) options = {...options, cache:'no-store', referrerPolicy:'no-referrer'};
    if (options.signal?.aborted) throw Object.assign(new Error(`${label} cancelled.`), { code: 'REQUEST_ABORTED' });
    const startedView = typeof document !== 'undefined' ? document.body?.dataset?.currentView : '';
    const connection = typeof navigator !== 'undefined' ? navigator.connection : null;
    const cellular = connection?.type === 'cellular' || (!connection?.type && /^(slow-2g|2g|3g|4g|5g)$/.test(connection?.effectiveType));
    if (cellular && !options.photoUploadAttempt && startedView && startedView !== 'login' && String(url?.url || url).startsWith(SUPABASE_URL + '/')) {
        timeoutMs = Math.max(15000, timeoutMs);
    }
    if (options.ownerReplayRelay === true && url === SUPABASE_URL + '/rest/v1/rpc/set_itemcode_default_owners_v1') {
        url = APP_API_FUNCTION_URL; if (options.ownerReplayRegion) { const relayUrl = new URL(url); relayUrl.searchParams.set('forceFunctionRegion', options.ownerReplayRegion); url = relayUrl.href; }
        options = { ...options, headers: Object.fromEntries(Object.entries(options.headers || {}).filter(([name]) => name.toLowerCase() !== 'prefer')), body: JSON.stringify({ ...JSON.parse(options.body), action: 'assigned_owner_save' }) };
    }
    const secureSupabaseResponse = await fetchSupabaseRestViaAppApiIfNeeded(url, options, timeoutMs, label);
    if (secureSupabaseResponse) return reportSupabaseAccessFailure(url, options, secureSupabaseResponse, isDirectOperationalTransport(url));
    if (options.detachedReclass) {
        const response = await fetchDetachedReclassResponse(url, options, timeoutMs, label);
        return reportSupabaseAccessFailure(url, options, response, isDirectOperationalTransport(url));
    }
    // Preparation can outlive the document; never dispatch an already-cancelled request.
    if (options.signal?.aborted) throw Object.assign(new Error(`${label} cancelled.`), { code: 'REQUEST_ABORTED' });
    const photoTimeout = typeof document !== 'undefined' && /photo|upload/i.test(label);
    try {
        const send = (request = options) => fetchTimedTransport(url, request, timeoutMs,
            photoTimeout && !request.photoUploadAttempt, consumeResponse);
        return await recoverDirectOperationalRead(url, options, send, consumeResponse);
    } catch (error) {
        throw operationalFetchFailure(error, url, options, label, timeoutMs);
    }
}
function createSupabaseTransportClient(sdk, url, key, readAccessToken) {
    const client = sdk.createClient(url, key, {
        global:{fetch:fetchObservedSupabaseRequest},
        auth:{
            persistSession:true,
            autoRefreshToken:false,
            detectSessionInUrl:false,
            storage:globalThis.AgMetricAuthStorage,
            storageKey:'gnc_supabase_auth_v1',
            experimental:{passkey:true}
        },
        realtime:{params:{eventsPerSecond:2}}
    });
    if (!readAccessToken) return client;
    // The SDK's accessToken option bypasses GoTrue session reads for data traffic.
    // Keep auth and Realtime on the original client and its existing event lifecycle.
    const data = sdk.createClient(url, key, {
        auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
        accessToken: async () => readAccessToken(),
        global: { fetch: fetchObservedSupabaseRequest } });
    const dataMembers = new Set(['from', 'schema', 'rpc', 'storage', 'functions']);
    return new Proxy(client, {
        get(target, property) {
            const owner = dataMembers.has(property) ? data : target;
            const value = Reflect.get(owner, property, owner);
            return typeof value === 'function' ? value.bind(owner) : value;
        }
    });
}

function sdkOperationDeadline(operation) {
    if (operation.action === 'auth_token_refresh') return 35000;
    if (/^(?:prod_)?gnc_(?:borrowed_card_board|read_job_board_revision)$/.test(operation.rpcName)) return 8000;
    return SUPABASE_WRITE_TIMEOUT_MS;
}

async function fetchObservedSupabaseRequest(input, init) {
    const operation = describeWatchdogRequest(input, init);
    if (operation.tableName === 'profiles' || operation.rpcName === 'get_my_app_permissions_v1') {
        const session = readCachedNativeAuthSession();
        const headers = new Headers(init?.headers || input?.headers);
        if (!session || headers.get('Authorization') !== 'Bearer ' + session.access_token) throw nativeAuthReadRetryError();
    }
    if (/^(?:prod_)?gnc_(?:get_sync_revision_pulse|read_farm_snapshot_revision)$/.test(operation.rpcName)) {
        init = await authorizeFarmRevisionFetch(input, init);
    }
    const label = operation.rpcName || operation.tableName || operation.action || 'Supabase SDK';
    try {
        const response = await fetchWithTimeout(input, init, sdkOperationDeadline(operation), label);
        if (!response.ok && !isSupabaseAccessFailure(response) && !isWatchdogTelemetryEndpoint(operation)) {
            reportTerminalWatchdogFailure(Object.assign(new Error('Endpoint failed'),
                operation, {status:response.status, code:'HTTP_' + response.status}), operation);
        }
        return response;
    } catch (error) {
        if (operationalRpcIsRead(operation.rpcName) && !init?.signal?.aborted && error?.code !== 'REQUEST_ABORTED') {
            reportTerminalWatchdogFailure(error,operation);
        }
        throw Object.assign(error, operation);
    }
}
async function postReclassRecoveryRpc(payload, options, scope, refresh = false) {
    if (scope !== getSupabaseReadIdentityScope() || options.signal?.aborted) throw staleSupabaseReadScopeError();
    const headers = await getNativeAuthRequestHeaders(refresh);
    if (!headers?.Authorization || scope !== getSupabaseReadIdentityScope()) throw staleSupabaseReadScopeError();
    const response = await fetchWithTimeout(SUPABASE_URL + '/rest/v1/rpc/reclass_transport_v1', {
        method: 'POST', headers, body: JSON.stringify(payload), referrerPolicy: 'no-referrer',
        signal: options.signal, detachedReclass: options.detachedReclass
    }, 5000, 'Reclass recovery');
    if (response.status === 401 && !refresh) return postReclassRecoveryRpc(payload, options, scope, true);
    const result = await response.json();
    if (!response.ok) {
        throw Object.assign(new Error(result.message || 'Reclass recovery failed'), { status: response.status, code: result.code });
    }
    return result;
}

async function decodeAppFunctionResponse(response, signal) {
    const text = await response.text();
    if (signal?.aborted) throw Object.assign(new Error('App function response cancelled.'), {code:'REQUEST_ABORTED'});
    const version = String(response.headers?.get('x-agdata-latest-version') || response.headers?.get('x-agdata-app-version') || '').trim();
    if (version) void window.forceAgDataVersionUpgrade?.(version, APP_SHELL_VERSION, {reason:'app-api-response'});
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text || null; }
    if (payload?.force_reload && payload.latest_version) void window.forceAgDataVersionUpgrade?.(payload.latest_version, APP_SHELL_VERSION, {reason:'app-api-cutover'});
    return payload;
}
function reportAppFunctionFailure(action, body, response, responseCode, error) {
    if (body.mode==='create' && response.status===409 && responseCode==='AURA_LOCAL_CONVERSATION_ONLY') return;
    const preLogin = response.status === 401
        && (isLoginScreenVisible() || !getCurrentAppSessionToken() && !getNativeSessionBridgeRequestOwner());
    const policy = response.status === 403 && /FORBIDDEN|NOT_ENABLED|UNAVAILABLE/.test(responseCode)
        || [409,423].includes(response.status) && /SOURCE_CHANGED|REVISION_CHANGED|REFRESH|NOT_READY/.test(responseCode);
    const reconciling = action === 'request_work' && body.operation === 'save' && response.status === 409;
    if (error && !preLogin && (isRecoverableOperationalRead(body) || action === 'native_session_bridge')) {
        reportTerminalWatchdogFailure(error, {action, tableName:body.table, httpStatus:response.status});
        return;
    }
    if (!action.startsWith('watchdog_') && !preLogin && !reconciling) window.GncRuntimeWatchdog?.observeError?.(action,responseCode + ' HTTP ' + response.status,false,'RPC_FAILURE');
    if (!action.startsWith('watchdog_') && !preLogin && !policy && !reconciling) window.GncRuntimeWatchdog?.record('APP_API_FAILURE', {severity:response.status >= 500 ? 'high' : 'medium',error_message:'action=' + action + ' HTTP=' + response.status,suspected_functions:[action]});
}
function createAppFunctionError(message, response, payload, responseCode, options) {
    const error = new Error(message);
    error.status = response.status;
    error.requestId = response.headers?.get('x-request-id') || options.requestId || '';
    error.payload = payload;
    error.code = responseCode;
    error.sqlState = String(payload && (payload.sqlState || payload.sqlstate) || '').trim().toUpperCase();
    error.details = payload && typeof payload === 'object' ? String(payload.details || '').trim() : '';
    return error;
}
function applyAppApiSessionHeaders(headers, nativeHeaders, includeSession = true) {
    if (nativeHeaders?.Authorization) {
        headers.Authorization = nativeHeaders.Authorization;
        return;
    }
    const legacyToken = includeSession && getCurrentAppSessionToken();
    if (legacyToken) headers['x-gnc-session'] = legacyToken;
}

async function fetchAppFunctionPayload(url, request, timeoutMs, label, detached) {
    if (detached) {
        const response = await fetchDetachedReclassResponse(url, request, timeoutMs, label);
        return {response, payload:await decodeAppFunctionResponse(response)};
    }
    return fetchWithTimeout(url, request, timeoutMs, label, async (response, signal) =>
        ({response, payload:await decodeAppFunctionResponse(response, signal)}));
}
async function waitForReclassRecovery(body, options, scope) {
    let reply = await postReclassRecoveryRpc({ p_command: body }, options, scope);
    const ticket = reply.ticket;
    const until = Date.now() + 22000;
    for (let attempt = 0; reply.pending && attempt < 20 && Date.now() < until; attempt++) {
        await new Promise(resolve => setTimeout(resolve, Math.min(2000, 500 * (attempt + 1))));
        reply = await postReclassRecoveryRpc({ p_ticket: ticket }, options, scope);
    }
    if (scope !== getSupabaseReadIdentityScope()) throw staleSupabaseReadScopeError();
    if (reply.pending) throw Object.assign(new Error('Reclass confirmation timed out. Your command is retained.'), { status: 504 });
    if (!(reply.status >= 200 && reply.status < 300)) {
        throw Object.assign(new Error(reply.body?.error || 'Reclass was not confirmed'), { status: reply.status, code: reply.body?.code });
    }
    return reply.body;
}
async function postReclassCommand(body, options = {}) {
    if (nativeAuthSessionActive && body.action === 'drive_reclass_inquiry'
        && ['season_priority_list','season_priority_state'].includes(body.operation)) {
        const filter = body.operation === 'season_priority_list' ? {assignedTo:body.assignedTo} : {itemcodes:body.itemcodes};
        return requestBloomscapesManagerTable(body.operation, filter, options.signal);
    }
    const scope = getSupabaseReadIdentityScope();
    const request = body.action === 'inventory_reclass_move' ? { ...options, signal: undefined, detachedReclass: true }
        : { ...options, reclassRecovery: body.action === 'drive_reclass_inquiry' };
    try {
        return await postAppFunctionJson(APP_API_FUNCTION_URL, body, request);
    } catch (error) {
        if (request.signal?.aborted || scope !== getSupabaseReadIdentityScope()) throw error;
        return await recoverReclassCommand(body, request, scope, error);
    }
}
async function handleFailedAppFunctionAttempt(url, body, safeOptions, response, payload, context) {
    const { action, bridgeOwner, callOwner, nativeHeaders, headerOptions, current } = context;
    const message = payload && typeof payload === 'object' ? String(payload.error || payload.message || `Request failed (${response.status})`).trim() : `Request failed (${response.status})`;
    const responseCode = String(payload && (payload.code || payload.sqlstate || payload.sqlState) || '').trim().toUpperCase();
    const authenticatedAction = (bridgeOwner || callOwner) && (nativeHeaders?.Authorization || safeOptions.includeSession !== false);
    const read = bridgeOwner || isRecoverableOperationalRead(body);
    if (action !== 'suspend_tag' && response.status === 401 && authenticatedAction && !safeOptions.nativeRecovery?.attempted
        && (read || safeOptions.replaySafe || !responseCode || responseCode === 'AUTH_REQUIRED') && current() && !safeOptions.signal?.aborted) {
        safeOptions.nativeRecovery.attempted = true;
        const refreshed = await waitForOperationalPrerequisite(
            () => recoverRejectedNativeAuthorization(nativeHeaders?.Authorization, current), headerOptions);
        if (refreshed && current()
            && (action !== 'erp_sync' || canRunManualInventoryImport())) {
            return postAppFunctionAttempt(url, body, { ...safeOptions, nativeHeaders:refreshed, includeSession:false });
        }
    }

    throw createAppFunctionError(message,response,payload,responseCode,safeOptions);
}
function buildAppFunctionFetchRequest(body, options, headers, detached) {
    return {
        method: 'POST',
        headers,
        body: JSON.stringify(body || {}),
        cache: 'no-store',
        signal: detached ? undefined : options.signal,
        keepalive: options.keepalive === true,
        recoverableRpcAttempt:options.preferenceAttempt === true || options.replaySafe === true || isRecoverableOperationalRead(body)
            || body.action === 'native_session_bridge'
    };
}
async function postAppFunctionAttempt(url, body, options = {}) {
    if (!isAllowedAppHostname()) throw Object.assign(new Error('Origin not allowed'), { code: 'APP_ORIGIN_DENIED' });
    const safeOptions = (options && typeof options === 'object' && !Array.isArray(options)) ? options : {};
    const action = String(body?.action || '').trim().toLowerCase();
    const authEpoch = nativeAuthRecoveryEpoch;
    const callOwner = String(currentUser || '').trim().toLowerCase();
    const bridgeOwner = action === 'native_session_bridge' ? getNativeSessionBridgeRequestOwner() : '';
    const current = () => authEpoch === nativeAuthRecoveryEpoch && (bridgeOwner
        ? bridgeOwner === getNativeSessionBridgeRequestOwner() : callOwner === String(currentUser || '').trim().toLowerCase());
    if (PRELOGIN_BACKGROUND_ACTIONS.has(action) && isLoginScreenVisible()) return preLoginBackgroundFallback(body);
    const headers = { 'Content-Type': 'application/json', 'x-client-info': 'agdata/' + APP_VERSION };
    if (SUPABASE_KEY) {
        headers['apikey'] = SUPABASE_KEY;
        headers['Authorization'] = 'Bearer ' + SUPABASE_KEY;
    }
    const headerOptions = {signal:safeOptions.signal, timeoutMs:Math.max(15000, Number(safeOptions.timeoutMs) || 18000),
        current};
    const readHeaders = () => waitForOperationalPrerequisite(() => getNativeAuthRequestHeaders().catch(() => null), headerOptions);
    const passiveRead = isRecoverableOperationalRead(body || {});
    let nativeHeaders = safeOptions.nativeHeaders || getPassiveNativeAuthRequestHeaders();
    if (action !== 'login' && !nativeHeaders?.Authorization && (!passiveRead || nativeReadRequiresRls())) nativeHeaders = await readHeaders();
    if (!nativeHeaders?.Authorization && passiveRead && nativeReadRequiresRls()) throw nativeSessionRecoveryError();
    if (bridgeOwner && !nativeHeaders?.Authorization) nativeHeaders = await readHeaders();
    if (bridgeOwner && !nativeHeaders?.Authorization) throw nativeSessionRecoveryError();
    if (!current()) throw staleSupabaseReadScopeError();
    if (action === 'erp_sync' && !nativeHeaders?.Authorization && !getCurrentAppSessionToken()) throw nativeSessionRecoveryError();
    if (safeOptions.signal?.aborted) throw Object.assign(new Error('App function read cancelled.'), { code: 'REQUEST_ABORTED' });
    const idempotencyKey = String(safeOptions.idempotencyKey || '').trim();
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey.slice(0, 180);
    if (safeOptions.requestId) headers['x-request-id'] = String(safeOptions.requestId).slice(0, 80);
    applyAppApiSessionHeaders(headers, nativeHeaders, safeOptions.includeSession !== false);
    const detached = action === 'inventory_reclass_move' && safeOptions.detachedReclass;
    const request = buildAppFunctionFetchRequest(body, safeOptions, headers, detached);
    const timeout = action === 'login' ? 18000 : Number(safeOptions.timeoutMs || 18000);
    const {response, payload} = await fetchAppFunctionPayload(url, request, timeout, String(safeOptions.label || 'App Function'), detached);
    if (!current()) throw staleSupabaseReadScopeError();
    if (!response.ok) {
        return handleFailedAppFunctionAttempt(url, body, safeOptions, response, payload,
            { action, bridgeOwner, callOwner, nativeHeaders, headerOptions, current });
    }
    return payload;
}

function assertCurrentPhotoUpload(currentOwner, options) {
    if (!currentOwner()) throw staleSupabaseReadScopeError();
    if (options.signal?.aborted || (options.isCurrent && !options.isCurrent())) {
        throw Object.assign(new Error('Photo session changed.'), { code:'REQUEST_ABORTED' });
    }
}
async function getNativeDrivePhotoObject(formData, prefix, masterUid) {
    const file = formData.get('file');
    const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
    const hash = hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    const base = 'drive-evidence/' + hex(new TextEncoder().encode(masterUid)) + '/';
    const extension = file.type === 'image/webp' ? 'webp' : 'jpg';
    const filePath = base + 'v2/' + hash + '.' + extension;
    const parts = [
        [base + '_thumbs/v2/' + hash + '-w144.' + extension, formData.get('thumbnail144')],
        [base + '_thumbs/v2/' + hash + '-w320.' + extension, formData.get('thumbnail320')],
        [filePath, file]
    ];
    return { file, filePath, parts, bucketName:PHOTO_BUCKETS[prefix] || PHOTO_BUCKETS.default };
}
function isTransientPhotoUploadFailure(error) {
    return [408,429,500,502,503,504,546].includes(Number(error?.status)) || error instanceof TypeError
        || /timeout|timed out|network|failed to fetch|connection/i.test(String(error?.message || ''));
}
async function uploadNativeDrivePhotoPart(path, blob, headers, currentOwner, options) {
    if (!(blob instanceof Blob) || blob.size > 2500000) throw new Error('Optimized photo is invalid.');
    const write = async () => {
        assertCurrentPhotoUpload(currentOwner, options);
        const response = await fetchWithTimeout(SUPABASE_URL + '/storage/v1/object/' + path, {
            method:'POST', headers:{...headers, 'Content-Type':blob.type, 'x-upsert':'true', 'cache-control':'max-age=31536000'},
            referrerPolicy:'no-referrer', cache:'no-store', body:blob, signal:options.signal, photoUploadAttempt:true
        }, Math.min(25000, Math.max(1, Number(options.timeoutMs) || 25000)), 'Drive photo storage');
        if (!response.ok) {
            throw Object.assign(new Error('Photo storage did not confirm the upload.'), { status:response.status });
        }
    };
    try { await write(); }
    catch (error) {
        if (options.singleUploadAttempt || !isTransientPhotoUploadFailure(error)) throw error;
        await write();
    }
}
async function uploadDrivePhotoWithNativeSession(formData, options = {}) {
    const prefix = String(formData.get('prefix') || '');
    if (!SECURE_DRIVE_EVIDENCE_PREFIXES.has(prefix)) throw new Error('Native photo upload requires a Drive evidence row.');
    const masterUid = String(formData.get('masterUid') || '').trim();
    if (!masterUid) throw new Error('Exact Drive row identity is required.');
    const owner = getSupabaseReadIdentityScope(), epoch = nativeAuthRecoveryEpoch;
    const currentOwner = () => epoch === nativeAuthRecoveryEpoch && owner === getSupabaseReadIdentityScope();
    const readHeaders = refresh => waitForOperationalPrerequisite(() => getNativeAuthRequestHeaders(refresh), {
        signal:options.signal, current:currentOwner, timeoutMs:25000
    });
    let headers = options.nativeHeaders || await readHeaders(false);
    assertCurrentPhotoUpload(currentOwner, options);
    if (!headers?.Authorization) headers = await readHeaders(true);
    assertCurrentPhotoUpload(currentOwner, options);
    if (!headers?.Authorization) throw nativeSessionRecoveryError();
    const { filePath, parts, bucketName } = await getNativeDrivePhotoObject(formData, prefix, masterUid);
    const uploaded = {ok:true,publicUrl:SUPABASE_URL+'/storage/v1/object/public/'+bucketName+'/'+filePath,filePath,bucketName};
    const send = ([path,blob])=>uploadNativeDrivePhotoPart(bucketName+'/'+path,blob,headers,currentOwner,options);
    await send(parts.at(-1));
    assertCurrentPhotoUpload(currentOwner,options);
    uploaded.thumbnailUploads = Promise.allSettled(parts.slice(0,-1).filter(([,blob])=>blob).map(send));
    options.onStorageUploaded?.(uploaded);
    return uploaded;
}
