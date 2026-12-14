/** Normalize an inventory bay to the parent block accepted by the bed-space RPC. @param {*} location Input to normalizeWorkBedBlock. @returns {*} Result of normalizeWorkBedBlock. */
export function normalizeWorkBedBlock(location) {
    const input = String(location ?? '').trim().toUpperCase();
    const match = input.match(/^([A-Z]+)[ .-]*(\d{1,2})(?:[ .-](?:\d{1,3}|EAST))?$/);
    return match ? match[1] + '.' + match[2].padStart(2, '0') + '.000' : '';
}

function positiveBedNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
}

function countOccupiedBeds(rows) {
    let beds = 0;
    let unmappedCount = 0;
    for (const row of rows) {
        const quantity = positiveBedNumber(row.quantity);
        const cpb = positiveBedNumber(row.cpb);
        if (quantity && cpb) beds += quantity / cpb;
        else unmappedCount++;
    }
    return {beds, unmappedCount};
}

/** Inventory and schedule rows carry the rates resolved by the production RPC. @param {*} quantity Input to bloomWorkBedVerdict. @param {*} evidence Input to bloomWorkBedVerdict. @param {*} sameBlock Input to bloomWorkBedVerdict. @returns {*} Result of bloomWorkBedVerdict. */
export function bloomWorkBedVerdict(quantity, evidence, sameBlock = false) {
    const {totalBlockBeds, sourceCpb, inventory, plantings} = evidence;
    const live = countOccupiedBeds(inventory);
    const reserved = countOccupiedBeds(plantings);
    const unmappedCount = live.unmappedCount + reserved.unmappedCount;
    const total = positiveBedNumber(totalBlockBeds);
    const cpb = positiveBedNumber(sourceCpb);
    const trueOpenBeds = total && !unmappedCount ? total - live.beds - reserved.beds : null;
    const needed = positiveBedNumber(quantity) && cpb ? quantity / cpb : null;
    const remaining = trueOpenBeds !== null && needed !== null ? trueOpenBeds - (sameBlock ? 0 : needed) : null;
    return {
        total, quantity, cpb, needed, unmappedCount,
        liveOccupiedBeds:live.beds, reservedScheduleBeds:reserved.beds, trueOpenBeds, remaining,
        itemCount:new Set(inventory.map(row => row.itemcode)).size, scheduleCount:plantings.length,
        status:remaining === null ? 'unverified' : remaining >= -1e-9 ? 'fits' : 'over'
    };
}
