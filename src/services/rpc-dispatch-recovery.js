import {operationalRpcIsReplaySafe, retryOperationalRpc} from './operational-rpc-retry.js';
import {reportTerminalWatchdogFailure} from './watchdog-failure-correlation.js';

function finishOwnerReplay(state, success, value, winner = null) {
    if (state.settled) return;
    state.settled = true;
    clearTimeout(state.timer);
    state.request.signal?.removeEventListener('abort', state.cancel);
    state.controllers.forEach(controller => { if (controller !== winner) controller.abort(); });
    (success ? state.resolve : state.reject)(value);
}

function rejectOwnerAttempt(state, error) {
    if (state.settled) return;
    state.failed += 1;
    state.firstError ||= error;
    if (state.controllers.length === 1 || state.failed === state.controllers.length) {
        finishOwnerReplay(state, false, state.firstError);
    }
}

function dispatchOwnerAttempt(state) {
    if (state.settled) return;
    if (state.request.signal?.aborted) return state.cancel();
    if (!state.hedgeInScope()) return finishOwnerReplay(state, false, Object.assign(new Error('Owner save account changed.'), { code: 'REQUEST_SCOPE_CHANGED' }));
    const controller = new AbortController();
    state.controllers.push(controller);
    const replay = state.controllers.length === 2;
    const options = { ...state.request, signal:controller.signal, cache:'no-store', referrerPolicy:'no-referrer',
        ownerReplayRelay:replay, ownerReplayRegion:replay ? 'us-east-1' : undefined };
    state.bridge.fetchRpc(state.baseUrl, state.rpcName, options, state.timeoutMs, 'RPC ' + state.rpcName).then(value => {
        if (!state.hedgeInScope()) return finishOwnerReplay(state, false, Object.assign(new Error('Owner save account changed.'), {code:'REQUEST_SCOPE_CHANGED'}));
        if (replay && !value.ok) return rejectOwnerAttempt(state, Object.assign(new Error('Owner relay unavailable.'), { status: value.status }));
        finishOwnerReplay(state, true, value, controller);
    }, error => rejectOwnerAttempt(state, error));
}

function requestOwnerHedged(options) {
    return new Promise((resolve, reject) => {
        const state = { ...options, resolve, reject, controllers: [], settled: false, timer: null, failed: 0, firstError: null };
        state.cancel = () => finishOwnerReplay(state, false, Object.assign(new Error('Owner save cancelled.'), { code: 'REQUEST_ABORTED' }));
        state.request.signal?.addEventListener('abort', state.cancel, { once: true });
        dispatchOwnerAttempt(state);
        if (!state.settled) state.timer = setTimeout(() => dispatchOwnerAttempt(state), 75);
    });
}

async function dispatchRpcAttemptWithRecovery(options) {
    const { bridge, baseUrl, rpcName, body, requestOptions, timeoutMs, inScope } = options;
    const request = {...options.request, recoverableRpcAttempt:true};
    const replayable = ['save_drive_evidence_v3','set_itemcode_default_owners_v1'].includes(rpcName)
        && operationalRpcIsReplaySafe(rpcName, body);
    if (replayable && rpcName === 'set_itemcode_default_owners_v1' && requestOptions.singleWrite !== true
        && Array.isArray(body.p_itemcodes) && typeof body.p_request_id === 'string') return requestOwnerHedged(options);
    try {
        const init = {...request, cache:'no-store', referrerPolicy:'no-referrer'};
        const label = rpcName === 'save_drive_evidence_v3' ? 'Save row evidence' : 'RPC ' + rpcName;
        const send = ()=>bridge.fetchRpc(baseUrl,rpcName,init,timeoutMs,label);
        const photo = ['save_drive_evidence_v3','prepare_request_photo_upload_v3100','append_request_photo_intent_v3079'].includes(rpcName);
        const response = photo ? await dispatchBloomscapesPhotoRpc(rpcName,body,send,requestOptions) : await send();
        if (replayable && [408, 429, 500, 502, 503, 504, 546].includes(response.status)) {
            throw Object.assign(new Error('Drive evidence transport unavailable.'), { status: response.status });
        }
        return response;
    } catch (error) {
        const status = Number(error && error.status || 0);
        if (!replayable || !inScope() || [400, 401, 403, 404, 409, 422].includes(status)
            || ['REQUEST_ABORTED', 'DRIVE_SAVE_ABORTED'].includes(error && error.code)) throw error;
        return bridge.fetchRpc(baseUrl, rpcName, { ...request, cache:'no-store', referrerPolicy: 'no-referrer' }, timeoutMs, 'Idempotent RPC recovery');
    }
}

/** @param {object} options Authorized dispatch and scope. @returns {Promise<Response>} Terminal response. */
export async function dispatchRpcWithRecovery(options) {
    try {
        return await retryOperationalRpc(() => dispatchRpcAttemptWithRecovery(options), {
            safe: !['save_drive_evidence_v3','set_itemcode_default_owners_v1'].includes(options.rpcName)
                && operationalRpcIsReplaySafe(options.rpcName, options.body),
            current: options.inScope, signal: options.request.signal
        });
    } catch (error) {
        if (options.inScope() && !options.request.signal?.aborted) {
            reportTerminalWatchdogFailure(error, {rpcName:options.rpcName});
        }
        throw error;
    }
}
