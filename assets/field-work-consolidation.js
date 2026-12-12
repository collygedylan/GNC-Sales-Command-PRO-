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

const consolidationTabs = [['carryover','Carryover SY ≤ 26'],['current','Current SY = 27'],['capacity','Block Bed Capacity & Can-Fill Headroom']];
const managerNumber = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});

/** @returns {string} The signed Manager workspace. */
function renderNativeConsolidationWorkspace() {
    return `<section class="consolidation-workspace" data-native-consolidation>
        <div class="consolidation-tabs" aria-label="Consolidate Inventory">${consolidationTabs.map(([key,label])=>
            `<button type="button" data-consolidation-tab="${key}">${label}</button>`).join('')}</div>
        <p data-consolidation-status role="status"></p><div data-consolidation-records></div>
        <nav class="consolidation-actions" aria-label="Consolidation pages"><button data-consolidation-page="-1" type="button">Previous</button>
            <button data-consolidation-page="1" type="button">Next</button></nav></section>`;
}

function renderConsolidationInventoryItem(row,index) {
    return `<article class="consolidation-card"><strong>${escapeHtml(row.commonname || row.itemcode)}</strong>
      <span>${escapeHtml([row.itemcode,row.contsize,row.lotcode,row.locationcode].filter(Boolean).join(' · '))}</span>
      <span>${managerNumber.format(row.on_hand)} on hand</span>
      <form data-consolidation-dispatch="${index}">
        <label>Destination <input name="destination" required placeholder="B.04.001" autocomplete="off"></label>
        <label>Quantity <input name="quantity" required type="number" min="1" max="${Number(row.on_hand)}" step="1" value="${Math.floor(Number(row.on_hand))}"></label>
        <div class="consolidation-actions"><button type="button" data-consolidation-preview="${index}">Check headroom</button>
          <button type="submit">Send to Que</button><button type="button" data-consolidation-capacity-item="${index}">Edit CPB</button></div>
        <p role="status"></p>
      </form></article>`;
}

function paintConsolidationWorkspace(state) {
    for (const control of state.host.querySelectorAll('[data-consolidation-tab]')) {
        control.setAttribute('aria-pressed',String(control.dataset.consolidationTab===state.tab));
    }
    state.host.querySelector('[data-consolidation-page="-1"]').disabled=state.page===0;
    state.host.querySelector('[data-consolidation-page="1"]').disabled=state.rows.length<50;
    state.host.querySelector('[data-consolidation-records]').innerHTML=state.rows.length ? (state.tab==='capacity'
        ? renderConsolidationCapacityPanel(state.rows,escapeHtml) : state.rows.map(renderConsolidationInventoryItem).join(''))
        : '<p>No results on this page.</p>';
}

async function loadConsolidationWorkspace(state,tab,page) {
    state.read?.abort();
    const read = new AbortController();
    state.read=read;
    state.status.textContent='Loading…';
    try {
        const rows=await state.service.read(tab,{page,signal:read.signal});
        if (state.read!==read || !state.current()) return;
        Object.assign(state,{rows,tab,page});
        paintConsolidationWorkspace(state);
        state.status.textContent='';
    } catch (error) {
        if (state.read===read && state.current()) state.status.textContent=error.message;
    }
}

function consolidationMove(form,row) {
    const destination=form.elements.destination.value.trim().toUpperCase();
    const quantity=Number(form.elements.quantity.value);
    if (!/^[A-Z0-9]{1,4}\.[0-9]{2,3}\.[0-9]{3}$/.test(destination) || destination===row.locationcode
        || !Number.isSafeInteger(quantity) || quantity<1 || quantity>Number(row.on_hand)) {
        throw new Error('Enter a different destination and a quantity within On Hand.');
    }
    return {itemcode:row.itemcode,lotcode:row.lotcode,from_locationcode:row.locationcode,to_locationcode:destination,requested_qty:quantity};
}

async function previewConsolidationDestination(state,form,row) {
    const message=form.querySelector('[role=status]');
    try {
        const move=consolidationMove(form,row);
        const block=move.to_locationcode.split('.').slice(0,2);
        const [capacity,cpb,stock]=await Promise.all([state.service.read('capacity',{block}),
            state.service.read('cpb',{item:row.itemcode}),state.service.wingding(row.unique_id)]);
        if (!state.current() || !form.isConnected) return;
        const available=capacity[0]?.open_beds, cans=Number(cpb[0]?.cans_per_bed);
        message.textContent=available!==null && available!==undefined && cans>0
            ? managerNumber.format(Number(available)-move.requested_qty/cans)+' projected open beds'
            : 'Destination capacity and item CPB are needed to project headroom.';
        const physical=stock[0];
        if (physical?.unique_id===row.unique_id && physical.warehouse_id==='10-PH' && physical.wingdingunits && physical.ptronhand) {
            const volume=Number(physical.wingdingunits)*Number(physical.ptronhand);
            if (Number.isFinite(volume)) message.textContent+=' · '+managerNumber.format(volume)+' Wingding units on hand';
        }
    } catch (error) { if (state.current()) message.textContent=error.message; }
}

async function dispatchConsolidationInventory(state,event) {
    const form=event.target.closest('[data-consolidation-dispatch]');
    if (!form) return;
    event.preventDefault();
    const message=form.querySelector('[role=status]');
    const button=form.querySelector('[type=submit]');
    if (button.disabled || !form.reportValidity()) return;
    button.disabled=true;
    try {
        const move=consolidationMove(form,state.rows[Number(form.dataset.consolidationDispatch)]);
        const identity=JSON.stringify(move);
        const command=state.commands.get(identity) ?? crypto.randomUUID();
        state.commands.set(identity,command);
        await state.service.dispatch(command,[move]);
        if (state.current()) message.textContent='Queued for Inventory Consolidation.';
    } catch (error) { if (state.current()) message.textContent=error.message; }
    finally { button.disabled=false; }
}

async function editConsolidationWorkspaceCapacity(state,item,block) {
    try {
        const cpb=item ? (await state.service.read('cpb',{item}))[0]?.cans_per_bed : undefined;
        if (!state.current()) return;
        const record=block && state.rows.find(row=>block===row.block_alpha+'.'+row.block_number);
        openConsolidationCapacityDialog(state.host,{kind:block ? 'capacity' : 'cpb',key:block || item,
            value:record?.total_beds ?? cpb,quote:escapeHtml,save:async value=>{
                await state.service.saveCapacity(item,block,value);
                if (block) await loadConsolidationWorkspace(state,state.tab,state.page);
            }});
    } catch (error) { if (state.current()) state.status.textContent=error.message; }
}

function onConsolidationWorkspaceClick(state,event) {
    const control=event.target.closest('button');
    if (!control) return;
    const {consolidationTab,consolidationPage,consolidationPreview,consolidationCapacityBlock,consolidationCapacityItem}=control.dataset;
    if (consolidationTab) return loadConsolidationWorkspace(state,consolidationTab,0);
    if (consolidationPage) return loadConsolidationWorkspace(state,state.tab,state.page+Number(consolidationPage));
    if (consolidationPreview!==undefined) return previewConsolidationDestination(state,control.form,state.rows[Number(consolidationPreview)]);
    if (consolidationCapacityBlock) return editConsolidationWorkspaceCapacity(state,null,consolidationCapacityBlock);
    if (consolidationCapacityItem!==undefined) return editConsolidationWorkspaceCapacity(state,state.rows[Number(consolidationCapacityItem)].itemcode,null);
}

/** @param {HTMLElement} host Workspace host. @param {Function} current Scope fence. @returns {Function} Dispose owned reads and handlers. */
function mountNativeConsolidationWorkspace(host,current) {
    const state={host,current,service:createNativeConsolidationService(current),status:host.querySelector('[data-consolidation-status]'),
        rows:[],page:0,tab:'carryover',commands:new Map()};
    host.onclick=event=>onConsolidationWorkspaceClick(state,event);
    host.onsubmit=event=>dispatchConsolidationInventory(state,event);
    void loadConsolidationWorkspace(state,state.tab,0);
    return ()=>{
        state.read?.abort();
        host.querySelector('dialog[open]')?.close();
        host.onclick=null;
        host.onsubmit=null;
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
    if (state?.destroy) return state.destroy();
    state?.request?.abort();
    window.GncCardWindow?.destroy(state?.host.querySelector('[data-consolidation-options]'));
}
