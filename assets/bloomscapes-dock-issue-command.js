const bloomscapesDockIssueCommands=new Set();

/** @returns {Promise<boolean>} Keeps the current Docks visit after the issue save. */
async function submitDockItemMistake() {
    if (!requireCurrentDocksWriteProof()) return false;
    if (getRoleAccessState().isRep) { showToast('View Only','Docks is view only for sales reps.',true); return false; }
    const input=readBloomscapesDockIssueInput();
    if (!input || bloomscapesDockIssueCommands.has(input.uid)) return false;
    const owner=getSupabaseReadIdentityScope();
    bloomscapesDockIssueCommands.add(input.uid);
    try {
        const command=await prepareBloomscapesDockIssue(input);
        if (!command || owner!==getSupabaseReadIdentityScope()) return false;
        showToast('Saving...','Updating dock issue...');
        await saveDockIssueStatusPayload(command.payload);
        if (owner!==getSupabaseReadIdentityScope()) return false;
        await saveDockIssueAllocationPayloads(command.payload,command.allocations,{parentAlreadySaved:true});
        await deleteBloomscapesDockIssueAllocations(command.issueUid,command.removed.map(row=>row.allocationUniqueId));
        if (owner!==getSupabaseReadIdentityScope()) return false;
        applyConfirmedBloomscapesDockIssue(command);
        invalidateDockStagePages();
        showToast('Success','Dock issue saved!');
    } catch (error) { if (owner===getSupabaseReadIdentityScope()) showToast('Save not confirmed',error.message,true); }
    finally { bloomscapesDockIssueCommands.delete(input.uid); }
    return false;
}

/** @returns {object|null} Validated issue fields. */
function readBloomscapesDockIssueInput() {
    const uid=normalizeDockIssueSourceUniqueId(document.getElementById('dock-mistake-uid').value);
    const text=document.getElementById('dock-mistake-text').value.toUpperCase().trim();
    const quantity=parseAppNumber(document.getElementById('dock-mistake-qty').value);
    const item=findDockMistakeSourceRowByUniqueId(uid,getDockIssueStatus(uid));
    if (!item || !text || quantity==null || quantity<=0) {
        showToast('Issue details required','Choose the Dock row and enter a note and positive quantity.',true);
        return null;
    }
    const selected=Array.from(dockMistakeSelectionUids).map(value=>String(value||'').trim()).filter(Boolean);
    if (dockMistakeCandidateRows.length && !selected.length) { showToast('Select Row','Choose a Drive Mode row for this mistake.',true); return null; }
    return {uid,text,quantity,item,selected,measurements:getDockMistakeModalMeasurementValues()};
}

/** @param {object} input Issue fields. @returns {Promise<object>} Report with confirmed photo. */
async function prepareBloomscapesDockIssue(input) {
    const pending = dockMistakeIssuePhotoPromise;
    if (pending && (!await pending || pending!==dockMistakeIssuePhotoPromise)) throw new Error('Review the issue photo before saving.');
    if (document.getElementById('dock-mistake-uid').value!==input.uid) throw new Error('The current order changed.');
    const payload=buildDockIssuePayloadFromRow(input.item,{issueNote:input.text,issueState:'open',sourceQty:input.quantity,
        ...input.measurements,issuePhotoLink:dockMistakeIssuePhotoLink,issuePhotoName:dockMistakeIssuePhotoName,
        includeIssuePhotoFields:!!dockMistakeIssuePhotoLink || dockIssuePhotoSchemaReady===true,
        includeIssueMeasurementFields:true});
    if (!payload) throw new Error('Dock issue identity could not be resolved.');
    return buildBloomscapesDockIssueCommand(input,payload);
}

/** @param {object} input Issue fields. @param {object} payload Report. @returns {object} Allocations and report. */
function buildBloomscapesDockIssueCommand(input,payload) {
    const issueUid=normalizeDockIssueSourceUniqueId(firstNonEmptyValue(payload.issue_source_unique_id,input.uid));
    const selected=new Set(input.selected);
    const removed=getDockIssueAllocations(issueUid).filter(row=>row && !selected.has(row.altMasterUniqueId));
    const candidates=new Map(dockMistakeCandidateRows.map(entry=>[
        String(firstNonEmptyValue(entry?.masterUniqueId,entry?.row?.UNIQUE_ID,'')),entry.row]));
    const allocations=input.selected.map(id=>{
        const row=candidates.get(id) || masterInventoryById.get(id);
        if (!row || !bloomscapesFarmRowIsVisible(row)) throw new Error('Choose an exact inventory row in the active farm.');
        return buildDockIssueAllocationPayload(issueUid,row,0);
    }).filter(Boolean);
    return {issueUid,payload,allocations,removed};
}

/** @param {object} command Saved report. @returns {void} Project the receipt. */
function applyConfirmedBloomscapesDockIssue(command) {
    cacheDockIssueStatus(command.issueUid,command.payload);
    command.allocations.forEach(row=>cacheDockIssueAllocation(row));
    command.removed.forEach(row=>removeDockIssueAllocationFromCache(row.allocationUniqueId));
    dockIssueDataLoaded=true;
    closeDockMistakeModal();
    refreshDockIssueUi('issue-save:'+command.issueUid);
}

/** @param {File} file Mobile photo. @returns {Promise<Blob>} Upright 1920px JPEG. */
async function prepareDockCapture(file) {
    const loaded = await loadDockIssuePhotoSource(file);
    try {
        const source = loaded.sourceImage;
        const scale = Math.min(1,1920/Math.max(source.width,source.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1,Math.round(source.width*scale));
        canvas.height = Math.max(1,Math.round(source.height*scale));
        canvas.getContext('2d',{alpha:false}).drawImage(source,0,0,canvas.width,canvas.height);
        const image = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.90));
        if (!image?.size) throw new Error('Unable to prepare Dock photo.');
        return image;
    } finally {
        loaded.cleanup?.();
    }
}

/** @param {Function} accept Scoped command. @returns {void} Open native camera during the tap. */
function captureDockImage(accept) {
    if (!requireCurrentDocksWriteProof() || getRoleAccessState().isRep || borrowedHelpPreview() || isBloomscapesDriveTour()) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture','environment');
    input.hidden = true;
    input.setAttribute('aria-label','Take Dock photo');
    document.body.append(input);
    const finish = ()=>{
        input.remove();
        window.finishCameraCapture();
    };
    input.oncancel = finish;
    input.onchange = ()=>{
        try {
            const file = input.files?.[0];
            if (file) window.protectCameraPhotoUpload(accept(file));
        } finally {
            finish();
        }
    };
    window.beginCameraCapture();
    try {
        input.click();
    } catch (error) {
        finish();
        showToast('Camera unavailable',error.message,true);
    }
}

/** @param {string} uid Physical order. @returns {object|undefined} Same authorized SOC row. */
function currentCameraOrder(uid) {
    return getBloomscapesDockBrowseSource().find(row=>dockStageUid(row)===uid);
}

/** @param {string} uid SOC identity. @returns {Function} Guard against account or farm changes during capture. */
function dockCaptureScope(uid) {
    const owner = getSupabaseReadIdentityScope();
    const farm = getBloomscapesFarm();
    return ()=>owner===getSupabaseReadIdentityScope() && farm===getBloomscapesFarm() && !!currentCameraOrder(uid);
}

/** @param {object} row Order. @returns {object|null} Exact physical inventory target only. */
function dockCaptureTarget(row) {
    if (!row || dockStageSuspended(row)) return null;
    const {inventory} = readDockOrderMetrics(row);
    if (!inventory?.UNIQUE_ID) return null;
    const lot = String(row.LOTCODE || row.lotcode || '').trim().toUpperCase();
    const actual = String(inventory.LOTCODE || inventory.lotcode || '').trim().toUpperCase();
    if (lot && actual!==lot && !actual.endsWith('.'+lot)) return null;
    if (!lot && row.__dockInventoryUid!==inventory.UNIQUE_ID && row.MASTER_UNIQUE_ID!==inventory.UNIQUE_ID) return null;
    return masterInventoryById.get(inventory.UNIQUE_ID);
}

/** @param {string} uid Order identity. @returns {void} Capture only against the current lot. */
function takeDockCardPhoto(uid) {
    const scoped = dockCaptureScope(uid);
    const target = dockCaptureTarget(currentCameraOrder(uid));
    if (!target || !canEditEvidenceWorkflow('lsn-',target,'docks')) {
        showToast('Dock photo','An editable, exact inventory lot is required.',true);
        return;
    }
    const current = ()=>scoped() && dockCaptureTarget(currentCameraOrder(uid))?.UNIQUE_ID===target.UNIQUE_ID;
    captureDockImage(async file=>{
        try {
            const image = await prepareDockCapture(file);
            if (!current()) return;
            await publishDockCardImage(target,image,current);
            scheduleDocksRender(0);
        } catch (error) {
            if (scoped()) showToast('Photo not saved',error.message,true);
        }
    });
}

/** @returns {void} Discard the current report attachment only. */
function removeDockReportImage() {
    resetDockMistakeIssuePhotoState();
}

/** @returns {void} Render attachment controls from the current report draft. */
function paintDockReportImage() {
    renderDockMistakeIssuePhotoPreview();
    const preview = document.getElementById('dock-mistake-photo-preview');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove photo';
    remove.onclick = removeDockReportImage;
    preview.append(remove);
    document.getElementById('dock-mistake-photo-button').textContent = dockMistakeIssuePhotoUploading ? 'Uploading…' : 'Retake photo';
}

/** @param {File} file Captured image. @param {Function} active Current draft check. @returns {Promise<boolean>} Attachment status. */
async function attachDockReportImage(file,active) {
    if (!active()) return false;
    removeDockReportImage();
    const url = URL.createObjectURL(file);
    const current = ()=>dockMistakeIssuePhotoPreviewUrl===url && active();
    dockMistakeIssuePhotoPreviewUrl = url;
    dockMistakeIssuePhotoUploading = true;
    paintDockReportImage();
    try {
        const image = await prepareDockCapture(file);
        if (!current()) return false;
        const photo = await uploadDockReportImage(image,current);
        if (!current()) return false;
        dockMistakeIssuePhotoLink = photo.publicUrl;
        dockMistakeIssuePhotoName = photo.fileName;
        dockMistakeIssuePhotoUploading = false;
        paintDockReportImage();
        return true;
    } catch (error) {
        if (current()) {
            removeDockReportImage();
            showToast('Photo not saved',error.message,true);
        }
        return false;
    }
}

/** @returns {void} Bind capture to the open issue, never to inventory. */
function takeDockIssuePhoto() {
    const field = document.getElementById('dock-mistake-uid');
    const uid = field.value;
    const scoped = dockCaptureScope(uid);
    const active = ()=>field.value===uid && scoped();
    captureDockImage(file=>{
        const pending = attachDockReportImage(file,active);
        if (active()) dockMistakeIssuePhotoPromise = pending;
        return pending;
    });
}

/** @param {HTMLElement} container Dock board. @returns {void} Install one handler per command surface. */
function mountDockCapture(container) {
    const issue = document.getElementById('dock-mistake-photo-button');
    if (issue) issue.onclick = takeDockIssuePhoto;
    if (container.dataset.dockCameraMounted) return;
    container.dataset.dockCameraMounted = 'mounted';
    container.addEventListener('click',event=>{
        const button = event.target.closest('[data-dock-camera]');
        if (!button) return;
        event.stopPropagation();
        takeDockCardPhoto(button.dataset.dockCamera);
    },true);
}
