import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {openProductionOperationsViews} from '../src/views/production-operations-views.js';

function runViewOwner(path, context) {
    const source = readFileSync(new URL('../src/views/' + path, import.meta.url), 'utf8');
    vm.runInContext(source.replace(/^export /gm, ''), context);
}

export function assertSmartMoveFilterMount() {
    const dom = new JSDOM('<main id="smart-moves-intelligence-panel"></main>', {runScripts:'outside-only'});
    try {
        const root = dom.window.document.querySelector('main');
        const context = dom.getInternalVMContext();
        const matches = [{row:{name:'Rose'}, value:2}, {row:{name:'Azalea'}, value:1}];
        let selected = '';
        Object.assign(context, {
            warmSalesIntelligenceData:() => {}, salesIntelligenceRequiredDataReady:() => true,
            getSalesIntelligenceMode:() => 'rep', getRoleAccessState:() => ({isAdmin:false}),
            buildSalesIntelligenceModel:() => ({repOptions:new Map(), stateOptions:[], inventoryFacts:[]}),
            getSalesIntelligenceSelectedRep:() => 'Owned rep',
            buildSalesRepIntelligenceCards:() => ({missed:matches, customers:[], territoryStates:[]}),
            applyInventoryExcelFilters:(scope, cards) => {
                assert.equal(scope, 'smart');
                return cards.filter(card => !selected || card.row.name === selected);
            },
            mountInventoryExcelFilters:scope => {
                assert.equal(scope, 'smart');
                assert.ok(root.querySelector('article'), 'filter controls mount after card markup');
                const filter = dom.window.document.createElement('button');
                filter.dataset.inventoryExcelScope = scope;
                root.querySelector('section').append(filter);
            },
            salesIntelligenceCardMatchesFilters:() => true, salesIntelligenceFilters:{},
            renderSalesIntelligenceCard:card => '<article>' + card.row.name + '</article>', escapeHtml:String,
            getSmartHoldContext:() => ({history:[]}), getFilteredSmartMoveKpis:() => ({}), normalizeRepMatchToken:String,
            fullInventory:[], SALES_INTELLIGENCE_HORIZON:[], AgDataHoldIntelligence:{reasonsFor:() => [], nurseryStages:[]},
            warmSmartHoldContext:() => {}, syncRequestSalesImpactEntrypoints:() => {}
        });
        runViewOwner('smart-hold-runtime-functions.js', context);
        context.renderSmartMovesIntelligence();
        assert.equal(root.querySelectorAll('article').length, 2);
        assert.equal(root.querySelectorAll('[data-inventory-excel-scope=smart]').length, 1);
        selected = 'Rose';
        context.renderSmartMovesIntelligence();
        assert.deepEqual([...root.querySelectorAll('article')].map(card => card.textContent), ['Rose']);
        assert.equal(root.querySelectorAll('[data-inventory-excel-scope=smart]').length, 1);
    } finally {
        dom.window.close();
    }
}

function watchdogReadFixture() {
    const calls = [];
    let farm = '10-PH';
    const receipts = {
        prod_gnc_read_farm_snapshot_revision:{farm_code:farm, revision:'r1'},
        prod_gnc_get_sync_revision_pulse:{erp_sync_max_updated_at:1, overrides_max_updated_at:2,
            walkie_max_created_at:null, q:3, server_time:4},
        prod_gnc_eval_reports_scope:{farm_code:farm, scope:'own', evaluators:[{username:'exact'}]},
        prod_gnc_list_que_field_work:{farm_code:farm, rows:[{farm_code:farm}], views:[]},
        prod_gnc_10_ph_read_block_water:{today:'2026-12-08', revision:'1', rows:[]}
    };
    const views = openProductionOperationsViews(() => farm, {
        identity:() => ({origin:'https://kzrnyjsosryejjejliii.supabase.co', actor:'fixture', scope:'fixture'}),
        rpc:async (name, input, {signal}) => {
            signal.throwIfAborted();
            calls.push([name, input]);
            return receipts[name];
        }
    });
    return {views, calls, receipts, switchFarm:() => { farm = '20-TX'; }};
}

export async function assertWatchdogFarmViewReads() {
    const {views, calls, receipts, switchFarm} = watchdogReadFixture();
    assert.equal((await views.readRevision()).revision, 'r1');
    assert.equal((await views.readSyncPulse()).q, 3);
    assert.equal((await views.readEvalReports('exact')).scope, 'own');
    assert.equal((await views.readFieldWork(true)).rows.length, 1);
    assert.equal((await views.readBlockWater()).revision, '1');
    assert.deepEqual(calls, [
        ['prod_gnc_read_farm_snapshot_revision',{p_farm:'10-PH'}],
        ['prod_gnc_get_sync_revision_pulse',{p_farm_code:'10-PH'}],
        ['prod_gnc_eval_reports_scope',{p_farm:'10-PH',p_preview:'exact'}],
        ['prod_gnc_list_que_field_work',{p_farm:'10-PH',p_view_all:true}],
        ['prod_gnc_10_ph_read_block_water',{p_warehouse:'10-PH'}]
    ]);
    await assert.rejects(views.readEvalReports('wrong'), /preview scope/);
    receipts.prod_gnc_list_que_field_work.rows[0].farm_code = '20-TX';
    await assert.rejects(views.readFieldWork(), /scope was not confirmed/);
    await assert.rejects(views.readSyncPulse(AbortSignal.abort()), {name:'AbortError'});
    switchFarm();
    await assert.rejects(views.readRevision(), {code:'REQUEST_SCOPE_CHANGED'});
}

export function assertAvMeasurementGuidance() {
    const toasts = [], saves = [];
    const input = {value:'Current', selectionStart:1, selectionEnd:1};
    let labels = [];
    const context = vm.createContext({
        avNotePlusLastPressPrefix:'', avNotePlusLastPressAt:0, document:{getElementById:() => input},
        canEditRowDetails:() => true, isMobileTextEntryTarget:() => false, isIOSDevice:() => false,
        captureAvNoteScrollState:() => ({}), preserveAvNoteTextFocus:() => {}, restoreAvNoteScrollState:() => {},
        avNoteMeasurementLabels:() => labels, window:{itemAvNotes:{appendAvMeasurements:(_, additions) => additions.join(' ')}},
        showToast:(...args) => toasts.push(args), filterAvNotes:() => {},
        runAfterShellInteractive:save => save(), saveAppendedAvNote:prefix => saves.push(prefix)
    });
    runViewOwner('av-note-measurement-feedback.js', context);
    context.appendSpecCaliperToAvNote('lsn-');
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0][2], false);
    assert.equal(toasts[0][3].requestInputGuidance, true);
    assert.equal(input.value, 'Current');
    assert.deepEqual(saves, []);
    labels = ["5' H"];
    context.appendSpecCaliperToAvNote('lsn-');
    assert.equal(input.value, "5' H");
    assert.deepEqual(saves, ['lsn-']);
}

if (import.meta.main) {
    test('Smart Moves remounts the active filters after each committed results render', assertSmartMoveFilterMount);
    test('all five production farm reads preserve scope and confirm their RPC receipts', assertWatchdogFarmViewReads);
    test('blank AV measurement input preserves the editor while a valid append uses the canonical save', assertAvMeasurementGuidance);
}
