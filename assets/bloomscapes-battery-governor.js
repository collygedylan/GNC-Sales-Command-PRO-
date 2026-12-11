function pauseBloomscapesInventoryUi() {
    if (typeof productionLiveSyncCoordinator==='undefined') return;
    productionLiveSyncCoordinator?.suspend();
    clearManagerApprovalLiveRefresh();
    clearReclassDeliveryPollTimer();
    stopBloomscapesJobBoardRefresh();
    cancelAnimationFrame(deferredCardPhotoHydrationFrame);
    clearTimeout(deferredCardPhotoHydrationIdleTimer);
    deferredCardPhotoHydrationFrame=0;
    deferredCardPhotoHydrationIdleTimer=0;
    deferredCardPhotoHydrationRoots.clear();
    deferredCardPhotoObserver?.disconnect();
    docksWriteControlObservers.forEach(observer=>observer.disconnect());
    docksWriteControlObservers.clear();
    abortBloomscapesCardThumbnails(document);
}
function resumeBloomscapesInventoryUi() {
    if (!currentUser) return;
    void window.BloomscapesBatteryGovernor.wake('battery-foreground');
    scheduleManagerApprovalLiveRefresh();
    startReclassDeliveryPolling();
    startBloomscapesJobBoardRefresh();
    updateDocksWriteControlGate();
    scheduleDeferredCardPhotoHydration();
}
/** @returns {void} Clears derived inventory caches after canonical farm publication. */
function pruneBloomscapesFarmInventoryCaches() {
    const caches=[taskScopedQueueItemsCache,taskHotStateCache,taskFilteredItemsCache,taskGenusOptionsCache,
        taskContSizeOptionsCache,taskLocationDetailStateCache,ncrApprovalTaskQueueCacheByView];
    caches.forEach(cache=>cache.clear());
    docksScopedItemsCache=null;
    docksScopedItemsCacheKey='';
    // The canonical farm publication replaces master arrays and indexes itself.
    // Release derived arrays from prior farms after that receipt, retaining drafts.
}
function bindBloomscapesBatteryRuntime() {
    window.BloomscapesBatteryGovernor.register('inventory-ui',{
        pause:pauseBloomscapesInventoryUi,
        resume:resumeBloomscapesInventoryUi
    });
    installBatteryLiveSyncRuntime();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',bindBloomscapesBatteryRuntime,{once:true});
else queueMicrotask(bindBloomscapesBatteryRuntime);
