import {normalizeWorkBedBlock} from './work-block-bed-space.js';

const text = value => String(value ?? '').trim().toUpperCase();
const qty = value => Math.max(0, Number(String(value ?? '').replaceAll(',', '')) || 0);
const field = (row,key) => row[key] ?? row[key.toLowerCase()];

const scheduleStockBlock = normalizeWorkBedBlock;

/** @param {object} row Schedule row with verified eligible shift source lots.
 * @returns {object} Off-block sources, staging and still-needed quantities. */
export function shiftHaulBalance(row) {
    const destination = scheduleStockBlock(row.target_location_code);
    const sources = (row.shift_from_locations || []).filter(lot => {
        const source = scheduleStockBlock(lot.locationcode);
        return destination && source && source !== destination && lot.unique_id && qty(lot.ptronhand) > 0;
    });
    const offBlockSourceQty = sources.reduce((total,lot)=>total+qty(lot.ptronhand),0);
    const remainingQty = qty(row.remaining_qty ?? row.sched_planned_qty);
    const stagedOnBlockQty = qty(row.staged_on_block_qty);
    return {sources,offBlockSourceQty,remainingQty,stagedOnBlockQty,
        haulQty:Math.min(offBlockSourceQty,Math.max(0,remainingQty-stagedOnBlockQty))};
}

function balanceEntry(items,code,name) {
    if (!items.has(code)) items.set(code,{code,name,totalYOnHand:0,totalRemainingNeeded:0,
        sourceBlocks:new Set(),destinationBlocks:new Set()});
    return items.get(code);
}

function addSupply(items,stock) {
    const seen = new Set();
    for (const row of stock) {
        const id = field(row,'UNIQUE_ID');
        const code = text(field(row,'ITEMCODE'));
        const onHand = qty(field(row,'PTRONHAND'));
        const isY = text(field(row,'SEASON')) === 'Y' || /(?:^|\.)Y$/.test(text(field(row,'LOTCODE')));
        if (!id || seen.has(id) || !code || !isY || !onHand) continue;
        seen.add(id);
        const item = balanceEntry(items,code,field(row,'COMMONNAME') || code);
        item.totalYOnHand += onHand;
        const block = scheduleStockBlock(field(row,'LOCATIONCODE'));
        if (block) item.sourceBlocks.add(block);
    }
}

function addDemand(items,schedule) {
    for (const {plantingType,raw,commonName} of schedule) {
        const code = text(raw.shift_from_itemcode);
        if (plantingType !== 'S' || !code || raw.archived_completed || raw.planting_complete) continue;
        const remaining = qty(raw.remaining_qty ?? raw.sched_planned_qty);
        if (!remaining) continue;
        const item = balanceEntry(items,code,commonName || code);
        item.totalRemainingNeeded += remaining;
        const block = scheduleStockBlock(raw.target_location_code);
        if (block) item.destinationBlocks.add(block);
    }
}

/** @param {object[]} schedule Normalized active-farm schedule. @param {object[]} stock Canonical physical active-farm inventory.
 * @returns {object} Sorted shortages and surpluses with source and destination blocks. */
export function compareShiftStock(schedule,stock) {
    const items = new Map();
    addSupply(items,stock);
    addDemand(items,schedule);
    const entries = [...items.values()].map(item=>({...item,
        netVariance:item.totalYOnHand-item.totalRemainingNeeded,
        sourceBlocks:[...item.sourceBlocks].sort(),destinationBlocks:[...item.destinationBlocks].sort()}));
    const order = (a,b) => a.netVariance-b.netVariance || a.code.localeCompare(b.code);
    return {shortages:entries.filter(row=>row.netVariance<0).sort(order),
        long:entries.filter(row=>row.netVariance>0).sort((a,b)=>order(b,a))};
}
