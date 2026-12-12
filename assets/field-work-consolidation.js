const capacityFormat = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const capacityNumber = value => value === null || value === undefined ? '—' : capacityFormat.format(value);

/** @param {object[]} rows Verified block balances. @param {Function} quote Escapes markup. @returns {string} Capacity cards. */
function renderConsolidationCapacityPanel(rows,quote) {
    return rows.map(row=>{
        const block=quote(row.block_alpha+'.'+row.block_number);
        return `<article class="consolidation-card"><strong>${block}</strong>
            <span>${capacityNumber(row.open_beds)} open beds · ${capacityNumber(row.total_beds)} total</span>
            <span>${capacityNumber(row.occupied_beds)} occupied · ${capacityNumber(row.planting_beds)} for reconciled planting</span>
            ${row.rows_missing_cpb ? `<span>${capacityNumber(row.rows_missing_cpb)} rows need CPB</span>` : ''}
            <button type="button" data-consolidation-capacity-block="${block}">Edit bed capacity</button></article>`;
    }).join('');
}

/** @param {HTMLElement} host Modal owner. @param {object} options Capacity subject and save command. @returns {void} */
function openConsolidationCapacityDialog(host,{kind,key,value,quote,save}) {
    const existing=host.querySelector('[data-consolidation-capacity-dialog]');
    if (existing?.open) return;
    const dialog=host.ownerDocument.createElement('dialog');
    dialog.dataset.consolidationCapacityDialog='true';
    const label=kind==='capacity' ? 'Total beds' : 'Cans per bed';
    dialog.innerHTML=`<form><h3>${label} · ${quote(key)}</h3>
        <label>${label}<input name="value" type="number" min="${kind==='capacity' ? '0' : '1'}" step="0.01" value="${quote(value ?? '')}" required></label>
        <p role="status"></p><button type="submit">Save</button><button type="button" data-capacity-cancel>Cancel</button></form>`;
    host.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    dialog.querySelector('[data-capacity-cancel]').onclick=()=>dialog.close();
    dialog.querySelector('form').onsubmit=event=>saveConsolidationCapacity(event,dialog,save);
    dialog.showModal();
}

async function saveConsolidationCapacity(event,dialog,save) {
    event.preventDefault();
    const form=event.currentTarget;
    const submit=form.querySelector('[type=submit]');
    if (submit.disabled || !form.reportValidity()) return;
    submit.disabled=true;
    try {
        await save(Number(form.elements.value.value));
        if (dialog.open) dialog.close();
    } catch (error) {
        dialog.querySelector('[role=status]').textContent=error.message;
    } finally { submit.disabled=false; }
}

const managerNumber = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const consolidationSuggestionPageSize=20;

function consolidationYear() {
    const setting=String(getConfiguredCurrentSalesYearCode() ?? '').match(/\d{2,4}/)?.[0];
    const year=Number(setting)%100;
    return Number.isInteger(year) && year>0 ? year : 27;
}

/** @returns {string} The signed Manager workspace. */
function renderNativeConsolidationWorkspace() {
    const year=consolidationYear();
    return `<section class="consolidation-workspace" data-native-consolidation>
        <div class="consolidation-tabs" aria-label="Consolidate Inventory">
          <button type="button" data-consolidation-tab="carryover">Carryover SY ≤ ${year-1}</button>
          <button type="button" data-consolidation-tab="current">Current SY = ${year}</button>
          <button type="button" data-consolidation-tab="capacity">Block Bed Capacity &amp; Can-Fill Headroom</button>
        </div><div class="consolidation-actions" data-consolidation-filters>
          <label>Search inventory <input type="search" data-consolidation-filter="search" placeholder="Itemcode or Common Name"></label>
          <label>Sort <select class="input-field" data-consolidation-filter="sort"><option value="beds">Most Beds Freed</option>
            <option value="wingdings">Lowest WingDings</option><option value="scattered">Most Scattered Locations</option>
            <option value="total">Aggregated Total</option></select></label>
          <label>Clear Source Block <select data-consolidation-filter="block"><option value="">All blocks</option></select></label>
        </div>
        <p data-consolidation-status role="status"></p><div data-consolidation-records></div>
        <nav class="consolidation-actions" aria-label="Consolidation pages"><button data-consolidation-page="-1" type="button">Previous</button>
            <button data-consolidation-page="1" type="button">Next</button></nav></section>`;
}

function renderSuggestionDetails(plan) {
    const moves=plan.donors.map(row=>`<li>Move ${managerNumber.format(row.units)} from ${escapeHtml(row.location)}
        → ${escapeHtml(plan.destination)} (${managerNumber.format(row.beds)} beds)</li>`);
    return `<div class="consolidation-suggested-plan"><strong>Auto-Suggested Plan</strong><ul>${moves.join('')}</ul>
      <p>Beds Freed: +${managerNumber.format(plan.bedsFreed)} · Est. WingDings: ${plan.wingdings===null?'Unavailable':managerNumber.format(plan.wingdings)}</p>
      <p>Dest Block Occupancy: ${managerNumber.format(plan.beforePercent)}% → ${managerNumber.format(plan.afterPercent)}%
      (${managerNumber.format(plan.openBeds)} open beds left)</p></div>`;
}

function suggestionStatus(group) {
    if (group.beds===null) return 'Set verified Cans per Bed to calculate bed needs.';
    if (group.locations.length===1 && group.beds>=1) return 'Inventory already occupies one location. Choose Clear Source Block to rank an alternate.';
    return 'No Open Bed Capacity (Needs '+group.beds.toFixed(2)+' Beds)';
}

function renderConsolidationInventoryItem(group,index,state) {
    const active=state.selected.get(group.itemcode) ?? 0;
    const plan=group.options[active] ?? group.options[0];
    const options=group.options.map((option,key)=>`<option value="${key}" ${option===plan?'selected':''}>${escapeHtml(option.destination)}</option>`);
    const key=state.tab+':'+group.itemcode;
    const queued=state.queued.has(key);
    const disabled=queued || state.busy.has(key);
    const override=options.length>1 ? `<details><summary>Change Destination</summary>
        <select class="input-field" aria-label="Change Destination" data-consolidation-option="${index}">${options.join('')}</select></details>` : '';
    const beds=group.beds===null?'beds unverified':managerNumber.format(group.beds)+' beds';
    return `<article class="consolidation-card" data-consolidation-suggestion>
      <strong>${escapeHtml(group.commonname || group.itemcode)}</strong>
      <span>${escapeHtml([group.itemcode,group.contsize].filter(Boolean).join(' · '))}</span>
      <span>Aggregated Total: ${managerNumber.format(group.units)} units (${group.locations.length} locations · ${beds})</span>
      <form data-consolidation-dispatch="${index}">
        ${plan ? renderSuggestionDetails(plan)+override : '<p data-consolidation-unavailable>'+suggestionStatus(group)+'</p>'}
        <div class="consolidation-actions">${plan ? `<button type="submit" ${disabled?'disabled':''}>Accept Suggestion &amp; Send to Queue</button>` : ''}
          <button type="button" data-consolidation-capacity-item="${index}">Edit CPB</button></div>
        <p role="status">${queued?'Queued for Inventory Consolidation.':''}</p>
      </form></article>`;
}

function paintConsolidationRecords(state) {
    const capacity=state.tab==='capacity';
    const pageSize=capacity ? 50 : consolidationSuggestionPageSize;
    const rows=capacity ? state.rows : filterConsolidationSuggestions(state.groups,state.sort,state.search);
    const maxPage=capacity ? state.page+Number(rows.length===pageSize) : Math.max(0,Math.ceil(rows.length/pageSize)-1);
    state.page=Math.min(state.page,maxPage);
    state.viewRows=capacity ? rows : rows.slice(state.page*pageSize,(state.page+1)*pageSize);
    state.host.querySelector('[data-consolidation-page="-1"]').disabled=state.page===0;
    state.host.querySelector('[data-consolidation-page="1"]').disabled=state.page>=maxPage;
    state.host.querySelector('[data-consolidation-records]').innerHTML=state.viewRows.length
        ? capacity ? renderConsolidationCapacityPanel(state.viewRows,escapeHtml)
        : state.viewRows.map((row,index)=>renderConsolidationInventoryItem(row,index,state)).join('')
        : '<p>No results on this page.</p>';
}

function setConsolidationSourceBlocks(state) {
    const select=state.host.querySelector('[data-consolidation-filter="block"]');
    const blocks=state.input.stock.map(row=>row.locationcode?.split('.').slice(0,2).join('.')).filter(Boolean);
    const values=[...new Set(blocks)].sort();
    select.innerHTML='<option value="">All blocks</option>'+values.map(block=>`<option>${escapeHtml(block)}</option>`).join('');
    select.value=values.includes(state.block) ? state.block : '';
    state.block=select.value;
}

function refreshConsolidationGroups(state) {
    state.groups=buildConsolidationSuggestions({...state.input,pool:state.tab,appSalesYear:consolidationYear(),clearBlock:state.block});
    state.selected.clear();
}

function paintConsolidationWorkspace(state) {
    for (const control of state.host.querySelectorAll('[data-consolidation-tab]')) {
        control.setAttribute('aria-pressed',String(control.dataset.consolidationTab===state.tab));
    }
    state.host.querySelector('[data-consolidation-filters]').hidden=state.tab==='capacity';
    paintConsolidationRecords(state);
}

async function loadConsolidationWorkspace(state,tab,page) {
    state.read?.abort('view_navigation');
    const read=new AbortController();
    state.read=read;
    state.status.textContent='Loading…';
    try {
        const input=tab==='capacity' ? {rows:await state.service.read(tab,{page,signal:read.signal})}
            : state.pools.get(tab) ?? await state.service.suggestionInputs(tab,read.signal);
        if (state.read!==read || !state.current()) return;
        Object.assign(state,{tab,page});
        if (tab==='capacity') state.rows=input.rows;
        else {
            state.input=input;
            state.pools.set(tab,input);
            setConsolidationSourceBlocks(state);
            refreshConsolidationGroups(state);
        }
        paintConsolidationWorkspace(state);
        state.status.textContent='';
    } catch (error) { if (state.read===read && state.current()) state.status.textContent=error.message; }
}

async function dispatchConsolidationInventory(state,event) {
    const form=event.target.closest('[data-consolidation-dispatch]');
    if (!form) return;
    event.preventDefault();
    const group=state.viewRows[Number(form.dataset.consolidationDispatch)];
    const plan=group?.options[state.selected.get(group.itemcode) ?? 0];
    const key=state.tab+':'+group?.itemcode;
    if (!plan || !state.current() || state.busy.has(key) || state.queued.has(key)) return;
    const message=form.querySelector('[role=status]');
    if (state.busy.size) {
        message.textContent='Waiting for the previous queue receipt.';
        return;
    }
    const button=form.querySelector('[type=submit]');
    state.busy.add(key);
    button.disabled=true;
    try {
        const identity=JSON.stringify(plan.items);
        const command=state.commands.get(identity) ?? crypto.randomUUID();
        state.commands.set(identity,command);
        const receipt=await state.service.dispatch(command,plan.items);
        if (!state.current()) return;
        state.queued.add(key);
        state.pools.clear();
        state.input={...state.input,queue:[...state.input.queue,...receipt.lines]};
        if (state.tab!=='capacity') refreshConsolidationGroups(state);
        paintConsolidationRecords(state);
    } catch (error) { if (state.current()) message.textContent=error.message; }
    finally {
        state.busy.delete(key);
        button.disabled=state.queued.has(key);
    }
}

async function editConsolidationWorkspaceCapacity(state,item,block) {
    try {
        const cpb=item ? (await state.service.read('cpb',{item}))[0]?.cans_per_bed : undefined;
        if (!state.current()) return;
        const record=block && state.rows.find(row=>block===row.block_alpha+'.'+row.block_number);
        openConsolidationCapacityDialog(state.host,{kind:block?'capacity':'cpb',key:block || item,
            value:record?.total_beds ?? cpb,quote:escapeHtml,save:async value=>{
                await state.service.saveCapacity(item,block,value);
                state.pools.clear();
                await loadConsolidationWorkspace(state,state.tab,state.page);
            }});
    } catch (error) { if (state.current()) state.status.textContent=error.message; }
}

function onConsolidationWorkspaceClick(state,event) {
    const control=event.target.closest('button');
    if (!control) return;
    const {consolidationTab,consolidationPage,consolidationCapacityBlock,consolidationCapacityItem}=control.dataset;
    if (consolidationTab) return loadConsolidationWorkspace(state,consolidationTab,0);
    if (consolidationPage) {
        const page=Math.max(0,state.page+Number(consolidationPage));
        if (state.tab==='capacity') return loadConsolidationWorkspace(state,state.tab,page);
        state.page=page;
        return paintConsolidationRecords(state);
    }
    if (consolidationCapacityBlock) return editConsolidationWorkspaceCapacity(state,null,consolidationCapacityBlock);
    if (consolidationCapacityItem!==undefined) return editConsolidationWorkspaceCapacity(state,
        state.viewRows[Number(consolidationCapacityItem)].itemcode,null);
}

function onConsolidationFilter(state,event) {
    const {consolidationFilter:key,consolidationOption:option}=event.target.dataset;
    if (option!==undefined) {
        state.selected.set(state.viewRows[Number(option)].itemcode,Number(event.target.value));
        return paintConsolidationRecords(state);
    }
    if (!['search','sort','block'].includes(key) || state.tab==='capacity' || !state.input) return;
    state[key]=event.target.value;
    state.page=0;
    if (key==='block') refreshConsolidationGroups(state);
    paintConsolidationRecords(state);
}

/** @param {HTMLElement} host Workspace host. @param {Function} current Scope fence. @returns {Function} Dispose owned reads and handlers. */
function mountNativeConsolidationWorkspace(host,current) {
    const state={host,current,service:createNativeConsolidationService(current),status:host.querySelector('[data-consolidation-status]'),
        rows:[],viewRows:[],groups:[],page:0,tab:'carryover',sort:'beds',search:'',block:'',pools:new Map(),selected:new Map(),
        commands:new Map(),busy:new Set(),queued:new Set()};
    host.onclick=event=>onConsolidationWorkspaceClick(state,event);
    host.onsubmit=event=>dispatchConsolidationInventory(state,event);
    host.oninput=event=>onConsolidationFilter(state,event);
    void loadConsolidationWorkspace(state,state.tab,0);
    return ()=>{
        state.read?.abort('view_navigation');
        state.pools.clear();
        Object.assign(state,{input:null,groups:[],viewRows:[],rows:[]});
        host.querySelector('dialog[open]')?.close();
        host.onclick=null;
        host.onsubmit=null;
        host.oninput=null;
        host.replaceChildren();
    };
}

/** @returns {string} Advisor markup for the existing linked workspace. */
function renderLegacyConsolidationAdvisor() {
    return '<div data-module-subview-rail data-consolidation-subview></div><section data-field-work-consolidation><h3>Sales-Year Consolidation / Bed Space Advisor</h3>'
        +'<div data-consolidation-picker><div class="sticky-search"><input type="search" aria-label="Search inventory" data-consolidation-search placeholder="Search item code or common name"></div>'
        +'<div class="consolidation-controls"><div role="group" aria-label="Location filter">'
        +'<button type="button" data-consolidation-action="split">Split Across 2+ Locations</button>'
        +'<button type="button" data-consolidation-action="all">All Items</button></div>'
        +'<label>Browse by <select data-consolidation-mode><option value="common">Common Name</option><option value="block">Block / Location</option><option value="card">All Cards</option></select></label></div>'
        +'<button type="button" data-consolidation-action="back" hidden>← Back</button><p data-consolidation-path></p><div data-consolidation-options></div></div>'
        +'<div data-consolidation-item hidden></div><div data-consolidation-result aria-live="polite"></div></section>';
}

/** @param {HTMLElement} frame View frame. @param {HTMLElement} host Workspace host. @param {WeakMap} workspaces Frame-state owner. @param {Function} isCurrent Scope validation. @returns {void} */
function mountNativeFieldConsolidation(frame,host,workspaces,isCurrent) {
    mountFieldWorkConsolidationSubview(frame);
    const state={host,owner:getSupabaseReadIdentityScope(),subject:activeConsolidationUser()?.username};
    workspaces.set(frame,state);
    const current=()=>host.isConnected && canOpenNativeConsolidation() && getCurrentVisibleViewId()==='production'
        && isCurrent(frame);
    state.destroy=mountNativeConsolidationWorkspace(host,current);
}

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
    if (canOpenNativeConsolidation()) return '<div data-module-subview-rail data-consolidation-subview></div>'+renderNativeConsolidationWorkspace();
    return renderLegacyConsolidationAdvisor();
}

/** @param {HTMLElement} frame @returns {void} Initializes the advisor for the active subject. */
function mountFieldWorkConsolidation(frame) {
    if (!canViewFieldWorkConsolidation()) return;
    const native = frame.querySelector('[data-native-consolidation]');
    if (native) return mountNativeFieldConsolidation(frame,native,consolidationWorkspaces,isCurrentFieldWorkConsolidationFrame);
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
    if (!state || state.destroy || !fieldWorkConsolidationActive(state)) return false;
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
    if (state?.destroy) return state.destroy();
    state?.request?.abort();
    window.GncCardWindow?.destroy(state?.host.querySelector('[data-consolidation-options]'));
}
