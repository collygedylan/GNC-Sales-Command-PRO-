
/** @returns {void} Bind shell shortcuts and the existing inventory tabs in order. */
function initializeInventoryAndDetailFastPressBindings() {
    mountBloomscapesViewportScaler();
    bindFastInvokeById('footer-menu-btn', 'toggleMenu', [], 'Menu');
    bindFastInvokeById('footer-sales-btn', 'switchView', ['sales'], 'Sales');
    bindFastInvokeById('footer-request-btn', 'switchView', ['request'], 'Que');
    bindFastInvokeById('footer-communication-btn', 'openBloomscapesComm', ['voice'], 'Push to Talk');
    bindFastInvokeById('footer-cart-btn', 'toggleCartPanel', [], 'Bloom Picker');
    bindFastInvokeById('sales-open-request', 'switchView', ['request'], 'Que');
    bindFastInvokeById('sales-open-tasks', 'switchView', ['tasks'], 'Task');
    bindFastInvokeById('sales-open-bloom-orders', 'openSalesOfficeView', [], 'Sales Office');
    bindFastInvokeById('sales-open-advertisement', 'switchView', ['advertisement'], 'Advertisement');
    bindFastInvokeById('qc-open-tasks', 'switchView', ['tasks'], 'Task');
    bindFastInvokeById('qc-open-request', 'switchView', ['request'], 'Que');
    bindFastInvokeById('production-open-take-back', 'switchView', ['take-back'], 'Take Back');
    bindFastInvokeById('production-open-84rd', 'open84RdInventoryView', [], '84 R.D');
    bindFastInvokeById('production-open-disease-pest', 'switchView', ['disease-pest'], 'Disease & Pest Management');
    bindFastInvokeById('production-open-tasks', 'switchView', ['tasks'], 'Task');
    bindFastInvokeById('production-open-request', 'switchView', ['request'], 'Que');
    bindFastInvokeById('inventory-open-tasks', 'switchView', ['tasks'], 'Task');
    bindFastInvokeById('inventory-open-drive', 'switchView', ['drive'], 'Drive Mode');
    bindFastInvokeById('inventory-open-po-management', 'switchView', ['po-management'], 'PO Management');
    bindFastInvokeById('inventory-open-request', 'switchView', ['request'], 'Que');
    bindFastInvokeById('inventory-open-inventory-office', 'openInventoryOfficeView', [], 'Inventory Office');
    bindFastInvokeById('inventory-open-docks', 'switchView', ['docks'], 'Docks');
    bindFastInvokeById('inventory-open-communication', 'switchView', ['communication'], 'Communication');
    bindFastInvokeById('inventory-open-av', 'switchView', ['av'], 'AV');
    bindFastInvokeById('inventory-open-bloom-orders', 'openSalesOfficeOrdersView', [], 'Bloom Picker Orders');
    bindFastInvokeById('inventory-open-weather-hold', 'switchView', ['weather-hold'], 'Weather & Hold Risk');
    bindFastInvokeById('custom-rep-btn', 'selectCustomRequestRepFromInput', [], 'Assign custom sales rep');
    bindFastInvokeById('request-customer-next-btn', 'processCustStep', [], 'Next: Item Details');
    bindFooterAndInventoryTabs();
}

/** @returns {void} Install the footer destinations and tab commands. */
function bindFooterAndInventoryTabs() {
    document.querySelectorAll('#bottom-nav [data-footer-view]').forEach((element) => {
        const viewId = String(element.getAttribute('data-footer-view') || '').trim();
        if (!viewId) return;
        bindFastPressTarget(element, 'invoke', viewId==='communication'?'openBloomscapesComm':'switchView', [viewId==='communication'?'voice':viewId], element.getAttribute('aria-label') || viewId);
    });
    bindFastInvokeById('tab-av-open', 'setAVTab', ['open'], 'Open Stock');
    bindFastInvokeById('tab-av-reserves', 'setAVTab', ['reserves'], 'My Reserves');
    bindFastInvokeById('tab-av-secondary-all', 'setAvSecondaryTab', ['all'], 'ALL Open Stock');
    bindFastInvokeById('tab-av-secondary-photos', 'setAvSecondaryTab', ['photos'], 'Photos');
    ['ALL','REQUEST_HISTORY','NON_SALEABLE_BUCKETS','S1','F1','U1','U2','U3','X','Y','Z'].forEach((tabId) => bindFastInvokeById(`rtab-${tabId}`, 'setReportTab', [tabId], `Report ${tabId}`));
    bindFastInvokeById('dock-mode-btn-docks', 'setDockViewMode', ['docks'], 'Docks');
    bindFastInvokeById('dock-mode-btn-mistakes', 'setDockViewMode', ['mistakes'], 'Mistake');
    bindFastInvokeById('dock-mode-btn-dropoff', 'setDockViewMode', ['dropoff'], 'Drop Off');
    bindFastInvokeById('sales-office-tab-orders', 'setSalesOfficeTab', ['orders'], 'Bloom Picker Orders');
    bindFastInvokeById('sales-office-tab-season', 'setSalesOfficeTab', ['season'], 'Season Sales Notes');
    bindFastInvokeById('sales-office-bloomscapes-pending', 'openBloomscapesPendingOrders', [], 'BloomScapes Pending');
    bindFastInvokeById('moves-tab-main', 'setMovesTab', ['main'], 'Location Move Main');
    bindFastInvokeById('moves-tab-office', 'setMovesTab', ['office'], 'Location Move Inventory Office');
    bindFastInvokeById('tab-drive-name', 'setDriveTab', ['name'], 'COMMONNAME');
    bindFastInvokeById('tab-drive-loc', 'setDriveTab', ['loc'], 'LOCATION');
    bindFastInvokeById('tab-drive-card', 'setDriveTab', ['card'], 'CARD');
    bindFastInvokeById('tab-drive-hold', 'setDriveTab', ['hold'], 'Reports');
    bindFastInvokeById('tab-review-name', 'setReviewBrowseMode', ['item'], 'COMMONNAME');
    bindFastInvokeById('tab-review-loc', 'setReviewBrowseMode', ['block'], 'LOCATION');
    bindFastInvokeById('tab-review-card', 'setReviewBrowseMode', ['card'], 'CARD');
    bindFastInvokeById('tab-move-up-name', 'setMoveUpBrowseMode', ['item'], 'COMMONNAME');
    bindFastInvokeById('tab-move-up-loc', 'setMoveUpBrowseMode', ['block'], 'LOCATION');
    bindFastInvokeById('tab-move-up-card', 'setMoveUpBrowseMode', ['card'], 'CARD');
}

/** @param {Event|null} event Filter activation. @returns {void} Dispatch one eligible touch or click. */
function handleIosTaskFilterTriggerEvent(event = null) {
    const trigger = event?.target?.closest?.('[data-ios-task-filter-trigger]');
    if (!trigger || getCurrentVisibleViewId() !== 'tasks' || !shouldUseIosStandaloneTaskFilterSheet()) return;
    const kind = normalizeIosTaskFilterSheetKind(trigger.getAttribute('data-ios-task-filter-trigger'));
    if (!kind) return;
    const eventType = String(event.type || '').toLowerCase();
    if (eventType === 'pointerdown') {
        const pointerType = String(event.pointerType || '').toLowerCase();
        if (pointerType && pointerType !== 'touch' && pointerType !== 'pen') return;
    }
    const passiveStartEvent = eventType === 'pointerdown' || eventType === 'touchstart';
    const now = Date.now();
    const actionKey = `task-filter:${kind}`;
    if (iosTaskFilterLastTriggerKey === actionKey && now - iosTaskFilterLastTriggerAt < 450) {
        if (!passiveStartEvent && event.cancelable) event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        return;
    }
    iosTaskFilterLastTriggerKey = actionKey;
    iosTaskFilterLastTriggerAt = now;
    if (!passiveStartEvent && event.cancelable) event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    openIosTaskFilterSheet(kind);
}

/** @param {HTMLElement} drawer Application menu. @param {HTMLElement} overlay Backdrop. @returns {void} Prepare current menu actions. */
function prepareBloomscapesMenu(drawer, overlay) {
    if (typeof mountBloomscapesStaticBody === 'function') mountBloomscapesStaticBody('side-drawer');
    if (typeof mountBloomscapesDockDrawerLinks === 'function') mountBloomscapesDockDrawerLinks(drawer);
    if (typeof syncRoleAccessUi === 'function') syncRoleAccessUi();
    syncGoogleScriptButton();
    syncInventoryLayoutDrawer(drawer);
    void refreshBloomscapesBorrowedRoutes();
    drawer.classList.remove('hidden');
    overlay.classList.remove('hidden');
    overlay.style.display = '';
}
