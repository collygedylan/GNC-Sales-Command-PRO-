import {readProductionRpc} from '../core/production-farm-scope.js';

const pageSize = 200;

function readFlagPage(records, page, farm, after) {
    if (!Array.isArray(page) || page.length > pageSize) throw Error('Invalid Drive flag page.');
    for (const {unique_id: id, drive_flag_metadata: flags} of page) {
        if (!id || id === after || records.has(id) || flags?.row_id !== id || flags.farm !== farm || !flags.revision) {
            throw Error('Invalid Drive flag identity.');
        }
        records.set(id, flags);
    }
}

/** @param {object} scope Account- and farm-bound operations. @param {AbortSignal} signal Caller cancellation. @returns {Promise<*>} Result of readDriveNurseryFlags. */
export async function readDriveNurseryFlags(scope, signal) {
    const records = new Map();
    const deadline = AbortSignal.timeout(30000);
    const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let after = '';
    for (;;) {
        const page = await readProductionRpc(scope, 'prod_gnc_drive_nursery_flags_read', {p_farm:scope.farm,p_after:after}, bounded);
        readFlagPage(records, page, scope.farm, after);
        if (page.length < pageSize) return records;
        after = page.at(-1).unique_id;
    }
}

function matchesFlagReceipt(receipt, scope, {id, action, color, prior}) {
    const priorColor = prior?.dead_pulled_flag_color ?? null;
    const queued = action === 'queue' || prior?.ta_list_queued === true;
    const expectedColor = {flag:color, clear:null, queue:priorColor ?? 'Orange'}[action];
    const flagActor = action === 'flag' || !priorColor ? scope.actor : prior.dead_pulled_by;
    return receipt?.row_id === id && receipt.farm === scope.farm && !!receipt.revision
        && receipt.dead_pulled_flag_color === expectedColor && receipt.ta_list_queued === queued
        && (!expectedColor || !!receipt.dead_pulled_at && receipt.dead_pulled_by === flagActor)
        && (!queued || !!receipt.ta_list_queued_at && receipt.ta_list_queued_by === (prior?.ta_list_queued_by ?? scope.actor));
}

/** @param {object} scope Account- and farm-bound operations. @param {*} command Input to saveDriveNurseryFlag. @returns {Promise<*>} Result of saveDriveNurseryFlag. */
export async function saveDriveNurseryFlag(scope, command) {
    const {id, action, color, prior} = command;
    const receipt = await scope.rpc('prod_gnc_drive_nursery_flag_write', {
        p_farm:scope.farm,p_uid:id,p_action:action,p_color:color ?? null,p_revision:prior?.revision ?? null
    }, {timeoutMs:8000});
    if (!matchesFlagReceipt(receipt, scope, command)) throw Error('The Drive flag receipt did not match the selected row.');
    return receipt;
}
