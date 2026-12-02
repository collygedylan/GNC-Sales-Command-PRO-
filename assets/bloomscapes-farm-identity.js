
/** @param {object} row Farm-bound record. @param {string} [fallback] Default farm. @returns {string} Canonical farm code. */
function bloomscapesRowFarm(row,fallback='10') {
    const raw = row?.farm_code || row?.FARM_CODE || row?.warehouse_id || row?.WAREHOUSE_ID || row?.WAREHOUSEI || row?.warehousei || row?.WAREHOUSEID || row?.warehouseid || fallback;
    const code = String(raw).split('-')[0];
    return ({'10':'10-PH','60':'60-HL','20':'20-TX','40':'40-NC'})[code] || String(raw);
}

function bloomscapesOwnerCode(value) {
    return String(value || '').trim().toUpperCase().replace(/\s+/g,'').replace(/\.+$/,'');
}

function bloomscapesOwnerValue(row) {
    const value = normalizeEvalAssignableUser(row.effective_worker_username ?? row.default_owner_username ?? row.effective_worker ?? row.assignedto ?? row.ASSIGNEDTO ?? row.default_owner ?? row.eval_owner ?? row.assigned_to ?? row.eval_user ?? row.EFFECTIVE_WORKER_ID ?? '');
    return ['none','null','unassigned','n_a'].includes(value) ? '' : value;
}

function bloomscapesAssignmentBlock(location) {
    return location.split('.').slice(0, 2).join('.');
}

/** @param {object} snapshot Verified owner receipt. @returns {object[]} Itemcode default rows. */
function expandBloomscapesOwnerDefaults(snapshot) {
    return snapshot.defaults.flatMap(([owner,revision,plantGroup,codes])=>codes.map(code=>({
        farm_code:snapshot.farm,itemcode:code,itemcode_normalized:code,revision,
        assignedto:owner,default_owner_username:owner,plant_group_code:plantGroup
    })));
}

/** @param {object} snapshot Verified owner receipt. @returns {object[]} Block and exact-row overrides. */
function expandBloomscapesOwnerOverrides(snapshot) {
    const {farm,blocks,overrides} = snapshot;
    return [
        ...blocks.map(([locationcode,assignedto])=>({farm_code:farm,locationcode,assignedto,assignment_reason:'zone_zoe'})),
        ...overrides.map(([unique_id,itemcode,locationcode,assignedto,assignment_reason])=>({
            farm_code:farm,master_unique_id:unique_id,itemcode,locationcode,assignedto,assignment_reason,zone_override_active:true
        }))
    ];
}

/** @param {string} farm Active farm. @param {Iterable<object>} rows Overrides. @param {Iterable<object>} defaults Defaults. @returns {object} Farm owner index. */
function buildBloomscapesAssignmentIndex(farm, rows, defaults) {
    const index = {farm, location:new Map(), block:new Map(), item:new Map(), suspendItem:new Map(), suspendLocation:new Map()};
    for (const row of defaults) {
        if (bloomscapesRowFarm(row) !== farm) continue;
        const code = buildManagerEvalAssignmentKey(row.itemcode_normalized || row.itemcode || row.ITEMCODE);
        const owner = bloomscapesOwnerValue({assignedto:row.default_owner_username ?? row.assignedto});
        if (!code) continue;
        index.item.set(code,owner);
        const normalized = normalizeSuspendOwnerCode(code);
        recordSuspendOwner(index.suspendItem,normalized,owner);
        const base = normalized.split('.')[0];
        if (base !== normalized) recordSuspendOwner(index.suspendItem,base,owner);
    }
    for (const row of rows) {
        if (bloomscapesRowFarm(row) === farm) rememberBloomscapesAssignment(index, row);
    }
    return index;
}

function recordSuspendOwner(owners,code,owner) {
    if (owners.has(code) && owners.get(code) !== owner) owners.set(code,'');
    else owners.set(code,owner);
}

/** @param {object} row Physical Suspend row. @param {object} index Farm owner index. @returns {string} Override, default owner or empty. */
function resolveNativeSuspendOwner(row,index) {
    if (!row || !index || bloomscapesRowFarm(row) !== index.farm) return '';
    const rawCode = row.ITEMCODE || row.itemcode || row.ITEM || row.item;
    const location = bloomscapesOwnerCode(row.LOCATIONCODE || row.locationcode || row.location_code);
    const code = normalizeSuspendOwnerCode(rawCode), exact = buildManagerEvalAssignmentKey(rawCode);
    const override = location && location !== '0.00.111' && (index.suspendLocation.get(code+'@'+location)
        || index.block.get(bloomscapesAssignmentBlock(location)));
    if (override) return override;
    if (index.item.has(exact)) return index.item.get(exact);
    if (index.suspendItem.has(code)) return index.suspendItem.get(code);
    return index.suspendItem.get(code.split('.')[0]) || '';
}

function rememberBloomscapesAssignment(index, row) {
    const code = buildManagerEvalAssignmentKey(row.itemcode_normalized || row.itemcode || row.ITEMCODE);
    const location = bloomscapesOwnerCode(row.locationcode || row.LOCATIONCODE);
    const owner = bloomscapesOwnerValue(row);
    const reason = row.assignment_reason || row.ASSIGNMENT_REASON;
    if (owner && location && reason === 'zone_zoe' && (!code || owner === 'zoe_green')) index.block.set(bloomscapesAssignmentBlock(location), owner);
    if (code && location && owner && (row.zone_override_active === true || row.ZONE_OVERRIDE_ACTIVE === true)) {
        index.location.set(code + '@' + location, owner);
        recordSuspendOwner(index.suspendLocation,normalizeSuspendOwnerCode(code)+'@'+location,owner);
    }
}

/** @param {object} row Farm inventory row. @param {object} index Farm owner index. @returns {string} Effective owner. */
function resolveBloomscapesAssignedOwner(row, index) {
    if (!row || !index || bloomscapesRowFarm(row) !== index.farm) return '';
    return readCanonicalAssignedOwner(row, index, () => resolveIndexedBloomscapesOwner(row, index));
}

/** @param {object} row Farm inventory row. @param {object} index Farm owner index. @returns {string|undefined} Exact or block override. */
function getBloomscapesIndexedOwnerOverride(row, index) {
    const code = buildManagerEvalAssignmentKey(row.ITEMCODE || row.itemcode || row.ITEM || row.item);
    const location = bloomscapesOwnerCode(row.LOCATIONCODE || row.locationcode || row.location_code);
    return index.location.get(code + '@' + location) || index.block.get(bloomscapesAssignmentBlock(location));
}

/** @param {object} row Farm inventory row. @param {object} index Farm owner index. @returns {string} Effective indexed owner. */
function resolveIndexedBloomscapesOwner(row, index) {
    const code = buildManagerEvalAssignmentKey(row.ITEMCODE || row.itemcode || row.ITEM || row.item);
    return getBloomscapesIndexedOwnerOverride(row,index) || index.item.get(code) || '';
}

/** @param {object} item Inventory row. @returns {string} Item/location identity with farm scope. */
function getInventoryCardItemLocationKey(item = null) {
    if (!item || typeof item !== 'object') return '';
    const helper = window.AgMetricQueueInventory;
    const itemValue = firstNonEmptyValue(item.ITEMCODE, item.itemcode, item.ITEM, '');
    const locationValue = firstNonEmptyValue(item.LOCATIONCODE, item.locationcode, item.location_code, item.LOCATION, item.location, '');
    const itemCode = helper ? helper.normalizeItem(itemValue) : normalizeNcrInheritanceKeyPart(itemValue);
    const locationCode = helper ? helper.normalizeLocation(locationValue) : normalizeNcrInheritanceKeyPart(locationValue);
    if (!itemCode || !locationCode) return '';
    const key = [itemCode, locationCode];
    const farm = bloomscapesRowFarm(item);
    if (farm !== '10-PH') key.push(farm);
    return JSON.stringify(key);
}

/** @param {object} item Inventory row. @returns {string} Exact physical inventory identity. */
function getMasterInventoryExactKey(item) {
    if (!item) return '';
    const helper = window.AgMetricQueueInventory;
    const itemValue = firstNonEmptyValue(item.ITEMCODE, item.itemcode, item.ITEM, item.item, '');
    const locationValue = firstNonEmptyValue(item.LOCATIONCODE, item.locationcode, item.LOCATION, item.location, '');
    const itemCode = helper ? helper.normalizeItem(itemValue) : String(itemValue || '').trim().toUpperCase();
    const locationCode = helper ? helper.normalizeLocation(locationValue) : String(locationValue || '').trim().toUpperCase();
    const lotCode = String(item.LOTCODE || item.LOT || item.lotcode || item.lot || '').trim().toUpperCase();
    const sourceCode = getMasterInventorySourceCode(item);
    if (!itemCode || !locationCode || !lotCode || !sourceCode) return '';
    const rowFarm = bloomscapesRowFarm(item);
    const farm = rowFarm === '10-PH' ? '' : '__' + rowFarm;
    return `${itemCode}__${locationCode}__${lotCode}__${sourceCode}${farm}`;
}

/** @param {object} row Assignment projection. @param {string[]} fields Assignment fields. @param {string} assignee Default owner. @returns {void} */
function projectOptimisticAssignedItemOwner(row, fields, assignee) {
    fields.slice(0, 4).forEach(field => { row[field] = assignee; });
    if (isManagerEvalZoneAssignment(row)) return;
    fields.slice(4, 8).forEach(field => { row[field] = assignee; });
    row.assignment_reason = assignee ? 'itemcode_default' : 'unassigned';
}
