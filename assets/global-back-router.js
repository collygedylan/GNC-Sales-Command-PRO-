/** @returns {void} Restores the mounted worksheet before the next paint. */
function restoreManagerBlockClearingScrollAfterRender() {
    const pending = managerBlockClearingDraftState.restore;
    if (!pending) return;
    managerBlockClearingDraftState.restore = null;
    if (getCurrentVisibleViewId() !== 'managers') return;
    if (activeHomeTab !== MANAGER_BLOCK_CLEARING_VIEW || getManagerBlockClearingViewKey() !== pending.key) return;
    const scroller = getMainAreaScrollTarget();
    if (!scroller) return;
    if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top: pending.scroll, behavior: 'instant' });
    else scroller.scrollTop = pending.scroll;
}

/** @returns {void} Synchronizes the global Back control after a modal transition. */
function syncGlobalModalBack() {
    updateGlobalBackButton();
}

/** @returns {void} Observes mounted modal visibility for Back navigation. */
function initializeModalBackNavigation() {
    let queued = false;
    const observer = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            syncGlobalModalBack();
        });
    });
    const options = {subtree:true,childList:true,attributes:true,attributeFilter:['class','style','open']};
    for (const modal of document.querySelectorAll('[id$="-modal"],dialog,[role="dialog"]')) observer.observe(modal, options);
    syncGlobalModalBack();
}

/** @returns {unknown} Result of dispatching Back to the active surface. */
function goBackUniversal() {
    if (typeof closeActiveModuleSubview === 'function' && closeActiveModuleSubview()) return false;
    const modalBack=getVisibleSecondaryBack(true);
    if (modalBack) { modalBack.click(); syncGlobalModalBack(); return false; }
    if (getManagerAssignedColumnState().editor) return closeManagerAssignedColumnFilter();
    const currentView=getCurrentVisibleViewId();
    if (isDrawerOpen()) { setMenuOpenState(false); updateGlobalBackButton(); return false; }
    if (currentView==='request' && activeReqTab==='projects' && backProjectLevel()) return false;
    if (currentView==='production' && backStudioTileWorkspace()) return false;
    if (currentView==='docks' && dockViewLevel>0) return backGlobalDocksSurface({restoreViewBack:restoreGlobalViewBack,currentView});
    if (typeof backBloomscapesActiveWorkBrowser==='function' && backBloomscapesActiveWorkBrowser()) return false;
    if (closeOpenInteractiveSurfaceForBack()) return false;
    if (['historical-requests','request-history'].includes(currentView)) {
        const archiveBack = document.querySelector('#view-' + currentView + ' [data-completed-archive-back]');
        if (archiveBack) { archiveBack.click(); return false; }
    }
    if (typeof backBloomscapesDockCreditVault==='function' && backBloomscapesDockCreditVault()) return false;
    if (currentView==='managers' && typeof backFromHomeProductionSchedule==='function'
        && backFromHomeProductionSchedule()) return false;
    if (typeof backBloomscapesDepartmentWorkspace==='function' && backBloomscapesDepartmentWorkspace(currentView)) return false;
    if (currentView==='managers') {
        const rosterBack=getVisibleSecondaryBack();
        if (rosterBack?.matches('[data-roster-back]')) {
            rosterBack.click();
            return false;
        }
        if (backFromRosterWorkspace()) return false;
        if (typeof backFromManagerHubTable==='function' && backFromManagerHubTable()) return false;
        if (typeof MANAGER_BLOCK_CLEARING_VIEW !== 'undefined' && activeHomeTab === MANAGER_BLOCK_CLEARING_VIEW
            && !getActiveBloomscapesUserDirectory()) return backManagerBlockClearing();
        return backGlobalManagersSurface({restoreViewBack:restoreGlobalViewBack,currentView});
    }
    const parent=Array.isArray(viewHistoryStack)?viewHistoryStack.at(-1):null;
    if (currentView==='drive' && driveViewLevel===0 && parent?.directDriveEntry && restorePreviousViewFromHistory()) return false;
    if (currentView==='bunch-note') return backGlobalBunchNoteSurface({restoreViewBack:restoreGlobalViewBack,currentView});
    if (window.SalesWorkspace?.back()) { updateGlobalBackButton(); return false; }
    if (globalThis.LocationCode.back()) { updateGlobalBackButton(); return false; }
    const handler=resolveGlobalBackSurface(currentView);
    const result=handler?.({restoreViewBack:restoreGlobalViewBack,currentView});
    if (result!==undefined) return result;
    if (currentView && currentView!=='home') {
        if (!restoreGlobalViewBack()) fastBackHome();
    }
    return false;
}

function backFromHomeProductionSchedule() {
    const origin=typeof quickAccessNestedBackState==='undefined' ? null : quickAccessNestedBackState;
    if (origin?.route!=='manager-production-schedule' || origin.origin!=='home'
        || origin.account!==String(currentUser || '').trim().toLowerCase()
        || activeHomeTab!==MANAGER_PRODUCTION_SCHEDULE_VIEW) return false;
    if (globalThis.GncNurseryTables?.back?.()) {
        updateGlobalBackButton();
        return true;
    }
    quickAccessNestedBackState=null;
    if (!restorePreviousViewFromHistory()) fastBackHome();
    return true;
}


/** @returns {boolean} Whether the active table was entered directly from the Managers dashboard. */
function backFromManagerHubTable() {
    const origin=typeof quickAccessNestedBackState!=='undefined' ? quickAccessNestedBackState : null;
    if (!origin?.table || origin.origin!=='managers' || origin.account!==currentUser ||
        origin.tab!==activeHomeTab || origin.table!==managerTableManagementSelection) return false;
    quickAccessNestedBackState=null;
    openManagersModules();
    return true;
}

function backFromRosterWorkspace() {
    if (activeHomeTab!=='table-management' || !document.documentElement.hasAttribute('data-agmetric-shadow')) return false;
    if (managerTableManagementSelection==='user-role-access') {
        openManagerTableManagement();
        quickAccessNestedBackState={account:currentUser,tab:activeHomeTab,origin:'home',parent:'roster'};
        updateGlobalBackButton();
        return true;
    }
    if (managerTableManagementSelection || quickAccessNestedBackState?.parent!=='roster'
        || quickAccessNestedBackState.account!==currentUser) return false;
    quickAccessNestedBackState=null;
    fastBackHome();
    return true;
}

function restoreGlobalViewBack() {
    const secondary=getVisibleSecondaryBack();
    if (secondary) { secondary.click(); updateGlobalBackButton(); return true; }
    return restorePreviousViewFromHistory();
}

function resolveGlobalBackSurface(view) {
    return {
        "tagging":backAgMetricTaggingSurface,
        "managers":backGlobalManagersSurface,
        "bunch-note":backGlobalBunchNoteSurface,
        "home":backGlobalHomeSurface,
        "building":backGlobalBuildingSurface,
        "detail":backGlobalDetailSurface,
        "drive":backGlobalDriveSurface,
        "crop-roll":backGlobalCropRollSurface,
        "tasks":backGlobalTasksSurface,
        "docks":backGlobalDocksSurface,
        "moves":backGlobalMovesSurface,
        "request":backGlobalRequestSurface,
        "chat":backGlobalChatSurface,
        "po-management":backGlobalPoManagementSurface,
        "av":backGlobalAvSurface,
        "review":backGlobalReviewSurface,
        "move-up":backGlobalMoveUpSurface,
        "shear-list":backGlobalShearListSurface,
        "production-workflow":backGlobalProductionWorkflowSurface,
        "weather-hold":backGlobalWeatherHoldSurface,
        "sales-inventory":backGlobalSalesInventorySurface,
        "hl-order":backGlobalHlOrderSurface,
    }[view];
}
