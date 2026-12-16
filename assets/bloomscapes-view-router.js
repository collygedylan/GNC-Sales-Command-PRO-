const agMetricRebuildableLists = {
    __proto__:null,drive:['#drive-content','master'],av:['#av-content','master'],docks:['#docks-content','soc'],
    request:['#request-content','master']
};

function hasUnsubmittedViewInput(root) {
    if (root.querySelector('dialog[open],[contenteditable="true"],[aria-busy="true"]')) return true;
    return [...root.querySelectorAll('form input,form select,form textarea')].some(control=>{
        if (control.matches('select')) return [...control.options].some(option=>option.selected!==option.defaultSelected)
            && (control.selectedIndex!==0 || [...control.options].some(option=>option.defaultSelected));
        if (control.matches('[type="checkbox"],[type="radio"]')) return control.checked!==control.defaultChecked;
        return control.value!==control.defaultValue;
    });
}

/** @param {string} view Route. @returns {WeakMap|undefined} Only master inventory lists expire on revision. */
function inventoryListParking(view) {
    return agMetricRebuildableLists[view]?.[1]==='master' ? canonicalParkedWindows() : undefined;
}

/** @param {Element} root Hidden view. @param {string} view Route. @returns {boolean} Whether results were retired. */
function releaseAgMetricProjection(root,view) {
    if (view==='request' && !['suspend-tag','pending'].includes(activeReqTab)) return false;
    const [selector,dataset]=agMetricRebuildableLists[view] || [];
    const list=selector && root.querySelector(selector);
    if (!list?.firstChild || !isDatasetLoaded(dataset,'full') || hasUnsubmittedViewInput(list)) return false;
    if (list.contains(document.activeElement)) return true;
    if (list.querySelector('dialog,[role="dialog"],form,textarea,[contenteditable="true"]')) return true;
    if (list.matches('[data-list-window]') || list.querySelector('[data-list-window]')) {
        syncListWindows(root,true,inventoryListParking(view));
        delete list.dataset.driveRenderKey;
        markViewDirty(view);
        return true;
    }
    if (view==='request') {
        completedPendingRequestRender = null;
        list.__pendingRequestStage = null;
        delete list.dataset.requestRenderKey;
    }
    const options = list.__gncCardWindow?.options;
    if (options) canonicalParkedWindows()?.set(root,options);
    list._avCardWindow?.observer?.disconnect();
    if (list._avCardWindow) list._avCardWindow = null;
    if (list.querySelector('[data-daily-update-scroll]')) dailyUpdateWindows.delete(list);
    releaseBloomscapesScrollWindows(list);
    releaseUnmountedDeferredCardPhotos(list);
    setContainerHtml(list,'');
    delete list.dataset.driveRenderKey;
    markViewDirty(view);
    return true;
}

/** @param {string} view Primary route. @returns {boolean} Only mounted card lists may be reclaimed. */
function hasDisposableCards(view) {
    return Boolean(agMetricRebuildableLists[view]) || ['grower-inspections','reclass'].includes(view);
}

/** @param {Element} root Departing shell. @param {string} view Prior route. @returns {boolean} Preserve in-flight loads and readiness markers. */
function projectionBusy(root,view) {
    const keys = view==='request' ? ['master','requests','suspendTag'] : [agMetricRebuildableLists[view]?.[1] || 'master'];
    if (root.querySelector('[aria-busy="true"],[data-render-ui-state="loading"],[data-loading="true"],[data-ready="false"]')) return true;
    if (typeof datasetLoadState==='undefined') return false;
    return keys.some(key => datasetLoadState[key]?.fullPromise || datasetLoadState[key]?.initialPromise);
}

/** @param {string} view Departed view. @returns {boolean} Whether this owner retired its mounted projection. */
function releaseAgMetricViewMemory(view) {
    if (!nativeAuthSessionActive || !usesScopedProductionSoc() || !hasDisposableCards(view)) return false;
    const root=getViewElementById(view);
    if (!root?.classList.contains('hidden') || projectionBusy(root,view)) return false;
    if (agMetricRebuildableLists[view]) return releaseAgMetricProjection(root,view);
    if (hasUnsubmittedViewInput(root) || !root.querySelector('[data-list-window]')) return false;
    syncListWindows(root,true);
    return true;
}

/** @param {Element} root Visible view. @param {string} view Route. @returns {void} Restore a bounded first paint without fetching. */
function restoreInventoryWindow(root,view) {
    const parked = canonicalParkedWindows();
    const saved = parked?.get(root);
    if (!saved) return;
    parked.delete(root);
    const list = root.querySelector(agMetricRebuildableLists[view][0]);
    if (!list || list.firstChild) return;
    if (!saved.isCurrent()) return;
    window.GncCardWindow.mount(list,{...saved,initialRows:1});
    setContainerRenderSignature(list,saved.signature);
    setContainerUiState(list,'content');
}

/** @param {string} view Entering route. @param {HTMLElement} root Mounted shell. @returns {void} Restores only parked cards. */
function repaintAgMetricDepartedList(view,root) {
    if (!nativeAuthSessionActive || !usesScopedProductionSoc() || !hasDisposableCards(view)) return;
    syncListWindows(root,false,inventoryListParking(view));
    restoreInventoryWindow(root,view);
}

/** @param {string} viewId Active route. @param {boolean} forceReset Reset view state. @param {boolean} forceRender Render even when warm. @param {boolean} syncHeader Synchronize the header immediately. @returns {void} Renders the current view. */
function renderViewContent(viewId, forceReset = false, forceRender = false, syncHeader = false) {
    if (renderFieldTaggingView(viewId) || viewId.startsWith('department-') && renderAgMetricDepartmentHub(viewId) || renderInventoryHubRoute(viewId)) {
        Object.assign(ensureViewRenderState(viewId),{initialized:true,dirty:false});
        syncGlobalHeaderChrome({reason:'inventory-hub',force:syncHeader});
        return;
    }
    const changedView = activateViewContentOwners(viewId,forceReset);
    const state = ensureViewRenderState(viewId);
    if (typeof syncPhWaterRefresh === 'function') syncPhWaterRefresh();
    if (!forceReset && !forceRender && state.initialized && !state.dirty) {
        if (changedView && ['messages','push-to-talk'].includes(viewId)) renderBloomscapesMessagesView(viewId);
        renderBloomscapesPhotoAiWorkspace(viewId);
        renderBloomscapesDispatchWorkspaces(viewId);
        mountBloomscapesFieldBorrowing(viewId);
        mountBloomscapesInventoryBrowse(viewId);
        if (viewId==='drive') mountBloomscapesDrivePhotoAiBadges();
        syncGlobalHeaderChrome({reason:syncHeader ? 'view-switch:'+viewId : 'view-content-ready',force:syncHeader});
        incrementInternalPerfCounter('warmViewReuseHits');
        if(changedView)scheduleDeferredCardPhotoHydration(document.getElementById('view-'+viewId));
        return;
    }
    const renderStartedAt = beginInternalPerfMeasure();

    if (!renderBloomscapesPhotoAiWorkspace(viewId) && !renderBloomscapesDispatchWorkspaces(viewId) && !renderBloomscapesNativeSalesOffice(viewId) && !renderBloomscapesMessagesView(viewId) && !renderBloomscapesDepartmentWorkspace(viewId) && !renderCoreAppView(viewId, state, forceReset) && !renderRequestAndWorkspaceView(viewId, state, forceReset) && !renderHubAppView(viewId)) {
        renderAuxiliaryAppView(viewId, state, forceReset);
    }

    if (viewId==='office') mountBloomscapesOrderDocuments(document.getElementById('view-office'),'office');
    mountBloomscapesFieldBorrowing(viewId);
    mountBloomscapesInventoryBrowse(viewId);
    if (viewId==='drive') mountBloomscapesDrivePhotoAiBadges();
    syncGlobalHeaderChrome({reason:syncHeader ? 'view-switch:'+viewId : 'view-content-ready',force:syncHeader});
    state.initialized = true;
    state.dirty = false;
    scheduleIosPhoneTaskStyleModuleFlowCleanup(viewId, `render:${viewId}`, { resetScroll: false });
    recordInternalPerfDuration('viewRenderDurations', renderStartedAt, viewId || 'unknown');
    reportPerformanceHealthEvent('view_render', 'rendering', getAdaptivePerfElapsedMs(renderStartedAt), { reason: viewId || 'unknown' });
}

let bloomscapesThumbnailView='';

function activateViewContentOwners(viewId,forceReset) {
    mountBloomscapesDepartmentShortcuts(viewId);
    refreshModulePickersOnEntry(viewId);
    mountBloomscapesCalendarShell(viewId);
    syncBloomscapesCommLifecycle(viewId);
    detachInactiveBloomscapesReceivingPanels(viewId);
    const changedView=bloomscapesThumbnailView!==viewId;
    if (changedView || forceReset) {
        activateBloomscapesDocksWorkspace(viewId);
        activateBloomscapesBorrowedField(viewId);
    }
    if (forceReset || changedView) abortBloomscapesCardThumbnails(document);
    bloomscapesThumbnailView=viewId;
    return changedView;
}

function renderBloomscapesDispatchWorkspaces(viewId) {
    if (viewId==='shipping') { renderPhShipping(); return true; }
    if (viewId==='time-cards') {renderBloomscapesTimeCards();return true;}
    return renderBloomscapesBorrowedField(viewId) || renderBloomscapesDocksWorkspace(viewId);
}


/** @param {string} viewId Current route. @param {string} previous Prior route. @returns {HTMLElement|null} Visible primary view. */
function mountBloomscapesPrimaryView(viewId, previous) {
    const target = getViewElementById(viewId);
    if (!target) return null;
    for (const id of getPrimaryViewIds()) {
        const node = getViewElementById(id);
        if (node) node.classList.toggle('hidden', id !== viewId);
    }
    target.hidden = false;
    if (target.style.display === 'none') target.style.removeProperty('display');
    if (viewId !== previous) {
        if (viewId==='inventory' || viewId==='block-walks') markViewDirty(viewId);
        if (releaseFieldTaggingView(previous)) markViewDirty(previous);
        else if (nativeAuthSessionActive && usesScopedProductionSoc()) releaseAgMetricViewMemory(previous);
        else releaseBloomscapesInactiveList(previous);
        repaintAgMetricDepartedList(viewId,target);
        observeBloomscapesFilterViewport(target);
        observeBloomscapesPhotoView(target);
    }
    return target;
}

function releaseBloomscapesInactiveList(viewId) {
    const dispatch = ['pull-tags','mistake-fix','traffic-office'].includes(viewId);
    const hosts = {drive:'drive-content',av:'av-content',docks:'docks-content',request:'request-content'};
    const root = dispatch ? getViewElementById(viewId) : document.getElementById(hosts[viewId] || '');
    if (!root?.firstChild || !nativeAuthSessionActive) return;
    if (viewId==='docks' && getContainerRenderSignature(root)) return;
    if (!dispatch && root.querySelector('form,textarea,input:not([type="checkbox"]):not([type="hidden"]),[contenteditable="true"]')) return;
    if (viewId==='request' && !['suspend-tag','pending'].includes(activeReqTab)) return;
    if (!dispatch && !isDatasetLoaded('master','full')) return;
    setContainerHtml(root,'');
    markViewDirty(viewId);
}

function observeBloomscapesFilterViewport(root) {
    const observer = mobileExcelFilterViewportObserver;
    if (!observer?.observe || !root) return;
    observer.disconnect();
    observer.observe(root, {subtree:true, childList:true, attributes:true, attributeFilter:['class']});
    observer.observe(document.body, {attributes:true, attributeFilter:['class']});
}

function decorateBloomscapesAddedImages(records) {
    for (const record of records) {
        for (const node of record.addedNodes) {
            if (node.nodeType===1 && !node.closest('[data-manager-assigned-desktop-table],[data-manager-assigned-mobile-list]')) ensurePhotoTakenDateBadges(node);
        }
    }
}

function observeBloomscapesPhotoView(root) {
    if (!root || typeof MutationObserver !== 'function') return;
    bloomscapesPhotoViewObserver?.disconnect();
    bloomscapesPhotoViewObserver ||= new MutationObserver(decorateBloomscapesAddedImages);
    bloomscapesPhotoViewObserver.observe(root, {childList:true, subtree:true});
    ensurePhotoTakenDateBadges(root);
}

/** @returns {void} Observes photo metadata for the mounted view. */
function initializePhotoTakenDateBadgeObserver() {
    observeBloomscapesPhotoView(document.getElementById('view-'+(document.body?.dataset.currentView || 'home')));
    document.addEventListener('load',event=>{
        const image=event.target;
        if (image?.tagName==='IMG' && !image.closest('#view-wrapper')) ensurePhotoTakenDateBadges(image);
    },true);
}

var bloomscapesPhotoViewObserver;

/** @returns {void} Keeps mobile controls inside the visible viewport. */
function initializeMobileExcelFilterViewportSafety() {
    if (mobileExcelFilterViewportObserver) return;
    const isFilterInteractionTarget = (target = null) => !!(target && target.closest && target.closest('.excel-filter-panel, .task-top-control-shell, .drive-filter-shell, .av-filter-shell'));
    const schedule = (reason = 'filter-viewport') => scheduleMobileExcelFilterViewportSync(reason);
    const scheduleForEvent = (reason = 'filter-event', event = null) => {
        if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) return schedule(reason);
        if (event && isFilterInteractionTarget(event.target)) return schedule(reason);
        return false;
    };
    if (typeof MutationObserver !== 'undefined') {
        mobileExcelFilterViewportObserver = new MutationObserver((records) => {
            if (isMobileExcelFilterMutationRelevant(records)) schedule('mutation');
        });
        observeBloomscapesFilterViewport(document.getElementById('view-'+(document.body?.dataset.currentView || 'home')));
    } else {
        mobileExcelFilterViewportObserver = { legacy: true };
    }
    window.addEventListener('resize', () => {
        if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) schedule('window-resize');
    }, { passive: true });
    window.addEventListener('orientationchange', () => {
        if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) schedule('orientation');
    }, { passive: true });
    document.addEventListener('scroll', () => {
        if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) schedule('scroll');
    }, true);
    document.addEventListener('focusin', (event) => {
        if (event && event.target && isMobileFilterEntryTarget(event.target)) schedule('filter-focus');
    }, true);
    document.addEventListener('pointerdown', (event) => {
        if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) setTimeout(() => scheduleForEvent('pointerdown', event), 0);
        else scheduleForEvent('pointerdown', event);
    }, true);
    document.addEventListener('click', (event) => {
        if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) setTimeout(() => scheduleForEvent('click', event), 0);
        else scheduleForEvent('click', event);
    }, true);
    observeMobileFilterVisualViewport(schedule);
}

function observeMobileFilterVisualViewport(schedule) {
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => {
            if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) schedule('visual-resize');
        }, { passive: true });
        window.visualViewport.addEventListener('scroll', () => {
            if (document.body && document.body.classList.contains('mobile-excel-filter-panel-open')) schedule('visual-scroll');
        }, { passive: true });
    }
}

/** @returns {string[]} Primary route IDs. */
function getPrimaryViewIds() {
    return ['home', 'inventory', 'block-walks', 'tagging', 'traffic', ...agMetricDepartmentRoutes(), ...TRACKED_VIEW_IDS, 'detail'];
}
