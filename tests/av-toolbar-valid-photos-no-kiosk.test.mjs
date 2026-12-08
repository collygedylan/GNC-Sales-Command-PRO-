import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createContext, runInContext} from 'node:vm';
import {parseFragment, serialize} from 'parse5';

const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const exists = file => existsSync(new URL(file, root));
const classic = source => source.replace(/^import [^\n]+;\r?\n/gm, '').replace(/^export /gm, '');
const projection = exists('src/views/av-browse-projection.js')
    ? 'src/views/av-browse-projection.js' : 'src/views/av-lot-cards.js';
const canonicalPhoto = 'src/engine/canonical-inventory-current-photo.js';
const photoWorkflow = read('assets/row-workflow-functions.js');
const now = Date.UTC(2026, 11, 8);
const day = 86_400_000;
const stock = {value:'current', label:'Current Season'};
const noChange = () => {};
const identity = value => value;

function find(node, predicate) {
    if (predicate(node)) return node;
    for (const child of node.childNodes || []) {
        const match = find(child, predicate);
        if (match) return match;
    }
}

function attribute(node, name) {
    return node.attrs?.find(attr => attr.name === name)?.value;
}

function workflowFunction(name) {
    return photoWorkflow.match(new RegExp('^function ' + name + '\\([^]*?^}', 'm'))[0];
}

function mountToolbar(context) {
    let tree;
    const shell = {dataset:{}};
    context.ensureAvControlsVisible = noChange;
    context.setContainerHtml = (_, html) => { tree = parseFragment(html); };
    context.buildExcelFilterFastAttrs = name => 'data-command="' + name + '"';
    runInContext(classic(read('src/ui/av-filter-markup.js')), context);
    assert.equal(context.ensureAvTopControlsShell(shell), true);
    return tree;
}

test('AV mounts Valid Photos in its primary toolbar beside Current Season', () => {
    const tree = mountToolbar(createContext());
    const toolbar = find(tree, node => attribute(node, 'id') === 'av-toolbar-primary');
    const photos = toolbar.childNodes.find(node => attribute(node, 'id') === 'av-valid-photos');
    const stockShell = toolbar.childNodes.find(node => attribute(node, 'data-av-filter-shell') === 'source');
    assert.match(serialize(stockShell), /Stock[\s\S]*Current Season/);
    assert.ok(find(stockShell, node => attribute(node, 'data-command') === 'toggleAvSourceDropdown'));
    assert.equal(photos.tagName, 'button');
    assert.equal(attribute(photos, 'aria-pressed'), 'false');
    assert.match(serialize(photos), /📷 Valid Photos/);
    assert.equal(find(tree, node => attribute(node, 'data-av-more') !== undefined), undefined);
    assert.doesNotMatch(serialize(tree), /SHFT Season|Kiosk Mode|av-kiosk/i);
    const css = read('src/ui/responsive-workflow-header.css');
    assert.match(css, /#av-valid-photos\s*\{[^}]+linear-gradient\(#103220, #081c12\)/);
    assert.match(css, /#av-valid-photos\[aria-pressed="true"\]\s*\{[^}]+background:/);
});

function photoFixture() {
    const row = (id, stamp, values = {}) => ({
        id, ITEMCODE:id, LOCATIONCODE:'A.01', LOTCODE:'S1', PTRONHAND:3, LOC_PHOTO_MATCH:2,
        PHOTOS:stamp ? 'https://images.example.test/' + stamp : '', ...values
    });
    return [
        row('current', now - day), row('expired', now - 181 * day), row('missing'),
        row('depleted', now - day, {PTRONHAND:0}), row('zero-match', now - day, {LOC_PHOTO_MATCH:0}),
        row('future', now + day)
    ];
}

function createProjectionContext(rows) {
    return createContext({
        Date: class extends Date { static now() { return now; } },
        activeAVTab:'open', activeAvSalesBucket:'current', activeAvPhotoMode:'all',
        selectedAvSeasons:new Set(), selectedAvGenusNames:new Set(), selectedAvContSizes:new Set(),
        activeAvOpenTab:'name', activeAvHotPriceTab:'all', activeAvReserveMode:'all',
        avHoldFilterMode:'all', avGenusSelectionMode:'all', avContSizeSelectionMode:'all',
        getAvSearchTerm:() => '', getAvPhotoMode:() => 'all', getDatasetLoadSignature:() => '',
        isAvLiveCatalogIncomplete:() => false, getCanonicalInventoryRevision:() => 1,
        avResolvedBaseStateKey:'', avResolvedBaseStateCache:null, resolvedViewStateEpoch:1,
        getConfiguredCurrentSeasonCode:() => 'S1', getConfiguredCurrentSalesYearCode:() => 2026,
        selectedAvResRep:'', selectedAvSalesRepName:'', selectedAvRepCustomerKey:'',
        buildAvColumnFilterStateKey:() => '', getRepU3VisibilityScopeKey:() => '',
        getAvRawTabItems:() => rows, fullInventory:rows, resolveCanonicalInventoryRow:identity,
        getAvSalesRowsForBucket:(_, inventory) => inventory, getCanonicalAvLotKey:row => row.id,
        canonicalInventoryRowUid:row => row.id,
        isBloomscapesDriveTour:() => false, isAvCustomerSalesBucket:() => false,
        getCanonicalDriveProjection:(_rows, _key, build) => build(),
        buildAvSharedFilterState:filteredItems => ({filteredItems}),
        invalidateResolvedViewStateCaches:noChange, invalidateAvFilterSelectionCaches:noChange,
        scheduleAVRender:noChange, getPhotoUrlList:value => value ? [value] : [],
        getPhotoEntryDateMs:url => Number(url.split('/').at(-1)),
        isPhotoDateMsExpired:stamp => stamp <= now - 180 * day,
        getCanonicalAvLotNumber:(row, keys) => Number(row[keys.find(key => key in row)] || 0),
        canonicalInventoryValue:(row, key) => row[key]
    });
}

test('clicking Valid Photos admits only current canonical photo rows and toggles off', () => {
    const rows = photoFixture();
    const context = createProjectionContext(rows);
    const tree = mountToolbar(context);
    const button = find(tree, node => attribute(node, 'id') === 'av-valid-photos');
    const buttonState = {setAttribute: (name, value) => button.attrs.find(attr => attr.name === name).value = value};
    if (exists(canonicalPhoto)) runInContext(classic(read(canonicalPhoto)), context);
    for (const name of ['getAvRowPhotoUrls','isValidPhotoRow','hasValidRowPhoto','getCanonicalValidPhotoRows']) {
        runInContext(workflowFunction(name), context);
    }
    runInContext(classic(read(projection)), context);
    const displayed = () => Array.from(context.buildResolvedAVBaseState().items, row => row.id);
    const toggle = () => {
        assert.equal(runInContext(attribute(button, 'onclick').replace(/^return /, ''), context), false);
        context.syncAvValidPhotosButton({querySelector:() => buttonState});
    };
    assert.deepEqual(displayed(), rows.map(row => row.id));
    toggle();
    assert.equal(attribute(button, 'aria-pressed'), 'true');
    assert.deepEqual(displayed(), ['current']);
    toggle();
    assert.equal(attribute(button, 'aria-pressed'), 'false');
    assert.deepEqual(displayed(), rows.map(row => row.id));
});

test('the shifted report is a Stock choice and ordinary Stock selections still delegate', {
    skip: !exists('src/views/reports/av-shft-report.js')
}, () => {
    const selections = [];
    const window = {};
    const context = createContext({
        window, activeAVTab:'open', nativeAuthSessionActive:true, canAccessView:() => true,
        isBloomscapesDriveTour:() => false, getSupabaseReadIdentityScope:() => 'verified-user',
        getAvViewChoices:() => [stock], getAvViewModeKey:() => stock.value, avSourceDropdownOpen:true,
        buildAvSingleChoiceOptionsHtml:(choices, selected, handler) => {
            selections.push({choices, selected, handler});
            return '';
        },
        buildAvFilterOptionsScrollHtml:identity, buildAvFilterDoneFooterHtml:() => '',
        syncAvTopControlShell:noChange, closeAvSourceDropdown:noChange, scheduleAVRender:noChange,
        invalidateResolvedViewStateCaches:noChange, setAvSourceFilter:value => selections.push(value)
    });
    runInContext(classic(read('src/views/reports/av-shft-report.js')) + '\nwindow.GncCustomDriveReports = {av:avShftReport};', context);
    runInContext(classic(read('src/ui/av-filter-rail.js')), context);
    context.syncAvViewFilterPanels({}, stock.label);
    assert.equal(selections[0].handler, 'setAvStockFilter');
    assert.equal(selections[0].selected, stock.value);
    const [, shifted] = selections[0].choices;
    assert.equal(shifted.label, 'Shifted Inventory');
    assert.equal(window.setAvStockFilter(shifted.value), false);
    assert.equal(window.GncCustomDriveReports.av.selection().active, true);
    window.setAvStockFilter(stock.value);
    assert.equal(window.GncCustomDriveReports.av.selection().active, false);
    assert.equal(selections.at(-1), stock.value);
});

