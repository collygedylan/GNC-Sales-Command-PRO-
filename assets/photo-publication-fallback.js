
/**
 * @param {object} patch
 * @returns {object} Permitted native request evaluation fields.
 */
function nativeRequestEvaluationPatch(patch) {
    const fields = new Set(['req_spec','req_caliper','req_match','av_note','req_pic_note','req_comments',
        'req_sales_note','req_photo_link','req_photo_name','req_qty','req_status','request_note',
        'explicit_av_note','force_clear_photos','queued_photo_ids']);
    return Object.fromEntries(Object.entries(patch || {}).filter(([key])=>fields.has(key)));
}

function isBloomscapesPhotoAction(command) {
    return ['request_work','suspend_tag'].includes(command.action) && command.operation === 'save';
}

/**
 * @param {string} operation
 * @param {object} command
 * @param {object} [options]
 * @returns {Promise<object>} Durable receipt for the authorized photo operation.
 */
async function sendBloomscapesPhotoCommand(operation,command,options={}) {
    const owner=getSupabaseReadIdentityScope(),epoch=nativeAuthRecoveryEpoch;
    const headers=await getNativeAuthRequestHeaders(false);
    if (!headers?.Authorization || owner!==getSupabaseReadIdentityScope() || epoch!==nativeAuthRecoveryEpoch) {
        throw nativeSessionRecoveryError();
    }
    const response=await fetchWithTimeout(SUPABASE_URL+'/rest/v1/bloomscapes_photo_commands',{
        method:'POST',headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},
        body:JSON.stringify({operation,command}),signal:options.signal,cache:'no-store',referrerPolicy:'no-referrer'
    },25000,'Photo publication fallback');
    const rows=await response.json();
    if (owner!==getSupabaseReadIdentityScope() || epoch!==nativeAuthRecoveryEpoch) throw staleSupabaseReadScopeError();
    if (!response.ok || rows?.[0]?.receipt?.ok!==true) throw Object.assign(new Error(rows?.message || 'Photo publication not confirmed'),{status:response.status});
    return rows[0].receipt;
}

/**
 * @param {string} operation
 * @param {object} command
 * @param {Function} send
 * @param {object} [options]
 * @returns {Promise<Response>} HTTP response for the authenticated photo command.
 */
async function dispatchBloomscapesPhotoRpc(operation,command,send,options={}) {
    const owner=getSupabaseReadIdentityScope(),epoch=nativeAuthRecoveryEpoch;
    try {
        const response=await send();
        if (response.ok) return response;
    } catch(error) {
        if (options.signal?.aborted || error?.name==='AbortError') throw error;
    }
    if (owner!==getSupabaseReadIdentityScope() || epoch!==nativeAuthRecoveryEpoch) throw staleSupabaseReadScopeError();
    const receipt=await sendBloomscapesPhotoCommand(operation,command,options);
    return new Response(JSON.stringify(receipt),{status:200,headers:{'Content-Type':'application/json'}});
}

/** @param {object} command App API body. @param {object} options Outer request options. @returns {boolean} Whether a server command key protects replay. */
function isReceiptBackedAppCommand(command, options = {}) {
    if (command.action === 'request_queue_remove') {
        return typeof command.idempotencyKey === 'string' && command.idempotencyKey.length > 0
            && command.idempotencyKey === options.idempotencyKey;
    }
    return command.action === 'drive_reclass_inquiry' && ['create','status'].includes(command.operation)
        && typeof command.idempotencyToken === 'string' && command.idempotencyToken.length > 0;
}

/**
 * @param {string} url
 * @param {unknown} body
 * @param {object} [options]
 * @returns {Promise<object>} Parsed response from the app function or authorized native fallback.
 */
async function postAppFunctionJson(url, body, options = {}) {
    const command = JSON.parse(JSON.stringify(body || {}));
    if (command.action === 'suspend_tag' && command.operation === 'inbox' && !canReadBloomscapesSuspendApprovals()) {
        throw Object.assign(new Error('Suspend inbox access is unavailable.'), {name:'AbortError',code:'SUSPEND_INBOX_UNAVAILABLE'});
    }
    const bridgeOwner = command.action === 'native_session_bridge' ? getNativeSessionBridgeRequestOwner() : '';
    const owner = bridgeOwner ? null : getSupabaseReadIdentityScope();
    const epoch = nativeAuthRecoveryEpoch;
    const replaySafe = isReceiptBackedAppCommand(command, options);
    const attemptOptions = {...options,replaySafe,nativeRecovery:{attempted:false}};
    try {
        const result = await retryOperationalRpc(async () => ({ok:true,value:await postAppFunctionAttempt(url,command,attemptOptions)}), {
            safe:replaySafe || isRecoverableOperationalRead(command), signal:options.signal,
            current:() => epoch === nativeAuthRecoveryEpoch && (bridgeOwner
                ? bridgeOwner === getNativeSessionBridgeRequestOwner() : owner === getSupabaseReadIdentityScope())
        });
        return result.value;
    } catch (error) {
        if (command.action === 'suspend_tag' && [401,403].includes(error.status)) {
            // The fetch observer captured the refusal. Abort further dispatch, including receipt recovery.
            throw Object.assign(error, {name:'AbortError'});
        }
        if (isBloomscapesPhotoAction(command) && owner === getSupabaseReadIdentityScope() && epoch === nativeAuthRecoveryEpoch && !options.signal?.aborted) {
            return {ok:true,data:await sendBloomscapesPhotoCommand(command.action,command,options)};
        }
        const terminal = error.status || (replaySafe || isRecoverableOperationalRead(command)) && isOperationalTransientError(error);
        const quiet = typeof isBackgroundWatchdogDrop === 'function' && isBackgroundWatchdogDrop(error, command);
        if (terminal && !options.reclassRecovery && !quiet) {
            reportAppFunctionFailure(String(command?.action || ''),command,{status:error.status || 0},error.code || '',error);
        }
        throw error;
    }
}
