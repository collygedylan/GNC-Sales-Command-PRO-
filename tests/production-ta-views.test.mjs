import {strict as assert} from 'node:assert';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {nurseryFlagColors, resolveNurseryFlagColor} from '../src/engine/nursery-flag-rules.js';
import {createDriveNurseryFlagController, mountDriveNurseryFilter, mountDriveNurseryFlagCard} from '../src/views/drive/drive-nursery-flags.js';
import {mountProductionQueCategories} from '../src/views/production-que-categories.js';
import {mountProductionTaList} from '../src/views/throwaway-queue.js';

const revision = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const nextRevision = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const farm = '10-PH', actor = 'fixture';
const inventory = [
    {UNIQUE_ID:'b', LOCATIONCODE:'B.10.002', ITEMCODE:'B', PTRONHAND:10, SPEC:"5' H"},
    {UNIQUE_ID:'a10', LOCATIONCODE:'A.10.002', ITEMCODE:'A', PTRONHAND:10, SPEC:"5' H"},
    {UNIQUE_ID:'a2', LOCATIONCODE:'A.02.002', ITEMCODE:'A', PTRONHAND:10, SPEC:"5' H"},
    {UNIQUE_ID:'missing', LOCATIONCODE:'A.01.002', ITEMCODE:'A', PTRONHAND:10}
];

function record(row_id, overrides = {}) {
    return {row_id, revision, farm, dead_pulled_flag_color:'Orange', dead_pulled_by:actor,
        dead_pulled_at:'2026-12-08', ta_list_queued:true, ta_list_queued_at:'2026-12-08',
        ta_list_queued_by:actor, ...overrides};
}

function archivedRows(body) {
    return body.p_rows.map(({row_id, qty, revision:prior}) => record(row_id, {
        revision:prior === nextRevision ? 'cccccccc-cccc-cccc-cccc-cccccccccccc' : nextRevision,
        ta_list_queued:false, confirmed_ta_qty:qty, submitted_by:actor, submitted_at:'2026-12-08'
    }));
}

function fakeFlagScope() {
    const calls = [];
    const records = new Map(['a10', 'a2', 'b', 'missing'].map(id => [id, record(id, {ta_list_queued:id !== 'b'})]));
    let active = true, wrongReceipt = false, fail = false;
    const scope = {
        farm, actor,
        assertCurrent(signal) { signal?.throwIfAborted(); assert.ok(active, 'farm changed'); },
        async rpc(name, args) {
            calls.push([name, args]);
            if (name === 'prod_gnc_drive_nursery_flags_read') {
                return [...records].map(([unique_id, drive_flag_metadata]) => ({unique_id, drive_flag_metadata}));
            }
            if (name === 'prod_gnc_drive_nursery_flag_write') {
                const flags = record(args.p_uid, {revision:nextRevision});
                records.set(args.p_uid, flags);
                return flags;
            }
            if (fail) throw Error('Receipt temporarily unavailable.');
            assert.equal(name, 'prod_gnc_confirm_ta_list_v1');
            const rows = archivedRows(args);
            if (!wrongReceipt) for (const row of rows) records.set(row.row_id, row);
            return {command_id:args.p_command, event_id:args.p_command, farm:wrongReceipt ? '20-TX' : farm,
                rows};
        }
    };
    return {scope, calls, disable:() => { active = false; }, wrong:value => { wrongReceipt = value; },
        fail:value => { fail = value; }};
}

test('Que renders all 16 labels for an authorized operator and omits ungranted tabs', () => {
    const renderButtons = (_, categories) => assert.ok(categories.every(category => category.count === 0));
    const categories = mountProductionQueCategories({}, {allows:() => true, count:() => 0, renderButtons});
    assert.deepEqual(categories.map(tab => tab.label), ['REQUEST','SUSPEND','TA List','Work Projects','Location Moves',
        'Recount','Shear List','Eval Work','BUNCH NOTES','Count Review','Field Work','Field Bunch Notes','Can Filling','Shear','Shift','Haul']);
    assert.deepEqual(mountProductionQueCategories({}, {allows:key => key === 'pending', count:() => 0, renderButtons})
        .map(tab => tab.key), ['pending']);
});

test('Drive uses the same physical flag receipt and exposes all nine colors', async () => {
    const dom = new JSDOM('<section></section>');
    const root = dom.window.document.querySelector('section');
    const fake = fakeFlagScope();
    const flags = createDriveNurseryFlagController(fake.scope);
    await flags.refresh();
    const remove = mountDriveNurseryFilter(root, 'flagged', () => {});
    assert.equal(Object.keys(nurseryFlagColors).length, 9);
    assert.equal(root.querySelectorAll('option').length, 12);
    assert.equal(resolveNurseryFlagColor({SEASON:'F1', SALEYEAR:'27', DESIGITEM:'#V'}, {seasonCode:'F1', salesYear:2027}), 'Red');
    assert.equal(flags.filter(inventory, 'ta').length, 3);
    const errors = [];
    const dispose = mountDriveNurseryFlagCard(root, inventory[0], {flags, canEdit:() => true, settings:{},
        reportError:error => errors.push(error)});
    [...root.querySelectorAll('button')].find(button => button.textContent === '+ Add to TA List').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(fake.calls.at(-1), ['prod_gnc_drive_nursery_flag_write',
        {p_farm:farm, p_uid:'b', p_action:'queue', p_color:null, p_revision:revision}]);
    assert.equal(flags.filter(inventory, 'ta').length, 4);
    assert.deepEqual(errors, []);
    dispose();
    remove();
    dom.window.close();
});

function mountTaFixture(root, flags) {
    return mountProductionTaList(root, {
        flags, current:() => true, query:() => '', inventoryReady:() => true, ensureInventory:async () => {},
        readRows:() => inventory, resolveRow:row => row.UNIQUE_ID !== 'missing' ? row : null, canEdit:() => true,
        renderDriveCard:(card, row) => { card.setAttribute('data-spec', row.SPEC); },
        bindHeaderSearch:() => {}
    });
}

export async function assertProductionTaViewReceipt() {
    const dom = new JSDOM('<section></section>');
    try {
        const root = dom.window.document.querySelector('section');
        const fake = fakeFlagScope();
        const flags = createDriveNurseryFlagController(fake.scope);
        await flags.refresh();
        await flags.save('b','queue');
        const dispose = mountTaFixture(root, flags);
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual([...root.querySelectorAll('h3')].map(node => node.textContent), ['A.02','A.10','B.10']);
        assert.equal(root.querySelector('article').getAttribute('data-spec'), "5' H");
        fake.fail(true);
        root.querySelector('article button').click();
        await new Promise(resolve => setImmediate(resolve));
        const first = fake.calls.at(-1)[1].p_command;
        assert.equal(root.querySelectorAll('article').length, 3);
        fake.fail(false);
        fake.wrong(true);
        root.querySelector('article button').click();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(fake.calls.at(-1)[1].p_command, first);
        assert.equal(root.querySelectorAll('article').length, 3);
        fake.wrong(false);
        root.querySelector('article button').click();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(fake.calls.at(-1)[1].p_command, first);
        assert.equal(root.querySelectorAll('article').length, 2);
        root.querySelector('button').click();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(fake.calls.at(-1)[1].p_rows.map(row => row.row_id), ['a10','b']);
        assert.equal(root.querySelectorAll('article').length, 0);
        assert.match(root.querySelector('[role=status]').textContent, /2 confirmed/);
        dispose();
        fake.disable();
        assert.throws(() => flags.read('b'), /farm changed/);
    } finally {
        dom.window.close();
    }
}

test('TA groups and renders canonical lots, then removes each row only on its matching single or batch receipt', assertProductionTaViewReceipt);
