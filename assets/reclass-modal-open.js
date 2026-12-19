/** @param {object} row Exact inventory row. @returns {number} Whole available TA quantity for an X or Y row. */
function getReclassTaMaximum(row) {
    if (!row) return 0;
    const lot = String(row.LOTCODE ?? row.lotcode ?? '').trim().toUpperCase();
    if (!/(?:^|[.])[XY]$/.test(lot)) return 0;
    const value = Number(String(row.PTRAVAILABLE ?? row.ptravailable ?? '').replaceAll(',',''));
    return Number.isFinite(value) ? Math.min(999999999,Math.max(0,Math.floor(value))) : 0;
}

function updateReclassTaQuantity(input,button) {
    const quantity = input.valueAsNumber;
    const valid = Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= Number(input.max);
    button.disabled = !valid;
    return valid ? quantity : null;
}

/** @param {HTMLElement} form Reclass form. @param {object} row Opened physical row.
 * @param {object|null} actions Existing TA permissions and command owner. @returns {void} Mounts the selected row's TA draft. */
function mountReclassTaListAction(form,row,actions) {
    form.querySelector('[data-reclass-ta-action]')?.remove();
    const max = getReclassTaMaximum(row);
    const markup = max && actions?.card(row);
    if (!markup) return;
    const panel = form.ownerDocument.createElement('div');
    panel.dataset.reclassTaAction = '';
    panel.className = 'argos-reclass-action-proposal';
    panel.innerHTML = '<label>C - Amount <input class="argos-reclass-row-input" type="number" inputmode="numeric" min="1" step="1"></label>'+markup;
    const input = panel.querySelector('input');
    input.max = String(max);
    const button = panel.querySelector('[data-reclass-ta-submit]');
    button.onclick = () => {
        const quantity = updateReclassTaQuantity(input,button);
        if (quantity !== null) actions.queue(String(row.UNIQUE_ID ?? row.unique_id),quantity);
    };
    input.oninput = () => updateReclassTaQuantity(input,button);
    updateReclassTaQuantity(input,button);
    form.prepend(panel);
}

/** @param {object} state Current inquiry. @returns {Element|null} Active editor for this inquiry. */
function resolveArgosReclassEditor(state) {
    if (state.sourceView !== 'eval-work') return document.getElementById('argos-inventory-transaction-modal');
    if (activeReqTab !== 'eval-work' || !isViewVisible('request')) return null;
    if (!state.evalWorkId || state.evalWorkId !== activeEvalWorkDetailId) return null;
    return document.querySelector('#request-content .eval-work-inquiry');
}

/** @param {Element} root @param {string} uid @returns {void} */
function renderFocusedReclassRows(root, uid) {
    for (const card of root.querySelectorAll('[data-reclass-row-card]')) {
        card.hidden = false;
        const selected = !!uid && card.getAttribute('data-reclass-row-card') === uid;
        if (selected) card.setAttribute('data-reclass-row-expanded', 'true');
        const expanded = card.getAttribute('data-reclass-row-expanded') === 'true';
        card.querySelector('.argos-reclass-row-toggle')?.setAttribute('aria-expanded', String(expanded));
        if (selected) hydrateArgosReclassRowCard(card);
    }
    const body = root.querySelector('.argos-tx-body');
    if (body) body.scrollTop = 0;
}

function moveRecoveryCard(entry, identity) {
    const card = document.createElement('div');
    card.className = 'reclass-delivery-job reclass-delivery-job--failed';
    const copy = document.createElement('div');
    const heading = document.createElement('strong');
    heading.textContent = entry.unknown ? 'Move confirmation pending' : 'Moves Not Saved';
    copy.append(heading);
    for (const text of [...entry.labels, entry.message]) {
        const line = document.createElement('small');
        line.textContent = text;
        line.style.overflowWrap = 'anywhere';
        copy.append(line);
    }
    const controls = document.createElement('div');
    for (const label of ['Retry', 'Discard']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.disabled = recoveringMoveTokens.has(entry.token);
        button.addEventListener('click', () => {
            void recoverSelectedMove(entry.token, identity, label === 'Discard');
        });
        controls.append(button);
    }
    card.append(copy, controls);
    return card;
}

/** @param {Element|null} shell Signed-in surface. @returns {void} */
function renderMoveRecovery(shell = document.getElementById('app-wrapper')) {
    if (!shell) return;
    const existing = document.getElementById('reclass-move-recovery');
    const identity = getArgosReclassLiveEditIdentityKey();
    const uid = typeof argosInventoryTransactionState !== 'undefined' && argosInventoryTransactionState?.snapshot?.uniqueId;
    const entries = nativeAuthSessionActive && nativeAuthProfile?.id && currentUser ? moveRecoveryEntries(identity, uid || '') : [];
    if (!entries.length) {
        existing?.remove();
        return;
    }
    const tray = existing || document.createElement('aside');
    tray.id = 'reclass-move-recovery';
    tray.className = 'reclass-delivery-status-tray';
    tray.setAttribute('aria-live', 'polite');
    tray.style.bottom = 'max(5rem, env(safe-area-inset-bottom))';
    tray.style.maxHeight = '35dvh';
    tray.style.overflowY = 'auto';
    tray.replaceChildren(...entries.map(entry => moveRecoveryCard(entry, identity)));
    const host = uid && document.getElementById('argos-inventory-transaction-modal') || shell;
    if (tray.parentElement !== host) host.append(tray);
}

function resolveArgosReclassOpenContext(uid, sourceView, options) {
    const safeUid = String(uid || '').trim();
    const displayedItem = options.inquiryRow || findItemByUniqueId(safeUid);
    const warmGroup = options.__verifiedInquiryGroup ? null : getVerifiedCachedArgosItemInquiryGroup(displayedItem);
    const verifiedGroup = options.__verifiedInquiryGroup || warmGroup;
    const displayGroup = options.__displayInquiryGroup || (!verifiedGroup
        ? getReadableCachedArgosItemInquiryGroup(displayedItem) : null);
    const item = displayedItem || verifiedGroup?.row || displayGroup?.row;
    if (!isArgosInventoryTransactionEligible(item)) {
        showToast('Unavailable', 'This card is not tied to a live inventory row.', true);
        return false;
    }
    const safeSourceView = String(sourceView || activeDetailSourceView || lastView || '').trim().toLowerCase();
    if (!authorizeArgosReclassRow(item, safeSourceView, 'open')) return null;
    return { item, verifiedGroup, displayGroup, safeSourceView, sourceView };
}

function createArgosReclassOpenState(context, options) {
    const { item, verifiedGroup, displayGroup, safeSourceView, sourceView } = context;
    argosInquiryOpenRevision += 1;
    const modal = ensureArgosInventoryTransactionModal();
    const snapshot = getArgosInventorySourceSnapshot(item);
    const inquiryModel = buildItemInquiryViewModel(item, getItemInquiryRows(item, [...((verifiedGroup || displayGroup)?.rows || []), ...(options.inquiryRows || [])]));
    resetArgosReclassMultiActionState();
    argosInventoryTransactionState = {
        uid: snapshot.uniqueId,
        item,
        snapshot,
        inquiryModel,
        verifiedInquiryGroup: verifiedGroup || null,
        verificationIdentityKey: getArgosReclassLiveEditIdentityKey(),
        idempotencyToken: generateArgosInventoryTransactionId('reclass_inquiry'),
        sourceView: String(sourceView || activeDetailSourceView || lastView || '').trim(),
        action: 'reclass',
        submitting: false,
        driveReturnContext: safeSourceView === 'drive' ? {
            searchTerm: getDriveSearchTerm(),
            scrollTop: Number(document.getElementById('main-scroll-area') && document.getElementById('main-scroll-area').scrollTop || 0)
        } : null
    };
    const savedMove = pendingStockForRows([String(snapshot.uniqueId)]);
    if (savedMove && !savedMove.failure && String(savedMove.sourceUid || '') === String(snapshot.uniqueId || '')
        && savedMove.command.moves.some((move) => move.source.uniqueId === String(snapshot.uniqueId || ''))) {
        argosInventoryTransactionState.moveCommandId = savedMove.command.commandId;
        argosInventoryTransactionState.pendingReclassMove = { command: savedMove.command, originalModel: inquiryModel,
            inquiryPayload: savedMove.inquiryPayload || null,
            movedUids: Array.isArray(savedMove.movedUids) ? savedMove.movedUids : [], uncertain: true, recovered: true };
    }
    return { modal, snapshot, inquiryModel };
}

function renderArgosReclassOpenHeader(opened) {
    const { snapshot, inquiryModel } = opened;
    // The modal reuses its DOM, but each opening owns a new submission.
    // A pending older request must not leave the new inquiry disabled.
    const applyButton = document.getElementById('argos-inventory-transaction-apply');
    if (applyButton) applyButton.disabled = false;
    const titleEl = document.getElementById('argos-inventory-transaction-title');
    const subtitleEl = document.getElementById('argos-inventory-transaction-subtitle');
    const sourceEl = document.getElementById('argos-inventory-transaction-source');
    if (titleEl) titleEl.textContent = `${snapshot.commonName || ''} ${snapshot.contSize || ''}`.trim();
    if (subtitleEl) subtitleEl.textContent = '';
    if (sourceEl) sourceEl.innerHTML = '';
    const inquiryEl = document.getElementById('argos-reclass-item-inquiry');
    if (inquiryEl) inquiryEl.innerHTML = renderArgosReclassInquiryEditor(inquiryModel, snapshot.uniqueId);
    if (argosInventoryTransactionState.pendingReclassMove) {
        if (applyButton) applyButton.textContent = 'Confirm Pending Move';
        setArgosReclassMoveInputsLocked(true);
        showToast('Move Confirmation Pending', 'A prior move for this row needs confirmation. Retry it before starting another move.', true);
    }
    return inquiryEl;
}

function resetArgosReclassOpenInputs(item, snapshot) {
    refreshArgosInventoryTransactionLotOptions(item);
    refreshArgosInventoryTransactionPriorityOptions(item);
    const sourceInput = document.getElementById('argos-inventory-transaction-source-code');
    const qtyInput = document.getElementById('argos-inventory-transaction-qty');
    const priorityInput = document.getElementById('argos-inventory-transaction-priority');
    const newItemInput = document.getElementById('argos-inventory-transaction-new-item');
    const newLotInput = document.getElementById('argos-inventory-transaction-new-lot');
    const newLocationInput = document.getElementById('argos-inventory-transaction-new-location');
    const desigCustInput = document.getElementById('argos-inventory-transaction-desigcust');
    const desigItemInput = document.getElementById('argos-inventory-transaction-desigitem');
    const desigLocInput = document.getElementById('argos-inventory-transaction-desigloc');
    const lastPltgDateInput = document.getElementById('argos-inventory-transaction-last-pltg-date');
    const reasonInput = document.getElementById('argos-inventory-transaction-reason');
    if (reasonInput) reasonInput.value = '';
    if (sourceInput) sourceInput.value = snapshot.source || '';
    if (qtyInput) qtyInput.value = '0';
    if (priorityInput) priorityInput.value = normalizeArgosInventoryTransactionPriorityValue(snapshot.priority) || '';
    if (newItemInput) newItemInput.value = snapshot.itemCode || '';
    if (newLotInput) {
        const snapshotLotCode = String(snapshot.lotCode || '').trim().toUpperCase();
        const hasSnapshotLotOption = Array.from(newLotInput.options || []).some((option) => option.value === snapshotLotCode);
        newLotInput.value = snapshotLotCode && hasSnapshotLotOption ? snapshotLotCode : '';
    }
    if (newLocationInput) newLocationInput.value = snapshot.locationCode || '';
    if (desigCustInput) desigCustInput.value = snapshot.desigCust || '';
    if (desigItemInput) desigItemInput.value = snapshot.desigItem || '';
    if (desigLocInput) desigLocInput.value = snapshot.desigLoc || '';
    if (lastPltgDateInput) lastPltgDateInput.value = '';
}

function showArgosReclassOpenModal(modal, action) {
    setArgosInventoryTransactionAction(action);
    setArgosInventoryTransactionHoldAction('none');
    const reviewButton = document.getElementById('argos-inventory-transaction-review');
    if (reviewButton) reviewButton.classList.toggle('hidden', !isEvalWorkManagerUser());
    argosInventoryTransactionState.draftBaseline = captureArgosInventoryTransactionDraftBaseline(modal);
    modal.classList.remove('hidden');
}

function isArgosReclassOpenReadCurrent(read) {
    return read.state === argosInventoryTransactionState && read.revision === argosInquiryOpenRevision
        && read.owner === getSupabaseReadIdentityScope() && read.view === getCurrentVisibleViewId()
        && !read.controller.signal.aborted;
}

function applyArgosReclassOpenRefresh(read, freshGroup) {
    const currentContext = getProductionLiveSyncContext();
    if (!isArgosReclassOpenReadCurrent(read)
        || freshGroup.scope && currentContext.scope !== freshGroup.scope
        || freshGroup.permission && currentContext.dataPermissionVersion !== freshGroup.permission) return;
    const refreshedItem = freshGroup.row || read.state.item;
    const refreshedModel = buildItemInquiryViewModel(refreshedItem, freshGroup.rows);
    if (!shouldApplyArgosItemInquiryRefresh(read.state, read.modal, read.inquiryEl, refreshedModel)) return;
    read.state.item = refreshedItem;
    read.state.inquiryModel = refreshedModel;
    read.state.verifiedInquiryGroup = freshGroup;
    if (read.inquiryEl && read.state === argosInventoryTransactionState) {
        read.inquiryEl.innerHTML = renderArgosReclassInquiryEditor(refreshedModel, read.state.snapshot.uniqueId);
    }
}

function refreshArgosReclassOpenInquiry(item, modal, inquiryEl) {
    if (!canUseProductionLiveSync()) return;
    const read = { state: argosInventoryTransactionState, revision: argosInquiryOpenRevision,
        owner: getSupabaseReadIdentityScope(), view: getCurrentVisibleViewId(), modal, inquiryEl, controller: new AbortController() };
    argosInquiryReadController?.abort();
    argosInquiryReadController = read.controller;
    requestAnimationFrame(() => {
        if (!isArgosReclassOpenReadCurrent(read)) return;
        clearSupabaseReadFailuresForVisibleContext({ adapters: [{ sourceKeys: ['ph_master_inventory'] }] });
        void loadArgosItemInquiryRows(item, { signal: read.controller.signal })
            .then(freshGroup => applyArgosReclassOpenRefresh(read, freshGroup))
            .catch(() => { /* Keep the displayed row and draft through background read failures. */ })
            .finally(() => {
                if (argosInquiryReadController === read.controller) argosInquiryReadController = null;
            });
    });
}

/** @param {string} uid @param {string} action @param {string} sourceView @param {object} options @returns {false} */
function openArgosInventoryTransactionModal(uid = '', action = 'reclass', sourceView = '', options = {}) {
    const context = resolveArgosReclassOpenContext(uid, sourceView, options);
    if (!context) return false;
    const opened = createArgosReclassOpenState(context, options);
    const inquiryEl = renderArgosReclassOpenHeader(opened);
    if (inquiryEl?.parentElement) mountReclassTaListAction(inquiryEl.parentElement, context.item, globalThis.GncTaList);
    resetArgosReclassOpenInputs(context.item, opened.snapshot);
    showArgosReclassOpenModal(opened.modal, action);
    renderMoveRecovery();
    if (navigator.onLine !== false) void checkFailedRowMoves(getArgosReclassLiveEditIdentityKey(), opened.snapshot.uniqueId);
    refreshArgosReclassOpenInquiry(context.item, opened.modal, inquiryEl);
    return false;
}

/** @param {object|null} entry @returns {string} */
function buildArgosReclassActionFieldsHtml(entry = null) {
    const safeEntry = entry && typeof entry === 'object' ? entry : { unique_id: '', values: {} };
    const uid = String(safeEntry.unique_id || '').trim();
    const values = safeEntry.values && typeof safeEntry.values === 'object' ? safeEntry.values : {};
    if (!RECLASS_ACTION_WORKFLOW_V3_ENABLED) return '';
    const originalOh = Number(String(values.ptronhand == null ? '' : values.ptronhand).replace(/,/g, ''));
    const globalHoldProposal = getArgosReclassV3HoldProposal();
    const repOperations = isArgosReclassRepOperations(safeEntry);
    const buttons = ['move_up', 'move_down', 'recount', 'hold', 'take_off_hold', 'priority_change', 'stop_ship', 'off_stop_ship', 'sheared'].filter(action => RECLASS_ACTION_WORKFLOW_V5_ORDER.includes(action)).filter((action) => !repOperations || ['priority_change', 'hold', 'take_off_hold', 'stop_ship', 'off_stop_ship'].includes(action)).map(action => renderArgosReclassActionButton(action, uid, originalOh, globalHoldProposal)).join('');
    const activeActions = RECLASS_ACTION_WORKFLOW_V5_ORDER.filter((action) => !!getArgosReclassV3Proposal(uid, action));
    const requestedAction = argosInventoryTransactionState?.activeReclassAction?.[uid];
    const visibleAction = activeActions.includes(requestedAction) ? requestedAction : activeActions[activeActions.length - 1];
    const proposalsHtml = visibleAction ? globalThis.buildArgosReclassV3ProposalHtml(safeEntry, visibleAction) : '';
    const scopeActions = getArgosReclassV3ScopeActionsForEntry(safeEntry);
    if (globalHoldProposal && String(globalHoldProposal.sourceUid || '') === uid && !scopeActions.includes(globalHoldProposal.action)) scopeActions.push(globalHoldProposal.action);
    const scopeHtml = scopeActions.length ? `<div class="argos-reclass-action-scope">${scopeActions.map((action) => escapeHtml(ARGOS_INVENTORY_TRANSACTION_REQUEST_LABELS[action] || getReclassActionWorkflowV2Config(action).label)).join(', ')} requested for this row. Eligible manager fanout is determined by the server.</div>` : '';
    const mobileEditor = isArgosReclassMobileEditorViewport();
    const settings = getArgosReclassScopeSettings();
    const hint = isLotEligibleForHoldStop(safeEntry.sourceRow, settings) ? ''
        : '<small role="note">' + escapeHtml(holdStopHint(settings)) + '</small>';
    const scopeCopy = settings && settings.season && settings.salesYear != null ? `${settings.season} / sales year <= ${String(settings.salesYear).slice(-2)}` : 'settings unavailable';
    const locationOverlay = getArgosReclassTemporaryOverlay(uid, false);
    const hasLocationChanges = !!(locationOverlay && locationOverlay.temporaryChangedFields && locationOverlay.temporaryChangedFields.length);
    const locationNoteHtml = repOperations ? '' : renderArgosReclassInventoryFields(safeEntry, field => field.key === 'locationnote');
    const locationDetailsHtml = `<details class="argos-reclass-action-panel argos-reclass-location-panel" data-reclass-location-details ${isArgosReclassLocationDetailsOpen(safeEntry) ? 'open' : ''}><summary class="argos-reclass-action-panel-title"><span>Inventory fields (optional) <span class="argos-reclass-location-changed" data-reclass-location-changed ${hasLocationChanges ? '' : 'hidden'}>· Changes entered</span></span><i class="ph-bold ph-caret-down argos-reclass-location-caret" aria-hidden="true"></i></summary><div class="argos-reclass-location-content"><p>Changed fields update live inventory when you send the inquiry. The same changes are queued for keyers and protected until the legacy import matches.</p><div class="argos-reclass-action-proposal-grid">${renderArgosReclassInventoryFields(safeEntry, field => field.key !== 'locationnote')}</div><small>Pri By, Eval Date and Pri Update are stamped on submission. Note Date changes only with Loc Note.</small></div></details>`;
    const resolution = getEvalWorkInquiryRowResolution(uid);
    const resolutionHtml = argosInventoryTransactionState && argosInventoryTransactionState.sourceView === 'eval-work'
        ? `<section class="eval-work-row-resolution"><div><strong>Finish this row</strong><small>Use Mark Done after choosing an action or changing a location detail, or No Action when nothing needs to change. The final row automatically sends the PDF.</small></div><div class="eval-work-row-resolution-actions"><button type="button" class="eval-work-row-resolution-btn" data-eval-row-resolution-action="done" aria-pressed="${resolution === 'done' ? 'true' : 'false'}" onclick="return setEvalWorkInquiryRowResolution(this,'done')"><i class="ph-bold ph-check-circle"></i> Mark Done</button><button type="button" class="eval-work-row-resolution-btn" data-eval-row-resolution-action="no_action" aria-pressed="${resolution === 'no_action' ? 'true' : 'false'}" onclick="return setEvalWorkInquiryRowResolution(this,'no_action')"><i class="ph-bold ph-minus-circle"></i> No Action</button></div></section>`
        : '';
    return `<section class="argos-reclass-action-panel"><div class="argos-reclass-action-panel-title"><span>Actions for this row</span>${mobileEditor ? '' : `<small>Choose an action to show its request fields. Hold / Stop starts from the selected row; the server determines any authorized matching-row scope (${escapeHtml(scopeCopy)}).</small>`}</div><div class="argos-reclass-action-grid">${buttons}</div>${hint}${buildReclassExplanationField(uid)}${scopeHtml}${proposalsHtml ? `<div class="argos-reclass-action-proposal-grid">${proposalsHtml}</div>` : ''}${locationNoteHtml}</section>${repOperations ? '' : locationDetailsHtml}${resolutionHtml}`;
}

/** @param {string} action Action key. @param {string} uid Physical row.
 * @param {number} originalOh Original stock. @param {object|null} globalHoldProposal Selected action.
 * @returns {string} Action button. */
function renderArgosReclassActionButton(action, uid, originalOh, globalHoldProposal) {
    const rule = getReclassActionWorkflowV5Config(action);
    const holdAction = RECLASS_ACTION_WORKFLOW_V3_HOLD_ACTIONS.includes(action);
    const settings = getArgosReclassScopeSettings();
    const locked = holdAction && !isLotEligibleForHoldStop(getArgosReclassRowEditorEntry(uid)?.sourceRow, settings);
    const scopeEntries = holdAction && !locked ? getArgosReclassHoldTargetEntries(action, uid) : [];
    const proposalScopeEntries = RECLASS_ACTION_WORKFLOW_V3_HOLD_ACTIONS.includes(action) ? getArgosReclassHoldProposalTargetEntries(action) : [];
    const active = RECLASS_ACTION_WORKFLOW_V3_HOLD_ACTIONS.includes(action)
        ? !!(globalHoldProposal && globalHoldProposal.action === action && (String(globalHoldProposal.sourceUid || '') === uid || proposalScopeEntries.some((candidate) => String(candidate && candidate.unique_id || '') === uid)))
        : !!getArgosReclassV3Proposal(uid, action);
    const { eligible, title } = getArgosReclassActionAvailability(action, rule, scopeEntries, originalOh);
    const actionLabel = ({ recount: 'Re-Count', sheared: 'Sheared to #' })[action] || ARGOS_INVENTORY_TRANSACTION_REQUEST_LABELS[action] || rule.label;
    return `<button type="button" class="argos-reclass-action-btn" data-reclass-v3-action="${escapeHtml(action)}" aria-pressed="${active ? 'true' : 'false'}" onclick="return toggleArgosReclassV3Action(this, '${escapeHtml(action)}')" ${locked || !(eligible || active) ? 'disabled' : ''} title="${escapeHtml(locked ? holdStopHint(settings) : title)}">${escapeHtml(actionLabel)}</button>`;
}


/** @param {object|null} item @param {string} sourceView @param {string} pressAttrs @returns {string} */
function buildArgosInventoryTransactionRailHtml(item = null, sourceView = '', pressAttrs = '') {
    const safeSourceView = String(sourceView || activeDetailSourceView || lastView || '').trim().toLowerCase();
    const access = getBloomscapesReclassAccess();
    if (!(access ? ['drive','av','suspend-tag'] : ['drive','suspend-tag']).includes(safeSourceView)) return '';
    if (safeSourceView === 'suspend-tag' && !canCurrentUserViewDockSuspendDcRequests(item)) return '';
    if (access ? !canShowBloomscapesReclassRow(item,access) : !canShowLegacyReclassRail(item,safeSourceView)) return '';
    if (!isArgosInventoryTransactionEligible(item)) return '';
    const safeUid = escJsAttrValue(firstNonEmptyValue(item.UNIQUE_ID, item.unique_id, ''));
    const safeSource = escJsAttrValue(sourceView || activeDetailSourceView || lastView || '');
    return `<button type="button"${pressAttrs ? ` ${pressAttrs}` : ''} class="app-card-bottom-btn app-card-bottom-btn--argos-reclass" aria-label="Open reclass transaction" onclick="event.stopPropagation(); return openArgosInventoryTransactionModal('${safeUid}', 'reclass', '${safeSource}')"><i class="ph ph-arrows-clockwise text-base"></i><span>Reclass</span></button>`;
}

/** @param {object} item @returns {string} */
function buildArgosInventoryTransactionRailPlaceholderHtml(item) {
    const access = getBloomscapesReclassAccess();
    if (access && (!canShowBloomscapesReclassRow(getQueueCardInventoryRow(item,'request'), access) || access.preview)) return '';
    const uid = escJsAttrValue(item.UNIQUE_ID || item.unique_id);
    return `<button type="button" class="app-card-bottom-btn app-card-bottom-btn--argos-reclass" data-fast-press-ignore onpointerdown="event.stopPropagation()" onclick="event.stopPropagation();return openQueueReclassPicker('${uid}')">⇄ Reclass</button>`;
}

function canShowLegacyReclassRail(item,sourceView) {
    const adminAccess = getSeasonYReclassAdministratorAccess(item,sourceView);
    return adminAccess === true || (adminAccess !== false &&
        (canCurrentUserUseDriveCardOptions(item,'drive') || canCurrentUserSubmitRepInventoryOperations()));
}
