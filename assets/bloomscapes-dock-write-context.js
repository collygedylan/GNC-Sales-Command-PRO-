function hasBloomscapesDockWriteContext() {
    if (!nativeAuthSessionActive || !nativeAuthProfile?.id || hasConfirmedCurrentAccountRevocation()) return false;
    if (!bloomscapesFarmState.confirmed || bloomscapesFarmState.busy || bloomscapesFarmState.owner!==String(currentUser)) return false;
    if (nativeAuthProfile.username!==currentUser || bloomscapesFarmState.readyFarm!==getBloomscapesFarm()) return false;
    return canAccessView('docks');
}
/** Check whether the current session can publish changes to Docks. @param {string} actionLabel @returns {boolean} */
function requireCurrentDocksWriteProof(actionLabel = 'saving Docks changes') {
    if (hasBloomscapesDockWriteContext()) return true;
    const view = getCurrentVisibleViewId();
    if (['production','shipping','pull-tags'].includes(view) && document.querySelector('[data-ph-pull-work]')) {
        showToast('Dock changes','Confirm the active Dock account and farm before saving.',true);
        return false;
    }
    if (!canUseProductionLiveSync() || (view !== 'docks' && !(view === 'detail' && activeDetailSourceView === 'docks'))) return true;
    return requireCurrentProductionLiveSyncProof(actionLabel);
}
/** Refresh the write controls using the current Docks synchronization proof. @returns {void} */
function updateDocksWriteControlGate() {
    const view = getCurrentVisibleViewId();
    const isDocks = view === 'docks' || (view === 'detail' && activeDetailSourceView === 'docks');
    const verified = !isDocks || !canUseProductionLiveSync() || hasBloomscapesDockWriteContext() || hasCurrentProductionLiveSyncProof();
    docksWriteControlsVerified = verified;
    const roots = ['docks-content', 'view-detail', 'dock-info-modal', 'dock-mistake-modal', 'dock-mistake-detail-modal', 'dock-allocation-modal']
        .map((id) => document.getElementById(id)).filter(Boolean);
    roots.forEach((root) => {
        applyDocksWriteProofToNode(root, verified);
        observeBloomscapesDockControls(root,isDocks);
    });
    if (!isDocks) {
        docksWriteControlObservers.forEach(observer => observer.disconnect());
        docksWriteControlObservers.clear();
    }
}


function observeBloomscapesDockControls(root,isDocks) {
    if (!isDocks || typeof MutationObserver!=='function' || docksWriteControlObservers.has(root)) return;
    const observer=new MutationObserver(applyBloomscapesDockControlMutations);
    observer.observe(root,{childList:true,subtree:true});
    docksWriteControlObservers.set(root,observer);
}

function applyBloomscapesDockControlMutations(records) {
    for (const record of records) {
        for (const node of record.addedNodes) applyDocksWriteProofToNode(node,docksWriteControlsVerified);
    }
}

/** @param {object} state Visit. @param {object} input Command or revision. @returns {Promise<object>} Authenticated receipt. */
async function shippingRequest(state,input) {
    if (borrowedHelpPreview() || state!==shippingWorkspace() || !usesScopedProductionSoc()) throw Error('Check signed Shipping access');
    const {client,owner}=await requireBloomscapesSession();
    if (state!==shippingWorkspace()) throw Error('Shipping account changed');
    const result=await client.rpc('prod_shipping218',{p_farm:state.farm,p_input:input}).abortSignal(AbortSignal.timeout(8500));
    await requireBloomscapesOwner(owner);
    if (state!==shippingWorkspace()) throw Error('Shipping farm changed');
    const data=bloomscapesData(result);
    if (input.history) return data;
    if (data.farm!==state.farm || data.actor!==currentUser) throw Error('Shipping receipt scope mismatch');
    return data;
}
