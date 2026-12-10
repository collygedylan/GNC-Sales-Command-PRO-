/** @param {string} [view] Active view. @returns {void} */
function syncHeaderBloomPlacement(view = getCurrentVisibleViewId()) {
    const bloom = document.getElementById('footer-cart-btn');
    const host = document.getElementById('global-header-search-row');
    const farm = document.getElementById('bloomscapes-farm-selector')?.parentElement;
    if (!bloom || !host) return;
    placeBloomscapesFarmFilter(farm, view, host);
    if (farm?.parentElement === host && farm.nextElementSibling !== bloom) farm.after(bloom);
    else if (bloom.parentElement !== host) host.appendChild(bloom);
}

/** @returns {boolean} Click-handler result. */
function openBloomPicker() {
    return toggleCartPanel(true);
}

/** @param {boolean|null} [forceOpen] Requested visibility. @returns {boolean} Click-handler result. */
function toggleCartPanel(forceOpen = null) {
    if (forceOpen !== false && !canAccessView('bloom')) {
        showToast('Access unavailable', 'You do not have permission to open Bloom Picker.', true);
        return false;
    }
    if (forceOpen !== false) restoreBloomCartSelection();
    if (!selectedItems.size && forceOpen !== false && !hasSavedBloomCartRows()) {
        restoreBloomPickerOrderDraftSelection(true);
    }
    const nextOpen = forceOpen === null ? !cartPanelOpen : !!forceOpen;
    if (nextOpen !== cartPanelOpen) {
        bloomPickerActionsOpen = false;
        if (!nextOpen) bloomShareMenuOpen = false;
    }
    cartPanelOpen = nextOpen;
    updateGlobalActionBar();
    return false;
}

function openBloomPickerFlyerFolders() {
    if (!canAccessView('tasks')) {
        showToast('Access unavailable', 'You do not have permission to open Flyer Folders.', true);
        return false;
    }
    toggleCartPanel(false);
    const view=resolveBloomscapesSalesStudioView();
    if (!view) {switchView('tasks');return setTaskTab('flyer');}
    openBloomscapesSalesFlyerStudio(view);
    return false;
}

function mountBloomPickerDrawer(bar, hasItems) {
    if (!bar) return;
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Bloom Picker and Flyer Folders');
    let tools = bar.querySelector('[data-bloom-picker-tools]');
    if (!tools) {
        tools = document.createElement('div');
        tools.dataset.bloomPickerTools = '';
        tools.innerHTML = '<button type="button" data-bloom-folders>Flyer Folders</button><button type="button" data-bloom-close aria-label="Close Bloom Picker">Close</button><p data-bloom-empty>Select rows from Drive Mode or AV to use Bloom Picker actions.</p>';
        tools.querySelector('[data-bloom-folders]').addEventListener('click', openBloomPickerFlyerFolders);
        tools.querySelector('[data-bloom-close]').addEventListener('click', () => toggleCartPanel(false));
        bar.prepend(tools);
    }
    tools.querySelector('[data-bloom-folders]').hidden = !canAccessView('tasks');
    const empty = tools.querySelector('[data-bloom-empty]');
    empty.hidden = hasItems;
    empty.textContent = hasSavedBloomCartRows()
        ? 'Saved rows will appear as inventory becomes available.'
        : 'Select rows from Drive Mode or AV to use Bloom Picker actions.';
    bar.classList.toggle('hidden', !cartPanelOpen || !currentUser || !canAccessView('bloom'));
}

function resolveBloomscapesPickerActions(items) {
    const visibility = getBloomPickerActionVisibility(items);
    const profile = bloomscapesRestrictedNavigationProfile();
    if (['rep','sales_rep','csr'].includes(profile?.role)) {
        return {showRequest:visibility.showRequest,showFlyer:visibility.showFlyer};
    }
    if (globalThis.GncTaList) return {...visibility,showProject:false,showReclass:false,showAssign:false};
    return {...visibility,showReclass:canReclassBloomSelection(items)};
}

/** @param {boolean} canTakeBack Whether every selected row permits Foreman Take Back. @returns {object} Foreman action visibility. */
function getForemanBloomPickerActionVisibility(canTakeBack) {
    return {
        showCopy: false,
        showEmail: false,
        showText: false,
        showAssign: false,
        showEvalTask: false,
        showNcr: false,
        showRequest: false,
        showMove: false,
        showFlyer: false,
        showTakeBack: canTakeBack,
        showEndCap: false,
        showShear: false,
        showBloomOrder: false,
        canUseInventoryActions: canTakeBack,
        canUseBloomOrders: false
    };
}

/** Resolve the sales-role action projection for an already classified cart selection.
 * @param {object} access Current role capabilities.
 * @param {object} selection Current selection capabilities and action gates.
 * @returns {object} Sales-role action visibility.
 */
function getRepBloomPickerActionVisibility(access, selection) {
    const { canUseFullDriveActions, hasRepBloomOnlySelection, canUseFlyerFromBloom,
        showProject, canUseInventoryActions, canUseBloomOrders } = selection;
    const allowsSelectionActions = canUseFullDriveActions || !hasRepBloomOnlySelection;
    const flyerProfileDenied = access.isRep
        && (typeof resolveUserAccessMatrix !== 'function' || resolveUserAccessMatrix()?.flyer_folder_access !== 'Y');
    const selfRequest = access.isRep && typeof resolveUserAccessMatrix === 'function'
        && resolveUserAccessMatrix()?.make_request === 'Y' && getRequestEntryCapabilities()?.canCreateGeneral === true;
    const showStockActions = access.isRep ? false : canUseFullDriveActions && canUseInventoryActions;
    return {
        showCopy: true,
        showEmail: true,
        showText: true,
        showAssign: false,
        showEvalTask: false,
        showNcr: false,
        showRequest: (allowsSelectionActions || selfRequest) && canUseInventoryActions,
        showMove: false,
        showFlyer: !flyerProfileDenied && allowsSelectionActions && canUseFlyerFromBloom,
        showTakeBack: showStockActions,
        showEndCap: showStockActions,
        showShear: false,
        showBloomOrder: access.isRep ? false : canUseBloomOrders,
        showProject,
        canUseInventoryActions,
        canUseBloomOrders
    };
}

function getBloomPickerCardKey(row) {
    if (typeof row !== 'object' || !row) return row;
    if (!canUseCartInventoryActions([row])) return String(row.DOM_ID);
    const part = key => normalizeCanonicalInventoryPart(canonicalInventoryValue(row, key));
    const canonical = getCanonicalAvLotKey(row);
    if (canonical) return canonical;
    const item = part('ITEMCODE');
    const location = normalizeCanonicalInventoryLocation(part('LOCATIONCODE'));
    const lot = canonicalInventoryLot(row);
    if (item && location && lot) return JSON.stringify([item, location, lot, bloomscapesRowFarm(row)]);
    return String(getItemUniqueId(row) || row.DOM_ID);
}

/** @param {Array} [rows] Selected physical inventory rows. @returns {Array} One representative per card. */
function getBloomPickerCardRows(rows = getCartSelectedItems()) {
    const cards = new Map();
    for (const row of rows) {
        const key = getBloomPickerCardKey(row);
        if (!cards.has(key)) cards.set(key, row);
    }
    return [...cards.values()];
}

/** @returns {void} Synchronizes the tray, header, and available actions. */
function updateGlobalActionBar() {
    const items = getCartSelectedItems();
    const cards = getBloomPickerCardRows(items);
    const cardCount = cards.length;
    const hasItems = cardCount > 0;
    const visibility = resolveBloomscapesPickerActions(items);
    const share = !!(visibility.showCopy || visibility.showEmail || visibility.showText);
    const anyAction = !!(share || visibility.showAssign || visibility.showEvalTask || visibility.showNcr
        || visibility.showRequest || visibility.showMove || visibility.showFlyer || visibility.showTakeBack
        || visibility.showEndCap || visibility.showShear || visibility.showBloomOrder || visibility.showProject || visibility.showReclass);
    const canExport = !!getHeaderExcelExportCommand(getCurrentVisibleViewId());
    if (!cartPanelOpen || (!anyAction && !canExport)) {
        bloomPickerActionsOpen = false;
        bloomShareMenuOpen = false;
    }
    renderBloomPickerTrayRows(cards);
    const count = document.getElementById('sel-count');
    if (count) count.innerText = cardCount;
    const button = document.getElementById('footer-cart-btn');
    if (button) {
        button.classList.toggle('hidden', !currentUser || !canAccessView('bloom'));
        button.classList.toggle('active', cartPanelOpen);
        button.setAttribute('aria-expanded', String(cartPanelOpen));
        button.setAttribute('aria-controls', 'global-action-bar');
    }
    const badge = document.getElementById('footer-cart-badge');
    if (badge) {
        badge.innerText = cardCount > 99 ? '99+' : String(cardCount);
        badge.classList.toggle('hidden', !hasItems);
    }
    syncBloomPickerActions(visibility, {hasItems, share, anyAction: canExport || anyAction});
    mountBloomPickerDrawer(document.getElementById('global-action-bar'), hasItems);
    syncBloomShareMenuUi(visibility);
    syncGlobalHeaderChrome({reason: 'selection'});
}

/** @returns {boolean} Click-handler result. */
function toggleBloomPickerActionDropdown() {
    if (!cartPanelOpen) return false;
    if (selectedItems.size) return toggleBloomPickerActions();
    bloomPickerActionsOpen = !bloomPickerActionsOpen;
    if (!bloomPickerActionsOpen) bloomShareMenuOpen = false;
    updateGlobalActionBar();
    return false;
}

function ensureBloomPickerReclassButton() {
    if (document.getElementById('batch-btn-reclass')) return;
    const project = document.getElementById('batch-btn-project');
    if (!project) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'batch-btn-reclass';
    button.className = 'hidden flex-1 min-w-[60px] bg-emerald-100 text-emerald-700 p-2 rounded-lg text-[10px] font-bold';
    button.innerHTML = '<i class="ph-bold ph-arrows-clockwise block text-lg mb-1" aria-hidden="true"></i> Reclass';
    button.onclick = openBloomSelectionReclass;
    project.before(button);
}

function syncBloomPickerActions(visibility, {hasItems, share, anyAction}) {
    const requestButton = document.getElementById('batch-btn-request');
    if (requestButton) requestButton.onclick = () => openCurrentBloomRequest();
    if (visibility.showReclass) ensureBloomPickerReclassButton();
    const toggle = document.getElementById('bloom-picker-actions-toggle');
    if (toggle) {
        const visible = cartPanelOpen && anyAction;
        toggle.classList.toggle('hidden', !visible);
        toggle.classList.toggle('flex', visible);
        toggle.setAttribute('aria-expanded', String(bloomPickerActionsOpen));
        for (const name of ['bg-[#007a4d]', 'text-white']) toggle.classList.toggle(name, bloomPickerActionsOpen);
        for (const name of ['bg-emerald-50', 'text-[#007a4d]']) toggle.classList.toggle(name, !bloomPickerActionsOpen);
    }
    const icon = document.getElementById('bloom-picker-actions-icon');
    if (icon) icon.className = 'ph-bold ' + (bloomPickerActionsOpen ? 'ph-caret-up' : 'ph-caret-down');
    const actions = {'assign':'showAssign', 'eval-task':'showEvalTask', 'ncr':'showNcr',
        'request':'showRequest', 'move':'showMove', 'flyer':'showFlyer', 'take-back':'showTakeBack',
        'endcap':'showEndCap', 'shear':'showShear', 'bloom-order':'showBloomOrder', 'project':'showProject','reclass':'showReclass'};
    for (const [id, key] of Object.entries(actions)) {
        document.getElementById('batch-btn-' + id)?.classList.toggle('hidden', !bloomPickerActionsOpen || !hasItems || !visibility[key]);
    }
    document.getElementById('bloom-picker-actions-list')?.classList.toggle('hidden', !bloomPickerActionsOpen);
    document.getElementById('batch-share-menu-wrap')?.classList.toggle('hidden', !bloomPickerActionsOpen || !hasItems || !share);
    document.getElementById('cart-helper-text')?.classList.toggle('hidden',
        !bloomPickerActionsOpen || !hasItems || visibility.canUseInventoryActions || visibility.canUseBloomOrders);
}
