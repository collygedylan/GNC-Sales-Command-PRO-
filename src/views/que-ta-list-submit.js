import {reconcileTaCut} from '../engine/ta-cut-reconcile.js';

/** @param {object} receipt Verified archive response. @param {object} scope Current actor and farm.
 * @returns {void} Publish exact returned inventory rows through the canonical transaction owner. */
export function publishTaCutInventory(receipt,scope) {
    scope.assertCurrent();
    if (!Array.isArray(receipt.inventory_rows) || receipt.inventory_rows.length!==receipt.rows.length) {
        throw Error('TA cut inventory receipt is incomplete.');
    }
    const flags=new Map(receipt.rows.map(row=>[row.row_id,row]));
    for (const row of receipt.inventory_rows) {
        const cut=flags.get(row.unique_id)?.ta_cut;
        const same=cut?.row_id===row.unique_id && cut.farm===scope.farm && row.warehouse_id===scope.farm
            && cut.itemcode===row.itemcode && cut.locationcode===row.locationcode && cut.lotcode===row.lotcode;
        if (!same || !reconcileTaCut(cut,{ptravailable:cut.base_ptravailable,ptrreviewed:cut.base_ptrreviewed})) {
            throw Error('TA cut physical row was not confirmed.');
        }
        flags.delete(row.unique_id);
    }
    const rows=receipt.inventory_rows.map(row=>applyArgosInventoryTransactionReturnedRow(row,row.unique_id,{deferPublication:true}));
    publishArgosInventoryTransactionReturnedRows(rows);
}
