
/** @param {object} row Canonical row or alias projection. @param {string} key Field name. @returns {string} Display value. */
function suspendField(row,key) {
    return String(canonicalInventoryValue(row,key.toUpperCase()) ?? '').trim();
}

/** @param {object} row Suspend or order row. @returns {string} Original physical line key. */
function suspendOrderOrigin(row) {
    return suspendField(row,'orig_line_key') || suspendField(row,'suspend_origin_uid') || getDockSuspendDcRequestSourceUid(row);
}

/** @param {object} row Suspend or order row. @returns {string} Exact allocation group key. */
function suspendOrderGroup(row) {
    return JSON.stringify([suspendOrderOrigin(row), normalizeDockViewDockKey(suspendField(row,'dock_num') || suspendField(row,'dock')),
        normalizeDockViewStopKey(getDockStopOrDropValue(row)), suspendField(row,'customername').toUpperCase(),
        suspendField(row,'consigneename').toUpperCase(), suspendField(row,'salesrepname').toUpperCase()]);
}

/** @param {object} row Suspend or order row. @returns {number} Ordered whole quantity, or zero when unknown. */
function suspendOrderQuantity(row) {
    const quantity = parseAppNumber(suspendField(row,'suspend_order_quantity') || getDockOrderedQtyDisplay(row));
    return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0;
}

/** @param {object} row Inventory row or candidate. @returns {object} Physical item, location and lot. */
function suspendPhysicalChoice(row) {
    return {itemcode:suspendField(row,'itemcode'),locationcode:suspendField(row,'locationcode'),lotcode:suspendField(row,'lotcode'),
        description:suspendField(row,'description') || suspendField(row,'commonname')};
}

/** @param {object[]} rows Open order members. @returns {object[]} Visible exact order candidates. */
function hideSupersededSuspendAnchors(rows) {
    const realOrders = new Set(rows.filter(isRealSuspendCandidate).map(suspendOrderOrigin));
    return rows.filter(row=>!isFalseBlockLocation(suspendField(row,'locationcode')) || !realOrders.has(suspendOrderOrigin(row)));
}

/** @param {object} row Order member. @returns {boolean} Whether it has an active physical location. */
function isRealSuspendCandidate(row) {
    const state = suspendField(row,'suspend_candidate_state').toLowerCase();
    const location = suspendField(row,'locationcode');
    return !['canceled','denied','replaced','removed','fulfilled'].includes(state)
        && !!location && !isFalseBlockLocation(location);
}

function sameSuspendChoice(left,right) {
    return ['itemcode','locationcode','lotcode'].every(key =>
        suspendField(left,key).toUpperCase() === suspendField(right,key).toUpperCase());
}

/** @param {object[]} allocations Exact physical quantities. @param {number} quantity Original order quantity.
 * @param {string} mode Full or split selection. @param {boolean} allowShort Explicit short path. @returns {boolean} Valid allocation. */
function suspendAllocationValid(allocations, quantity, mode, allowShort = false) {
    if (!quantity || !allocations.length || (mode==='full' ? allocations.length!==1 : allocations.length<2)) return false;
    const sources = new Set(), physical = new Set();
    for (const entry of allocations) {
        const key = JSON.stringify([entry.itemcode,entry.locationcode,entry.lotcode]);
        if (!entry.source_uid || !entry.itemcode || !entry.locationcode || isFalseBlockLocation(entry.locationcode)
            || sources.has(entry.source_uid) || physical.has(key) || !Number.isSafeInteger(entry.qty) || entry.qty < 1) return false;
        sources.add(entry.source_uid);
        physical.add(key);
    }
    const total = allocations.reduce((sum,row)=>sum+row.qty,0);
    return allowShort ? total<=quantity : total===quantity;
}

/** @param {object} command Issued exact command. @param {object} receipt Server response. @returns {boolean} Exact receipt match. */
function matchesSuspendFulfillmentReceipt(command,receipt) {
    const {source,id,input} = command;
    if (receipt?.ok!==true || receipt.warehouse!=='10-PH' || receipt.command_id!==id || receipt.mode!==input.mode
        || receipt.source_uid!==getDockSuspendDcRequestSourceUid(source) || receipt.origin_uid!==suspendOrderOrigin(source)) return false;
    if (input.mode==='add' || input.mode==='replace') {
        const [row] = receipt.rows || [];
        return receipt.rows?.length===1 && !!row.unique_id && suspendOrderGroup(row)===suspendOrderGroup(source)
            && (input.mode==='add' ? row.unique_id==='sopt:'+id && row.suspend_candidate_state==='option' : row.unique_id===receipt.source_uid)
            && sameSuspendChoice(row,input);
    }
    if (input.mode === 'remove') return command.promotion
        ? matchesSuspendPromotion(command,receipt) : matchesSuspendRemoval(source,input,receipt);
    const removed = new Set(receipt.removed_ids);
    if (!Array.isArray(receipt.rows) || receipt.rows.length!==removed.size || !receipt.rows.every(row=>removed.has(row.unique_id)
        && suspendOrderGroup(row)===suspendOrderGroup(source)) || !Array.isArray(receipt.removed_ids) || !removed.has(receipt.source_uid) || !removed.has(receipt.origin_uid)
        || receipt.dock_rows?.length!==input.allocations.length) return false;
    return receipt.dock_rows.every((row,index)=>{
        const allocation = input.allocations[index];
        const uid = index ? 'sfill:'+id+':'+(index+1) : receipt.origin_uid;
        return removed.has(allocation.source_uid) && row.unique_id===uid && suspendOrderGroup(row)===suspendOrderGroup(source)
            && sameSuspendChoice(row,allocation) && Number(row.quantityordered)===allocation.quantity
            && row.suspend_candidate_state==='fulfilled' && !row.suspend && !row.suspend_to;
    });
}

function matchesSuspendPromotion({source,promotion},receipt) {
    const [root,removed] = receipt.rows || [];
    const uid = getDockSuspendDcRequestSourceUid(promotion);
    return receipt.rows?.length===2 && receipt.removed_ids?.length===1 && receipt.removed_ids[0]===uid
        && receipt.dock_rows?.length===0 && root?.unique_id===receipt.origin_uid && removed?.unique_id===uid
        && root.suspend_candidate_state==='candidate' && !!root.suspend && !root.suspend_completed
        && removed.suspend_candidate_state==='removed' && suspendOrderQuantity(root)===suspendOrderQuantity(source)
        && [root,removed].every(row=>sameSuspendChoice(row,promotion) && suspendOrderGroup(row)===suspendOrderGroup(source));
}

function matchesSuspendRemoval(source,input,receipt) {
    const rows = receipt.rows;
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].unique_id !== receipt.source_uid
        || input.order_line_key !== receipt.origin_uid || suspendOrderGroup(rows[0]) !== suspendOrderGroup(source)) return false;
    const row = rows[0];
    if (receipt.source_uid === receipt.origin_uid) {
        return row.locationcode === '0.00.111' && !row.lotcode && !!row.suspend
            && !row.suspend_completed && suspendOrderQuantity(row) === suspendOrderQuantity(source);
    }
    return row.suspend_candidate_state === 'removed' && sameSuspendChoice(row,input);
}
