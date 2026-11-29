const consolidationWorkspaces = new WeakMap();
let consolidationOpenedFromStudio = false;

/** @param {string} view @param {string} phase @returns {boolean} Whether the requested route was denied. */
function denyFieldWorkConsolidationRoute(view,phase) {
    if (!isFieldWorkConsolidationRoute(view,phase) || canViewFieldWorkConsolidation()) return false;
    syncFieldWorkConsolidationVisibility();
    return true;
}

/** @param {string} view @param {string} phase @returns {boolean} Whether navigation targets the advisor. */
function isFieldWorkConsolidationRoute(view, phase) {
    return view === 'field-work-consolidation' || phase === 'consolidation' || phase === 'consolidate'
        || bloomscapesStudioRoute(view) === 'consolidate';
}

/** @returns {boolean} Whether the authorized production tab was selected. */
function prepareFieldWorkConsolidationNavigation() {
    if (!canViewFieldWorkConsolidation()) return false;
    consolidationOpenedFromStudio = getCurrentVisibleViewId() === 'production';
    bloomscapesDepartmentTabs.set(bloomscapesDepartmentKey('production'),'bloomscapes-consolidation');
    markViewDirty('production');
    return true;
}

/** @returns {boolean} Whether Studio opened this advisor. */
function canReturnToFieldWorkStudio() {
    return consolidationOpenedFromStudio;
}

/** @param {HTMLElement} frame @returns {boolean} Whether the mounted advisor belongs to the active subject. */
function isCurrentFieldWorkConsolidationFrame(frame) {
    const state = consolidationWorkspaces.get(frame);
    return !!state && state.owner === getSupabaseReadIdentityScope() && fieldWorkConsolidationSubjectMatches(state);
}

/** @returns {void} Reconciles the mounted advisor with the current access grant. */
function syncFieldWorkConsolidationVisibility() {
    if (typeof canViewFieldWorkConsolidation!=='function') return;
    const allowed = canViewFieldWorkConsolidation();
    const frame = document.querySelector('#view-production > [data-department-workspace]');
    if (!frame) return;
    if (frame.dataset.departmentWorkspace==='bloomscapes-studio') return renderFieldWorkConsolidationEntry(frame);
    const state = consolidationWorkspaces.get(frame);
    if (!state || isCurrentFieldWorkConsolidationFrame(frame)) return;
    unmountFieldWorkConsolidation(frame);
    frame.remove();
    if (!allowed) bloomscapesDepartmentTabs.set(bloomscapesDepartmentKey('production'),'bloomscapes-studio');
    if (getCurrentVisibleViewId()==='production') renderBloomscapesDepartmentWorkspace('production');
}

/** @param {HTMLElement} frame @returns {void} Binds the authorized Studio entry. */
function renderFieldWorkConsolidationEntry(frame) {
    const button = frame.querySelector('[data-studio-modules] [data-open-module="consolidate"]');
    if (!button) return;
    const hidden = !canViewFieldWorkConsolidation();
    if (button.hidden !== hidden) button.hidden = hidden;
    button.onclick = event => {
        event.stopPropagation();
        if (canViewFieldWorkConsolidation()) switchView('field-work-consolidation');
    };
}

/** @returns {string} The advisor workspace markup. */
function renderFieldWorkConsolidationPanel() {
    return '<div data-module-subview-rail data-consolidation-subview></div><section data-field-work-consolidation><h3>Sales-Year Consolidation / Bed Space Advisor</h3>'
        +'<div data-consolidation-picker><div class="sticky-search"><input type="search" aria-label="Search inventory" data-consolidation-search placeholder="Search item code or common name"></div>'
        +'<div class="consolidation-controls"><div role="group" aria-label="Location filter">'
        +'<button type="button" data-consolidation-action="split">Split Across 2+ Locations</button>'
        +'<button type="button" data-consolidation-action="all">All Items</button></div>'
        +'<label>Browse by <select data-consolidation-mode><option value="common">Common Name</option><option value="block">Block / Location</option><option value="card">All Cards</option></select></label></div>'
        +'<button type="button" data-consolidation-action="back" hidden>← Back</button><p data-consolidation-path></p><div data-consolidation-options></div></div>'
        +'<div data-consolidation-item hidden></div><div data-consolidation-result aria-live="polite"></div></section>';
}

/** @param {HTMLElement} frame @returns {void} Initializes the advisor for the active subject. */
function mountFieldWorkConsolidation(frame) {
    if (!canViewFieldWorkConsolidation()) return;
    const host = frame.querySelector('[data-field-work-consolidation]');
    if (!host) return;
    mountFieldWorkConsolidationSubview(frame);
    if (typeof hydrateBloomscapesReferenceSnapshot === 'function') hydrateBloomscapesReferenceSnapshot();
    const state = {host,mode:'common',path:[],query:'',split:true,items:[],owner:getSupabaseReadIdentityScope(),subject:activeConsolidationUser()?.username};
    state.frame = frame;
    consolidationWorkspaces.set(frame,state);
    host.onclick = event => dispatchFieldWorkConsolidation(state,event);
    host.querySelector('[data-consolidation-search]').oninput = event => {
        state.query = event.target.value;
        if (fieldWorkConsolidationActive(state)) paintFieldWorkConsolidationOptions(state);
    };
    host.querySelector('[data-consolidation-mode]').onchange = event => {
        state.mode = event.target.value;
        state.path = [];
        paintFieldWorkConsolidationPicker(state);
    };
    paintFieldWorkConsolidationPicker(state);
    if (!isMasterFullProjectionReady()) void loadFieldWorkConsolidationInventory(state);
}

async function loadFieldWorkConsolidationInventory(state) {
    try {
        const ready = await loadCompleteEvalReportInventory(()=>fieldWorkConsolidationActive(state));
        if (!ready && !bloomscapesWorkBrowserRows().length) state.inventoryError = true;
    } catch {
        state.inventoryError = true;
    } finally {
        paintFieldWorkConsolidationPicker(state);
    }
}

function fieldWorkConsolidationActive(state) {
    return state.host.isConnected && getCurrentVisibleViewId()==='production'
        && state.owner===getSupabaseReadIdentityScope() && fieldWorkConsolidationSubjectMatches(state);
}

function fieldWorkConsolidationSubjectMatches(state) {
    const subject = activeConsolidationUser();
    return state.subject === subject?.username && canViewFieldWorkConsolidation(subject);
}

function paintFieldWorkConsolidationPicker(state) {
    if (!fieldWorkConsolidationActive(state)) return;
    const rows = bloomscapesWorkBrowserRows();
    state.items = getCanonicalDriveProjection(rows,'consolidation-index',()=>buildFieldWorkConsolidationIndex(rows));
    paintFieldWorkConsolidationOptions(state);
}

function paintFieldWorkConsolidationOptions(state) {
    const host = state.host;
    const key = JSON.stringify([state.mode,state.path,state.query,state.split,state.inventoryError]);
    if (state.painted?.items === state.items && state.painted.key === key) return;
    state.painted = {items:state.items,key};
    const {options,groups} = fieldWorkConsolidationPicker(state.items,state);
    for (const button of host.querySelectorAll('[data-consolidation-action="split"],[data-consolidation-action="all"]')) {
        button.setAttribute('aria-pressed',String(state.split===(button.dataset.consolidationAction==='split')));
    }
    host.querySelector('[data-consolidation-action="back"]').hidden = !state.path.length && !state.query.trim();
    host.querySelector('[data-consolidation-path]').textContent = state.query.trim() ? 'Search results' : state.path.join(' → ');
    state.choices = options;
    const list = host.querySelector('[data-consolidation-options]');
    if (options.length) return paintConsolidationBrowseWindow(list,state,options,groups,key);
    window.GncCardWindow?.destroy(list);
    list.innerHTML = state.inventoryError
        ? '<p role="status">Inventory is temporarily unavailable.</p><button type="button" data-consolidation-action="retry">Retry inventory</button>'
        : state.items.length ? '<p>No matching inventory.</p>' : '';
}

function paintConsolidationBrowseWindow(list,state,options,groups,key) {
    const index = new Map(options.map((entry,i)=>[entry,i]));
    const render = entry => renderFieldWorkConsolidationChoice(entry,index.get(entry),groups,state);
    if (!renderInventoryCardWindow(list,options,render,{view:'production',
        signature:getDriveListSignature(options,'consolidation',key),estimatedHeight:80,progressive:true})) {
        list.innerHTML = options.slice(0,50).map(render).join('');
    }
}

function dispatchFieldWorkConsolidation(state,event) {
    const button = event.target.closest('[data-consolidation-action]');
    if (!button || !fieldWorkConsolidationActive(state)) return;
    const action = button.dataset.consolidationAction;
    if (action==='retry') {
        state.inventoryError = false;
        return void loadFieldWorkConsolidationInventory(state);
    }
    if (action==='back') return backFieldWorkConsolidation(state.frame);
    if (action==='pick') return chooseFieldWorkConsolidationItem(state,state.choices[Number(button.dataset.pick)]);
    if (action==='year') return void selectFieldWorkConsolidationYear(state,button.dataset.year);
    if (action==='more') {
        state.showAll = true;
        return paintFieldWorkConsolidationYear(state);
    }
    state.split = action==='split' || (action!=='all' && state.split);
    paintFieldWorkConsolidationPicker(state);
}

function chooseFieldWorkConsolidationItem(state,choice) {
    if (typeof choice==='string') {
        state.path.push(choice);
        return paintFieldWorkConsolidationPicker(state);
    }
    if (!choice) return;
    state.item = choice;
    state.host.querySelector('[data-consolidation-picker]').hidden = true;
    const item = state.host.querySelector('[data-consolidation-item]');
    item.hidden = false;
    const years = [...choice.years.values()].sort((a,b)=>b.year.localeCompare(a.year));
    item.innerHTML = '<h4>'+esc(choice.name)+' · '+esc(choice.code)+'</h4><div class="consolidation-years" role="group" aria-label="Sales year">'
        +years
            .map(group=>'<button type="button" aria-pressed="false" data-consolidation-action="year" data-year="'+group.year+'">'
                +group.year+' · '+consolidationCans.format(group.cans)+' cans</button>').join('')+'</div>'
        +(years.length ? '' : '<p>No positive on-hand stock with a recorded sales year.</p>');
    const planningYear = choice.years.get('2027') || years[0];
    if (planningYear) void selectFieldWorkConsolidationYear(state,planningYear.year);
}

async function selectFieldWorkConsolidationYear(state,year) {
    if (state.group?.year === year && (state.data || state.request && !state.error)) return;
    state.request?.abort();
    const request = state.request = new AbortController();
    state.group = state.item.years.get(year);
    state.data = null;
    state.error = '';
    state.showAll = false;
    for (const button of state.host.querySelectorAll('[data-year]')) button.setAttribute('aria-pressed',String(button.dataset.year===year));
    paintFieldWorkConsolidationYear(state);
    try {
        const data = await readFieldWorkConsolidation(state.item,year,request.signal);
        if (state.request!==request || !fieldWorkConsolidationActive(state)) return;
        state.data = data;
    } catch (error) {
        if (state.request!==request || request.signal.aborted || !fieldWorkConsolidationActive(state)) return;
        state.error = error.message;
    }
    paintFieldWorkConsolidationYear(state);
}

/** @param {HTMLElement} frame @returns {boolean} Whether the advisor handled Back. */
function backFieldWorkConsolidation(frame) {
    const state = consolidationWorkspaces.get(frame);
    if (!state || !fieldWorkConsolidationActive(state)) return false;
    if (state.item) {
        state.request?.abort();
        state.request = null;
        state.item = null;
        state.group = null;
        state.data = null;
        state.host.querySelector('[data-consolidation-result]').replaceChildren();
        state.host.querySelector('[data-consolidation-item]').hidden = true;
        state.host.querySelector('[data-consolidation-picker]').hidden = false;
    } else if (state.query.trim()) {
        state.query = '';
        state.host.querySelector('[data-consolidation-search]').value = '';
    } else if (state.path.length) {
        state.path.pop();
    } else return false;
    paintFieldWorkConsolidationPicker(state);
    return true;
}

/** @param {HTMLElement} frame @returns {void} Releases the pending read and the owned card window. */
function unmountFieldWorkConsolidation(frame) {
    const state = consolidationWorkspaces.get(frame);
    state?.request?.abort();
    window.GncCardWindow?.destroy(state?.host.querySelector('[data-consolidation-options]'));
}
