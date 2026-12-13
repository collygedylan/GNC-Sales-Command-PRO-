function clearLogoutUpdateLocks() {
    expireAppUpdateRestore();
    window.clearCameraPhotoUploads?.();
    if (window.GncCameraState) {
        Object.assign(window.GncCameraState, { cameraCaptureInFlight: false, startedAt: 0, returnUntil: 0 });
        window.persistCameraCaptureState?.();
    }
    for (const timers of [pendingPhotoPersistTimers, pendingSharedPhotoMasterPersistTimers]) {
        for (const [key, timer] of Object.entries(timers)) {
            clearTimeout(timer);
            delete timers[key];
        }
    }
    pendingPhotoUploads.clear();
    for (const state of rowSaveCoordinatorState.values()) {
        state.pending?.resolve?.({ skipped: true, reason: 'logout' });
        state.pending = null;
    }
    rowSaveCoordinatorState.clear();
}
async function signOutLocal(auth) {
    if (!auth) return;
    const deadline = AbortSignal.timeout(1500);
    const elapsed = new Promise(resolve=>deadline.addEventListener('abort',resolve,{once:true}));
    const signOut = Promise.resolve().then(()=>auth.signOut({scope:'local'})).catch(()=>null);
    await Promise.race([signOut,elapsed]);
}

function clearLogoutBrowserState() {
    nativeAuthSessionActive = false;
    nativeAuthReadRequired = false;
    nativeAuthAccessToken = '';
    nativeAuthSessionUserId = '';
    nativeAuthSessionSnapshot = null;
    nativeAuthProfileRestorePending = false;
    clearNativeRoleAuthOwner();
    if (window.BunchNote) BunchNote.reset();
    window.BunchQueueShell?.reset();
    window.SalesWorkspace?.reset();
    window.GncNavigationPreferences?.reset?.();
    navigationPreferencesAccount = '';
    if (window.LocationCode) LocationCode.reset();
    try { localStorage.removeItem('gnc_supabase_auth_v1'); }
    catch { globalThis.safeIgnoreProbeError?.('logout-native-storage'); }
    try { sessionStorage.clear(); }
    catch { globalThis.safeIgnoreProbeError?.('logout-tab-storage'); }
    setMenuOpenState(false);
    resetLoginUiState(true);
}

/** Sign out and release the account's mounted views and cached authentication state. @returns {Promise<void>} */
async function performLogout() {
    if (hasExplicitLogoutMarker()) return;
    setExplicitLogoutMarker();
    window.dispatchEvent(new Event('agmetric:logout'));
    clearLogoutUpdateLocks();
    inventoryFieldCountingMode = false;
    destroyFieldCountingIsland();
    destroyCustomerRepMappingView();
    disposeAuraWidget();
    resetRequestRecipientDirectoryCache();
    invalidateNativeAuthRecovery();
    if (typeof resetProductionLiveSync === 'function') resetProductionLiveSync();
    if (typeof resetPoManagementInventoryState === 'function') resetPoManagementInventoryState();
    closeBloomscapesPendingOrders();
    globalThis.closeAvPhotoViewer?.({ restoreFocus: false });
    window.GncPhotoHistory?.clear();
    cancelAllDriveEvidenceSaves('logout');
    cleanupRealtime();
    clearChatBackgroundPoll();
    clearManualSyncStatusPoll();
    manualSyncStatusState = null;
    await signOutLocal(getSupabaseBrowserClient()?.auth);
    clearLogoutBrowserState();
}
