async function submitQuickMoveUp(state,quantity,season) {
    ensureArgosReclassSubmissionVerification(state);
    if (state.pendingReclassMove) {
        if (!authorizeArgosReclassRow(state.item,state.sourceView,'submit')) return null;
        const prior = state.pendingReclassMove.inquiryPayload;
        return applyArgosInventoryReclassMoveCommand(state,prior,state.verificationIdentityKey);
    }
    const source = state.inquiryModel.locationRows.find(row => row.unique_id === state.snapshot.uniqueId);
    const caps = source && getArgosReclassMoveUpLotState(source);
    if (!caps || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > caps.rowMaximum) {
        throw Error('Enter a whole quantity within the available Move Up amount.');
    }
    if (!RECLASS_ACTION_WORKFLOW_V2_SEASONS.includes(season) || season === getArgosReclassRowCurrentSeason(source)) {
        throw Error('Choose a different target season.');
    }
    const split = {quantity,destinationSeason:season};
    if (usesAgMetricReclassDestinationFields()) split.destinationFields = {};
    const payload = {
        rowOverlays:[{unique_id:source.unique_id,proposals:[{action:'move_up',splits:[split]}]}],
        reclassExplanations:{[source.unique_id]:`Move Up to ${season} (${quantity})`}
    };
    authorizeArgosReclassSubmissionRows(payload,state);
    return applyArgosInventoryReclassMoveCommand(state,payload,state.verificationIdentityKey);
}

function prepareQuickMoveUp(item,sourceView) {
    const row = resolveCanonicalInventoryRow(item,sourceView);
    if (!row || !authorizeArgosReclassRow(row,sourceView,'open')) return null;
    const snapshot = getArgosInventorySourceSnapshot(row);
    const inquiryModel = buildItemInquiryViewModel(row,getItemInquiryRows(row));
    const entry = inquiryModel.locationRows.find(candidate => candidate.unique_id === snapshot.uniqueId);
    if (!entry || !canStageArgosReclassAction(entry,'move_up',sourceView)) return null;
    const maximum = Math.floor(getArgosReclassMoveUpLotState(entry).rowMaximum);
    const seasons = RECLASS_ACTION_WORKFLOW_V2_SEASONS.filter(season => season !== getArgosReclassRowCurrentSeason(entry));
    if (maximum < 1 || !seasons.length) {
        showToast('Move Unavailable','No allowable Move Up quantity is available for this row.',true);
        return null;
    }
    return {item:row,snapshot,inquiryModel,sourceView,backgroundSubmission:true,maximum,seasons,
        verificationIdentityKey:getArgosReclassLiveEditIdentityKey()};
}

function quickMoveUpMarkup(state) {
    const snapshot = state.snapshot;
    const title = escapeHtml([snapshot.commonName,snapshot.contSize,snapshot.locationCode].filter(Boolean).join(' · '));
    const options = state.seasons.map(season => `<option value="${escapeHtml(season)}">${escapeHtml(season)}</option>`).join('');
    return `<form class="argos-tx-form">
        <header class="argos-tx-header"><strong id="move-up-quick-title">Move Up</strong><span>${title}</span></header>
        <div class="argos-tx-body argos-reclass-action-proposal-grid">
            <label class="argos-reclass-action-proposal">How many (Qty)
                <input class="argos-reclass-row-input" type="number" name="quantity" min="1" max="${state.maximum}" step="1" inputmode="numeric" required autofocus>
            </label>
            <label class="argos-reclass-action-proposal">What season (Target Season)
                <select class="argos-reclass-row-input" name="season" required><option value="">Choose season</option>${options}</select>
            </label>
            <p role="status"></p>
        </div>
        <footer class="argos-tx-footer"><button class="argos-reclass-action-btn" type="button">CANCEL</button>
            <button class="argos-reclass-action-btn" type="submit">SUBMIT</button></footer>
    </form>`;
}

function bindQuickMoveUp(dialog,state) {
    const form = dialog.querySelector('form');
    const submit = form.querySelector('[type="submit"]');
    const cancel = form.querySelector('[type="button"]');
    const status = form.querySelector('[role="status"]');
    const quantityInput = form.elements.quantity;
    const seasonInput = form.elements.season;
    cancel.onclick = () => dialog.close();
    dialog.addEventListener('cancel',event => {
        if (submit.disabled) event.preventDefault();
    });
    dialog.addEventListener('close',() => dialog.remove(),{once:true});
    form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = cancel.disabled = true;
        status.textContent = 'Submitting move…';
        try {
            const receipt = await submitQuickMoveUp(state,quantityInput.valueAsNumber,seasonInput.value);
            if (receipt) {
                dialog.close();
                showToast('Move Saved','Inventory move confirmed. Delivery queued.');
            } else status.textContent = 'The move has not been confirmed.';
        } catch (error) {
            status.textContent = error.message;
        } finally {
            submit.disabled = cancel.disabled = false;
            quantityInput.disabled = seasonInput.disabled = Boolean(state.pendingReclassMove);
            submit.textContent = state.pendingReclassMove ? 'RETRY' : 'SUBMIT';
        }
    };
}

function openMoveUpQuickReclass(item,sourceView) {
    const state = prepareQuickMoveUp(item,sourceView);
    if (!state || document.getElementById('move-up-quick-reclass')) return false;
    const dialog = document.createElement('dialog');
    dialog.id = 'move-up-quick-reclass';
    dialog.setAttribute('aria-labelledby','move-up-quick-title');
    dialog.innerHTML = quickMoveUpMarkup(state);
    bindQuickMoveUp(dialog,state);
    document.body.append(dialog);
    dialog.showModal();
    return false;
}

function invalidateNcrPostSaveViews() {
    managerReviewInventoryDirty = true;
    moveUpInventoryDirty = true;
    markViewDirty('review');
    markViewDirty('move-up');
    markViewDirty('tasks');
    taskScopedQueueItemsCache.clear();
    taskHotStateCache.clear();
    taskResolvedStateCache = null;
}

async function finishSavedNcrPrompt(item,prefix,sourceItem,approvalType,approvalMessage,routeToManagerApproval) {
    prepareNcrReleaseEmailDraftFromSaveContext(item,prefix,sourceItem);
    applyNcrApprovalMessageToDraft(sourceItem,approvalMessage);
    const photoUrls = getNcrReleasePhotoUrlsFromSaveContext(item,prefix,sourceItem);
    if (approvalType === 'move-up') {
        return openMoveUpApprovalRowForm(sourceItem,{approvalMessage,photoUrls,allowMissingPhoto:true});
    }
    if (approvalType === 'new-crop') {
        return routeToManagerApproval ? openInventoryEditQuickActionApprovalRowForm(sourceItem,'ncr',{
            approvalMessage,photoUrls,allowMissingPhoto:true,forceManagerApprovalQueue:true
        }) : openNcrApprovalRowForm(sourceItem,{approvalMessage,photoUrls});
    }
    try {
        await submitNcrApprovalToDylan(sourceItem,approvalType,{photoUrls,approvalMessage,recommendationMeta:null});
        clearNcrDraft(sourceItem);
        invalidateNcrPostSaveViews();
        showNcrApprovalSentToast(approvalType);
        return true;
    } catch (error) {
        showToast('Approval Failed',error?.message || 'Could not send the New Crop Release approval.',true);
        return false;
    }
}

async function finishDeclinedNcrPrompt(sourceItem) {
    try {
        await persistNcrCompletionRecord(buildNcrCompletionRecord(sourceItem,false));
        invalidateNcrPostSaveViews();
    } catch {
        globalThis.reportHandledRuntimeIssue?.('finishDeclinedNcrPrompt','HANDLED_OPERATION_FAILURE');
    }
    return false;
}
async function promptAndSendNcrReleaseEmailFromSave(item = null,prefix = '',options = {}) {
    const safeOptions = options || {};
    const sourceItem = getNcrReleaseSourceItemForSave(item,prefix,safeOptions);
    const context = {...safeOptions,sourceItem};
    if (!shouldOfferNcrReleaseEmailForSave(item,prefix,context)) return false;
    const sourceSeasonCode = getNcrSeasonCode(sourceItem);
    const approvalType = isNcrMoveUpSeasonCode(sourceSeasonCode) ? 'move-up'
        : getNcrApprovalTypeForItem(sourceItem,prefix === 'move-up' ? 'move-up' : '');
    if (approvalType === 'move-up' && usesAgMetricReclassDestinationFields()) {
        const result = await openNcrEmailModal(sourceItem,approvalType,{noChoice:'cancel',directYesChoice:'email'});
        if (getApprovalPromptChoice(result,'cancel') !== 'email') return false;
        return openMoveUpQuickReclass(sourceItem,activeDetailSourceView || safeOptions.sourceView || 'drive');
    }
    const routeToManagerApproval = shouldRoutePostSaveApprovalToManagerQueue(prefix,safeOptions);
    const result = await openNcrEmailModal(sourceItem,approvalType,{
        allowShearList:shouldOfferShearListPromptForSave(item,prefix,context),
        directYesChoice:routeToManagerApproval ? 'email' : ''
    });
    const choice = getApprovalPromptChoice(result,'cancel');
    if (choice === 'shear') return openShearListPromptForSavedRow(item,prefix,{...context,forceShearListPrompt:true});
    if (choice === 'done') return finishDeclinedNcrPrompt(sourceItem);
    if (choice !== 'email') return false;
    return finishSavedNcrPrompt(item,prefix,sourceItem,approvalType,getApprovalPromptMessage(result),routeToManagerApproval);
}

function canSubmitArgosReclassForRow(state, payload) {
    authorizeArgosReclassSubmissionRows(payload, state);
    return true;
}

function beginArgosReclassSubmission(state) {
    const identityKey = getArgosReclassLiveEditIdentityKey();
    const apply = document.getElementById('argos-inventory-transaction-apply');
    const isIdentityCurrent = () => identityKey === getArgosReclassLiveEditIdentityKey();
    const isContextCurrent = () => (argosInventoryTransactionState === state || state.backgroundSubmission) && isIdentityCurrent();
    state.submitting = true;
    if (apply) {
        apply.disabled = true;
        apply.textContent = 'Preparing inquiry...';
    }
    return { state, identityKey, apply, isIdentityCurrent, isContextCurrent, moveSaved: false,
        actorUsername: getCurrentReclassDeliveryActor(), sourceView: String(state.sourceView || 'drive') };
}

function buildArgosReclassSubmissionPayload(state, confirmedPayload) {
    if (state.pendingReclassMove) return getArgosInventoryTransactionPayloadForPendingMove(state, null);
    return confirmedPayload || applyArgosInventoryTransactionSourceContext(buildArgosInventoryTransactionPayload());
}

function isArgosReclassMovePayload(payload) {
    return (payload?.rowOverlays || []).some(overlay => (overlay.proposals || [])
        .some(proposal => ['move_up', 'move_down'].includes(String(proposal?.action || ''))));
}

function announcePendingArgosReclassMove(state) {
    if (!state.pendingReclassMove?.inFlight) return false;
    closeArgosInventoryTransactionModal({ background: true });
    showToast('Saving Moves', 'The move is saved on this device and awaiting confirmation.');
    return true;
}
async function prepareEvalWorkReclassMove(setup, payload, inquiry) {
    const { transactionState: state, identityKey } = setup;
    state.backgroundSubmission = true;
    const work = applyArgosInventoryReclassMoveCommand(state, payload, identityKey);
    if (!state.pendingReclassMove?.inFlight) {
        await work;
        return false;
    }
    setup.inquirySnapshot = removeConfirmedMoveProposalsFromInquiryPayload(inquiry);
    setup.movePending = true;
    announcePendingArgosReclassMove(state);
    void work.then(result => {
        setup.movePending = false;
        if (result && identityKey === getArgosReclassLiveEditIdentityKey()) {
            showToast('Moves Saved', 'Inventory moves were saved and confirmed.');
        }
    }).catch(error => {
        setup.movePending = false;
        setup.moveError = error;
        if (identityKey === getArgosReclassLiveEditIdentityKey()) {
            showToast('Move Not Confirmed', error.inventoryMovePending
                ? 'Your saved command will retry with the same request ID.'
                : String(error.message || 'The database save failed. Review the worksheet before retrying.'), true);
        }
    });
    return true;
}

async function confirmArgosReclassMoveSubmission(submission, inquiryPayload) {
    const { state, identityKey, sourceView } = submission;
    state.backgroundSubmission = true;
    const moveWork = applyArgosInventoryReclassMoveCommand(state, inquiryPayload, identityKey);
    announcePendingArgosReclassMove(state);
    const result = await moveWork;
    if (!result || !submission.isContextCurrent()) return null;
    submission.moveSaved = true;
    const original = inquiryPayload || applyArgosInventoryTransactionSourceContext(buildArgosInventoryTransactionPayload());
    const remaining = removeConfirmedMoveProposalsFromInquiryPayload(original);
    if (hasRemainingArgosReclassInquiry(remaining, sourceView)) return remaining;
    showToast('Moves Saved', 'Inventory moves were saved and confirmed.');
    const view = getCurrentVisibleViewId();
    if (view) queueInteractiveViewRender(view, false, false, 0, 120);
    return null;
}

function queueArgosReclassInquiryDraft(submission, payload) {
    const pendingDraft = persistPendingReclassDeliveryDraft(payload, submission.actorUsername, submission.sourceView);
    if (!pendingDraft) {
        throw Object.assign(new Error('This device could not preserve the Reclass inquiry draft. Keep this editor open and retry.'),
            { code: 'RECLASS_DRAFT_STORAGE_UNAVAILABLE' });
    }
    submission.state.backgroundSubmission = true;
    closeArgosInventoryTransactionModal({ background: true });
    showToast('Queueing Inquiry', 'Your inquiry draft is saved on this device.');
    void dispatchPendingReclassDeliveryDraft(pendingDraft).catch(error => reportArgosReclassDraftFailure(error, pendingDraft, submission));
}

function didArgosReclassRequestLiveEdits(payload) {
    return payload.workflowPolicyVersion === RECLASS_ACTION_WORKFLOW_V6_POLICY_VERSION
        || payload.workflowPolicyVersion === RECLASS_ACTION_WORKFLOW_V7_POLICY_VERSION && (
            (payload.transaction?.holdStopProposals || []).length > 0
            || (payload.rowOverlays || []).some(overlay => (overlay.fieldEdits || []).length > 0
                || (overlay.proposals || []).some(proposal => proposal.action === 'priority_change')));
}

async function finishArgosReclassInquiry(submission, payload) {
    const result = await postArgosInventoryTransactionPayload(payload);
    if (!result || result.ok === false && !result.liveEdits?.length) {
        const fallback = result?.status === 'conflict'
            ? 'The source rows changed. Sync, review the worksheet, and send again.'
            : 'Reclass inquiry could not be queued. Your draft is still open so you can retry.';
        throw new Error(getFriendlyBackendErrorMessage(firstNonEmptyValue(result?.message, result?.error, result?.rawResponse, ''), fallback));
    }
    rememberQueuedReclassDelivery(payload, result, submission.actorUsername, submission.sourceView);
    if (payload.transaction?.requestActions?.includes('recount')) {
        reclassRecountLoaded = false;
        void loadReclassRecountJobs(true);
    }
    if (!submission.isIdentityCurrent()) return;
    const live = didArgosReclassRequestLiveEdits(payload)
        ? applyConfirmedArgosReclassLiveEdits(result, submission.identityKey) : null;
    if (!submission.isContextCurrent()) return;
    const unavailableUsers = Array.isArray(result.unavailableUsernames)
        ? result.unavailableUsernames.map(value => String(value || '').trim()).filter(Boolean) : [];
    if (argosInventoryTransactionState === submission.state) closeArgosInventoryTransactionModal();
    if (unavailableUsers.length) {
        showToast('Recipient Notice', `Report queued for available recipients. Unavailable: ${unavailableUsers.join(', ')}.`);
    } else if (live && (live.stale || live.applied === 0)) {
        showToast('Updating Inventory', 'Your inquiry was accepted. The latest inventory status is being refreshed automatically.');
    } else if (live?.applied > 0) {
        showToast('Reclass Applied & Saved', 'Live edits are confirmed. The report is queued for delivery.');
    }
    void pollReclassDeliveryJobs();
}

function resetArgosReclassSubmitButton({ apply, state, isContextCurrent }) {
    state.submitting = false;
    if (apply && argosInventoryTransactionState === state && isContextCurrent()
        && document.getElementById('argos-inventory-transaction-apply') === apply) {
        apply.disabled = false;
        setArgosInventoryTransactionAction(state.action || 'reclass');
    }
}
async function submitArgosInventoryTransaction(event = null, confirmedPayload = null) {
    event?.preventDefault?.();
    const state = argosInventoryTransactionState;
    if (!state || state.submitting) return false;
    const submission = beginArgosReclassSubmission(state);
    try {
        ensureArgosReclassSubmissionVerification(state);
        if (!submission.isContextCurrent()) return false;
        let payload = buildArgosReclassSubmissionPayload(state, confirmedPayload);
        if (!canSubmitArgosReclassForRow(state, payload)) return false;
        const hasMoves = isArgosReclassMovePayload(payload);
        if (hasMoves || state.pendingReclassMove) {
            payload = await confirmArgosReclassMoveSubmission(submission, payload);
            if (!payload) return false;
        }
        payload = await applyArgosInventoryTransactionEmailRecipients(payload);
        if (!submission.isContextCurrent()) return false;
        if (!payload) {
            if (submission.moveSaved) showToast('Moves Saved', 'Inventory moves were saved. Your remaining inquiry draft is still open.');
            return false;
        }
        if (submission.apply) submission.apply.textContent = 'Queueing...';
        if (hasMoves || state.pendingReclassMove) await finishArgosReclassInquiry(submission, payload);
        else queueArgosReclassInquiryDraft(submission, payload);
    } catch (error) {
        reportArgosReclassSubmitFailure(error, submission);
    } finally {
        resetArgosReclassSubmitButton(submission);
    }
    return false;
}

function stageReclassSplitInput(split,field,input) {
    if (field.startsWith('destinationHoldStop')) {
        const uid = input.closest('[data-reclass-row-card]')?.getAttribute('data-reclass-row-card');
        const source = getArgosReclassRowEditorEntry(uid)?.sourceRow;
        if (!isLotEligibleForHoldStop(source, getArgosReclassScopeSettings())) return;
    }
    const value = String(input.value ?? '');
    if (field === 'destinationHoldStopCode' && !value && split.destinationHoldStopCode) {
        split.clearDestinationHold = true;
        split.destinationHoldStopReason = '';
        const reason = input.closest('.argos-reclass-move-split')?.querySelector('[data-reclass-v3-proposal-field="destinationHoldStopReason"]');
        if (reason) reason.value = '';
    }
    if (field === 'destinationHoldStopCode' && value) delete split.clearDestinationHold;
    if (field === 'destinationLocationNote' && !value && !Object.hasOwn(split,field) && input.ownerDocument?.activeElement !== input) return;
    split[field] = value;
}

function confirmArgosReclassHoldReplacement(normalized, rule, globalHoldProposal) {
    if (!globalHoldProposal || globalHoldProposal.action === normalized) return true;
    const conflictingRule = getReclassActionWorkflowV2Config(globalHoldProposal.action);
    const hasEnteredData = !!String(globalHoldProposal.reason || '').trim();
    return window.confirm(`Replace ${conflictingRule.label} with ${rule.label} for this selected row and any server-authorized matching rows${hasEnteredData ? ' and discard its entered reason' : ''}?`);
}

function createArgosReclassLocalActionProposal(normalized, uid, values, rule) {
    const rowMap = getArgosReclassRowProposalMap(uid, true);
    const proposal = { action: normalized };
    if (rule.kind === 'priority') proposal.priority = String(values.priority == null ? '' : values.priority);
    if (rule.kind === 'move') Object.assign(proposal, { splits: [{ quantity: '', destinationSeason: '' }], applyHold: false, holdReason: '' });
    if (rule.kind === 'sheared') proposal.quantity = '';
    rowMap[normalized] = proposal;
}

function createArgosReclassActionProposal(normalized, uid, entry, rule, globalHoldProposal, isHoldAction) {
    if (argosReclassMultiActionState.rowResolutions instanceof Map) argosReclassMultiActionState.rowResolutions.delete(uid);
    const values = entry.values && typeof entry.values === 'object' ? entry.values : {};
    const originalOh = Number(String(values.ptronhand == null ? '' : values.ptronhand).replace(/,/g, ''));
    if (rule.kind === 'sheared' && (!Number.isFinite(originalOh) || originalOh < 1)) {
        showToast('Action Unavailable', `${rule.label} requires a positive original OH.`, true);
        return false;
    }
    if (!isHoldAction) {
        createArgosReclassLocalActionProposal(normalized, uid, values, rule);
        return true;
    }
    if (!confirmArgosReclassHoldReplacement(normalized, rule, globalHoldProposal)) return false;
    argosReclassMultiActionState.holdStopProposals = {
        [normalized]: { action: normalized, reason: '', sourceUid: uid, holdstopbegindate: rule.kind === 'hold_off' ? null : new Date().toLocaleDateString('en-CA') }
    };
    return true;
}
function toggleArgosReclassV3Action(button = null, action = '', sourceUid = '') {
    const normalized = String(action || '').trim().toLowerCase();
    const card = button && button.closest ? button.closest('[data-reclass-row-card]') : null;
    const uid = String(card && card.getAttribute('data-reclass-row-card') || sourceUid || '').trim();
    const entry = getArgosReclassRowEditorEntry(uid);
    const rule = getReclassActionWorkflowV5Config(normalized);
    if (!entry || !rule) return false;
    if (!canStageArgosReclassAction(entry, normalized)) return false;
    if (isArgosReclassRepOperations(entry) && !['priority_change', 'hold', 'take_off_hold', 'stop_ship', 'off_stop_ship'].includes(normalized)) return false;
    const isHoldAction = RECLASS_ACTION_WORKFLOW_V3_HOLD_ACTIONS.includes(normalized);
    const globalHoldProposal = getArgosReclassV3HoldProposal();
    const existing = isHoldAction && globalHoldProposal && globalHoldProposal.action === normalized
        ? globalHoldProposal : getArgosReclassV3Proposal(uid, normalized);
    if (!existing && !requireReclassExplanation(uid)) return false;
    card?.querySelectorAll('[data-reclass-v3-proposal-field]').forEach(input => handleArgosReclassV3ProposalInput(input));
    const previousAction = argosInventoryTransactionState?.activeReclassAction?.[uid];
    if (argosInventoryTransactionState) {
        argosInventoryTransactionState.activeReclassAction ||= {};
        argosInventoryTransactionState.activeReclassAction[uid] = normalized;
    }
    if (existing && previousAction !== normalized) { refreshArgosReclassMultiActionUi(); return false; }
    if (existing) {
        if (isHoldAction) argosReclassMultiActionState.holdStopProposals = {};
        else {
            const rowMap = getArgosReclassRowProposalMap(uid, false) || {};
            delete rowMap[normalized];
            if (!Object.keys(rowMap).length) argosReclassMultiActionState.rowProposals.delete(uid);
        }
    } else {
        if (!createArgosReclassActionProposal(normalized, uid, entry, rule, globalHoldProposal, isHoldAction)) return false;
    }
    if (argosInventoryTransactionState) argosInventoryTransactionState.reclassDraftsByRowUid = argosReclassMultiActionState.rowProposals;
    if (argosInventoryTransactionState) argosInventoryTransactionState.idempotencyToken = generateArgosInventoryTransactionId('reclass_inquiry');
    refreshArgosReclassMultiActionUi();
    captureEvalWorkLocalDraftSoon(0);
    return false;
}
function refreshReclassBalance(card, uid) {
    const entry = getArgosReclassRowEditorEntry(uid);
    card.querySelectorAll('[data-reclass-move-balance]').forEach((node) => {
        node.textContent = getArgosReclassMoveBalanceText(entry);
        node.setAttribute('data-over-limit', String(getArgosReclassMoveBalance(entry).remaining < 0));
    });
}
function handleArgosReclassV3ProposalInput(input = null) {
    const card = input && input.closest ? input.closest('[data-reclass-row-card]') : null;
    const uid = String(card && card.getAttribute('data-reclass-row-card') || '').trim();
    const action = String(input && input.getAttribute('data-reclass-v3-proposal-action') || '').trim().toLowerCase();
    const field = String(input && input.getAttribute('data-reclass-v3-proposal-field') || '').trim();
    const proposal = RECLASS_ACTION_WORKFLOW_V3_HOLD_ACTIONS.includes(action) ? getArgosReclassV3HoldProposal() : getArgosReclassV3Proposal(uid, action);
    if (!proposal || !field) return false;
    if (['move_up', 'move_down'].includes(action)) {
        const splitIndex = Number(input.getAttribute('data-reclass-split-index'));
        if (['quantity', 'destinationSeason', 'destinationLocation', 'destinationHoldStopCode', 'destinationHoldStopReason', 'destinationLocationNote'].includes(field) && Number.isInteger(splitIndex) && proposal.splits && proposal.splits[splitIndex]) stageReclassSplitInput(proposal.splits[splitIndex],field,input);
        else return false;
        refreshReclassBalance(card, uid);
        markArgosReclassProposalEdited(uid);
        return true;
    }
    const value = field === 'holdstopreason' || field === 'reason'
        ? String(input.value == null ? '' : input.value).toLowerCase()
        : String(input.value == null ? '' : input.value);
    if ((field === 'holdstopreason' || field === 'reason') && input.value !== value) input.value = value;
    proposal[field] = value;
    if (action === 'sheared' && field === 'quantity') {
        refreshReclassBalance(card, uid);
        const preview = card && card.querySelector('[data-sheared-request-preview="true"]');
        if (preview) preview.textContent = value.trim() ? `${value.trim()}-->#` : 'â€”';
    }
    if (field === 'reason' && RECLASS_ACTION_WORKFLOW_V3_HOLD_ACTIONS.includes(action)) {
        document.querySelectorAll('[data-reclass-v3-proposal-field="reason"]').forEach((other) => {
            if (other !== input && other.getAttribute('data-reclass-v3-proposal-action') === action) other.value = value;
        });
    }
    markArgosReclassProposalEdited(uid);
    return true;
}
async function reassignEvalWork(workId = '') {
    const work = getEvalWorkById(workId);
    if (!work || !evalWorkManager) return false;
    await ensureAssignableAppUsers(false).catch(() => []);
    const selectedEmails = await openGroupedBloomNcrRecipientModal([], getEvalWorkAssigneeUsernames(work).map(resolveRequestRecipientEmail).filter(Boolean), {
        brandLabel: 'GNC PH Eval Work', title: 'Reassign Eval Work', confirmLabel: 'Use Evaluators',
        searchPlaceholder: 'Search Eval users...', selectionNoun: 'evaluator', appUsersOnly: true,
        allowedUsernames: eligibleEvalRoster('evaluation'), requiredEmails: []
    });
    if (selectedEmails === null) return false;
    const assigneeUsernames = eligiblePickerRows(getEvalWorkAssigneesByEmails(selectedEmails),'evaluation').map(entry=>entry.username);
    if (!assigneeUsernames.length) return false;
    try {
        const result = await evalWorkApi('reassign', { workId: work.id, expectedVersion: work.version, assigneeUsernames });
        Object.assign(work, result.data || {});
        showToast('Eval Work Reassigned', `${assigneeUsernames.length} evaluator${assigneeUsernames.length === 1 ? '' : 's'} selected. Their assignment email is queued.`);
        scheduleRequestRender(0, 0, true);
    } catch (error) { showToast('Reassign Failed', String(error && error.message ? error.message : 'Could not reassign Eval Work.'), true); }
    return false;
}

async function chooseEvalWorkAssignee() {
    await ensureAssignableAppUsers(false).catch(() => []);
    const state = evalWorkSetupState.transactionState || argosInventoryTransactionState || {};
    const selectedEmails = await openGroupedBloomNcrRecipientModal([state.item].filter(Boolean), (evalWorkSetupState.assigneeUsernames || []).map(resolveRequestRecipientEmail).filter(Boolean), {
        brandLabel: 'GNC PH Eval Work',
        title: 'Select Evaluator',
        confirmLabel: 'Use Evaluators',
        searchPlaceholder: 'Search Eval users...',
        previewLabel: 'Review assignment',
        selectionNoun: 'evaluator',
        appUsersOnly: true,
        allowedUsernames: eligibleEvalRoster('reclass'), recipientCapability:'reclass',
        requiredEmails: []
    });
    if (selectedEmails === null) return false;
    const assignees = eligiblePickerRows(getEvalWorkAssigneesByEmails(selectedEmails),'reclass');
    if (!assignees.length) {
        showToast('Choose Evaluators', 'Select at least one Eval user with an email address.', true);
        return false;
    }
    evalWorkSetupState.assigneeUsernames = assignees.map((entry) => entry.username);
    syncEvalWorkSetupSummary();
    return false;
}

async function chooseEvalWorkCompletionRecipients() {
    const state = evalWorkSetupState.transactionState || argosInventoryTransactionState || {};
    const selected = await openGroupedBloomNcrRecipientModal([state.item].filter(Boolean), evalWorkSetupState.completionRecipients || [], {
        brandLabel: 'GNC PH Eval Work',
        title: 'Select Completion Recipients',
        recipientCapability: 'reclass',
        requiredEmails: []
    });
    if (selected !== null) evalWorkSetupState.completionRecipients = dedupeRequestEmailRecipients(selected || []);
    syncEvalWorkSetupSummary();
    return false;
}
function focusEvalWorkSetupAssignee(button) {
    setTimeout(() => {
        try {
            button?.focus({ preventScroll: true });
        } catch {
            globalThis.safeIgnoreProbeError?.('openEvalWorkSetupFromReclass');
        }
    }, 30);
}
function reconcileReclassStatusRead(raw) {
    const uid = String(raw.unique_id || raw.UNIQUE_ID || '');
    const current = findItemByUniqueId(uid);
    const incomingRevision = window.GncDatabase.driveEvidenceRevision(raw.last_updated || raw.LAST_UPDATED);
    const currentRevision = window.GncDatabase.driveEvidenceRevision(current?.last_updated || current?.LAST_UPDATED);
    if (currentRevision > incomingRevision || !incomingRevision) return;
    const status = {};
    ['priority', 'holdstopcode', 'holdstopreason'].forEach(key => { status[key] = status[key.toUpperCase()] = raw[key] ?? raw[key.toUpperCase()] ?? ''; });
    const evidence = Object.fromEntries(window.GncDatabase.driveEvidenceColumns.map(key => [key,
        Object.hasOwn(raw,key) ? raw[key] : current?.[key] ?? current?.[key.toUpperCase()] ?? null]));
    applyArgosInventoryTransactionReturnedRow({ ...current, ...raw, ...status }, uid, { confirmedEvidence: evidence });
}
