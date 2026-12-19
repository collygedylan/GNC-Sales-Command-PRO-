/** @param {object[]} moves Draft destination moves. @param {boolean} explained Verified role exemption. @returns {void} */
function validateReclassDestinationDraft(moves, explained) {
    if (!Array.isArray(moves) || !moves.length) throw new Error('Choose a destination and enter a positive Reclass Quantity.');
    for (const move of moves) {
        if (!explained && !String(move.reclass_explanation || '').trim()) {
            throw new Error('Enter a Reclass Explanation before submitting.');
        }
        const lines = move.lines;
        if (!Array.isArray(lines) || !lines.length || lines.some(line =>
            !RECLASS_ACTION_WORKFLOW_V2_SEASONS.includes(line.destinationSeason)
            || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)) {
            throw new Error('Choose a valid destination and enter a positive Reclass Quantity.');
        }
    }
}

function confirmedStockStatus(status) {
    return ['applied','acknowledged'].includes(status?.status) && status.receipt;
}

async function checkStockReceipt(service, command, failure) {
    let status;
    try {
        status = await service.status(command.commandId, command);
    } catch (error) {
        throw Object.assign(new Error(error.message, { cause: error }), { moveUnknown: true });
    }
    if (confirmedStockStatus(status) && status.receipt.commandId === command.commandId) return status.receipt;
    if (status.status === 'conflict') throw new Error('Inventory changed before the move was saved.');
    if (status.status !== 'missing') throw Object.assign(new Error('Server confirmation pending.'), { moveUnknown: true });
    if (failure) throw failure;
    return null;
}

function isUncertainReclassMove(error) {
    const status = Number(error?.status);
    const code = String(error?.code || '');
    return isInventoryStatusOutcomeUncertain(error) || status === 401 || code === 'REQUEST_ABORTED'
        || /^INVENTORY_RECLASS_RECEIPT|^RECLASS_(SESSION_REQUIRED|TICKET_FORBIDDEN)$/.test(code);
}

/** @param {object} service Validated transport. @param {object} command Exact move. @param {object} pending Local state. @returns {Promise<object>} Confirmed receipt. */
async function resolveStockReceipt(service, command, pending) {
    if (pending.uncertain) {
        const receipt = await checkStockReceipt(service, command);
        if (receipt) return receipt;
    }
    try {
        return await service.submit(command);
    } catch (error) {
        if (error.code === 'REQUEST_ABORTED' || !isUncertainReclassMove(error) && !error.outcomeUncertain) throw error;
        return checkStockReceipt(service, command, error);
    }
}

/** @param {object} command Stock request. @returns {string[]} Physical sources. */
function stockMoveLabels(command) {
    return command.moves.map(({source}) => describeMoveSource(source.uniqueId, source.identity, 'Reclass'));
}

function describeMoveSource(uid, expected, action) {
    const row = findItemByUniqueId(uid);
    const plant = row?.COMMONNAME || row?.commonname || row?.commonName || expected?.itemcode || uid;
    const location = expected?.locationcode || row?.LOCATIONCODE || row?.locationcode || uid;
    return [plant, location, action].join(' · ');
}

/** @param {object} payload Inquiry. @returns {string[]} Changed sources. */
function inquiryMoveLabels(payload) {
    const holds = payload.transaction?.holdStopProposals || [];
    return reclassInquiryWriteRows(payload).map(uid => {
        const overlay = payload.rowOverlays?.find(row => row.unique_id === uid);
        const actions = [];
        if (holds.some(hold => hold.sourceUid === uid)) actions.push('Hold/Stop');
        if (overlay?.proposals?.some(item => item.action === 'priority_change')) actions.push('Priority Change');
        return describeMoveSource(uid, overlay?.expected || payload.source, actions.join(' + ') || 'Reclass');
    });
}

/** @param {string} identity Active account. @param {string} uid Optional physical source. @returns {object[]} Actionable failures. */
function moveRecoveryEntries(identity, uid = '') {
    const actor = getCurrentReclassDeliveryActor();
    const inquiries = readReclassDeliveryJobs().filter(job => job.actorUsername === actor && job.pendingCreate
        && job.payload && ['move_failed','move_unknown','failed','conflict'].includes(job.status));
    const stocks = unresolvedStockMoves(identity).filter(record => record.failure);
    const entries = [
        ...inquiries.map(job => ({ job, token: job.token, labels: job.moveLabels || inquiryMoveLabels(job.payload),
            message: job.message, unknown: job.status === 'move_unknown' })),
        ...stocks.map(stock => ({ stock, token: stock.command.commandId, ...stock.failure,
            labels: stock.labels || stockMoveLabels(stock.command) }))
    ];
    if (!uid) return entries;
    return entries.filter(entry => moveTouchesRow(entry, uid));
}

function moveTouchesRow(entry, uid) {
    if (entry.stock) return entry.stock.command.moves.some(move => move.source.uniqueId === uid);
    return reclassInquiryWriteRows(entry.job.payload).includes(uid);
}

const checkingMoveReceipts = new Set();

function sameFailedMove(entry, identity) {
    if (getArgosReclassLiveEditIdentityKey() !== identity || recoveringMoveTokens.has(entry.token)) return false;
    const latest = moveRecoveryEntries(identity).find(candidate => entry.token === candidate.token);
    return latest && JSON.stringify(latest.stock?.command || latest.job.payload)
        === JSON.stringify(entry.stock?.command || entry.job.payload);
}

async function confirmFailedMove(entry, identity) {
    if (entry.stock) {
        const pending = createRecoveredArgosMoveState(entry.stock).pendingReclassMove;
        const receipt = await requestArgosReclassMoveReceipt(pending, true);
        if (!receipt || !sameFailedMove(entry, identity)) return;
        await reconcileArgosReclassMoveReceipt(identity, pending, receipt);
        if (sameFailedMove(entry, identity)) discardFailedMove(entry, identity);
        return;
    }
    const job = entry.job;
    const rows = reclassInquiryWriteRows(job.payload);
    const receipt = await driveReclassApi('status', {idempotencyToken:entry.token});
    if (!sameFailedMove(entry, identity) || !savedInquiryMatches(job.payload, receipt, rows)) return;
    upsertReclassDeliveryJob({...job, pendingCreate:false, status:receipt.status || 'queued',
        jobId:receipt.jobId, requestId:receipt.requestId, message:receipt.message || ''});
}

/**
 * @param {string} identity Authorized session.
 * @param {string} uid Optional source row.
 * @returns {Promise<void>} Settle confirmed commands without replay.
 */
async function checkFailedRowMoves(identity, uid = '') {
    const entries = moveRecoveryEntries(identity, uid).slice(0, 8);
    for (const entry of entries) {
        if (document.hidden || identity !== getArgosReclassLiveEditIdentityKey()) return;
        if (recoveringMoveTokens.has(entry.token) || checkingMoveReceipts.has(entry.token)) continue;
        checkingMoveReceipts.add(entry.token);
        try {
            await confirmFailedMove(entry, identity);
        } catch (error) {
            if (sameFailedMove(entry, identity)) {
                window.GncRuntimeWatchdog?.capture?.(error, 'reclass_receipt_check');
            }
        } finally {
            checkingMoveReceipts.delete(entry.token);
        }
    }
    if (entries.length && identity === getArgosReclassLiveEditIdentityKey()) renderMoveRecovery();
}

const recoveringMoveTokens = new Set();

async function retryFailedMove(entry, identity) {
    if (entry.stock) {
        const state = createRecoveredArgosMoveState(entry.stock);
        state.pendingReclassMove.labels = entry.labels;
        return applyArgosInventoryReclassMoveCommand(state, null, identity);
    }
    try {
        return await dispatchPendingReclassDeliveryDraft(entry.job);
    } catch (error) {
        reportArgosReclassDraftFailure(error, entry.job, {
            isIdentityCurrent: () => identity === getArgosReclassLiveEditIdentityKey()
        });
        return null;
    }
}

function discardFailedMove(entry, identity) {
    if (entry.job) return removeReclassDeliveryJob(entry.token);
    if (!persistPendingArgosInventoryReclassMove(null, identity, entry.token)) throw Error('Could not remove the saved draft.');
}

/** @param {string} token Original command. @param {string} identity Account scope. @param {boolean} discard Cancel local retry.
 * @returns {Promise<void>} Completion of the selected recovery. */
async function recoverSelectedMove(token, identity, discard) {
    if (identity !== getArgosReclassLiveEditIdentityKey() || recoveringMoveTokens.has(token)) return;
    const entry = moveRecoveryEntries(identity).find(item => item.token === token);
    if (!entry) return;
    recoveringMoveTokens.add(token);
    try {
        if (!discard) await retryFailedMove(entry, identity);
        else discardFailedMove(entry, identity);
    } catch (error) {
        if (!error.recoveryAvailable && identity === getArgosReclassLiveEditIdentityKey()) {
            showToast('Move Recovery', error.message, true);
        }
    } finally {
        recoveringMoveTokens.delete(token);
        renderMoveRecovery();
    }
}

/** @param {object} saved Durable command. @returns {object} Background retry context. */
function createRecoveredArgosMoveState(saved) {
    return {
        sourceView: saved.sourceView || 'drive', snapshot: { uniqueId: saved.sourceUid }, backgroundSubmission: true,
        pendingReclassMove: { command: saved.command, inquiryPayload: saved.inquiryPayload, movedUids: saved.movedUids, uncertain: true }
    };
}

const activeReclassMoveCommands = new Map();
const reclassMoveRecovery = { timer: null, identityKey: '', attempts: 0, state: null };

function prepareArgosReclassMove(state, payload, identityKey, command) {
    const preview = buildOptimisticInventoryReclassMoveModel(state, command);
    const pending = {
        command, labels: stockMoveLabels(command), inquiryPayload: payload && typeof payload === 'object' ? JSON.parse(JSON.stringify(payload)) : null,
        originalModel: buildArgosInventoryReclassRollbackModel(state),
        movedUids: preview.movedUids, uncertain: false, inFlight: false,
        deferInitialPublication: state.backgroundSubmission === true, ownerIdentityKey: identityKey, ownerState: state
    };
    state.pendingReclassMove = pending;
    state.inquiryModel = preview.model;
    publishOptimisticReclassRows(pending, preview.model.rows);
    if (!state.backgroundSubmission) {
        renderArgosInventoryTransactionInquiryModel(state);
        setArgosReclassMoveInputsLocked(true);
    }
    return pending;
}

function getArgosReclassReceiptRevision(identityKey, receipt) {
    const masterState = getDatasetState('master');
    const liveContext = getProductionLiveSyncContext();
    const currentRevisionText = String(masterState.liveVerifiedRevision || '');
    const currentRevisionValid = masterState.liveVerifiedScope === liveContext.scope
        && masterState.liveVerifiedPermission === liveContext.dataPermissionVersion
        && /^[1-9]\d*$/.test(currentRevisionText);
    const previousRevisionText = String(confirmedArgosReclassLiveEditRevisions.get(identityKey) || '0');
    const currentRevision = currentRevisionValid ? BigInt(currentRevisionText) : 0n;
    const previousRevision = /^[1-9]\d*$/.test(previousRevisionText) ? BigInt(previousRevisionText) : 0n;
    const knownRevision = currentRevision > previousRevision ? currentRevision : previousRevision;
    return { masterState, liveContext, currentRevisionValid, currentRevision, previousRevision, knownRevision,
        receiptRevision: BigInt(receipt.revision) };
}

function publishArgosReclassMoveReceiptRows(pending, receipt) {
    const rollbackRows = publishOptimisticReclassRows(pending, null, { deferPublication: true });
    const restoredRows = Array.isArray(rollbackRows) ? rollbackRows : [];
    applyReclassSeasonStocks(receipt.seasonStocks || []);
    const noteRows = new Set((receipt.movements || []).filter(move => Object.hasOwn(move.destinationFields || {},'locationnote'))
        .map(move => move.destinationUniqueId));
    const published = new Map();
    for (const row of restoredRows) {
        const uid = String(row && (row.UNIQUE_ID ?? row.unique_id) || '');
        if (uid) published.set(uid, row);
    }
    try {
        for (const entry of receipt.rows) {
            const applied = applyArgosInventoryTransactionReturnedRow(entry.row, entry.row.unique_id, { deferPublication: true });
            if (!applied) throw Object.assign(new Error('The inventory receipt needs reconciliation.'),
                { code: 'INVENTORY_RECLASS_RECEIPT_APPLY_FAILED' });
            published.set(entry.row.unique_id, applied);
            if (noteRows.has(entry.row.unique_id)) cacheConfirmedReclassLocationNote(entry.row,getSupabaseReadIdentityScope());
        }
    } finally {
        publishArgosInventoryTransactionReturnedRows(Array.from(published.values()));
    }
}

async function reconcileArgosReclassMoveReceipt(identityKey, pending, receipt) {
    const { masterState, liveContext, currentRevisionValid, currentRevision, previousRevision,
        knownRevision, receiptRevision } = getArgosReclassReceiptRevision(identityKey, receipt);
    const staleReceipt = receiptRevision < knownRevision;
    if (!staleReceipt) publishArgosReclassMoveReceiptRows(pending, receipt);
    const nextRevision = staleReceipt ? knownRevision : receiptRevision;
    if (nextRevision > previousRevision) confirmedArgosReclassLiveEditRevisions.set(identityKey, nextRevision.toString());
    if (!staleReceipt) {
        masterState.liveVerifiedRevision = receiptRevision.toString();
        masterState.liveVerifiedScope = liveContext.scope;
        masterState.liveVerifiedPermission = liveContext.dataPermissionVersion;
        invalidateArgosReclassLiveEditCaches('inventory-reclass-move-confirmed', { preserveMasterProof: true });
        if (typeof persistCurrentCache === 'function') {
            await persistCurrentCache(true, 'inventory-reclass-move-confirmed');
        }
    } else if (!currentRevisionValid || currentRevision < knownRevision) {
        invalidateArgosReclassLiveEditCaches('inventory-reclass-move-stale-receipt');
    }
}

function clearArgosReclassMove(state, pending, identityKey) {
    state.pendingReclassMove = null;
    state.moveCommandId = '';
    persistPendingArgosInventoryReclassMove(null, identityKey, pending.command.commandId);
    if (!state.backgroundSubmission) setArgosReclassMoveInputsLocked(false);
}

function handleArgosReclassMoveFailure(error, state, pending, identityKey, serverConfirmed) {
    if (identityKey !== getArgosReclassLiveEditIdentityKey()) throw error;
    if (serverConfirmed || error.code === 'REQUEST_ABORTED') {
        pending.uncertain = true;
        if (typeof document !== 'undefined') queueArgosReclassMoveRecovery(identityKey, state);
        throw Object.assign(error instanceof Error ? error : new Error('Move confirmation is delayed.'),
            { inventoryMovePending: true });
    }
    if (pending.inFlight && state.backgroundSubmission) {
        pending.failure = { message: error.message, unknown: !!error.moveUnknown };
        if (persistPendingArgosInventoryReclassMove(state, identityKey)) {
            publishOptimisticReclassRows(pending);
            state.pendingReclassMove = null;
            state.moveCommandId = '';
            renderMoveRecovery();
            throw Object.assign(error, { recoveryAvailable: true });
        }
    }
    publishOptimisticReclassRows(pending);
    state.inquiryModel = pending.originalModel;
    clearArgosReclassMove(state, pending, identityKey);
    if (!state.backgroundSubmission) renderArgosInventoryTransactionInquiryModel(state);
    throw error;
}

function assertReclassDestinationReceipt(receipt, command) {
    const fields = command.moves.flatMap(move => move.lines.map(line => line.destinationFields));
    const movements = receipt?.movements || [];
    const matches = fields.length === movements.length && fields.every((entry,index) => {
        const received = movements[index]?.destinationFields;
        return received && Object.keys(entry).length === Object.keys(received).length
            && Object.keys(entry).every(key => received[key] === entry[key]);
    });
    if (!matches) throw Object.assign(new Error('The destination changes could not be confirmed.'), {
        code:'INVENTORY_RECLASS_RECEIPT_DESTINATION_FIELDS', outcomeUncertain:true
    });
}

function serializeReclassDestinationMoves(request, command) {
    return request.moves.map((move, index) => ({
        ...move,
        reclass_explanation: request.reclassExplanations?.[move.source.uniqueId] || '',
        lines:move.lines.map((line, split) => ({...line,destinationFields:command.moves[index].lines[split].destinationFields}))
    }));
}

async function transportReclassDestinationMove(request, options, command) {
    const status = request.operation === 'status';
    const body = { action:'drive_reclass_inquiry', operation:status ? 'status' : 'create', idempotencyToken:command.commandId };
    if (!status) {
        const moves = serializeReclassDestinationMoves(request, command);
        const exempt = /^(?:admin|super[-_ ]?admin)$/i.test(String(nativeAuthProfile?.role || '').trim());
        validateReclassDestinationDraft(moves, exempt);
        Object.assign(body, {workflowPolicyVersion:'agmetric-reclass-destination-v8', transaction:{moves}});
    }
    const response = await postReclassCommand(body, options);
    if (!status || response.status === 'applied') assertReclassDestinationReceipt(status ? response.receipt : response, command);
    return response;
}

async function requestArgosReclassMoveReceipt(pending, lookupOnly = false) {
    const command = pending.command;
    const destination = command.commandId.startsWith('reclass-destination-v8-');
    const service = destination
        ? getInventoryReclassMovesService((request, options) => transportReclassDestinationMove(request, options, command))
        : getInventoryReclassMovesService();
    const base = destination ? stripReclassDestinationFields(command) : command;
    if (lookupOnly) return checkStockReceipt(service, base);
    return resolveStockReceipt(service, base, pending);
}

async function dispatchArgosInventoryReclassMove(state, pending, identityKey) {
    let serverConfirmed = false;
    try {
        if (!isPendingReclassMoveDurable(state, identityKey)) {
            throw Object.assign(new Error('This device could not preserve the pending move. Keep the worksheet open and retry.'),
                { code: 'INVENTORY_RECLASS_PENDING_STORAGE_UNAVAILABLE' });
        }
        pending.inFlight = true;
        const receipt = await requestArgosReclassMoveReceipt(pending);
        serverConfirmed = true;
        if (identityKey !== getArgosReclassLiveEditIdentityKey()) return null;
        await reconcileArgosReclassMoveReceipt(identityKey, pending, receipt);
        if (identityKey !== getArgosReclassLiveEditIdentityKey()) return null;
        if (!state.backgroundSubmission) retireConfirmedArgosReclassMoveProposals(state, pending.movedUids);
        clearArgosReclassMove(state, pending, identityKey);
        return { receipt, movedUids: pending.movedUids };
    } catch (error) {
        handleArgosReclassMoveFailure(error, state, pending, identityKey, serverConfirmed);
    } finally {
        pending.inFlight = false;
    }
}

/** @param {object|null} state Worksheet. @param {object|null} payload Draft. @param {string} identityKey Owner. @returns {Promise<object|null>} Confirmed movement. */
async function applyArgosInventoryReclassMoveCommand(state = null, payload = null, identityKey = '') {
    const command = state?.pendingReclassMove?.command || buildInventoryReclassMoveCommand(payload, state);
    if (!command) return null;
    const key = JSON.stringify([identityKey, command.commandId]);
    let work = activeReclassMoveCommands.get(key);
    if (!work) {
        const pending = state.pendingReclassMove || prepareArgosReclassMove(state, payload, identityKey, command);
        work = dispatchArgosInventoryReclassMove(state, pending, identityKey)
            .finally(() => activeReclassMoveCommands.delete(key));
        activeReclassMoveCommands.set(key, work);
    }
    const result = await work;
    const id = result?.receipt?.commandId;
    if (payload?.transaction && id) payload.transaction.confirmedMoveCommandId = id;
    return result;
}

function canRecoverArgosReclassMove() {
    return !document.hidden && navigator.onLine !== false && canUseProductionLiveSync();
}

/** @param {string} identityKey Owner. @param {object|null} state Active worksheet. @returns {void} */
function queueArgosReclassMoveRecovery(identityKey = getArgosReclassLiveEditIdentityKey(), state = null) {
    if (typeof renderMoveRecovery === 'function') renderMoveRecovery();
    if (canRecoverArgosReclassMove() && typeof nativeAuthSessionActive !== 'undefined' && nativeAuthSessionActive) {
        void checkFailedRowMoves(identityKey);
    }
    const recovery = reclassMoveRecovery;
    if (identityKey !== recovery.identityKey) {
        clearTimeout(recovery.timer);
        Object.assign(recovery, { timer: null, identityKey, attempts: 0, state: null });
    }
    if (state) recovery.state = state;
    if (!canRecoverArgosReclassMove() || recovery.timer !== null || !readPendingArgosInventoryReclassMove(identityKey)) return;
    const delay = state ? Math.min(60000, 2000 * 2 ** Math.min(recovery.attempts++, 5)) : 0;
    recovery.timer = setTimeout(() => {
        recovery.timer = null;
        void recoverArgosReclassMove(identityKey);
    }, delay);
}

async function recoverArgosReclassMove(identityKey) {
    if (!canRecoverArgosReclassMove() || identityKey !== getArgosReclassLiveEditIdentityKey()) return;
    const saved = readPendingArgosInventoryReclassMove(identityKey);
    if (!saved || activeReclassMoveCommands.has(JSON.stringify([identityKey, saved.command.commandId]))) return;
    const previous = reclassMoveRecovery.state;
    const state = previous?.pendingReclassMove?.command.commandId === saved.command.commandId
        ? previous : createRecoveredArgosMoveState(saved);
    try {
        const result = await applyArgosInventoryReclassMoveCommand(state, null, identityKey);
        if (!result || identityKey !== getArgosReclassLiveEditIdentityKey()) return;
        reclassMoveRecovery.state = null;
        reclassMoveRecovery.attempts = 0;
        showToast('Moves Saved', 'Inventory moves were saved and confirmed.');
        queueArgosReclassMoveRecovery(identityKey);
    } catch (error) {
        if (error.inventoryMovePending || identityKey !== getArgosReclassLiveEditIdentityKey()) return;
        reclassMoveRecovery.state = null;
        if (error.recoveryAvailable) queueArgosReclassMoveRecovery(identityKey);
        if (!error.recoveryAvailable) showToast('Move Not Saved', error.message, true);
    }
}
