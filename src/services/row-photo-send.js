async function sendPreparedPhotoToEdge(formData, options) {
    if (!options.singleUploadAttempt) return postPhotoUploadWithTransientRetry(formData, options);
    return postAppFunctionFormData(APP_API_FUNCTION_URL, formData, {...options,label:'Secure photo upload'});
}

async function sendPreparedNativeRowPhoto(formData, options) {
    const nativeForm = new FormData();
    for (const [name,value] of formData) nativeForm.append(name,value);
    nativeForm.set('prefix','lsn-');
    nativeForm.set('masterUid',options.nativeMaster?.UNIQUE_ID || formData.get('masterUid'));
    return uploadDrivePhotoWithNativeSession(nativeForm,{...options,attachPhoto:false});
}

/**
 * @param {FormData} formData
 * @param {boolean} nativeEvidenceUpload
 * @param {object} options
 * @returns {Promise<object>} Authenticated photo upload receipt.
 */
export async function sendPreparedRowPhotoUpload(formData, nativeEvidenceUpload, options) {
    const queued = formData.get('prefix')==='req-' && formData.get('requestId') && !formData.get('suspendTagId');
    if (queued && nativeAuthSessionActive) return uploadNativeRequestPhoto(formData,options);
    if (nativeEvidenceUpload) return sendPreparedNativeRowPhoto(formData,options);
    try {
        await ensureAppApiWriteProxySession();
        return await sendPreparedPhotoToEdge(formData,options);
    } catch (error) {
        if (isPasswordChangeRequiredError(error) && await recoverAppApiSessionAfterPasswordRequired(error)) {
            try { return await sendPreparedPhotoToEdge(formData,options); }
            catch (recoveredError) { error = recoveredError; }
        }
        if (!nativeAuthSessionActive || !formData.get('masterUid')) throw error;
        return queued ? uploadNativeRequestPhoto(formData,options) : sendPreparedNativeRowPhoto(formData,options);
    }
}

async function uploadNativeRequestPhoto(formData, options) {
    const owner = getSupabaseReadIdentityScope(), epoch = nativeAuthRecoveryEpoch;
    const current = ()=>owner===getSupabaseReadIdentityScope() && epoch===nativeAuthRecoveryEpoch;
    assertCurrentPhotoUpload(current,options);
    const headers = options.nativeHeaders || await getNativeAuthRequestHeaders(false);
    if (!headers?.Authorization) throw nativeSessionRecoveryError();
    const masterUid = String(formData.get('masterUid') || '');
    const prepared = await getNativeDrivePhotoObject(formData,'lsn-',masterUid);
    const identity = Object.fromEntries(['masterUid','itemCode','locationCode','lotCode','requestId']
        .map(name=>[name,String(formData.get(name) || '')]));
    assertCurrentPhotoUpload(current,options);
    const receipt = await supabaseRpc('prepare_request_photo_upload_v3100',{
        p_identity:identity,p_photo_id:String(formData.get('queuedPhotoId') || ''),p_object_path:prepared.filePath
    },{timeoutMs:25000,signal:options.signal});
    if (receipt?.ok!==true || receipt.requestId!==identity.requestId || receipt.masterUid!==identity.masterUid) {
        throw new Error('The request photo row was not confirmed.');
    }
    assertCurrentPhotoUpload(current,options);
    const send = ([path,blob])=>uploadNativeDrivePhotoPart(prepared.bucketName+'/'+path,blob,headers,current,options);
    await send(prepared.parts.at(-1));
    assertCurrentPhotoUpload(current,options);
    return {ok:true,bucketName:prepared.bucketName,filePath:prepared.filePath,
        publicUrl:SUPABASE_URL+'/storage/v1/object/public/'+prepared.bucketName+'/'+prepared.filePath,
        thumbnailUploads:Promise.allSettled(prepared.parts.slice(0,-1).filter(([,blob])=>blob).map(send))};
}

/**
 * @param {object} body Physical request ID and completion intent.
 * @param {object} patch Authorized evaluation fields.
 * @param {number} timeoutMs Existing command budget.
 * @param {AbortSignal} signal Request lifetime.
 * @returns {Promise<object>} Canonical save receipt.
 */
export async function persistFarmRequestWork(body,patch,timeoutMs,signal) {
    const farm = getBloomscapesFarm();
    if (farm === '60-HL') {
        const {client,owner} = await requireBloomscapesSession();
        if (farm !== getBloomscapesFarm()) throw staleSupabaseReadScopeError();
        const deadline = AbortSignal.timeout(timeoutMs);
        const result = await client.rpc('prod_save_hl_request_v220',{
            p_request_id:body.request_id,p_patch:patch,p_complete:body.complete===true
        }).abortSignal(signal ? AbortSignal.any([signal,deadline]) : deadline);
        await requireBloomscapesOwner(owner);
        const saved = bloomscapesData(result);
        if (saved?.ok !== true || saved.row?.unique_id !== body.request_id || saved.row?.warehouse_id !== farm) {
            throw Error('REQUEST_SAVE_UNCONFIRMED');
        }
        return saved;
    }
    const result = await postAppFunctionJson(APP_API_FUNCTION_URL, {action:'request_work',operation:'save',
        requestId:body.request_id,expectedVersion:body.expected_version,patch,complete:body.complete===true
    }, {timeoutMs,signal,label:'Request work'});
    if (!result?.ok || !result.data) throw Error(result?.code || 'REQUEST_SAVE_UNCONFIRMED');
    return result.data;
}
