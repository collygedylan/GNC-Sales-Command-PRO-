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

/**
 * @param {unknown} locationcode Field location or block alias.
 * @param {'water'|'sign'|'route'} format Accepted spelling and number range for the consumer.
 * @returns {{block_alpha:string,block_number:number,block_code:string}|null} Canonical Park Hill block.
 */
function parseCanonicalBlockKey(locationcode,format = 'water') {
    const value = String(locationcode ?? '').trim().toUpperCase();
    if (format === 'water' && (value === 'PROP' || value === 'PROPAGATION')) {
        return {block_alpha:'PROP',block_number:0,block_code:'PROP'};
    }
    const forward = /^(PROP|[A-L])([.-]?)(\d{1,4})(?:\.(\d{1,3}))?$/.exec(value);
    const reverse = !forward && format !== 'sign' && /^(\d{1,4})(PROP|[A-L])$/.exec(value);
    if (!forward && !reverse) return null;
    const alpha = forward ? forward[1] : reverse[2];
    const digits = forward ? forward[3] : reverse[1];
    const number = Number(digits);
    if (format === 'sign' && (forward[2] !== '.' || forward[4] && forward[4].length !== 3)) return null;
    if (format === 'route' && (digits.length > 2 || alpha === 'PROP' || forward?.[2] === '-')) return null;
    if (number > (format === 'water' ? 34 : 99)) return null;
    const key = format === 'water' && alpha === 'PROP' && number === 0 ? 'PROP' : alpha+'.'+String(number).padStart(2,'0');
    return {block_alpha:alpha,block_number:number,block_code:key};
}

/**
 * @param {unknown} value Dock number, optionally prefixed with Dock.
 * @param {boolean} physical Restrict input to the numbered Park Hill signs, 1 through 56.
 * @returns {string} Unpadded positive dock digits or an empty string for an invalid dock.
 */
function normalizeDockKey(value,physical = false) {
    const digits = String(value ?? '').trim().replace(/^dock\s*/i,'');
    const code = (physical ? digits : digits.replace(/\.0+$/,'')).replace(/^0+/,'');
    if (!/^\d+$/.test(code) || physical && Number(code) > 56) return '';
    return code;
}

/** @param {object} row Canonical active inventory row. @param {string} name Canonical property. @returns {unknown} Inventory value. */
function blockWalkRowValue(row,name) {
    return row?.[name] ?? row?.[name.toUpperCase()];
}

/** @param {object} row Canonical active inventory row. @returns {object|null} Exact physical block and sale-season identity. */
function blockWalkIdentity(row) {
    const value = key => blockWalkRowValue(row,key);
    const location = parseCanonicalBlockKey(value('locationcode'));
    const lot = /^(\d{2}|\d{4})\.([A-Z][0-9]{0,2})(?:\.|$)/i.exec(String(value('lotcode') || ''));
    const alpha = String(value('blockalpha') || location?.block_alpha || '').trim().toUpperCase();
    const number = String(value('blocknumber') ?? location?.block_number ?? '').trim().replace(/^0+(?=\d)/,'');
    const uid = String(value('unique_id') || '');
    if (!uid || !/^(?:[A-Z]{1,4}|[0-9]{1,2})$/.test(alpha) || !/^[0-9]{1,5}$/.test(number)) return null;
    const saleYear = String(value('saleyear') || lot?.[1] || '').trim();
    const explicitSeason = String(value('season') || '').trim().toUpperCase();
    return {alpha,number,uid,
        item:String(value('itemcode') || ''), owner:String(value('assignedto') || value('default_owner') || ''),
        year:saleYear.length === 2 ? '20'+saleYear : saleYear,
        season:/^[A-Z][0-9]{0,2}$/.test(explicitSeason) ? explicitSeason : lot?.[2].toUpperCase() || '',
        location:String(value('locationcode') || ''),name:String(value('commonname') || value('itemcode') || '')};
}

/** @param {object} row Canonical active inventory row. @param {Array} percentages Sequential evaluated or approved splits. @returns {number[]} Clamped quantities from live Available. */
function blockWalkSplitQuantities(row,percentages) {
    const available = Number(blockWalkRowValue(row,'ptravailable'));
    if (!Number.isFinite(available) || available < 0) throw Error('Live Available is required.');
    if (percentages.some(percent=>!Number.isFinite(percent) || percent<0 || percent>100)
        || percentages.reduce((total,percent)=>total+percent,0)>100) throw Error('Split percentages must total 100% or less.');
    let remainder = Math.floor(available);
    return percentages.map(percent => {
        const quantity = Math.min(remainder,Math.round(available*percent/100));
        remainder -= quantity;
        return quantity;
    });
}

const blockWalkFieldOptions = [
    ['locationptn1','LOCATIONPTN1'],['desigloc','DesigLoc',['NORTH','SOUTH','EAST','WEST','CENTER','OUTSIDE']],
    ['suspend','SUSPEND',['SUSPEND']],['suspendto','SUSPENDTO',false],['specialpuller','SPECIALPULLER',['ESP','SP']],
    ['holdstopcode','HOLDSTOPCODE',['H','S']],['holdstopreason','HOLDSTOPREASON']
];

/** @param {object} row Canonical stock. @param {object} receipt Saved field values for that exact row. @returns {Array} Current visible fields. */
function blockWalkEditableFields(row,receipt) {
    return blockWalkFieldOptions.map(([key,label,choices])=>({
        key,label,choices,value:(Object.hasOwn(receipt || {},key) ? receipt[key] : blockWalkRowValue(row,key)) ?? ''
    }));
}

/** @param {FormData} form Current detail inputs. @param {Array} baseline Mounted field definitions. @returns {object} Changed values to save. */
function blockWalkFieldChanges(form,baseline) {
    return Object.fromEntries(baseline.filter(({key,choices,value})=>choices !== false && form.has(key) && form.get(key)!==String(value))
        .map(({key})=>[key,form.get(key)==='' ? null : form.get(key)]));
}
