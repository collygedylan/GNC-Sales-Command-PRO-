/** @param {string} prefix Evidence editor prefix. @returns {boolean} Whether the photo is queued from the detail editor. */
function isQueuedDetailPhoto(prefix) {
    return prefix === 'req-' || SECURE_DRIVE_EVIDENCE_PREFIXES.has(prefix);
}

function getRowPhotoUploadIdentity(job, master) {
    if (!master) return job.identity;
    return {
        UNIQUE_ID: master.UNIQUE_ID || master.unique_id,
        ITEMCODE: master.ITEMCODE || master.itemcode,
        LOCATIONCODE: master.LOCATIONCODE || master.locationcode,
        LOTCODE: master.LOTCODE || master.lotcode
    };
}

function queuedRequestPhotoMaster(row) {
    const bound = canonicalInventoryLinkedUid(row);
    if (!bound) return null;
    const candidate = findLinkedMasterRow(row);
    return canonicalInventoryRowUid(candidate) === bound ? candidate : null;
}

async function resolveQueuedRowPhotoMaster(job, signal) {
    if (job.prefix === 'dock-') return findLinkedMasterRow(job.item);
    if (job.prefix !== 'req-') return null;
    if (isDockSuspendDcRequestMirrorRow(job.item)) return resolveSuspendPhotoMaster(job.item, signal);
    return queuedRequestPhotoMaster(job.item);
}

function cachedQueuedRequestPhotoMaster(job) {
    if (job.prefix !== 'req-') return null;
    return isDockSuspendDcRequestMirrorRow(job.item) ? findLinkedMasterRow(job.item) : queuedRequestPhotoMaster(job.item);
}

async function prepareQueuedRowPhoto(job) {
    if (job.prefix === 'req-' && job.item && !isDockSuspendDcRequestMirrorRow(job.item)
        && !canonicalInventoryLinkedUid(job.item)) return null;
    const cached = cachedQueuedRequestPhotoMaster(job);
    const masterUid = canonicalInventoryLinkedUid(job.item);
    if (cached && canonicalInventorySameLot(job.item, cached)
        && (!masterUid || masterUid === canonicalInventoryRowUid(cached))) return cached;
    const controller = new AbortController();
    const cancel = () => controller.abort(job.uploadController.signal.reason);
    job.uploadController.signal.addEventListener('abort', cancel, {once:true});
    const timeoutMs = job.prefix === 'req-' ? 25000 : 500;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await waitForOperationalPrerequisite(() => resolveQueuedRowPhotoMaster(job, controller.signal), {
            signal:controller.signal, current:() => isCurrentDrivePhotoAttachment(job), timeoutMs
        });
    } catch (error) {
        if (controller.signal.aborted && !job.uploadController.signal.aborted) {
            throw Object.assign(new Error('Photo row preparation timed out.'), {code:'TRANSPORT_TIMEOUT'});
        }
        throw error;
    } finally {
        clearTimeout(timer);
        job.uploadController.signal.removeEventListener('abort', cancel);
    }
}

function acceptQueuedRowPhotoUpload(job, uploaded) {
    if (!isCurrentDrivePhotoAttachment(job)) return;
    const publicUrl = normalizeStoragePublicUrl(uploaded?.publicUrl);
    if (uploaded?.ok !== true || !publicUrl) throw new Error('Photo upload did not return a confirmed object.');
    if (job.upload?.publicUrl === publicUrl) return;
    job.upload = {
        publicUrl, fileName:String(uploaded.filePath || job.fileName).split('/').pop(),
        filePath:uploaded.filePath, receipt:uploaded.receipt
    };
    setDrivePhotoAttachmentStatus(job,'Saving');
}

async function getQueuedRowPhotoHeaders(job) {
    if (nativeAuthSessionActive && nativeAuthAccessToken && nativeAuthProfile?.id
        && nativeAuthProfile.active !== false && !nativeAuthProfile.disabled_at
        && String(nativeAuthProfile.username || '').trim().toLowerCase() === String(currentUser || '').trim().toLowerCase()) {
        return {apikey:SUPABASE_KEY, Authorization:'Bearer ' + nativeAuthAccessToken};
    }
    return waitForOperationalPrerequisite(() => getNativeAuthRequestHeaders(), {
        signal:job.uploadController.signal, current:() => isCurrentDrivePhotoAttachment(job), timeoutMs:25000
    });
}

async function retainPreparedRowPhoto(job, optimized) {
    if (!isCurrentDrivePhotoAttachment(job)) return;
    await job.blobBackup;
    if (!isCurrentDrivePhotoAttachment(job)) return;
    job.optimizedPhoto = optimized;
    job.blobBackup = retainDetailPhotoBlob(job, optimized.blob);
    if (!await job.blobBackup) {
        job.optimizedPhoto = null;
        throw new Error('Phone storage is full or unavailable. Free space and retry the photo.');
    }
}

/** @param {object} job Queued exact-row photo and owner metadata. @returns {Promise<void>} Binary receipt and publication-ready state. */
async function uploadRowPhotoAttachment(job) {
    job.uploadController = new AbortController();
    const detailPhoto = isQueuedDetailPhoto(job.prefix);
    if ((detailPhoto || (job.prefix === 'dock-' && globalThis.GncMlPhotoGuard)) && !job.optimizedPhoto) {
        const optimized = await optimizePhotoBlobForUpload(job.file, job.fileName, {mainOnly:false,detail:detailPhoto});
        if (detailPhoto) await retainPreparedRowPhoto(job, optimized);
        else job.optimizedPhoto = optimized;
    }
    if (!isCurrentDrivePhotoAttachment(job)) return;
    if (detailPhoto && (document.hidden || navigator.onLine === false)) {
        throw Object.assign(new Error('Photo queued for reconnect.'),{code:'PHOTO_PAUSED'});
    }
    if (job.status !== 'Uploading') setDrivePhotoAttachmentStatus(job,'Uploading');
    const master = await prepareQueuedRowPhoto(job);
    if (globalThis.GncMlPhotoGuard && !await allowQueuedMlPhoto(job, master)) return;
    const nativeHeaders = SECURE_DRIVE_EVIDENCE_PREFIXES.has(job.prefix) ? await getQueuedRowPhotoHeaders(job) : null;
    if (!isCurrentDrivePhotoAttachment(job)) return;
    const identity = getRowPhotoUploadIdentity(job, master);
    const nativeMaster = master && (SECURE_DRIVE_EVIDENCE_PREFIXES.has(job.prefix) || isDockSuspendDcRequestMirrorRow(job.item)) ? { UNIQUE_ID: identity.UNIQUE_ID } : null;
    const uploaded = await uploadPhotoViaAppApi(job.prefix, job.file, job.fileName, job.file.type || 'image/jpeg', {
        timeoutMs:detailPhoto ? 25000 : 4000,
        signal:job.uploadController.signal, isCurrent:() => isCurrentDrivePhotoAttachment(job),
        singleUploadAttempt:job.prefix !== 'dock-',
        preparedPhoto:job.optimizedPhoto,
        nativeMaster, nativeHeaders, sourceView:job.sourceView, onStorageUploaded:uploaded => acceptQueuedRowPhotoUpload(job, uploaded),
        formFields:{...(job.formFields || {masterUid:identity.UNIQUE_ID,itemCode:identity.ITEMCODE,
            locationCode:identity.LOCATIONCODE,lotCode:identity.LOTCODE}),...capturedPhotoSourceFields(job)}
    });
    acceptQueuedRowPhotoUpload(job, uploaded);
    if (!uploaded.thumbnailUploads) return;
    // Thumbnail failures can use the confirmed original without failing the publication.
    job.thumbnailSettlement = uploaded.thumbnailUploads;
    registerPendingPhotoUpload(job.item,job.prefix,job.thumbnailSettlement,true);
    if (detailPhoto) globalThis.protectCameraPhotoUpload?.(job.thumbnailSettlement);
}

async function allowQueuedMlPhoto(job, master) {
    if (!isCurrentDrivePhotoAttachment(job)) return false;
    const guard = globalThis.GncMlPhotoGuard;
    if (!guard || !job.optimizedPhoto || job.mlReview || job.sourceView === 'reclass') return true;
    const row = master || getMasterPhotoSyncItem(job.item) || job.item;
    if (row === job.item && ['req-','dock-'].includes(job.prefix)) return true;
    job.mlReview = await guard.review({
        optimized:job.optimizedPhoto, identity:guard.identity(row),
        current:()=>isCurrentDrivePhotoAttachment(job), signal:job.uploadController.signal
    });
    if (!isCurrentDrivePhotoAttachment(job)) return false;
    if (!job.mlReview.cancelled) return true;
    discardQueuedMlPhoto(job);
    return false;
}

function discardQueuedMlPhoto(job) {
    drivePhotoAttachments.delete(job.id);
    clearPendingPhotoPreview(job.item, job.prefix, job.preview.id);
    if (job.blobBackup) {
        void job.blobBackup.then(() => deleteIndexedDbRecord(REQUEST_BLOB_STORE,job.blobId))
            .catch(error => globalThis.GncRuntimeWatchdog?.capture?.(error,'discardQueuedMlPhoto'));
    }
    refreshPendingPhotoUiForItem(job.item,job.prefix);
}

function capturedPhotoSourceFields(job) {
    if (job.prefix!=='req-') return {};
    return isDockSuspendDcRequestMirrorRow(job.item)
        ? {suspendTagId:getDockSuspendDcRequestSourceUid(job.item)}
        : {requestId:job.identity.UNIQUE_ID,queuedPhotoId:job.id};
}

/** @param {object} job Current attachment. Resume only a confirmed Drive upload with its original save identity. @returns {void} */
function prepareRowPhotoRetry(job) {
    const resumeSave = job.upload?.publicUrl && SECURE_DRIVE_EVIDENCE_PREFIXES.has(job.prefix);
    if (job.status === 'Save failed' && !resumeSave) {
        Object.assign(job, {upload:null, commandRow:null, payload:null});
    }
    const prepare = isQueuedDetailPhoto(job.prefix) && !job.optimizedPhoto;
    setDrivePhotoAttachmentStatus(job,resumeSave ? 'Saving' : prepare ? 'Queued' : 'Uploading');
}

/** @param {object} job Current owner’s photo attachment. @param {string} status Photo transfer or publication state. @returns {void} */
function setDrivePhotoAttachmentStatus(job, status) {
    if (!isCurrentDrivePhotoAttachment(job)) return;
    job.status = status;
    getPendingPhotoPreviewEntries(job.item, job.prefix).forEach(entry => {
        if (entry.id === job.preview.id) Object.assign(entry, { status, uploadId:job.id, scope:job.scope, storageUrl:job.upload?.publicUrl });
    });
    refreshPendingPhotoUiForItem(job.item, job.prefix, status === 'Queued');
}

/** @param {object} job Scoped photo and override. @param {function} persist Canonical publication. @returns {Promise<void>} Confirmed row save and feedback attempt. */
async function persistReviewedRowPhoto(job, persist) {
    await persist(job);
    if (!job.mlReview?.id || drivePhotoAttachments.has(job.id)) return;
    await globalThis.GncMlPhotoGuard?.published(job.mlReview,job.upload.publicUrl,
        () => job.scope === getSupabaseReadIdentityScope());
}

/** @param {object} job Pending attachment. @returns {object} Replay metadata without credentials or draft mutations. */
function describePhotoCapture(job) {
    const {id,farm,prefix,identity,sourceView,formFields,optimizedPhoto} = job;
    const master = canonicalInventoryLinkedUid(job.item);
    const suspend = prefix==='req-' && isDockSuspendDcRequestMirrorRow(job.item);
    const source = suspend ? getDockSuspendDcRequestSourceUid(job.item) : '';
    return {id,farm,prefix,identity,sourceView,formFields,master,source,
        prepared:optimizedPhoto ? {...optimizedPhoto,blob:undefined} : null};
}

/** @param {string} [value] Stored CSV photo evidence. @returns {string[]} Photo URLs with data URL delimiters preserved. */
function parsePhotoCsvValues(value = '') {
    return String(value || '').replace(/(data:image\/[^,]+),/gi, '$1\u0000').split(',')
        .map(entry => entry.replace('\u0000', ',').trim()).filter(Boolean);
}

/** @param {object} row Evidence row or linked projection. @returns {string} Exact linked row key, or an empty string when unverifiable. */
function strictInventoryPhotoLocationKey(row) {
    if (!row || !canonicalInventorySameLot(row, row)) return '';
    const master = resolveCanonicalInventoryTarget(row, masterInventoryById, masterInventoryByItemCode);
    const target = master || row;
    const table = String(row.SOURCE_TABLE || row.source_table || '').toLowerCase();
    const uid = master ? canonicalInventoryRowUid(master) : canonicalInventoryLinkedUid(row)
        || (['', 'ph_master_inventory', 'ph_location_sales_notes'].includes(table) ? canonicalInventoryRowUid(row) : '');
    if (!uid || (master && master !== row && hasSupersededPhotoBatch(master,row))) return '';
    const part = key => String(target[key] ?? target[key.toLowerCase()] ?? '').trim().toUpperCase();
    return JSON.stringify([uid, part('ITEMCODE'), part('LOCATIONCODE'), canonicalInventoryLot(target)]);
}

/** @param {object} [row] Current inventory evidence. @param {object|null} [note] Confirmed location note. @returns {number} Current matched photo quantity. */
function calculateLiveLocPhotoMatch(row = {}, note = null) {
    const number = (...values) => {
        for (const value of values) {
            if (value == null || String(value).trim() === '') continue;
            const parsed = Number(String(value).replace(/,/g, '').replace(/%$/, ''));
            if (Number.isFinite(parsed)) return Math.max(0, parsed);
        }
        return null;
    };
    const preferredOnHand = number(row.PTRONHAND, row.ptronhand, row.ON_HAND, row.on_hand, row.onhand, row.ONHAND, row.ptr_onhand, row.loc_on_hand);
    if (preferredOnHand === 0) return 0;
    const currentOnHand = [row.onhand, row.ONHAND, row.PTRONHAND, row.ptronhand, row.ptr_onhand, row.ON_HAND, row.on_hand, row.loc_on_hand].map(value => number(value)).find(value => value > 0) ?? 0;
    const available = number(row.available, row.AVAILABLE, row.PTRAVAILABLE, row.ptravailable, row.ptr_available, row.LOC_AVAILABLE, row.loc_available) ?? currentOnHand;
    const pct = number(note?.match_pct, note?.loc_match_pct, note?.LOC_MATCH_PCT, note?.MATCH_PCT, note?.MATCH, note?.match, row.LOC_MATCH_PCT, row.loc_match_pct, row.MATCH_PCT, row.match_pct, row.MATCH, row.match) ?? 0;
    const baseline = number(note?.eval_baseline_available, note?.EVAL_BASELINE_AVAILABLE, row.eval_baseline_available, row.EVAL_BASELINE_AVAILABLE) ?? Math.max(currentOnHand, available);
    const initial = number(note?.initial_loc_photo_match, note?.INITIAL_LOC_PHOTO_MATCH, row.initial_loc_photo_match, row.INITIAL_LOC_PHOTO_MATCH)
        ?? number(note?.initial_photo_match_qty, note?.INITIAL_PHOTO_MATCH_QTY, row.INITIAL_PHOTO_MATCH_QTY, row.initial_photo_match_qty)
        ?? number(...[note?.LOC_PHOTO_MATCH,note?.loc_photo_match,note?.LOC_MATCH_QTY,note?.loc_match_qty,row.LOC_PHOTO_MATCH,row.loc_photo_match,row.LOC_MATCH_QTY,row.loc_match_qty].filter(value => Number(value)>0))
        ?? Math.round(Math.min(100, pct) * baseline / 100);
    return Math.max(0, Math.min(available, initial - Math.max(0, baseline - available)));
}

/** @param {string} uid Physical master row UID. @returns {boolean} Whether that row has a detached write still in progress. */
function hasDetachedDrivePhotoWrite(uid) {
    for (const job of drivePhotoAttachments.values()) {
        if (job.identity.UNIQUE_ID === uid && job.running && job.commandRow?.__drivePhotoAbort) return true;
    }
    return false;
}

/** @param {object} item Current detail row. @param {string} prefix Evidence field prefix. @param {Blob} file Captured image. @returns {unknown} Queued upload result. */
function queueDetailRowPhoto(item, prefix, file) {
    assertPhotoMutationSurface(prefix);
    const normalized = String(prefix || '').trim().toLowerCase();
    if (!isQueuedDetailPhoto(normalized)) return globalThis.queueRowPhotoUpload(item,prefix,file);
    if (normalized === 'req-') {
        if (!canCurrentUserWorkRequestItem(item, 'photo')) return false;
        const owner = getRequestPhotoOwnerItem(item) || item;
        if (owner !== item) mergeRequestPhotoFields(item, owner);
        item = owner;
    }
    if (normalized !== 'req-' && canUnlockCompletedRow(item) && isProtectedSectionCompleted(normalized,item)) {
        void unlockCanonicalInventoryRow(item,normalized);
    }
    const fileName = buildInventoryRowPhotoFileName(item,file,{extension:'jpg'});
    return queueDrivePhotoAttachment(item,normalized,file,fileName);
}

const ROW_PHOTO_TRANSFER_RETRY_DELAYS = [300, 800];
const DETAIL_PHOTO_RETRY_DELAYS = [1000, 2500, 5000];
const ROW_PHOTO_SAVE_RETRY_DELAYS = [300, 800, 1500];

function isRetryablePhotoTransfer(error) {
    if (error?.name === 'AbortError' || ['REQUEST_ABORTED', 'DATASET_READ_SCOPE_CHANGED'].includes(error?.code)) return false;
    return isTransientPhotoUploadFailure(error) || Number(error?.status) === 544;
}

function isRetryableDetailPhotoTransfer(error) {
    if (error?.name === 'AbortError' || ['REQUEST_ABORTED', 'DATASET_READ_SCOPE_CHANGED'].includes(error?.code)) return false;
    const status = Number(error?.status);
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
    return (status >= 500 && status < 600) || isRetryablePhotoTransfer(error);
}

function isRetryablePhotoSave(error) {
    const status = Number(error?.status);
    const diagnostic = `${error?.code || ''} ${error?.message || ''}`;
    if ([401, 403].includes(status) || /abort|forbidden|not[ _-]found|identity.mismatch|unlock.required/i.test(diagnostic)) return false;
    return isRetryablePhotoTransfer(error) || [409, 423].includes(status)
        || /55P03|57014|40001|40P01|lock.not.available|lock(?:ing)? timeout|deadlock|could not (?:obtain|acquire) lock|serialization failure|row.locked|save.busy|version.conflict|drive.field.conflict|drive.row.stale/i.test(diagnostic);
}

function waitForRowPhotoRetry(delay) {
    return new Promise(resolve => setTimeout(resolve, delay));
}

async function retryPhotoOperation(job, operation, delays, isRetryable) {
    for (let attempt = 0; attempt <= delays.length && isCurrentDrivePhotoAttachment(job); attempt += 1) {
        try { return await operation(); }
        catch (error) {
            if (!isCurrentDrivePhotoAttachment(job) || attempt >= delays.length || !isRetryable(error)) throw error;
            if (delays[attempt]) await waitForRowPhotoRetry(delays[attempt]);
        }
    }
}

function resetPhotoAttachmentConflict(job, conflict) {
    if (!['DRIVE_FIELD_CONFLICT','DRIVE_ROW_STALE'].includes(conflict.code)) {
        showToast('Photo needs review','The row identity changed. Reopen the correct inventory row before retrying.',true);
        return false;
    }
    job.baseline = {...conflict.canonicalBaseline};
    job.commandRow = {...job.commandRow,LAST_UPDATED:conflict.canonicalSignature,__drivePhotoAttachment:true};
    setPhotoAliasFieldsForPrefix(job.commandRow, job.prefix, job.baseline.photo_link, job.baseline.photo_name);
    delete job.commandRow.__driveEvidenceIdempotencyKey;
    delete job.commandRow.__driveEvidenceIdempotencySignature;
    delete job.commandRow.__driveEvidenceConflict;
    job.payload = buildRowPhotoAppend(job);
    return true;
}

async function persistQueuedRowPhoto(job) {
    return retryPhotoOperation(job, () => {
        const conflict = job.commandRow?.__driveEvidenceConflict;
        if (conflict && !resetPhotoAttachmentConflict(job, conflict)) throw new Error('Photo row identity changed.');
        return globalThis.persistDrivePhotoAttachment(job);
    }, ROW_PHOTO_SAVE_RETRY_DELAYS, isRetryablePhotoSave);
}

function rowPhotoSaveKey(job) {
    if (job.prefix === 'eval-') return JSON.stringify([job.scope, 'eval-work', job.formFields.workId]);
    const locationKey = job.prefix === 'req-' ? inventoryPhotoLocationKey(job.item) : '';
    const masterUid = locationKey.startsWith('uid:') ? locationKey.slice(4) : '';
    return JSON.stringify([job.scope, masterUid || job.identity.UNIQUE_ID]);
}

async function enqueueRowPhotoSave(job, uploaded, persist = persistQueuedRowPhoto) {
    const key = rowPhotoSaveKey(job);
    const previous = drivePhotoSaveChains.get(key) || Promise.resolve();
    const saving = Promise.allSettled([previous, uploaded]).then(([, upload]) => {
        if (!isCurrentDrivePhotoAttachment(job)) return;
        if (upload.status === 'rejected') throw upload.reason;
        return job.mlReview?.id ? persistReviewedRowPhoto(job, persist) : persist(job);
    });
    drivePhotoSaveChains.set(key,saving);
    try { await saving; }
    finally {
        if (drivePhotoSaveChains.get(key) === saving) drivePhotoSaveChains.delete(key);
    }
}

function runRowPhotoAttachmentWithRetry(job) {
    const upload = () => job.upload ? undefined : uploadRowPhotoAttachment(job);
    if (job.prefix === 'dock-') return retryPhotoOperation(job, async () => {
        await upload();
        return enqueueRowPhotoSave(job, null, globalThis.persistDrivePhotoAttachment);
    }, [0], isTransientPhotoUploadFailure);
    if (!isQueuedDetailPhoto(job.prefix)) {
        return enqueueRowPhotoSave(job, retryPhotoOperation(job, upload, ROW_PHOTO_TRANSFER_RETRY_DELAYS, isRetryablePhotoTransfer));
    }
    const transfer = () => retryPhotoOperation(job, upload, DETAIL_PHOTO_RETRY_DELAYS, isRetryableDetailPhotoTransfer);
    const uploaded = runDetailPhotoTransfer(transfer);
    return enqueueRowPhotoSave(job, uploaded);
}

/** Register independent row appends for update and session safety. @param {string} id Pending photo ID. @returns {boolean} False after handling retry. */
function retryDrivePhotoAttachment(id) {
    const job = drivePhotoAttachments.get(id);
    if (!job || job.running || !isCurrentDrivePhotoAttachment(job)) return false;
    const conflict = job.commandRow?.__driveEvidenceConflict;
    if (conflict && !resetPhotoAttachmentConflict(job,conflict)) return false;
    if (!isPhotoMutationSurface(job.prefix,job.sourceView)) return false;
    prepareRowPhotoRetry(job);
    job.running = true;
    const run = runRowPhotoAttachmentWithRetry(job);
    job.promise = run;
    registerPendingPhotoUpload(job.item,job.prefix,run,isQueuedDetailPhoto(job.prefix));
    if (isQueuedDetailPhoto(job.prefix)) globalThis.protectCameraPhotoUpload?.(run);
    run.catch(error => {
        if (!isCurrentDrivePhotoAttachment(job)) return;
        setDrivePhotoAttachmentStatus(job,error?.code==='PHOTO_PAUSED' ? 'Queued' : 'Save failed');
        if (error?.code!=='PHOTO_PAUSED') showToast('Photo not saved',formatPhotoUploadErrorMessage(error),true);
    }).finally(() => { job.running = false; });
    return false;
}

function getScopedDetailRowPhotoJobs(item, prefix) {
    const uid = String(item?.UNIQUE_ID || item?.unique_id || '');
    return [...drivePhotoAttachments.values()].filter(job => uid && isCurrentDrivePhotoAttachment(job)
        && String(job.identity.UNIQUE_ID) === uid && (!prefix || job.prefix === prefix));
}

/** @param {object} item Captured evidence row. @param {string} [prefix] Evidence editor prefix. @returns {Promise[]} Current owner’s matching photo jobs. */
function getDetailRowPhotoUploadPromises(item, prefix = '') {
    return getScopedDetailRowPhotoJobs(item, prefix).map(job => job.promise).filter(Boolean);
}

/** @param {object} item Request row. @returns {string[]} Matching photo intent IDs owned by the active account. */
function getQueuedRequestPhotoIds(item) {
    return getScopedDetailRowPhotoJobs(item,'req-').map(job => job.id);
}

/** @param {object} item Captured evidence row. @param {string} [prefix] Evidence editor prefix. @returns {boolean} Whether matching jobs or pending previews remain. */
function hasUnsettledDetailRowPhotos(item, prefix = '') {
    return getScopedDetailRowPhotoJobs(item, prefix).length > 0
        || getPendingPhotoPreviewEntries(item, prefix).some(entry => entry.status !== 'Uploaded');
}
