const RECLASS_MOVE_OUTBOX_PREFIX = 'gnc_reclass_move_outbox_v1:';
const ARGOS_PENDING_INVENTORY_RECLASS_MOVE_KEY = 'gnc_inventory_reclass_move_pending_v1';

function reclassMoveOutboxPrefix(identityKey) {
    return RECLASS_MOVE_OUTBOX_PREFIX + encodeURIComponent(identityKey) + ':';
}

function reclassMoveOutboxKey(identityKey, commandId) {
    return reclassMoveOutboxPrefix(identityKey) + encodeURIComponent(commandId);
}

function readReclassMoveOutboxRecord(storage, key, identityKey) {
    try {
        const value = JSON.parse(storage.getItem(key) || 'null');
        return value?.identityKey === identityKey && value.command?.commandId
            && Array.isArray(value.command.moves) ? value : null;
    } catch {
        return null;
    }
}

function readLegacyReclassMoveOutbox(identityKey) {
    try {
        const stored = JSON.parse(sessionStorage.getItem(ARGOS_PENDING_INVENTORY_RECLASS_MOVE_KEY) || 'null');
        const record = stored?.version === 2 ? stored.owners?.[identityKey] : stored;
        return record?.identityKey === identityKey && record.command?.commandId
            && Array.isArray(record.command.moves) ? record : null;
    } catch {
        return null;
    }
}

function readDurableReclassMoveOutbox(identityKey, commandId) {
    try {
        if (commandId) {
            const record = readReclassMoveOutboxRecord(localStorage, reclassMoveOutboxKey(identityKey, commandId), identityKey);
            return record?.command.commandId === commandId ? record : null;
        }
        return findDurableReclassMoveOutbox(identityKey, localStorage);
    } catch (error) {
        window.GncRuntimeWatchdog?.capture?.(error, 'reclass_move_outbox_read');
        return null;
    }
}

function findDurableReclassMoveOutbox(identityKey, storage) {
    const prefix = reclassMoveOutboxPrefix(identityKey);
    for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (!key?.startsWith(prefix)) continue;
        const record = readReclassMoveOutboxRecord(storage, key, identityKey);
        if (record && reclassMoveOutboxKey(identityKey, record.command.commandId) === key) return record;
    }
    return null;
}

/** @param {object} transaction Inquiry details. @returns {string} Tray label. */
function reclassDeliveryLabel(transaction = {}) {
    const actions = Array.isArray(transaction?.requestActions)
        ? transaction.requestActions : [transaction?.requestAction].filter(Boolean);
    return actions.map(action => getArgosInventoryTransactionRequestLabel(action)).join(' + ') || 'Reclass Item Inquiry';
}

/** @param {object[]} jobs Account-tagged jobs. @returns {object[]} Persisted jobs, retaining every live command. */
function storeReclassDeliveryJobs(jobs) {
    const valid = (Array.isArray(jobs) ? jobs : []).filter(job => job?.token);
    const active = valid.filter(job => job.status !== 'delivered');
    const retained = valid.filter((job,index) => job.status !== 'delivered' || index >= valid.length - 20);
    try {
        localStorage.setItem(RECLASS_DELIVERY_STORAGE_KEY, JSON.stringify(retained));
        return retained;
    } catch (error) {
        if ((error?.name === 'QuotaExceededError' || error?.code === 22) && active.length < retained.length) {
            return storeReclassDeliveryJobs(active);
        }
        window.GncRuntimeWatchdog?.capture?.(error, 'reclass_delivery_storage');
        return readReclassDeliveryJobs();
    }
}

/** @param {string} identityKey Account. @param {string} commandId Command. @returns {object|null} Pending move. */
function readPendingArgosInventoryReclassMove(identityKey = '', commandId = '') {
    if (!identityKey) return null;
    const durable = readDurableReclassMoveOutbox(identityKey, commandId);
    if (durable) return durable;
    const legacy = readLegacyReclassMoveOutbox(identityKey);
    return !commandId || legacy?.command.commandId === commandId ? legacy : null;
}

function writeReclassMoveRecord(key,record) {
    const serialized = JSON.stringify(record);
    try {
        localStorage.setItem(key,serialized);
    } catch (error) {
        if (error?.name !== 'QuotaExceededError' && error?.code !== 22) throw error;
        compactReclassDeliveryHistory();
        localStorage.setItem(key,serialized);
    }
    return localStorage.getItem(key) === serialized;
}

function compactReclassDeliveryHistory() {
    const raw = localStorage.getItem(RECLASS_DELIVERY_STORAGE_KEY);
    if (!raw) return;
    const jobs = JSON.parse(raw);
    if (!Array.isArray(jobs)) return;
    const retained = jobs.filter(job => job?.status !== 'delivered' || job.pendingCreate);
    if (retained.length < jobs.length && localStorage.getItem(RECLASS_DELIVERY_STORAGE_KEY) === raw) {
        localStorage.setItem(RECLASS_DELIVERY_STORAGE_KEY,JSON.stringify(retained));
    }
}

function clearLegacyReclassMoveOutbox(identityKey, commandId) {
    if (readLegacyReclassMoveOutbox(identityKey)?.command.commandId !== commandId) return;
    const key = ARGOS_PENDING_INVENTORY_RECLASS_MOVE_KEY;
    const stored = JSON.parse(sessionStorage.getItem(key));
    if (stored.version !== 2) {
        sessionStorage.removeItem(key);
        return;
    }
    delete stored.owners[identityKey];
    if (Object.keys(stored.owners).length) sessionStorage.setItem(key, JSON.stringify(stored));
    else sessionStorage.removeItem(key);
}

/** @param {object} state Draft. @param {string} identityKey Account. @param {string} completedCommandId Receipt ID.
 * @returns {boolean} Whether storage confirmed the change. */
function persistPendingArgosInventoryReclassMove(state, identityKey, completedCommandId = '') {
    const pending = state?.pendingReclassMove;
    const commandId = pending?.command?.commandId || completedCommandId;
    if (!identityKey || !commandId) return false;
    try {
        const key = reclassMoveOutboxKey(identityKey, commandId);
        if (!pending) {
            clearLegacyReclassMoveOutbox(identityKey, commandId);
            localStorage.removeItem(key);
            return true;
        }
        const record = {
            identityKey, command: pending.command, inquiryPayload: pending.inquiryPayload || null,
            movedUids: pending.movedUids || [], sourceUid: String(state.snapshot?.uniqueId || ''),
            sourceView: String(state.sourceView || 'drive')
        };
        return writeReclassMoveRecord(key,record);
    } catch (error) {
        window.GncRuntimeWatchdog?.capture?.(error, 'reclass_move_outbox_write');
        return false;
    }
}

/** @param {object} state Draft. @param {string} identityKey Account. @returns {boolean} Exact saved match. */
function isPendingReclassMoveDurable(state, identityKey) {
    const pending = state.pendingReclassMove;
    if (persistPendingArgosInventoryReclassMove(state, identityKey)) return true;
    const stored = readPendingArgosInventoryReclassMove(identityKey, pending.command.commandId);
    return !!stored && JSON.stringify(stored.command) === JSON.stringify(pending.command)
        && JSON.stringify(stored.inquiryPayload || null) === JSON.stringify(pending.inquiryPayload || null);
}
