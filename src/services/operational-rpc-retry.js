import {reportTerminalWatchdogFailure} from './watchdog-failure-correlation.js';

/** @param {string} name RPC name. @param {object} body RPC arguments. @returns {boolean} Whether replay is safe. */
export function operationalRpcIsReplaySafe(name, body = {}) {
    if (operationalRpcIsRead(name)) return true;
    if (name === 'queue_plant_health_photo_v2') {
        return ['p_farm','p_uid','p_url'].every(key => typeof body[key] === 'string' && body[key].trim());
    }
    if (name === 'gnc_dock_pipeline') return ['meta','list'].includes(body.p_action);
    if (name === 'unlock_drive_evidence_v1') return !!body.p_master_uid;
    if (name === 'save_drive_evidence_v3') return !!body.p_idempotency_key;
    if (['create_request_batch','create_av_request_batch'].includes(name)) return !!body.client_batch_id;
    return name === 'set_itemcode_default_owners_v1' && !!body.p_request_id;
}

/** @param {string} name RPC name. @returns {boolean} Whether the operation is a read. */
export function operationalRpcIsRead(name) {
    if (/^(?:prod_)?gnc_(?:borrowed_card_board|borrowed_work_routes|read_job_board_revision)$/.test(name)) return true;
    return /^(?:prod_)?(?:get_|read_|list_)/.test(name) ||
        ['gnc_pull_board','gnc_get_my_user_access_snapshot','gnc_farm_access_rows'].includes(name);
}

/** @param {object} body Edge command. @returns {boolean} Whether the endpoint is read-only. */
export function isRecoverableOperationalRead(body = {}) {
    return ['dataset_read','inventory_read','manual_sync_status','av_note_options'].includes(body.action)
        || body.action === 'db' && /^(GET|HEAD)$/i.test(body.method || '')
        || body.action === 'navigation_preferences' && body.operation === 'get'
        || body.action === 'customer-rep-map' && ['list','options'].includes(body.operation)
        || body.action === 'request_work' && body.operation === 'capabilities';
}

/** @param {string} url Target URL. @param {object} options Request options. @returns {boolean} Whether the request is a recoverable read. */
export function isRecoverableRequestRead(url, options = {}) {
    if (/^(GET|HEAD)$/i.test(options.method || 'GET')) return true;
    const rpc = String(url).match(/\/rest\/v1\/rpc\/([a-z0-9_]+)(?:\?|$)/i)?.[1];
    if (rpc && operationalRpcIsRead(rpc)) return true;
    if (url !== APP_API_FUNCTION_URL || typeof options.body !== 'string') return false;
    try { return isRecoverableOperationalRead(JSON.parse(options.body)); } catch { return false; }
}

/** @param {Response} response Terminal response. @param {string} rpcName RPC name. @param {object} body RPC arguments. @returns {Promise<Error>} Structured terminal failure. */
export async function terminalRpcResponseError(response,rpcName,body) {
    const failure = await response.clone().json().catch(() => null);
    const responseCode = String(failure?.code || '').trim().toUpperCase();
    const error = new Error(await getResponseError(response,`${rpcName} failed (${response.status})`));
    error.status = response.status;
    if (responseCode) error.code = responseCode;
    if (operationalRpcIsRead(rpcName)) reportTerminalWatchdogFailure(error,{rpcName});
    else if (!(response.status === 409 && /^save_request_work/.test(rpcName))) {
        window.GncRuntimeWatchdog?.observeError?.({rpcName},responseCode + ' HTTP ' + response.status,false,
            'RPC_FAILURE',rpcName === 'save_drive_evidence_v3' ? body.p_idempotency_key : '');
    }
    error.hlOrderCommandDispatch = 'response_received';
    return error;
}

/** @param {Error} error Transport failure. @returns {boolean} Whether replay may recover it. */
export function isOperationalTransientError(error) {
    const code = String(error?.code || error?.sqlState || '').toUpperCase();
    const message = String(error?.message || '');
    if (/STALE|CONFLICT|FORBIDDEN|UNAUTHORIZED|ABORTED/.test(code + ' ' + message)) return false;
    return ['55P03','LOCK_TIMEOUT','57014','40001','40P01','TRANSPORT_TIMEOUT'].includes(code)
        || [500,502,503,504,546].includes(Number(error?.status))
        || /^(TimeoutError|NetworkError)$/.test(error?.name || '')
        || /lock timeout|lock_not_available|failed to fetch|network|timed out|load failed/i.test(message);
}

/** @param {number} delay Wait in milliseconds. @param {AbortSignal} signal Caller cancellation. @returns {Promise<void>} Wait completion. */
export async function waitForOperationalRetry(delay, signal) {
    if (signal?.aborted) throw Object.assign(new Error('RPC retry cancelled.'), {code:'REQUEST_ABORTED'});
    await new Promise((resolve, reject) => {
        const cancel = () => {
            clearTimeout(timer);
            reject(Object.assign(new Error('RPC retry cancelled.'), {code:'REQUEST_ABORTED'}));
        };
        const timer = setTimeout(() => {signal?.removeEventListener('abort',cancel);resolve();},delay);
        signal?.addEventListener('abort',cancel,{once:true});
    });
}

/** @param {Function} send Request attempt. @param {object} options Replay policy. @returns {Promise<Response>} Final response. */
export async function retryOperationalRpc(send, {safe, current, signal, wait = waitForOperationalRetry,
    random = Math.random, isTransient = isOperationalTransientError}) {
    return runOperationalRpcRetry(send, {safe,current,signal,wait,random,isTransient});
}

function assertOperationalRequestCurrent(current, signal) {
    if (signal?.aborted) throw Object.assign(new Error('RPC retry cancelled.'), {code:'REQUEST_ABORTED'});
    if (!current()) throw Object.assign(new Error('RPC account changed.'), {code:'REQUEST_SCOPE_CHANGED'});
}

/** @param {number} timeoutMs Deadline. @param {object} options Caller signal and interruption hooks. @returns {object} Scoped signal and cleanup. */
export function createOperationalFetchDeadline(timeoutMs, {signal, visibleTimeout, onInterrupt}) {
    const controller = new AbortController();
    let timer, nativeDeadline, cancelVisibleTimeout;
    const stop = () => {
        clearTimeout(timer);
        cancelVisibleTimeout?.();
        signal?.removeEventListener('abort', interrupt);
        nativeDeadline?.removeEventListener('abort', interrupt);
    };
    const interrupt = () => {
        const reason = signal?.aborted ? signal.reason : nativeDeadline?.reason;
        const name = signal?.aborted && reason?.name !== 'TimeoutError' ? 'AbortError' : 'TimeoutError';
        const error = Object.assign(new Error('Transport interrupted.'), {name});
        onInterrupt(error);
        controller.abort(signal?.aborted ? signal.reason : error);
        stop();
    };
    if (signal?.aborted) {
        interrupt();
        return {signal:controller.signal, stop};
    }
    signal?.addEventListener('abort', interrupt, {once:true});
    if (visibleTimeout) cancelVisibleTimeout = visibleTimeout(interrupt, timeoutMs);
    else if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        nativeDeadline = AbortSignal.timeout(Math.max(1, Math.ceil(timeoutMs)));
        nativeDeadline.addEventListener('abort', interrupt, {once:true});
    } else timer = setTimeout(interrupt, timeoutMs);
    return {signal:controller.signal, stop};
}

/** @param {Function} read Prerequisite reader. @param {object} options Ownership and deadline. @returns {Promise<unknown>} Current prerequisite. */
export async function waitForOperationalPrerequisite(read, {signal, current, timeoutMs}) {
    assertOperationalRequestCurrent(current, signal);
    let timer, cancel;
    const deadline = new Promise((_, reject) => {
        cancel = () => reject(Object.assign(new Error('RPC preparation cancelled.'), {code:'REQUEST_ABORTED'}));
        signal?.addEventListener('abort', cancel, {once:true});
        timer = setTimeout(() => reject(Object.assign(new Error('RPC preparation timed out.'), {code:'TRANSPORT_TIMEOUT'})), timeoutMs);
    });
    try {
        const value = await Promise.race([read(), deadline]);
        assertOperationalRequestCurrent(current, signal);
        return value;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

async function readOperationalFailure(response, signal) {
    let timer;
    let cancel;
    try {
        return await Promise.race([
            response.clone().json().catch(() => ({})),
            new Promise(resolve => { timer = setTimeout(() => resolve({}), 1000); }),
            new Promise((_, reject) => {
                cancel = () => reject(Object.assign(new Error('RPC retry cancelled.'), {code:'REQUEST_ABORTED'}));
                signal?.addEventListener('abort', cancel, {once:true});
            })
        ]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

/** @param {Function} send RPC request. @param {object} options Replay policy and timing. @returns {Promise<Response>} Final response. */
export async function runOperationalRpcRetry(send, {safe, current, signal, wait, random = Math.random, isTransient}) {
    const delays = [250,750];
    for (let attempt = 0; ; attempt++) {
        assertOperationalRequestCurrent(current, signal);
        try {
            const response = await send();
            assertOperationalRequestCurrent(current, signal);
            if (response.ok || !safe || attempt === delays.length) return response;
            const payload = await readOperationalFailure(response, signal);
            assertOperationalRequestCurrent(current, signal);
            const error = {status:response.status,code:payload.code || payload.sqlState,message:payload.message || payload.error};
            if (!isTransient(error)) return response;
        } catch (error) {
            assertOperationalRequestCurrent(current, signal);
            if (!safe || !isTransient(error) || attempt === delays.length) throw error;
        }
        await wait(delays[attempt] + Math.floor(random() * 50), signal);
    }
}
