/** Checks whether this worksheet still belongs to the authorized session.
 * @param {object|null} state The open worksheet.
 * @returns {void}
 */
function ensureArgosReclassSubmissionVerification(state = null) {
    const identityKey = getArgosReclassLiveEditIdentityKey();
    if (!state || !canUseProductionLiveSync() || !getSupabaseReadIdentityScope()
        || state.verificationIdentityKey && state.verificationIdentityKey !== identityKey
        || state.verifiedInquiryGroup && state.verifiedInquiryGroup.identityKey !== identityKey) {
        throw Object.assign(new Error('Reclass access changed. Sign in to the original account before submitting this draft.'),
            { code: 'RECLASS_SESSION_REQUIRED' });
    }
}

function readReclassConfirmationPayload() {
    return applyArgosInventoryTransactionSourceContext(buildArgosInventoryTransactionPayload());
}

/** @param {Error} error Submission error. @returns {string} Safe reason code. */
function reclassExceptionReason(error) {
    const identifier = /^(?:INVENTORY_RECLASS|DRIVE_RECLASS|RECLASS)_[A-Z0-9_]{2,70}$/;
    const message = String(error?.message || error?.code || '');
    const code = String(error?.code || '');
    if (identifier.test(message)) return message;
    if (identifier.test(code)) return code;
    if (/The draft changed\./i.test(message)) return 'RECLASS_DRAFT_CHANGED';
    if (/choose at least one|reclass explanation|quantity|requires a hold\/stop reason|hold\/stop requires current season/i.test(message)) {
        return 'RECLASS_DRAFT_VALIDATION_REQUIRED';
    }
    if (/is not defined|before initialization/.test(message)) return 'RECLASS_RUNTIME_REFERENCE_ERROR';
    if (/is not a function|cannot read properties/i.test(message)) return 'RECLASS_RUNTIME_TYPE_ERROR';
    return 'RECLASS_OPERATION_FAILED';
}

/** Publishes a bounded exception reason without copying worksheet text into Watchdog. */
function reportReclassOperationException(error, operation) {
    const reason = reclassExceptionReason(error);
    if (!['RECLASS_DRAFT_CHANGED', 'RECLASS_DRAFT_VALIDATION_REQUIRED'].includes(reason)) {
        globalThis.GncRuntimeWatchdog?.record?.('OPERATIONAL_FAILURE', {
            severity: 'high',
            sub_module: 'reclass',
            error_message: 'Reclass ' + operation + ' failed: ' + reason,
            suspected_functions: [operation]
        });
    }
}

function reportReclassPreflightFailure(error) {
    reportReclassOperationException(error, 'preflight');
    const message = String(error?.message || error?.code || 'Review the Reclass worksheet before submitting.');
    showToast('Review Reclass', message, true, { requestInputGuidance: true });
}

function dispatchConfirmedReclassDraft(state, identity, fingerprint, payload, mode) {
    if (argosInventoryTransactionState !== state || identity !== getArgosReclassLiveEditIdentityKey()
        || state.submitting || state.pendingReclassMove) return;
    try {
        ensureArgosReclassSubmissionVerification(state);
        if (fingerprint !== JSON.stringify(readReclassConfirmationPayload())) {
            throw new Error('The draft changed. Review the updated changes before submitting.');
        }
        if (mode === 'review') void openEvalWorkSetupFromReclass(payload);
        else void submitArgosInventoryTransaction(null, payload);
    } catch (error) {
        reportReclassPreflightFailure(error);
    }
}

function describeReclassProposal(proposal, sourceLot) {
    const label = ARGOS_INVENTORY_TRANSACTION_REQUEST_LABELS[proposal.action]
        || getReclassActionWorkflowV5Config(proposal.action)?.label || proposal.action;
    if (proposal.splits) {
        const lotPrefix = String(sourceLot || '').replace(/[.][^.]+$/, '');
        return label + ': ' + proposal.splits
            .map(split => split.quantity + ' → Lot ' + lotPrefix + '.' + split.destinationSeason
                + (split.destinationFields ? describeReclassDestinationFields(split.destinationFields) : '')).join(', ');
    }
    if (proposal.action === 'priority_change') return 'Priority Change: PRI ' + (proposal.priority || 'clear');
    if (proposal.action === 'sheared') return 'Sheared to #: ' + proposal.quantity;
    return label;
}

/** @param {object} edit Inventory command. @returns {string} Confirmation copy. */
function describeReclassFieldEdit(edit) {
    if (edit.field === 'specialpuller') return 'Pul: ' + (edit.expected || 'Blank') + ' → ' + (edit.value || 'Blank');
    const label = edit.field === 'locationnote' ? 'Location Note' : edit.field;
    return label + ': ' + (edit.expected || 'blank') + ' → ' + (edit.value ?? edit.decision ?? 'blank');
}

function describeReclassRowChanges(row, holds) {
    const proposals = row.proposals || [];
    const changes = proposals.map(proposal => describeReclassProposal(proposal, row.expected.lotcode));
    const moved = proposals.flatMap(proposal => proposal.splits || []).reduce((sum, split) => sum + Number(split.quantity), 0);
    if (moved) changes.push('Remaining: ' + (Number(row.expected.ptronhand) - moved));
    for (const hold of holds) {
        if (hold.sourceUid !== row.unique_id) continue;
        const rule = getReclassActionWorkflowV5Config(hold.action);
        changes.push(rule.label + ': Code ' + rule.code + (hold.reason ? ' — ' + hold.reason : '') + ' (server-authorized scope)');
    }
    changes.push(...(row.fieldEdits || []).map(describeReclassFieldEdit));
    if (row.resolution) changes.push('Review: ' + row.resolution);
    return changes;
}

function buildArgosReclassSubmissionSummary(payload = {}) {
    const holds = payload.transaction?.holdStopProposals || [];
    return (payload.rowOverlays || []).map(row => {
        const changes = describeReclassRowChanges(row, holds);
        if (!changes.length) return '';
        changes.push('Reclass Explanation: ' + (payload.reclassExplanations?.[row.unique_id] || '(Optional for Admin — not provided)'));
        const identity = escapeHtml(row.expected.locationcode) + ' · Lot ' + escapeHtml(row.expected.lotcode);
        return '<li><strong>' + identity + '</strong><br>' + changes.map(escapeHtml).join('<br>') + '</li>';
    }).join('');
}

/** Confirms a new worksheet or recovers the exact previously confirmed move.
 * @param {Event|null} event The worksheet form event.
 * @param {string} mode Apply or send as review.
 * @returns {false} Prevents default form submission.
 */
function requestArgosReclassSubmission(event = null, mode = 'apply') {
    event?.preventDefault?.();
    const state = argosInventoryTransactionState;
    if (!state || state.submitting) return false;
    try {
        ensureArgosReclassSubmissionVerification(state);
        if (state.pendingReclassMove) {
            if (mode === 'apply') void submitArgosInventoryTransaction();
            return false;
        }
        const payload = readReclassConfirmationPayload();
        const fingerprint = JSON.stringify(payload);
        const identity = getArgosReclassLiveEditIdentityKey();
        const item = document.getElementById('argos-inventory-transaction-title')?.textContent || '';
        const summary = '<p><strong>Item:</strong> ' + escapeHtml(item) + '</p><ul>' + buildArgosReclassSubmissionSummary(payload) + '</ul>';
        return showArgosReclassConfirmation('Confirm Reclass Submission?', summary,
            () => dispatchConfirmedReclassDraft(state, identity, fingerprint, payload, mode));
    } catch (error) {
        reportReclassPreflightFailure(error);
        return false;
    }
}

function reclassInquiryWriteRows(payload) {
    const touched = [...getTouchedReclassSourceUids(payload)].filter(Boolean);
    return touched.length ? touched.sort() : [payload.source?.unique_id].filter(Boolean);
}

function sendReclassInquiry(operation, payload, options) {
    return postReclassCommand({ ...payload, action: 'drive_reclass_inquiry', operation }, {
        timeoutMs: Math.max(3000, Number(options.timeoutMs) || 18000),
        label: 'Drive Reclass ' + operation,
        signal: options.signal,
        idempotencyKey: String(options.idempotencyKey || payload.idempotencyToken || '').trim()
    });
}

/** @param {string} operation Command. @param {object} payload Inquiry. @param {object} options Transport. @returns {Promise<object>} API receipt. */
function driveReclassApi(operation = 'create', payload = {}, options = {}) {
    const command = String(operation || '').trim().toLowerCase();
    const body = payload && typeof payload === 'object' ? payload : {};
    const send = () => sendReclassInquiry(command, body, options);
    if (command === 'status' && body.idempotencyToken) {
        return send().then(result => result?.requestId && result.idempotencyToken === body.idempotencyToken
            ? separateReclassMailFailure(result) : result);
    }
    if (command !== 'create' || !body.idempotencyToken) return send();
    const rows = reclassInquiryWriteRows(body);
    const verify = rows.length && (body.transaction?.holdStopProposals?.length
        || body.rowOverlays?.some(row => row.proposals?.some(entry => entry.action === 'priority_change')));
    const write = verify ? () => reconcileInquirySave(body, rows, send) : send;
    const writeKey = 'reclass|' + body.idempotencyToken;
    // Acquire row locks in the same order for each overlapping inquiry.
    const enqueue = rows.reduceRight(
        (next, id) => () => serializeSuspendTagRowWrite({ UNIQUE_ID: id }, next, writeKey), write);
    return enqueue();
}

/** Reports a failed submission to its original owner.
 * @param {unknown} error Submission failure.
 * @param {object} submission The account-bound submission context.
 * @returns {void}
 */
function reportArgosReclassSubmitFailure(error, submission) {
    if (!submission.isContextCurrent() || error.recoveryAvailable) return;
    if (error?.inventoryMovePending || error?.inventoryStatusPending) {
        showToast('Move Confirmation Pending', 'Your saved command will retry with the same request ID.');
        return;
    }
    reportReclassOperationException(error, 'submission');
    if (submission.state.backgroundSubmission || error?.code === 'INVENTORY_RECLASS_PENDING_STORAGE_UNAVAILABLE') {
        showToast('Move Not Saved', getFriendlyBackendErrorMessage(error, 'The database save failed. Review the worksheet and retry.'), true);
        return;
    }
    window.__gncOpsPilot?.captureFailure?.('commit', error);
    const priorityReportOnly = getArgosInventoryTransactionRequestAction() === 'priority_change';
    const message = submission.moveSaved
        ? 'Inventory moves were saved. Your remaining inquiry draft is still open.'
        : getFriendlyBackendErrorMessage(error, priorityReportOnly ? 'Priority Change report did not send.' : 'Reclass inquiry did not send. Your draft is still open so you can retry.');
    showToast(submission.moveSaved ? 'Moves Saved' : 'Email Error', message, true);
}

/** @param {Error} error Failure. @param {object} pendingDraft Draft. @param {object} submission Owner. @returns {void} */
function reportArgosReclassDraftFailure(error, pendingDraft, submission) {
    if (!submission.isIdentityCurrent() || error?.code === 'REQUEST_ABORTED') return;
    if (isInventoryStatusOutcomeUncertain(error) || error?.inventoryStatusPending) {
        if (submission.isIdentityCurrent()) showToast('Move Confirmation Pending', 'Your saved inquiry will retry with the same request ID.');
        return;
    }
    reportReclassOperationException(error, 'inquiry');
    upsertReclassDeliveryJob(Object.assign({}, pendingDraft, {
        status: error.moveUnknown ? 'move_unknown' : 'move_failed', pendingCreate: true,
        errorCode: String(error?.code || error?.status || ''),
        moveLabels: pendingDraft.moveLabels || inquiryMoveLabels(pendingDraft.payload),
        message: error.moveReason || error.message || 'The server rejected the inquiry.'
    }));
}

/** @param {object} payload Submitted command. @returns {Set<string>} Affected physical rows. */
function getTouchedReclassSourceUids(payload) {
    const uids = new Set((payload.transaction?.holdStopProposals || []).map(proposal => String(proposal.sourceUid || '')));
    for (const overlay of payload.rowOverlays || []) {
        if (overlay.proposals?.length || overlay.fieldEdits?.length || overlay.resolution === 'done') uids.add(String(overlay.unique_id || ''));
    }
    for (const move of payload.moves || []) uids.add(String(move.source?.uniqueId || ''));
    return uids;
}

/** @param {string} action Action key. @param {object} rule Existing action rule.
 * @param {object[]} scopeEntries Authorized targets. @param {number} originalOh Original stock.
 * @returns {object} Button availability and explanation. */
function getArgosReclassActionAvailability(action, rule, scopeEntries, originalOh) {
    if (['move', 'sheared'].includes(rule.kind) && (!Number.isFinite(originalOh) || originalOh < 1)) {
        return { eligible: false, title: 'Requires positive original OH' };
    }
    const hold = RECLASS_ACTION_WORKFLOW_V3_HOLD_ACTIONS.includes(action);
    if (hold && !scopeEntries.length) {
        const title = rule.kind === 'hold_off' ? `No scoped rows are currently coded ${rule.code}` : 'Current season settings or eligible rows are unavailable';
        return { eligible: false, title };
    }
    const title = hold ? `${scopeEntries.length} scoped row${scopeEntries.length === 1 ? '' : 's'} affected` : '';
    return { eligible: true, title };
}
