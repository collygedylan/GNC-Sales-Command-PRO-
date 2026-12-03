let pendingNavigationDisplay = null;

/** @returns {void} Retires any previous display-only navigation. */
function clearPendingNavigationDisplay() {
    pendingNavigationDisplay = null;
}

/**
 * @param {string} viewId Visible view identifier.
 * @param {object} options Configuration for this operation.
 * @returns {boolean} Navigation handler result after displaying cached state.
 */
function openDisplayOnlyNavigation(viewId, options = {}) {
    if (options.boot === true && shouldPreserveMountedBootView()) return false;
    const previous = getCurrentVisibleViewId();
    if (options.boot !== true && currentUser) getAppBootViewState().userHasNavigated = true;
    navTransitionSeq += 1;
    const identity = getNavigationVisibilityIdentity();
    pendingNavigationDisplay = { viewId, sequence: navTransitionSeq, owner: `${identity?.id}:${identity?.username}` };
    persistAppFilterStateNow();
    if (isDrawerOpen()) setMenuOpenState(false);
    if (previous && previous !== viewId) {
        cancelScheduledViewRenderWork(previous);
        cancelChunkRenderWorkForView(previous);
        if (previous !== 'detail') pushViewHistoryEntry(previous, getMainAreaScrollTop(), viewId);
    }
    if (previous === 'managers') cancelManagerModuleReads();
    showOnlyPrimaryView(viewId);
    const host = getViewElementById(viewId);
    syncNavigationDisplayStatus(host, ensureViewRenderState(viewId).initialized ? '' : 'Loading module accessâ€¦');
    updateFooterNavState(viewId);
    syncGlobalHeaderChrome({ reason: `view-display:${viewId}`, force: true });
    repairAppShellScrollState(`view-display:${viewId}`, { resetGestureState: previous !== viewId });
    if (options.targetScrollTop != null) setMainAreaScrollTop(Math.max(0, Number(options.targetScrollTop) || 0));
    else if (previous !== viewId) queueScrollMainAreaToTop(`view:${viewId}`);
    if (viewId !== 'home') ensureNativeBackGuard();
    return false;
}

function applyNavigationDisplayPromotion(pending) {
    if (!isNavigationDisplayPromotionCurrent(pending)) return;
    const scrollTop = getMainAreaScrollTop();
    const state = ensureViewRenderState(pending.viewId);
    clearPendingNavigationDisplay();
    if (!state.initialized) {
        const token = prepareLatestViewRender(pending.viewId);
        runPrimaryNavigationTargetRender({ nextViewId: pending.viewId, navigationSeq: pending.sequence }, token);
    }
    syncNavigationDisplayStatus(getViewElementById(pending.viewId));
    scheduleViewActivationWork(pending.viewId);
    schedulePostRenderMainAreaScrollRestore(pending.viewId, 'navigation-access-ready', scrollTop);
}

function isNavigationDisplayPromotionCurrent(pending) {
    const identity = getNavigationVisibilityIdentity();
    return pendingNavigationDisplay === pending && identity
        && pending.owner === `${identity.id}:${identity.username}`
        && pending.sequence === navTransitionSeq && getCurrentVisibleViewId() === pending.viewId
        && pending.viewId !== 'detail' && canAccessView(pending.viewId);
}
/** @returns {boolean} Whether the verified view promotion was scheduled. */
function promoteNavigationDisplayAfterAccess() {
    const pending = pendingNavigationDisplay;
    if (!pending || !isNavigationDisplayPromotionCurrent(pending)) return false;
    scheduleUiRender(`navigation-access-ready:${pending.viewId}`, () => applyNavigationDisplayPromotion(pending));
    return true;
}

const HOME_GROWER_VIEW = 'grower-inspections';
const HOME_GROWER_HASH = '#view-' + HOME_GROWER_VIEW;
const HOME_GROWER_USERS = new Set([
    'dylan_collyge', 'matt_stubblefield', 'matt_stubblefiled', 'jason_brown', 'libby_armstrong'
]);

function homeGrowerScope() {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow') || !nativeAuthSessionActive
        || window.__agdataSessionBoundary || nativeAuthProfile?.username !== currentUser
        || hasExplicitLogoutMarker() || hasConfirmedCurrentAccountRevocation()) return '';
    const identity = getNavigationVisibilityIdentity();
    if (!identity) return '';
    const preview = borrowedHelpPreview();
    const username = normalizeNavigationVisibilityUsername(preview ? preview.username : identity.username);
    if (!HOME_GROWER_USERS.has(username)) return '';
    return JSON.stringify([identity.id,identity.username,username,getBloomscapesFarm()]);
}

function getMountedProductionHost(root) {
    return root?.querySelector(':scope > agmetric-grower-tab[data-grower-host]');
}

/** @returns {boolean} Whether the effective account can use the Home Production route. */
function canEnterHomeGrowerRoute() {
    return Boolean(homeGrowerScope());
}

/** @returns {HTMLButtonElement|null} The Grower entry confirmed by the existing inspection permission read. */
function getHomeGrowerEntry() {
    const scope = homeGrowerScope();
    const root = getViewElementById(HOME_GROWER_VIEW);
    if (!scope || root?.dataset.growerScope !== scope) return null;
    return getMountedProductionHost(root)?.shadowRoot?.querySelector('button') || null;
}

/** @returns {Promise<void>} Opens the authorized Grower workspace. */
async function openHomeGrowerInspections() {
    const tile = document.getElementById('home-tile-'+HOME_GROWER_VIEW);
    const entry = getHomeGrowerEntry();
    if (!entry || !tile || tile.disabled) return;
    const root = getViewElementById(HOME_GROWER_VIEW);
    tile.disabled = true;
    try {
        await entry.onclick();
        if (getCurrentVisibleViewId() !== 'home' || getHomeGrowerEntry() !== entry) return;
        if (!root.dataset.growerOpen) return;
        switchView(HOME_GROWER_VIEW);
        if (getCurrentVisibleViewId() === HOME_GROWER_VIEW) {
            getMountedProductionHost(root)?.dispatchEvent(new Event('production-enter'));
        }
    } finally {
        tile.disabled = false;
        if (tile.isConnected) syncBloomscapesHomeTileVisibility(tile.parentElement);
    }
}

function handleHomeGrowerHash() {
    if (location.hash !== HOME_GROWER_HASH || !getNavigationVisibilityIdentity()) return;
    if (!canEnterHomeGrowerRoute()) {
        history.replaceState(history.state, '', '#view-home');
        if (getCurrentVisibleViewId() !== 'home') switchView('home');
        return;
    }
    const view = getCurrentVisibleViewId();
    if (view === HOME_GROWER_VIEW) return;
    if (view !== 'home') { switchView('home'); return; }
    if (!getHomeGrowerEntry()) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    void openHomeGrowerInspections();
}

/** @param {HTMLElement} grid Home grid. @returns {void} Reconciles a change in the effective account. */
function refreshHomeGrowerPreview(grid) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow')) return;
    const root = getViewElementById(HOME_GROWER_VIEW);
    if (root && root.dataset.growerScope !== homeGrowerScope()) {
        if (getCurrentVisibleViewId() === HOME_GROWER_VIEW) switchView('home');
        root.remove();
    }
    if (grid) prepareHomeGrowerAccess(grid);
}

/** @param {HTMLElement} grid Home grid. @returns {void} Mounts the current account’s Grower entry. */
function prepareHomeGrowerAccess(grid) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow') || getCurrentVisibleViewId() !== 'home'
        || !grid.querySelector('#home-tile-grower-inspections')) return;
    window.addEventListener('hashchange', handleHomeGrowerHash);
    handleHomeGrowerHash();
    const scope = homeGrowerScope();
    const existing = getViewElementById(HOME_GROWER_VIEW);
    if (existing && (existing.dataset.growerScope !== scope || existing.dataset.growerOpen)) existing.remove();
    if (!scope || existing?.isConnected) return;
    const root = document.createElement('section');
    if (!TRACKED_VIEW_IDS.includes(HOME_GROWER_VIEW)) TRACKED_VIEW_IDS.push(HOME_GROWER_VIEW);
    root.id = 'view-' + HOME_GROWER_VIEW;
    root.className = 'hidden';
    root.dataset.growerScope = scope;
    document.getElementById('view-wrapper').append(root);
    const active = () => root.isConnected && homeGrowerScope() === scope;
    const mount = () => mountProductionGrowerHost(root,scope,active).ready;
    void mount().catch(() => {
        if (!active()) return;
        getMountedProductionHost(root)?.remove();
        return mount();
    }).then(() => {
        if (!active()) return;
        syncBloomscapesHomeTileVisibility(grid);
        handleHomeGrowerHash();
    }).catch(() => {
        if (!active()) return;
        root.remove();
        globalThis.reportHandledRuntimeIssue?.('home-grower-access', 'HANDLED_OPERATION_FAILURE');
    });
}

/** @param {string} view Active view. @returns {boolean} Whether the Production workspace handled Back. */
function backHomeGrowerDialog(view) {
    if (view !== HOME_GROWER_VIEW) return false;
    const dialog = getMountedProductionHost(getViewElementById(view))?.shadowRoot?.querySelector('dialog[open]');
    if (dialog) {
        dialog.close();
        return true;
    }
    const secondary = getVisibleSecondaryBack();
    if (!secondary) return false;
    secondary.click();
    updateGlobalBackButton();
    return true;
}
