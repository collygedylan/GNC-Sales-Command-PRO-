
/** @param {object} row Physical order. @param {string} stage Requested action. @returns {Promise<object>} Matching progress receipt. */
async function saveBloomscapesDockProgress(row,stage) {
    const {client,owner} = await requireBloomscapesSession();
    const farm = bloomscapesRowFarm(row);
    const uid = String(row.UNIQUE_ID || row.unique_id || '');
    if (!uid || farm!==getBloomscapesFarm()) throw new Error('Choose a Dock row in the active farm.');
    const result = await client.rpc('gnc_save_dock_item_progress',{p_unique_id:uid,p_stage:stage,p_farm_code:farm});
    await requireBloomscapesOwner(owner);
    const receipt = bloomscapesData(result);
    if (receipt?.ok!==true || receipt.unique_id!==uid || receipt.farm_code!==farm
        || receipt.data?.unique_id!==uid || receipt.data.checker_done!==true
        || stage==='inspector' && receipt.data.inspector_done!==true) throw new Error('Dock progress was not confirmed.');
    return receipt.data;
}

/** @param {string} operation Trip command. @param {object} payload Trip fields. @returns {Promise<object>} Farm receipt. */
async function runDockTripStatusRequest(operation='list',payload={}) {
    if (operation!=='list' && !requireCurrentDocksWriteProof()) throw new Error('Verify the current Dock rows before saving.');
    const {client,owner}=await requireBloomscapesSession();
    const farm=getBloomscapesFarm();
    const result=await client.rpc('gnc_dock_trip_progress',{p_farm:farm,p_operation:operation,p_input:payload});
    await requireBloomscapesOwner(owner);
    const receipt=bloomscapesData(result);
    if (receipt?.ok!==true || receipt.farm_code!==farm) throw new Error('Dock trip receipt did not match the active farm.');
    if (operation === 'upsert' && receipt.data?.tripnumber === payload.tripnumber
        && receipt.data.farm_code === farm && receipt.data.status === payload.status) {
        publishPhPullDockStatus(farm,getSupabaseReadIdentityScope(),{
            kind:'trip',dock:receipt.data.dock_num,trip:receipt.data.tripnumber,status:receipt.data.status,effective:receipt.order_pull_status,revision:receipt.order_pull_revision
        });
    }
    return receipt;
}

/** @param {Blob} image Prepared JPEG. @param {Function} current Session and draft check.
 * @returns {Promise<object>} Confirmed issue attachment, separate from inventory. */
async function uploadDockReportImage(image,current) {
    const {client,owner} = await requireBloomscapesSession();
    if (!current()) throw staleSupabaseReadScopeError();
    const bucket = PHOTO_BUCKETS['dock-'];
    const storage = client.storage.from(bucket);
    const fileName = 'issue-'+crypto.randomUUID()+'.jpg';
    const path = new Date().toISOString().slice(0,10)+'/issues/'+fileName;
    const result = await storage.upload(path,image,{contentType:'image/jpeg',cacheControl:'31536000',upsert:false});
    await requireBloomscapesOwner(owner);
    if (!current()) throw staleSupabaseReadScopeError();
    if (result.error || result.data?.path!==path) throw new Error('Issue photo upload was not confirmed.');
    const publicUrl = storage.getPublicUrl(path).data?.publicUrl;
    if (!publicUrl) throw new Error('Missing issue photo URL.');
    return {publicUrl,fileName};
}

/** @param {object} item Exact inventory row. @param {Blob} image Prepared JPEG.
 * @param {Function} current Active order identity. @returns {Promise<void>} Publish only confirmed photo evidence. */
async function publishDockCardImage(item,image,current) {
    const scope = getSupabaseReadIdentityScope();
    const form = new FormData();
    form.set('prefix','lsn-');
    form.set('masterUid',item.UNIQUE_ID);
    form.set('file',image,'dock.jpg');
    const upload = await uploadDrivePhotoWithNativeSession(form,{isCurrent:current,attachPhoto:false});
    if (!current() || !upload.ok || !upload.publicUrl) throw new Error('Dock photo upload was not confirmed.');
    const baseline = buildSecureDriveEvidenceBaseline(item);
    const patch = {
        photo_link:appendPhotoCsvValue(baseline.photo_link,upload.publicUrl),
        photo_name:appendPhotoCsvValue(baseline.photo_name,upload.filePath.split('/').pop()),
        photo_date:rowPhotoCaptureDate()
    };
    const receipt = await publishRowEvaluationToMasterAndNotes(item,patch,{
        prefix:'lsn-',sourceView:'docks',scope,baseline,photoOnly:true,complete:false,isCurrent:current
    });
    const row = receipt?.applied?.row;
    if (!current() || row?.UNIQUE_ID!==item.UNIQUE_ID || !parsePhotoCsvValues(row.PHOTO_LINK).includes(upload.publicUrl)) {
        throw new Error('Dock photo publication was not confirmed.');
    }
}
