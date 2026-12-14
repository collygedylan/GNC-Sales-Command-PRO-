/** @param {object} row Inventory row. @param {string} key Canonical field. @returns {*} Stored value. */
function canonicalInventoryValue(row, key) {
    return row?.[key] ?? row?.[key.toLowerCase()] ?? '';
}

/** @param {*} value Identity component. @returns {string} Canonical component. */
function normalizeCanonicalInventoryPart(value) {
    return String(value ?? '').trim().toUpperCase();
}

/** @param {object} row Inventory row. @returns {string} Normalized qualified lot. */
function canonicalInventoryLot(row) {
    const val = canonicalInventoryValue;
    const lot = normalizeCanonicalInventoryPart(val(row, 'LOTCODE')).replace(/[\s_-]+/g, '.').replace(/^20(\d{2})(?=\.)/, '$1');
    const year = normalizeCanonicalInventoryPart(val(row, 'SALEYEAR')).replace(/^20(?=\d{2}$)/, '');
    return /^[A-Z]\d+$/.test(lot) && /^\d{2}$/.test(year) ? `${year}.${lot}` : lot;
}

/** @param {*} value Location identity. @returns {string} Normalized location. */
function normalizeCanonicalInventoryLocation(value) {
    return normalizeCanonicalInventoryPart(value).replace(/\.+$/, '');
}

/** @param {object} row Inventory row. @param {object} target Exact target. @returns {boolean} Same farm/item/location. */
function canonicalInventorySameLocation(row, target) {
    const part = (value, key) => normalizeCanonicalInventoryPart(canonicalInventoryValue(value, key));
    const item = part(target, 'ITEMCODE'), location = normalizeCanonicalInventoryLocation(part(target, 'LOCATIONCODE'));
    return !!item && !!location && part(row, 'ITEMCODE') === item && normalizeCanonicalInventoryLocation(part(row, 'LOCATIONCODE')) === location
        && bloomscapesRowFarm(row) === bloomscapesRowFarm(target);
}

/** @param {object} row Inventory row. @param {object} target Exact target. @returns {boolean} Same farm/item/location/lot. */
function canonicalInventorySameLot(row, target) {
    if (!canonicalInventorySameLocation(row, target)) return false;
    const left = canonicalInventoryLot(row), right = canonicalInventoryLot(target);
    return !!left && left === right;
}

function currentCanonicalAvPhotoUrls(item) {
    if (!item) return [];
    const row = resolveCanonicalInventoryRow(item) || item;
    const onHand = getCanonicalAvLotNumber(row,['PTRONHAND','PTR_ON_HAND','ON_HAND','ONHAND']);
    const match = getCanonicalAvLotNumber(row,['LOC_PHOTO_MATCH','LOC_MATCH_QTY']);
    if (!(onHand > 0 && match > 0)) return [];
    const now = Date.now();
    const expiry = Date.parse(canonicalInventoryValue(row,'PHOTO_EXPIRES_AT'));
    if (Number.isFinite(expiry) && expiry <= now) return [];
    return getAvRowPhotoUrls(row).filter(url=>{
        const stamp=getPhotoEntryDateMs(url,row);
        return Number.isFinite(stamp) && stamp <= now && !isPhotoDateMsExpired(stamp);
    });
}
