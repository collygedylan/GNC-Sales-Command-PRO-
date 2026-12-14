/** @param {object} [options] Whether to also clear persisted Bloom rows. @returns {void} */
function clearSelection({ clearBloom = false } = {}) {
    isMultiSelectMode = false;
    document.body.classList.remove('multi-select-mode');
    const retained = clearBloom ? new Set() : getPersistedBloomCartIds();
    for (const domId of selectedItems) {
        if (retained.has(domId)) continue;
        requestSelectionTokens.delete(domId);
        selectedItemSources.delete(domId);
        selectedItems.delete(domId);
    }
    cartPanelOpen = false;
    bloomPickerActionsOpen = false;
    bloomShareMenuOpen = false;
    updateGlobalActionBar();
    refreshCartButtons();
    syncDriveReturnedSelectionToolbar();
}

/** @returns {boolean} Click-handler result after clearing Bloom and the Request form. */
function clearBloomPickerSelection() {
    resetBloomRequestDraft();
    clearPersistedBloomCart();
    clearSelection({ clearBloom: true });
    return false;
}

/** @param {string} owner Account scope for the sent email. @param {Array} rows Sent rows. @returns {void} */
function confirmBloomCartClearAfterEmail(owner, rows) {
    if (owner !== getSupabaseReadIdentityScope()) return;
    const selection = getPersistedBloomCartIds();
    if (rows.some(row => selection.has(row?.DOM_ID))
        && window.confirm('Email sent. Clear the Bloom Picker selection?')) {
        clearBloomPickerSelection();
    }
}

function isCurrentDriveCardOptionsContext(sourceView = '') {
    const explicitSourceView = String(sourceView || '').trim().toLowerCase();
    if (explicitSourceView) return explicitSourceView === 'drive';
    const visibleView = typeof getCurrentVisibleViewId === 'function' ? getCurrentVisibleViewId() : '';
    const currentView = String(firstNonEmptyValue(visibleView, currentPrimaryViewId, '') || '').trim().toLowerCase();
    if (currentView) return currentView === 'drive';
    return String(firstNonEmptyValue(activeDetailSourceView, lastView, '') || '').trim().toLowerCase() === 'drive';
}

function prepareDriveCardOptionsReader(access,userOverride,displayOverride) {
    if (!access || access.isAdmin || isAlwaysDriveCardOptionsUser(userOverride,displayOverride)) return () => true;
    if (!access.isEval && !access.isRepLike) return () => true;
    const actor = firstNonEmptyValue(userOverride,displayOverride,currentUser,currentUserDisplay,'');
    return row => canUserMakeLiveChangesOnRow(actor,row)
        || (!access.isEval && isWarehouseAssignedDriveCardForCurrentUser(row,userOverride,displayOverride));
}

/** @param {object|null} [item] Inventory row. @param {string} [sourceView] Origin view. @param {string} [roleOverride] Role. @param {string} [userOverride] Username. @param {string} [displayOverride] Display name. @returns {boolean} */
function canCurrentUserUseDriveCardOptions(item=null,sourceView='drive',roleOverride='',userOverride='',displayOverride='') {
    if (String(sourceView || '').trim().toLowerCase() !== 'drive') return true;
    if (isBloomscapesDriveTour()) return false;
    const access = getRoleAccessState(roleOverride,userOverride);
    return prepareDriveCardOptionsReader(access,userOverride,displayOverride)(item);
}

function prepareDriveWorkflowSelection(access,userOverride='',displayOverride='') {
    if (isBloomscapesDriveTour() || canUseFullDriveBloomPickerWorkflow(userOverride,displayOverride)) return () => true;
    if (access?.isRep && !access.isCsr) return () => false;
    if (access?.isRepLike && canUseDriveQuickRequest()) return () => true;
    return prepareDriveCardOptionsReader(access,userOverride,displayOverride);
}

/** @param {object|null} [item] Inventory row. @param {string} [sourceView] Origin view. @param {string} [roleOverride] Role. @param {string} [userOverride] Username. @param {string} [displayOverride] Display name. @returns {boolean} */
function canCurrentUserSelectDriveWorkflowRow(item=null,sourceView='drive',roleOverride='',userOverride='',displayOverride='') {
    if (String(sourceView || '').trim().toLowerCase() !== 'drive') return true;
    const access = getRoleAccessState(roleOverride,userOverride);
    return prepareDriveWorkflowSelection(access,userOverride,displayOverride)(item);
}

/** @param {string} [sourceView] Origin view. @returns {object} Access checks for Bloom selection. */
function prepareBloomPickerEligibility(sourceView='') {
    const access=getRoleAccessState();
    const view=String(sourceView || '').trim().toLowerCase();
    const isDriveContext=view==='drive-bloom' || isCurrentDriveCardOptionsContext(view);
    return {access,driveSelect:isDriveContext ? prepareDriveWorkflowSelection(access) : null,
        foremanDrive:!access.isForeman || canAccessView('drive')};
}

/** @param {object|null} [item] Inventory row. @param {string} [sourceView] Origin view. @param {object|null} [eligibility] Prepared access checks. @returns {boolean} */
function canAddItemToBloomPicker(item=null,sourceView='',eligibility=null) {
    if (!item || !canUseCartInventoryActions([item])) return false;
    const {access,driveSelect,foremanDrive}=eligibility || prepareBloomPickerEligibility(sourceView);
    if (driveSelect && !driveSelect(item)) {
        const canRepAddBloomPickerRow=!!(access && access.isRep && !access.isCsr && isBloomPickerEligibleItem(item));
        if (!canRepAddBloomPickerRow) return false;
    }
    if (access.isForeman) return foremanDrive && hasPriorityColumnData(item);
    return true;
}

function canToggleBloomSelectionOn(domId, sourceView) {
    const item = findItemByDomId(domId);
    const fromBloom = sourceView === 'drive-bloom';
    if ((fromBloom || isCurrentDriveCardOptionsContext(sourceView)) && !canCurrentUserSelectDriveWorkflowRow(item, 'drive')
        && !(fromBloom && canAddItemToBloomPicker(item, 'drive-bloom'))) {
        showToast('View Only', 'This Drive Mode row is not available for your workflows.', true);
        return false;
    }
    if (!getRoleAccessState().isForeman || canAddItemToBloomPicker(item, sourceView)) return true;
    showToast('Restricted', 'Foreman users can add priority Drive Mode rows to Take Back.', true);
    return false;
}

function getBloomPickerCardIds(id, row) {
    const ids = new Set([id]);
    if (!row) return ids;
    const key = getBloomPickerCardKey(row);
    const candidates = [...selectedItems, ...getPersistedBloomCartIds()];
    for (const candidate of candidates) {
        const item = findItemByDomId(candidate);
        if (item && getBloomPickerCardKey(item) === key) ids.add(candidate);
    }
    return ids;
}

function removeBloomPickerCardRows(ids) {
    for (const id of ids) {
        selectedItems.delete(id);
        selectedItemSources.delete(id);
        requestSelectionTokens.delete(id);
    }
    persistBloomCartSelection(ids, true);
}

function addBloomPickerCardRow(id, source) {
    selectedItems.add(id);
    selectedItemSources.set(id, source);
    requestSelectionTokens.set(id, createStableClientBatchId());
    persistBloomCartSelection([id]);
}

/** @param {string} domId Row to toggle. @param {boolean|null} [isChecked] Selection intent. @param {string} [sourceView] Origin view. @returns {void} */
function toggleGlobalItem(domId, isChecked = null, sourceView = '') {
    const id = String(domId || '').trim();
    if (!id) return;
    if (id.startsWith('hl-order:')) {
        if (isChecked !== true) void removeHlDraftRow(id.slice(9));
        return;
    }
    restoreBloomCartSelection();
    const source = String(sourceView || '').trim().toLowerCase();
    const ids = getBloomPickerCardIds(id, findItemByDomId(id));
    const hadItem = [...ids].some(candidate => selectedItems.has(candidate));
    const wantsAdd = isChecked === null ? !hadItem : !!isChecked;
    if (hadItem === wantsAdd) {
        if (wantsAdd && !selectedItems.has(id)) refreshCartButtons(id);
        return;
    }
    if (wantsAdd && !canToggleBloomSelectionOn(id, source)) return;
    if (wantsAdd) addBloomPickerCardRow(id, source);
    else {
        resetBloomRequestDraft();
        removeBloomPickerCardRows(ids);
    }
    if (!selectedItems.size) {
        cartPanelOpen = false;
        bloomPickerActionsOpen = false;
        bloomShareMenuOpen = false;
    }
    updateGlobalActionBar();
    refreshCartButtons(ids);
    syncDriveReturnedSelectionToolbar();
    const count = getBloomPickerCardRows().length;
    const rows = `${count} row${count === 1 ? '' : 's'}`;
    if (wantsAdd) showToast('Added To Bloom Picker', `${rows} in Bloom Picker.`);
    else showToast('Removed', `${rows} left in Bloom Picker.`);
}

/** @returns {void} Initializes Bloom selection and purges obsolete Request form drafts. */
function initializeCartUi() {
    if (cartUiObserver) {
        cartUiObserver.disconnect();
        cartUiObserver = null;
    }
    purgeLegacyBloomRequestDraft(window);
    bindBloomCartLifecycle();
    restoreBloomCartSelection();
    scheduleCartUiRefresh();
}

/** @param {Array} items Selected physical rows. @returns {boolean} Whether the selection can be reclassed. */
function canReclassBloomSelection(items) {
    const access = getBloomscapesReclassAccess();
    return hasBloomscapesReclassScope(access) && Boolean(items.length) && items.length === selectedItems.size
        && items.every(row => canShowBloomscapesReclassRow(row,access));
}

/** @returns {boolean} Click-handler result for the Reclass action. */
function openBloomSelectionReclass() {
    const items = getCartSelectedItems();
    if (!canReclassBloomSelection(items)) return false;
    if (items.length === 1) return openBloomReclassRow(items[0],items);
    showBloomReclassChoices(items);
    return false;
}

function openBloomReclassRow(row,items) {
    const uid = row.UNIQUE_ID || row.unique_id;
    return openArgosInventoryTransactionModal(uid,'reclass','drive',{inquiryRow:row,inquiryRows:items});
}

function showBloomReclassChoices(items) {
    const dialog = document.createElement('dialog');
    dialog.className = 'queue-reclass-row-picker';
    dialog.innerHTML = '<h3>Choose a row to reclass</h3><section></section><button type="button">Cancel</button>';
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    const rows = dialog.querySelector('section');
    for (const row of items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = [row.ITEMCODE || row.itemcode,row.LOCATIONCODE || row.locationcode,row.LOTCODE || row.lotcode].join(' · ');
        button.onclick = () => {
            dialog.close();
            if (canReclassBloomSelection(items)) openBloomReclassRow(row,items);
        };
        rows.append(button);
    }
    document.body.append(dialog);
    dialog.showModal();
}

/** @param {Event|null} event Stock-card click. @param {string} domId Physical row. @param {string} sourceView Origin view. @returns {boolean} Prevents native click behavior. */
function handleInventoryCardBottomCartAction(event, domId, sourceView = '') {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    }
    const safeDomId = String(domId || '').trim();
    const safeSourceView = String(sourceView || '').trim().toLowerCase();
    if (!safeDomId) return false;
    const item = findItemByDomId(safeDomId);
    if (!item) return false;
    restoreBloomCartSelection();
    if ([...getBloomPickerCardIds(safeDomId, item)].some(id => selectedItems.has(id))) {
        toggleGlobalItem(safeDomId, false, safeSourceView);
        return false;
    }
    if (!canAddItemToBloomPicker(item, safeSourceView)) {
        showToast('Restricted', getRoleAccessState().isForeman ? 'Foreman users can add priority Drive Mode rows to Take Back.' : 'That row cannot be added to Bloom Picker.', true);
        return false;
    }
    const access = getRoleAccessState();
    const selectionSource = safeSourceView === 'drive' && access.isRep && !access.isCsr ? 'drive-bloom' : safeSourceView;
    toggleGlobalItem(safeDomId, true, selectionSource);
    return false;
}
