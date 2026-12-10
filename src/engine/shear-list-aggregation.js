const natural = new Intl.Collator('en', {numeric:true, sensitivity:'base'});

function normalized(value) {
    return String(value ?? '').trim().toUpperCase();
}

function valueOf(row, key) {
    return row[key] ?? row[key.toUpperCase()];
}

function stock(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
}

function blockNumberOf(value) {
    const number = normalized(value);
    return /^\d{1,2}$/.test(number) ? number.padStart(2, '0') : number;
}

/** @param {object} crop Drive crop identity. @returns {string} Stable bay or block identity. */
export function shearCropKey(crop) {
    return JSON.stringify([crop.farmId, crop.blockAlpha, crop.blockNumber, crop.locationCode,
        crop.itemCode, crop.contSize]);
}

/** @param {object[]} rows Canonical Drive inventory. @param {string} farmId Confirmed active farm.
 * @param {object} [options] Aggregation scope. @returns {object[]} Sorted active-farm crops. */
export function aggregateShearDriveRows(rows, farmId, {scope = 'bay'} = {}) {
    const crops = new Map();
    const counted = new Set();
    farmId = normalized(farmId);
    if (!farmId) return [];
    for (const row of rows) {
        const member = readMember(row, farmId);
        if (!member || counted.has(member.id)) continue;
        counted.add(member.id);
        const identity = {...member.identity, locationCode:scope === 'block' ? '' : member.identity.locationCode};
        const key = shearCropKey(identity);
        const crop = crops.get(key) ?? newCrop(identity);
        addMember(crop, member);
        crops.set(key, crop);
    }
    return [...crops.values()].map(finalizeCrop).sort(compareShearCrops);
}

function readMember(row, farmId) {
    if (!row || valueOf(row, 'is_drive_row') !== true || valueOf(row, 'present_in_drive') !== true) return null;
    if (String(valueOf(row,'desigitem') ?? '').trim()==='#') return null;
    if (normalized(valueOf(row, 'warehouse_id') ?? row.farmId) !== farmId) return null;
    const id = String(valueOf(row, 'unique_id') ?? '').trim();
    const identity = {
        farmId, blockAlpha:normalized(valueOf(row, 'blockalpha')),
        blockNumber:blockNumberOf(valueOf(row, 'blocknumber')),
        locationCode:normalized(valueOf(row, 'locationcode')),
        itemCode:normalized(valueOf(row, 'itemcode')), contSize:normalized(valueOf(row, 'contsize'))
    };
    if (!id || !identity.itemCode || !identity.locationCode) return null;
    return {id, identity, lot:normalized(valueOf(row, 'lotcode')),
        commonName:String(valueOf(row, 'commonname') ?? '').trim(),
        onHand:stock(valueOf(row, 'ptronhand')), available:stock(valueOf(row, 'ptravailable'))};
}

function newCrop(identity) {
    return {...identity, commonName:'', totalOnHand:0, totalAvailable:0, rowCount:0,
        lotCodes:new Set(), originUniqueIds:[]};
}

function addMember(crop, member) {
    crop.totalOnHand += member.onHand;
    crop.totalAvailable += member.available;
    crop.rowCount += 1;
    crop.originUniqueIds.push(member.id);
    if (member.lot) crop.lotCodes.add(member.lot);
    if (member.commonName && (!crop.commonName || natural.compare(member.commonName, crop.commonName) < 0)) {
        crop.commonName = member.commonName;
    }
}

function finalizeCrop(crop) {
    return {...crop, lotCodes:[...crop.lotCodes].sort(natural.compare),
        originUniqueIds:crop.originUniqueIds.sort(natural.compare)};
}

/** @param {number} totalOnHand Aggregated physical On Hand.
 * @param {number|string} percentToShear Percentage input. @returns {number|null} Rounded count or invalid input. */
export function shearQuantity(totalOnHand, percentToShear) {
    const percent = Number(percentToShear);
    if (!Number.isFinite(totalOnHand) || totalOnHand < 0 || !Number.isFinite(percent)
        || percent < 1 || percent > 100) return null;
    return Math.floor((totalOnHand * percent / 100) + 0.5);
}

/** @param {object} left Shear crop. @param {object} right Shear crop. @returns {number} Queue order. */
export function compareShearCrops(left, right) {
    for (const key of ['blockAlpha', 'blockNumber', 'locationCode', 'itemCode', 'contSize']) {
        const order = natural.compare(left[key] || '', right[key] || '');
        if (order !== 0) return order;
    }
    return 0;
}

/** @param {object[]} rows Current Shear List. @returns {object[]} Ordered blocks and their totals. */
export function groupShearList(rows) {
    const groups = new Map();
    for (const row of [...rows].sort(compareShearCrops)) {
        const key = JSON.stringify([row.blockAlpha, row.blockNumber]);
        const group = groups.get(key) ?? {key, blockAlpha:row.blockAlpha, blockNumber:row.blockNumber,
            rows:[], totalOnHand:0, qtyToShear:0};
        group.rows.push(row);
        group.totalOnHand += stock(row.totalOnHand);
        group.qtyToShear += stock(row.qtyToShear);
        groups.set(key, group);
    }
    return [...groups.values()];
}

/** @param {object[]} guards Existing exact-row recovery decisions. @returns {string} Crew load warning. */
export function shearLoadWarning(guards) {
    return guards.some(guard => guard?.conflict === true || guard?.requiresReview === true)
        ? '🛑 DO NOT SHEAR — GOING OUT ON LOAD' : '';
}
