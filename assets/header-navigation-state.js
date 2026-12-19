let blockWalkHeaderBackPlacement = null;

function placeBlockWalkHeaderBack(button,modalBack) {
    const header = modalBack?.closest('dialog.block-walk-dialog[open]')?.querySelector('header');
    if (header) {
        if (!blockWalkHeaderBackPlacement) {
            const anchor = document.createComment('Global Back placement');
            button.before(anchor);
            blockWalkHeaderBackPlacement = {anchor,button};
        }
        if (button.parentElement!==header) header.prepend(button);
    } else if (blockWalkHeaderBackPlacement) {
        blockWalkHeaderBackPlacement.anchor.replaceWith(button);
        blockWalkHeaderBackPlacement = null;
    }
    return Boolean(header);
}

/** @param {object} backState Current navigation and modal state. @returns {object} Header title, Back and search presentation. */
function getGlobalHeaderChromeState(backState = getGlobalBackState()) {
    const currentView = backState.currentView;
    if (currentView === 'drive') syncBloomscapesDriveTourView();
    clearBloomscapesDriveModuleSearch(currentView);
    mountBloomscapesViewSearch(currentView);
    const baseMeta = AMAZON_HEADER_META[currentView] || { title: formatGlobalHeaderTitle(currentView) };
    const meta = currentView === 'moves' && activeMovesTab === 'office'
        ? { eyebrow: 'Location Move', title: 'Inventory Office' }
        : baseMeta;
    const moduleTitle = bloomscapesDepartmentTitle(currentView)
        || (currentView === 'managers' ? bloomscapesWorkflowTab(activeHomeTab)?.label : '');
    const resolvedTitle = moduleTitle || meta.title || formatGlobalHeaderTitle(currentView);
    const showHomeBack = currentView === 'home' && backState.showBack;
    const po=document.getElementById('view-'+currentView)?.querySelector('[data-bloomscapes-workflow="bloomscapes-replenishment"]');
    const searchContainerId = po && !po.closest('[hidden],.hidden') ? getBloomscapesPoHeaderSearch(po) : currentView === 'tasks'
        ? (shouldShowTaskHeaderSearch() ? GLOBAL_HEADER_SEARCH_CONFIG.tasks : '')
        : GLOBAL_HEADER_SEARCH_CONFIG[currentView];
    const searchContainer = getBloomscapesDriveModuleSearch(currentView)
        || (searchContainerId ? document.getElementById(searchContainerId) : null);
    if (searchContainer) ensureHeaderSearchPlaceholder(searchContainer);
    const searchVisible = !!(searchContainer && !searchContainer.classList.contains('hidden'));
    return {
        currentView,
        meta,
        resolvedTitle,
        showHomeBack,
        searchContainerId: searchContainer?.id || searchContainerId,
        searchContainer,
        searchVisible,
        signature: [
            currentView,
            resolvedTitle,
            showHomeBack ? 'home-back' : 'no-home-back',
            cartPanelOpen ? 'cart-open' : 'cart-closed',
            bloomShareMenuOpen ? 'share-open' : 'share-closed',
            bloomCropUpdateModalOpen ? 'crop-update-open' : 'crop-update-closed',
            searchContainer?.id || 'no-search',
            searchVisible ? 'search-visible' : 'search-hidden',
            currentUserDisplay || currentUser || 'User',
            APP_VERSION
        ].join('|')
    };
}


/** @param {object} state Current view and Back state. @returns {void} Updates the visible Back control. */
function applyGlobalBackState(state) {
    const { currentView, modalBack, showBack } = state;
    syncHeaderBloomPlacement(currentView);
    const body = document.body;
    if (body) body.classList.toggle('global-back-active', showBack);
    if (body && (body.dataset.currentView !== currentView || !body.classList.contains(`current-view-${currentView}`)
        || (currentView !== 'home' && body.classList.contains('current-view-home')))) {
        syncCurrentViewBodyClass(currentView);
    }
    syncHeaderBackSearchRow(showBack);
    const legacyBack = document.getElementById('global-back-btn');
    if (legacyBack) legacyBack.classList.toggle('hidden', !showBack);
    const button = document.getElementById('global-header-inline-back') || blockWalkHeaderBackPlacement?.button;
    if (!button) return;
    const insideBlockWalk = placeBlockWalkHeaderBack(button,modalBack);
    if (insideBlockWalk || !modalBack || typeof button.showPopover !== 'function') {
        try {
            if (button.hasAttribute('popover') && button.matches(':popover-open') && typeof button.hidePopover === 'function') button.hidePopover();
        } catch { globalThis.reportHandledRuntimeIssue?.("applyGlobalBackState", 'HANDLED_OPERATION_FAILURE'); }
        button.removeAttribute('popover');
    }
    const homeBack = currentView === 'home' && showBack;
    const visible = homeBack || (currentView !== 'home' && (showBack || !!currentUser));
    button.classList.toggle('hidden', !visible);
    button.hidden = !visible;
    button.disabled = !showBack;
    button.setAttribute('aria-hidden', visible ? 'false' : 'true');
    button.setAttribute('aria-disabled', showBack ? 'false' : 'true');
    const accessBack=currentView==='managers' && getActiveBloomscapesUserDirectory()?.showingDetail();
    button.setAttribute('aria-label',accessBack?'Back to Users':'Back');
    button.title=accessBack?'Back to Users':'Back';
    button.style.removeProperty('display');
    if (visible) ['visibility', 'pointer-events'].forEach(prop => button.style.removeProperty(prop));
    if (modalBack && !insideBlockWalk && typeof button.showPopover === 'function') {
        button.setAttribute('popover', 'manual');
        try {
            if (!button.matches(':popover-open')) button.showPopover();
        } catch {
            // A detached/unsupported promotion must not leave a closed
            // popover attribute hiding the normal navigation control.
            button.removeAttribute('popover');
        }
    }
    if (homeBack && !button.hasAttribute('popover')) button.style.setProperty('display','inline-flex','important');
}


function syncHeaderBackSearchRow(showBack) {
    const searchRow = document.getElementById('global-header-search-row');
    if (searchRow) {
        const showHeader = showBack || !!currentUser;
        searchRow.classList.toggle('hidden', !showHeader);
        searchRow.hidden = !showHeader;
        searchRow.setAttribute('aria-hidden', showHeader ? 'false' : 'true');
        if (showHeader) ['display', 'visibility', 'pointer-events'].forEach(prop => searchRow.style.removeProperty(prop));
    }
}

/** @param {string} view Selected view. @returns {void} Mounts the view search in its header slot. */
function mountBloomscapesViewSearch(view) {
    const supported=['smart-moves','sales-office','sales','qc','production','sales-inventory','communication'];
    if (!supported.includes(view)) return;
    const root=document.getElementById('view-'+view);
    const selector=view==='communication' ? '[data-comm-search]'
        : view==='smart-moves' ? '[aria-label="Search Smart Moves"]' : '[data-main-inventory-browse] [data-work-search]';
    const input=root?.querySelector(selector);
    if (!input) return;
    const id=GLOBAL_HEADER_SEARCH_CONFIG[view];
    const existing=document.getElementById(id);
    if (existing?.contains(input)) return;
    existing?.remove();
    const container=document.createElement('div');container.id=id;
    input.before(container);container.append(input);
    if (view === 'communication' && !input.dataset.headerSearchBound) {
        input.dataset.headerSearchBound = 'true';
        input.addEventListener('input', event => {event.stopPropagation();inputBloomscapesComm(event);});
    }
}

/** @returns {object} Current navigation state applied to the Back button. */
function updateGlobalBackButton() {
    const state = getGlobalBackState();
    applyGlobalBackState(state);
    return state;
}

/** @param {boolean} modalOnly Whether to restrict controls to open modals. @returns {HTMLElement|undefined} Visible secondary Back control. */
function getVisibleSecondaryBack(modalOnly = false) {
    const root = modalOnly ? document : document.getElementById('view-' + getCurrentVisibleViewId());
    if (!root) return undefined;
    const controls = root.querySelectorAll('[data-secondary-back]');
    for (let i=controls.length-1;i>=0;i--) {
        const control = controls[i];
        if (control.disabled || control.closest('.hidden,[hidden],details:not([open]),dialog:not([open])')) continue;
        if (modalOnly && !control.closest('[id$="-modal"],dialog,[role="dialog"]')) continue;
        if (typeof control.checkVisibility==='function' ? control.checkVisibility() : secondaryBackHasVisibleParents(control)) return control;
    }
    return undefined;
}

function secondaryBackHasVisibleParents(control) {
    for (let parent=control.parentElement;parent;parent=parent.parentElement) {
        if (getComputedStyle(parent).display==='none') return false;
    }
    return true;
}

function formatGlobalHeaderTitle(viewId) {
    if (viewId === 'sales-credit') return 'Credit';
    if (viewId === 'historical-requests') return 'Historical Requests';
    if (viewId === 'request-history') return 'Request History';
    if (viewId === 'credit-request') return 'Credit Request';
    return String(viewId || 'home').replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

let stickyRailForceRequested = false;

/** @param {string} reason Cause of the viewport update. @param {boolean} force Whether to flush a deferred update. @returns {void} Schedules the sticky rail offset measurement. */
function scheduleStickyRailOffsetSync(reason = 'default', force = false) {
    const syncReason = normalizeUiSyncReason(reason);
    if (!force && isIOSDevice() && isUserInLiveTouchScrollGesture()) {
        scheduleDeferredChromeSyncTask('sticky-rail-offset', () => scheduleStickyRailOffsetSync('settled:'+syncReason,true), ACTIVE_SCROLL_GRACE_MS + 120);
        return;
    }
    if (!force && shouldDeferChromeSyncWork(syncReason)) {
        scheduleDeferredChromeSyncTask('sticky-rail-offset', () => scheduleStickyRailOffsetSync('deferred:'+syncReason,true));
        return;
    }
    stickyRailForceRequested ||= force;
    if (stickyRailOffsetFrameQueued) return;
    stickyRailOffsetFrameQueued = true;
    requestAnimationFrame(flushStickyRailOffsetSync);
}

function flushStickyRailOffsetSync() {
    stickyRailOffsetFrameQueued = false;
    const forced = stickyRailForceRequested;
    stickyRailForceRequested = false;
    const signature = forced ? '' : buildStickyRailOffsetSignature();
    if (!forced && signature === lastStickyRailOffsetSignature) return;
    syncStickyRailOffsets();
    lastStickyRailOffsetSignature = signature;
}

const GLOBAL_HEADER_SEARCH_CONFIG = {
    po:'po-workspace-search', communication:'communication-shared-search',
    'smart-moves':'smart-moves-shared-search', 'sales-office':'sales-office-shared-search',
    sales:'sales-shared-search', qc:'qc-shared-search', production:'production-shared-search',
    'sales-inventory':'sales-inventory-shared-search',
    detail:'item-column-search',
    av: 'av-search-container', 'hl-order':'hl-order-search-container',
    reserves: 'reserves-search-container',
    docks: 'docks-search-container',
    drive: 'drive-search-container',
    building: 'building-search-container',
    managers: 'managers-search-container',
    review: 'review-search-container',
    'move-up': 'move-up-search-container',
    request: 'request-search-container',
    tasks: 'tasks-search-container'
};

const headerSearchOrigins = new WeakMap();

/** @param {HTMLElement} container View-owned search element. @returns {HTMLElement} Anchor at its original position. */
function ensureHeaderSearchPlaceholder(container) {
    const existing = headerSearchOrigins.get(container);
    if (existing?.parentNode) return existing;
    container.classList.add('amazon-search-host');
    let placeholder = document.querySelector('[data-header-search-placeholder="' + container.id + '"]');
    if (!placeholder) {
        placeholder = document.createElement('div');
        placeholder.className = 'hidden';
        placeholder.dataset.headerSearchPlaceholder = container.id;
        container.parentNode.insertBefore(placeholder, container);
    }
    headerSearchOrigins.set(container, placeholder);
    return placeholder;
}

/** @returns {void} Records the original host of each supported search control. */
function ensureGlobalHeaderSearchPlaceholders() {
    for (const id of Object.values(GLOBAL_HEADER_SEARCH_CONFIG)) {
        const container = document.getElementById(id);
        if (container) ensureHeaderSearchPlaceholder(container);
    }
}

/** @returns {void} Returns mounted searches to their original views. */
function restoreGlobalHeaderSearchContainers() {
    const slot = document.getElementById('global-header-search-slot');
    for (const container of Array.from(slot?.children || [])) {
        const origin = headerSearchOrigins.get(container);
        if (!origin?.parentNode) continue;
        container.classList.remove('global-header-search-mounted');
        container.removeAttribute('data-global-header-mounted');
        origin.after(container);
    }
}

/** @param {HTMLElement|null} activeContainer Search control mounted in the header. @returns {void} Updates search ownership and visibility. */
function syncGlobalHeaderSearchOwnership(activeContainer = null) {
    const body = document.body;
    const id = activeContainer?.id || '';
    const previous = body?.dataset.globalHeaderSearchOwner || '';
    if (previous && previous !== id) {
        const old = document.getElementById(previous);
        old?.classList.remove('global-header-search-mounted');
        old?.removeAttribute('data-global-header-mounted');
    }
    if (body && previous !== id) {
        body.classList.toggle('global-header-search-active', Boolean(id));
        if (id) body.dataset.globalHeaderSearchOwner = id;
        else delete body.dataset.globalHeaderSearchOwner;
    }
    const slot = document.getElementById('global-header-search-slot');
    if (!activeContainer || !slot?.contains(activeContainer)) return;
    if (activeContainer.dataset.globalHeaderMounted !== 'true') {
        activeContainer.classList.add('global-header-search-mounted');
        activeContainer.dataset.globalHeaderMounted = 'true';
    }
    activeContainer.removeAttribute('aria-hidden');
    for (const key of ['display','visibility','height','min-height','max-height']) {
        if (activeContainer.style.getPropertyValue(key)) activeContainer.style.removeProperty(key);
    }
}
