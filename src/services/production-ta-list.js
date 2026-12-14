import {readDriveNurseryFlags} from './drive-nursery-flag-transport.js';
import {publishTaCutInventory} from '../views/que-ta-list-submit.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** @param {object} scope Account- and farm-bound operations. @param {AbortSignal} signal Caller cancellation. @returns {Promise<*>} Result of readProductionTaQueue. */
export async function readProductionTaQueue(scope, signal) {
    const flags = await readDriveNurseryFlags(scope, signal);
    return Array.from(flags.values()).filter(row => row.ta_list_queued === true);
}

function prepareTaRows(commandId, rows) {
    if (!uuid.test(commandId) || !Array.isArray(rows) || !rows.length || rows.length > 500) {
        throw Error('TA List requires a command identity and 1 to 500 rows.');
    }
    const expected = new Map();
    for (const {row_id, revision, qty} of rows) {
        if (!row_id || typeof row_id !== 'string' || row_id.length > 250 || expected.has(row_id)
            || !uuid.test(revision) || !Number.isSafeInteger(qty) || qty < 1 || qty > 999999999) {
            throw Error('TA List requires distinct physical rows, flag revisions and positive whole quantities.');
        }
        expected.set(row_id, {row_id, revision:revision.toLowerCase(), qty});
    }
    return expected;
}

function assertTaArchiveReceipt(scope, receipt, commandId, expected) {
    if (receipt?.farm !== scope.farm || receipt.command_id !== commandId || receipt.event_id !== commandId
        || !Array.isArray(receipt.rows) || receipt.rows.length !== expected.size) {
        throw Error('The TA List archive did not confirm this submission.');
    }
    for (const row of receipt.rows) {
        const prior = expected.get(row.row_id);
        if (!prior || row.farm !== scope.farm || row.ta_list_queued !== false
            || !uuid.test(row.revision) || row.revision === prior.revision || row.confirmed_ta_qty !== prior.qty
            || row.submitted_by !== scope.actor || !row.submitted_at) {
            throw Error('The TA List archive did not confirm the selected rows.');
        }
        expected.delete(row.row_id);
    }
}

/** A stable command ID replays its private archive receipt. The outbox trigger wakes the signed worker after commit. @param {object} scope Account- and farm-bound operations. @param {string} commandId Stable command identity. @param {Array} rows Rows to process. @returns {Promise<*>} Result of confirmProductionTaList. */
export async function confirmProductionTaList(scope, commandId, rows) {
    const expected = prepareTaRows(commandId, rows);
    const command = commandId.toLowerCase();
    const receipt = await scope.rpc('prod_gnc_confirm_ta_list_v1', {
        p_farm:scope.farm,p_command:command,p_rows:Array.from(expected.values())
    }, {timeoutMs:15000});
    assertTaArchiveReceipt(scope, receipt, command, expected);
    if (receipt.inventory_rows) publishTaCutInventory(receipt,scope);
    return receipt;
}
