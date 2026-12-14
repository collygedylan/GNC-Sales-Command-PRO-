import {readProductionRpc} from '../core/production-farm-scope.js';

const schedulePageSize = 500;
const scheduleColumns = [
    'schedule_row_id','warehouse_id','production_year','sched_line_id','itemcode','contsize',
    'target_location_code','block_location','remaining_to_plant','planting_type','production_source',
    'shift_from_itemcode','shift_from_contsize','shift_from_locations','source_updated_at','source_sha256'
].join(',');
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sha256 = /^[0-9a-f]{64}$/;

function verifySchedulePage(rows, {farm, year, after, sourceSha}) {
    if (rows.length > schedulePageSize) throw Error('Invalid production schedule page.');
    let cursor = after;
    for (const row of rows) {
        sourceSha ??= row.source_sha256;
        if (row.warehouse_id !== farm || row.production_year !== year || !uuid.test(row.schedule_row_id)
            || row.schedule_row_id <= cursor || !sha256.test(sourceSha) || row.source_sha256 !== sourceSha) {
            throw Error('The production schedule scope or published snapshot changed.');
        }
        cursor = row.schedule_row_id;
    }
    return {next:rows.length === schedulePageSize ? cursor : null, sourceSha};
}

/** @param {object} scope Account- and farm-bound operations. @param {object} options Operation options. @returns {Promise<*>} Result of readProductionSchedulePage. */
export async function readProductionSchedulePage(scope, {year, after = '', sourceSha, signal}) {
    if (!Number.isInteger(year) || year < 2020 || year > 2099 || (after && (!uuid.test(after) || !sha256.test(sourceSha)))) {
        throw Error('Invalid production schedule scope or page cursor.');
    }
    const query = new URLSearchParams({
        select:scheduleColumns,warehouse_id:'eq.' + scope.farm,production_year:'eq.' + year,
        order:'schedule_row_id.asc',limit:String(schedulePageSize)
    });
    if (after) query.set('schedule_row_id','gt.' + after);
    // Read the current publication, then compare the hash so a changed publication cannot look like end-of-list.
    const rows = await scope.readTable('prod_schedule_bed_space_reference', query.toString(), signal);
    if (!rows.length && after) {
        query.set('schedule_row_id','eq.' + after);
        const anchor = await scope.readTable('prod_schedule_bed_space_reference', query.toString(), signal);
        if (anchor.length !== 1 || anchor[0].schedule_row_id !== after || anchor[0].source_sha256 !== sourceSha
            || anchor[0].warehouse_id !== scope.farm || anchor[0].production_year !== year) {
            throw Error('The production schedule scope or published snapshot changed.');
        }
    }
    return {rows,...verifySchedulePage(rows, {farm:scope.farm,year,after,sourceSha})};
}

/** @param {object} scope Account- and farm-bound operations. @param {object} options Operation options. @returns {Promise<*>} Result of readProductionBedSpace. */
export async function readProductionBedSpace(scope, {block, itemcode, contsize, signal}) {
    const receipt = await readProductionRpc(scope, 'prod_read_bloom_work_bed_space_v1', {
        p_farm:scope.farm,p_block:block,p_itemcode:itemcode ?? null,p_contsize:contsize ?? null
    }, signal);
    if (receipt?.farm !== scope.farm || receipt.block !== block
        || !Array.isArray(receipt.inventory) || !Array.isArray(receipt.plantings)) {
        throw Error('The production bed-space receipt did not match the selected farm and block.');
    }
    return receipt;
}
