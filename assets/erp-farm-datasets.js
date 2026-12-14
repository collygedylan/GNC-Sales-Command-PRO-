const ERP_PO_READ_COLUMNS = 'id,warehouse_id,record_kind,origin_farm,po_number,itemcode,contsize,ordered_qty,received_qty,remaining_po_qty,needed_on,payload';

/** @returns {boolean} Whether this release uses scoped production order reads. */
function usesScopedProductionSoc() {
    return globalThis.document?.documentElement?.hasAttribute('data-agmetric-shadow') === true;
}

/**
 * @param {string} farm
 * @param {boolean} [includeSoc] Whether SOC is explicitly requested.
 * @returns {Array} Source contract definitions for this farm.
 */
function getErpFarmReadContracts(farm,includeSoc=!usesScopedProductionSoc()) {
    if (!['10-PH','60-HL','20-TX','40-NC'].includes(farm)) throw new Error('Unknown ERP farm.');
    return [
        ['inventory',farm === '10-PH' ? 'ph_master_inventory' : 'gnc_all_master_inventory','warehousei','unique_id'],
        ...(farm === '10-PH' ? [['cav','ph_cav_import','warehouseid','unique_id']] : []),
        ...(includeSoc ? [['soc','gnc_all_soc_master','warehouseid','unique_id']] : []),
        ['reserves','gnc_all_reserves','warehouseid','unique_id'],
        ['purchaseOrders','gnc_fulfillment_work','warehouse_id','id'],
        ['assigned','ph_inventory_row_assignments','farm_code','master_unique_id'],
        ['defaults','ph_itemcode_default_owners','farm_code','itemcode_normalized']
    ];
}

/**
 * @param {string} table
 * @param {string} column
 * @param {string} order
 * @param {string} farm
 * @param {number} offset
 * @param {number} [limit=1000] Bounded page size.
 * @param {string} [after] Last confirmed unique row ID for a paged window.
 * @returns {string} Scoped and ordered PostgREST query string.
 */
function erpFarmReadQuery(table,column,order,farm,offset,limit=1000,after) {
    const allowed=getErpFarmReadContracts(farm,true).some(row=>row[1]===table && row[2]===column && row[3]===order);
    if (!allowed) throw new Error('Unknown farm dataset.');
    if (!Number.isInteger(limit) || limit<1 || limit>1000) throw new RangeError('Invalid farm page size.');
    const select=table==='gnc_fulfillment_work' ? ERP_PO_READ_COLUMNS : '*';
    const query=new URLSearchParams({select,order:order+'.asc',offset:String(offset),limit:String(limit)});
    if (!['ph_master_inventory','ph_cav_import'].includes(table)) {
        query.set(column,'eq.'+(['farm_code','warehouse_id'].includes(column) ? farm : farm.slice(0,2)));
    }
    if (after && order==='unique_id') query.set(order,'gt.'+after);
    if (table==='gnc_fulfillment_work') query.set('record_kind','eq.HL_PO_STAGING');
    return query.toString();
}

/** @param {object} page @param {number} offset @param {number} total @param {number} [limit] @returns {boolean} Whether the page has exactly the required rows. */
function isCompleteFarmSnapshotPage(page,offset,total,limit=1000) {
    return Array.isArray(page?.rows) && page.rows.length === Math.min(limit,total-offset);
}

/** @param {object} page @param {number} size @returns {void} Asserts an exact inventory page. */
function assertBloomscapesInventoryRange(page,size) {
    if (!isCompleteFarmSnapshotPage(page,0,size,size)) {
        throw new Error('Complete farm snapshot could not be verified; previous inventory retained.');
    }
}
