import {recoverRejectedNativeAuthorization} from '../core/rpc-session-resilience.js';
import {reportTerminalWatchdogFailure} from './watchdog-failure-correlation.js';
import {operationalRpcIsRead,operationalRpcIsReplaySafe,retryOperationalRpc} from './operational-rpc-retry.js';
import {reportSupabaseAccessFailure} from './watchdog-queue-controls.js';

/** @param {string} url Request URL. @param {object} options Transport options. @param {Function} send Dispatch. @param {Function} consumeResponse Response reader. @returns {Promise<Response>} Final response. */
export async function recoverDirectOperationalRead(url, options, send, consumeResponse) {
    const target = String(url?.url || url);
    if (consumeResponse || options.recoverableRpcAttempt || !target.startsWith(SUPABASE_URL + '/rest/v1/')) return send();
    const rpc = target.match(/\/rpc\/([a-z0-9_]+)(?:\?|$)/i)?.[1];
    if (rpc ? !operationalRpcIsRead(rpc) : !/^(GET|HEAD)$/i.test(options.method || 'GET')) return send();
    const owner = getSupabaseReadIdentityScope(), epoch = nativeAuthRecoveryEpoch;
    const current = () => owner === getSupabaseReadIdentityScope() && epoch === nativeAuthRecoveryEpoch;
    const request = {...options, recoverableRpcAttempt:true};
    const response = await retryOperationalRpc(() => send(request), {safe:true, current, signal:options.signal});
    const receipt = response.status === 401 ? await replayDirectAuthorization(response, request, current, send) : response;
    return reportSupabaseAccessFailure(url, options, receipt, true);
}

async function replayDirectAuthorization(response, request, current, send) {
    const headers = new Headers(request.headers);
    const rejected = headers.get('Authorization');
    if (!rejected || rejected === 'Bearer ' + headers.get('apikey')) return response;
    const fresh = await recoverRejectedNativeAuthorization(rejected, current);
    if (request.signal?.aborted || !current()) throw staleSupabaseReadScopeError();
    if (!fresh) return response;
    headers.set('Authorization', fresh.Authorization);
    return send({...request,headers});
}

/** @param {Response} response Original RPC response. @param {string} rpcName RPC identifier.
 * @param {object} request Original request. @param {number} timeoutMs Retry deadline.
 * @param {Function} inScope Owner fence. @param {object} body Validated arguments. @returns {Promise<Response>} Terminal response. */
export async function recoverRpcReadAuthorization(response, rpcName, request, timeoutMs, inScope, body) {
    if (response.status !== 401 || !inScope()) return response;
    const photo = rpcName === 'queue_plant_health_photo_v2' && operationalRpcIsReplaySafe(rpcName, body);
    if (!photo && !operationalRpcIsRead(rpcName)) return response;
    const fresh = await recoverRejectedNativeAuthorization(request.headers.Authorization, inScope);
    if (!inScope()) throw staleSupabaseReadScopeError();
    if (!fresh?.Authorization) return response;
    const replay = {...request,headers:{...request.headers,...fresh},cache:'no-store',
        referrerPolicy:'no-referrer',recoverableRpcAttempt:true};
    try {
        return await window.GncDatabase.fetchRpc(SUPABASE_URL,rpcName,replay,timeoutMs,'Authenticated RPC retry');
    } catch (error) {
        if (inScope()) reportTerminalWatchdogFailure(error,{rpcName});
        throw error;
    }
}
