function batteryRuntimeError(error) {
    if (error?.name === 'AbortError' || ['REQUEST_ABORTED','DATASET_READ_SCOPE_CHANGED','FARM_SNAPSHOT_SCOPE_CHANGED'].includes(error?.code)) return;
    globalThis.reportHandledRuntimeIssue?.('battery_live_sync', error?.code || 'READ_FAILED', {error});
}

/** @param {MediaStreamConstraints} constraints Capture constraints. @returns {Promise<MediaStream>} Stream for the active session. */
async function requestBatteryMediaStream(constraints) {
    const governor = window.BloomscapesBatteryGovernor;
    const signal = governor.signal();
    if (!governor.visible()) throw new DOMException('Recording paused while hidden.', 'AbortError');
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (signal.aborted || !governor.visible()) {
        stream.getTracks().forEach(track => track.stop());
        throw new DOMException('Recording paused while hidden.', 'AbortError');
    }
    return stream;
}

async function checkBatteryActiveView({ signal }) {
    if (!currentUser || signal.aborted || !window.BloomscapesBatteryGovernor.visible()) return false;
    return runBatteryRevisionSync(signal);
}

function releaseInactiveCaptureStreams(hidden) {
    for (const media of document.querySelectorAll('video,audio')) {
        if (!media.srcObject?.getTracks) continue;
        if (!hidden && media.getClientRects().length && !media.closest('[hidden],.hidden')) continue;
        for (const track of media.srcObject.getTracks()) track.stop();
        media.srcObject = null;
    }
}

function pauseBatteryMedia() {
    if (document.hidden) releaseInactiveCaptureStreams(true);
    stopBloomscapesWalkie(true);
    for (const capture of [...bloomscapesRadioCaptures]) endBloomscapesTransmission(capture);
    void stopChatVoiceRecorderStream().catch(batteryRuntimeError);
    stopGrowerScoutRecorderStream();
    cancelInventoryGalleryFocus();
    clearTimeout(appSessionHousekeepingTimer);
    appSessionHousekeepingTimer = null;
    releaseBloomscapesCommAudio();
    suspendBloomscapesCommChirps();
    pauseBloomscapesCommunicationChannels();
}

async function resumeBatteryAuthRefresh() {
    if (!window.BloomscapesBatteryGovernor.visible()) return;
    const auth = getSupabaseBrowserClient()?.auth;
    await auth?.startAutoRefresh();
    if (!window.BloomscapesBatteryGovernor.visible()) await auth?.stopAutoRefresh();
}

function resumeBatteryMedia() {
    resumeDetailPhotoOutbox(true);
    void resumeBatteryAuthRefresh().catch(batteryRuntimeError);
    connectBatteryRealtime();
    if (nativeAuthSessionActive && currentUser) void connectBloomscapesRadioInbox(false).catch(batteryRuntimeError);
}

/** @returns {void} Connection and revision lifecycle installation. */
function installBatteryLiveSyncRuntime() {
    const governor = window.BloomscapesBatteryGovernor;
    governor.setWakeHandler(checkBatteryActiveView);
    subscribeBatteryRealtime('revision-pulse', queueBatteryRevisionEvents);
    installMandatoryWalkiePush();
    window.AgMetricLifecycle.subscribe(({type}) => {
        if (type !== 'view') return;
        releaseSavedDetailPreviewUrls();
        releaseInactiveCaptureStreams(false);
        resumeDetailPhotoOutbox(false);
    });
    governor.register('media', { pause: pauseBatteryMedia, resume: resumeBatteryMedia });
    governor.schedule('active-revision', signal => checkBatteryActiveView({ signal, reason: 'tick' }));
    window.addEventListener('gnc-user-access-change', () => void governor.wake('access'));
}

let detailOutboxFlight;
let restoredPhotoRows;

function resolveStoredPhotoRow(detail) {
    const {identity,master,source,prefix,sourceView} = detail;
    if (!identity?.UNIQUE_ID || !isPhotoMutationSurface(prefix,sourceView)) return null;
    if (prefix==='req-') {
        const row = findRequestRowByUniqueId(identity.UNIQUE_ID);
        if (row && !isSameDriveEvidenceLocation(row,identity,true)) return null;
        if (row && canonicalInventoryLinkedUid(row)!==master) return null;
        if (row && isDockSuspendDcRequestMirrorRow(row)!==Boolean(source)) return null;
        if (row && source && getDockSuspendDcRequestSourceUid(row)!==source) return null;
        const suspend = source ? {IS_SUSPEND_TAG:true,DOCK_SUSPEND_SOURCE_UID:source} : {};
        return row || {...identity,...suspend,MASTER_ID:master,SOURCE_TABLE:'ph_requests_pending'};
    }
    const row = masterInventoryById.get(identity.UNIQUE_ID);
    if (!row || !isSameDriveEvidenceLocation(row,identity,true)) return null;
    return canEditEvidenceWorkflow(prefix,row,sourceView) ? row : null;
}

function reattachStoredPreview(item,record) {
    const {prefix,id} = record.detailPhoto;
    const url = URL.createObjectURL(record.blob);
    const preview = createPendingPhotoPreview(item,prefix,url,record.fileName);
    if (!preview) {
        URL.revokeObjectURL(url);
        return null;
    }
    const original = preview.id;
    const fields = {id,clientPhotoId:id,status:'Queued',createdAt:record.createdAt};
    for (const bucket of getPhotoBucketKeysForItem(item,prefix)) {
        const slots = pendingPhotoPreviews.get(item.UNIQUE_ID+'::'+bucket) || [];
        for (const slot of slots) {
            if (slot.id===original) Object.assign(slot,fields);
        }
    }
    return Object.assign(preview,fields);
}

function restorePhotoRecord(record,owner,farm,scope) {
    const detail = record.detailPhoto;
    if (!detail?.id || record.ownerKey!==owner || detail.farm!==farm || record.acknowledged) return;
    const {id,prefix,identity,sourceView,formFields,prepared} = detail;
    if (record.blobId!=='detail:'+identity.UNIQUE_ID+':'+id || drivePhotoAttachments.has(id)) return;
    const item = resolveStoredPhotoRow(detail);
    if (!item) return;
    const decoded = decodeRequestBlobRecord(record);
    const preview = reattachStoredPreview(item,decoded);
    if (!preview) return;
    const file = decoded.blob;
    const optimizedPhoto = prepared ? {...prepared,blob:file} : null;
    drivePhotoAttachments.set(id,{id,prefix,identity,sourceView,formFields,scope,item,file,farm,preview,
        fileName:record.fileName,blobId:record.blobId,blobBackup:Promise.resolve(true),optimizedPhoto});
    retryDrivePhotoAttachment(id);
}

async function scanDetailPhotoOutbox(owner,farm,scope) {
    const db = await openDB();
    await new Promise((resolve,reject) => {
        const tx = db.transaction(REQUEST_BLOB_STORE,'readonly');
        const range = IDBKeyRange.bound('detail:','detail;',false,true);
        const request = tx.objectStore(REQUEST_BLOB_STORE).openCursor(range);
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error || Error('Photo recovery failed'));
        request.onsuccess = () => {
            if (!request.result || document.hidden || scope!==getSupabaseReadIdentityScope()) return;
            try { restorePhotoRecord(request.result.value,owner,farm,scope); }
            catch (error) { batteryRuntimeError(error); }
            request.result.continue();
        };
    });
}

/** @param {boolean} wake Retry after a reconnect. @returns {Promise<void>|undefined} Single scoped recovery. */
function resumeDetailPhotoOutbox(wake) {
    if (!currentUser || !nativeAuthSessionActive || document.hidden || navigator.onLine===false) return;
    if (detailOutboxFlight) return detailOutboxFlight;
    const owner = getRequestSubmissionOwnerKey();
    const scope = getSupabaseReadIdentityScope();
    if (!owner || !nativeAuthProfile?.id) return;
    if (!wake && restoredPhotoRows?.scope===scope && restoredPhotoRows.size===masterInventoryById.size) return;
    if (wake) retryFailedSeasonDrivePhotoAttachments();
    const size = masterInventoryById.size;
    detailOutboxFlight = scanDetailPhotoOutbox(owner,getBloomscapesFarm(),scope).then(() => {
        if (!document.hidden) restoredPhotoRows = {scope,size};
    }).catch(batteryRuntimeError).finally(() => { detailOutboxFlight = null; });
    return detailOutboxFlight;
}
