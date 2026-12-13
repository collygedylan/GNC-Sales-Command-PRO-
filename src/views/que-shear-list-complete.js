import {shearLineageBucket} from '../engine/shear-desigitem-split.js';

function validateRows(receipt) {
    if (!Array.isArray(receipt.inventoryRows) || !Array.isArray(receipt.removedIds)) throw Error('Incomplete shear inventory receipt.');
    const ids=new Set();
    for (const row of receipt.inventoryRows) {
        const [farm,item,location]=shearLineageBucket(row);
        if (!row.unique_id || ids.has(row.unique_id) || farm!==receipt.farmId
            || item!==String(receipt.row.itemCode).trim().toUpperCase() || location!==String(receipt.row.locationCode).trim().toUpperCase()
            || row.source_record_kind!=='DRIVE') throw Error('Shear receipt physical scope changed.');
        ids.add(row.unique_id);
    }
    if (receipt.removedIds.some(id=>!/^shear-[0-9a-f]{32}$/.test(id) || ids.has(id))) throw Error('Invalid absorbed shear identity.');
}

/** @param {object} receipt Durable command result for one Que crop. @param {Function} current Account/farm guard.
 * @returns {void} Reconcile the confirmed split through existing canonical inventory publishers. */
export function publishShearCompletion(receipt,current) {
    if (!current() || receipt.status!=='DONE' || receipt.row?.status!=='DONE') throw Error('Shear receipt owner changed.');
    validateRows(receipt);
    const rows=[];
    try {
        for (const row of receipt.inventoryRows) {
            const applied=applyArgosInventoryTransactionReturnedRow(row,row.unique_id,{deferPublication:true});
            if (!applied) throw Error('Shear inventory receipt needs reconciliation.');
            rows.push(applied);
        }
        for (const id of receipt.removedIds) {
            applyRealtimeChange('ph_master_inventory',{eventType:'DELETE',old:{unique_id:id}},true);
        }
    } finally {
        publishArgosInventoryTransactionReturnedRows(rows);
    }
}
