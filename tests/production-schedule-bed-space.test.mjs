import assert from 'node:assert/strict';
import test from 'node:test';
import {compareShiftStock} from '../src/engine/prod-schedule-shift-balance.js';
import {bloomWorkBedVerdict} from '../src/engine/work-block-bed-space.js';
import {filterScheduleBalance, loadScheduleBalanceRows, mountScheduleBalanceTabs, scheduleHaulAction} from '../src/views/prod-schedule-balance-tabs.js';
import {renderWorkBedSpacePanel, renderWorkProjectTaskOptions} from '../src/views/bloom-work-bed-space.js';

const shift = {
    target_location_code:'F.23.000', shift_from_itemcode:'BOBO', remaining_qty:350, staged_on_block_qty:226,
    shift_from_locations:[
        {unique_id:'onsite', locationcode:'F.23.004', ptronhand:226},
        {unique_id:'movable', locationcode:'D.12.000', ptronhand:7}
    ]
};
const inventory = (id, code, location, count, season = 'Y') => ({
    UNIQUE_ID:id, ITEMCODE:code, LOCATIONCODE:location, PTRONHAND:count, SEASON:season
});

function createTestNode(tagName) {
    return {
        tagName, children:[], ownerDocument:{createElement:createTestNode},
        append(...children) { this.children.push(...children); },
        replaceChildren() { this.children = []; },
        setAttribute(name, value) { this[name] = value; }
    };
}

function assertStockTabs(schedule, stock) {
    const node = createTestNode('section');
    const selected = [];
    let search;
    let disposeCount = 0;
    const unmount = mountScheduleBalanceTabs(node, {active:'shortages', schedule, stock, query:() => ''}, {
        select:kind => selected.push(kind),
        bindHeaderSearch:(host, binding) => { assert.equal(host, node); search = binding; },
        mountWindow:(host, rows, show) => {
            for (const row of rows) show(host, row);
            return () => { disposeCount++; };
        }
    });
    const tabs = node.children[0].children;
    assert.deepEqual(tabs.map(tab => tab.textContent), ['Planting Types', 'Shortages (1)', 'Long (.Y) (1)']);
    tabs[2].onclick();
    assert.deepEqual(selected, ['long']);
    search.input('unknown');
    assert.equal(node.children[1].textContent, 'No matching shortages.');
    assert.equal(disposeCount, 1);
    unmount();
}

test('Bobo exposes only off-block cans and the schedule mounts both counts and shared search', () => {
    assert.equal(scheduleHaulAction(shift).label, '+ Haul (7 off-block)');
    assert.deepEqual(scheduleHaulAction(shift).sources.map(row => row.unique_id), ['movable']);
    assert.equal(scheduleHaulAction({...shift, remaining_qty:226}), null);
    assert.equal(scheduleHaulAction({...shift, shift_from_locations:shift.shift_from_locations.slice(0, 1)}), null);
    assert.equal(scheduleHaulAction({...shift, remaining_qty:227}).haulQty, 1);
    const stock = [inventory('1', 'BOBO', 'F.23.000', 226), inventory('2', 'BOBO', 'D.12.000', 7),
        inventory('3', 'OTHER', 'B.04.000', 200), inventory('2', 'BOBO', 'D.12.000', 7),
        inventory('4', 'BOBO', 'H.10.000', 400, 'U1')];
    const schedule = [{plantingType:'S', raw:shift, commonName:'Bobo Hydrangea'},
        {plantingType:'S', raw:{...shift, archived_completed:true}}];
    const balance = compareShiftStock(schedule, stock);
    assert.deepEqual(balance.shortages.map(row => row.netVariance), [-117]);
    assert.deepEqual(balance.long.map(row => row.netVariance), [200]);
    assert.equal(filterScheduleBalance(balance.shortages, 'bobo d.12').length, 1);
    assertStockTabs(schedule, stock);
});

test('schedule reader maps only the selected production publication into the balance model', async () => {
    const row = {
        schedule_row_id:'cccccccc-cccc-cccc-cccc-cccccccccccc', warehouse_id:'10-PH', production_year:2027,
        source_sha256:'a'.repeat(64), planting_type:'S', remaining_to_plant:350
    };
    const scope = {farm:'10-PH', assertCurrent(signal) { signal.throwIfAborted(); },
        async readTable(table, query) {
            assert.equal(table, 'prod_schedule_bed_space_reference');
            assert.equal(new URLSearchParams(query).get('production_year'), 'eq.2027');
            return [row];
        }};
    const [result] = await loadScheduleBalanceRows(scope, 2027);
    assert.equal(result.raw.remaining_qty, 350);
    assert.equal(result.plantingType, 'S');
    await assert.rejects(loadScheduleBalanceRows({...scope, farm:'20-TX'}, 2027), /scope or published snapshot changed/);
});

export function assertProductionBlockReservations() {
    const block = {
        block:'B.04.000', totalBlockBeds:42, sourceCpb:120,
        inventory:[{itemcode:'HANA-7', quantity:720, cpb:120}, {itemcode:'HANA-7', quantity:240, cpb:120},
            {itemcode:'ABELIA-3', quantity:6500, cpb:650}, {itemcode:'BUXUS-5', quantity:4500, cpb:450}],
        plantings:[{quantity:840, cpb:120}, {quantity:3600, cpb:900}]
    };
    assert.deepEqual(bloomWorkBedVerdict(480, block), {
        total:42, quantity:480, cpb:120, needed:4, unmappedCount:0, liveOccupiedBeds:28,
        reservedScheduleBeds:11, trueOpenBeds:3, remaining:-1, itemCount:3, scheduleCount:2, status:'over'
    });
    assert.equal(bloomWorkBedVerdict(360, block).status, 'fits');
    assert.equal(bloomWorkBedVerdict(480, block, true).remaining, 3);
    const unknown = bloomWorkBedVerdict(120, {...block, plantings:[...block.plantings, {quantity:1, cpb:null}]});
    assert.deepEqual([unknown.trueOpenBeds, unknown.unmappedCount, unknown.status], [null, 1, 'unverified']);
    const html = renderWorkBedSpacePanel();
    for (const name of ['Total Block Beds', 'Live Inventory Occupied', 'Reserved Prod Schedule', 'True Open Beds']) {
        assert.ok(html.includes(name));
    }
    assert.match(renderWorkProjectTaskOptions([{input:'<input type="checkbox">', label:'Straighten'}]), /flex-wrap:wrap.*gap:.*<label/);
}

test('B.04 charges every live item and all outstanding plantings against measured capacity', assertProductionBlockReservations);
