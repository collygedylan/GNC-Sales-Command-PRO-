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

/** @param {object} item Inventory source. @returns {string[]} Current published photo URLs. */
function currentCanonicalAvPhotoUrls(item) {
    if (!item) return [];
    const row = resolveCanonicalInventoryRow(item) || item;
    const onHand = getCanonicalAvLotNumber(row,['PTRONHAND','PTR_ON_HAND','ON_HAND','ONHAND']);
    const match = getCanonicalAvLotNumber(row,['LOC_PHOTO_MATCH','LOC_MATCH_QTY']);
    if (!(onHand > 0 && match > 0)) return [];
    const now = Date.now();
    const expiry = Date.parse(canonicalInventoryValue(row,'PHOTO_EXPIRES_AT'));
    const capture = Date.parse(canonicalInventoryValue(row,'PHOTO_DATE'));
    const superseded = Number.isFinite(capture) && capture <= now && expiry < capture;
    if (Number.isFinite(expiry) && expiry <= now && !superseded) return [];
    return getAvRowPhotoUrls(row, true).filter(url=>{
        const stamp=getPhotoEntryDateMs(url,row);
        return Number.isFinite(stamp) && stamp <= now && !isPhotoDateMsExpired(stamp);
    });
}

function hasAvEvidenceSource(row) {
    return !!(row.PHOTO_LINK || row.photo_link || row.SAVED_PHOTO_LINK || row.PHOTO_URL || row.photo_url
        || row.PHOTOS?.length || row.photos?.length);
}

/** @param {object[]} rows Authorized master. @param {object} state Scoped note index. @param {string} scope Current session.
 * @returns {object[]} Potential evidence owners only. The canonical resolver still decides lot, expiry and stock. */
function canonicalAvPhotoCandidates(rows, state, scope) {
    const notes = state.noteScope === scope ? state.locationSalesNotes : null;
    return rows.filter(row => {
        if (hasAvEvidenceSource(row)) return true;
        const code = String(row.ITEMCODE ?? row.itemcode ?? '').trim().toUpperCase();
        return notes?.get(code)?.some(hasAvEvidenceSource);
    });
}
