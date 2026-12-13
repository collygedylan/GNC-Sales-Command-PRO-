import {recoverRejectedNativeAuthorization} from '../core/rpc-session-resilience.js';
import {operationalRpcIsRead,retryOperationalRpc} from './operational-rpc-retry.js';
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
