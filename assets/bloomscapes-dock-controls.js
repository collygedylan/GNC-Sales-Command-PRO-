/** @param {HTMLSelectElement} select Dock status picker. @returns {void} Adds missing options. */
function mountDockStatusChoices(select) {
    if (!select || select.options.length > 1) return;
    const dispatch = ['Live Driver','Driver Waiting','Loading Now','Drop Trailer','Ready','Stage','Hold Trailer','Hold','Do Not Pull'];
    const statuses = [['Missing > 10','Missing more than 10'],['Missing < 5','Missing less than 5'],['Palletize','Palletize']];
    for (const [value,label] of [...statuses,...dispatch.map(value => [value,value])]) {
        select.add(new Option(label,value));
    }
}

/** @param {Element} container Results. @param {HTMLElement} crumb Breadcrumb. @param {boolean} awaitingProgress Check item status. @returns {void} Shows the empty state. */
function showEmptyBloomscapesDockBrowse(container, crumb, awaitingProgress) {
    const missing = [
        dockTeamSchemaReady === false ? 'shared Trip status' : '',
        awaitingProgress && dockItemSchemaReady === false ? 'Dock item status' : ''
    ].filter(Boolean);
    const message = missing.length ? `${missing.join(' and ')} unavailable. Refresh after the current release finishes deploying.` : 'No dock items found.';
    setContainerHtml(container,`<div class="p-8 text-center text-gray-400">${message}</div>`);
    setContainerUiState(container,'empty');
    crumb.innerText = missing.length ? 'Dock Setup Required' : 'No Results';
}

let shippingMonitor;

function shippingAlerts(state,route) {
    const trips=new Set();
    const alerts=[];
    for (const row of state.rows) {
        const {trip,load,work}=row;
        const owner=work.recipient===currentUser;
        const dock=load.dock && !load.dockAck && !trips.has(trip);
        trips.add(trip);
        const label=`<aside data-shipping-row="${esc(row.id)}">`;
        if (dock && ['shipping','docks','tagging'].includes(route)) {
            alerts.push(label+`NEW DOCK ASSIGNED: Trip ${esc(trip)} → Dock ${esc(load.dock)} ${shippingButton('Acknowledge','dockAck')}</aside>`);
        }
        if (work.returned && (owner || route==='shipping')) {
            alerts.push(label+`Returned Tag #${esc(work.returned)} · ${esc(trip)} · ${esc(row.item)} · EVAL: ${esc(work.recipient)}
                ${owner?shippingButton('Acknowledge','ack'):''}</aside>`);
        }
    }
    return alerts.join('');
}

function shippingScreen(state) {
    let loads=shippingLoads(state);
    const wall=state.stage===5;
    const size=wall?Math.max(1,Math.floor((innerHeight-250)/350)):8;
    const pages=Math.max(1,Math.ceil(loads.length/size));
    state.page%=pages;
    if (wall) loads.sort((a,b)=>a.phase-b.phase);
    if (!wall && state.selected) loads=loads.filter(group=>group.first.trip===state.selected);
    else loads=loads.slice(state.page*size,state.page*size+size);
    const cards=loads.map(group=>shippingLoadCard(state,group)).join('');
    const phases=shippingPhases.map((name,i)=>`<option value="${i}" ${state.phase===i?'selected':''}>${esc(name)}</option>`);
    const control=wall?`<select aria-label="Phase" data-phase>${phases}</select>${shippingButton('Exit TV','exit')}`
        :`<input type="search" aria-label="Find tag or trip" placeholder="Tag, trip, dock, item, location or Missing" value="${esc(state.query)}" data-find>`;
    const paging=pages>1 && (!state.selected || wall)?shippingButton('Next page · '+(state.page+1)+'/'+pages,'page'):'';
    return `<div class="ship-actions">${control}${paging}${shippingButton('Refresh','refresh')}</div>
        ${cards || (state.revision?'No matching trips':'Reading Shipping…')}`;
}

function paintShippingHub(visit) {
    const {state,host,route}=visit;
    if (shippingMonitor!==visit || !host.isConnected || state!==shippingWorkspace()) return;
    const full=route==='shipping' || route==='docks';
    const wall=route==='shipping' && state.stage===5;
    const stages=shippingStages.map((name,i)=>`<option value="${i}" ${state.stage===i?'selected':''}>${esc(name)}</option>`);
    const controls=full?`<select aria-label="Shipping stage" data-ship-stage>${stages}</select>`:'';
    const panel=full && state.show ? shippingScreen(state):'';
    const alerts=shippingAlerts(state,route);
    const badge=full?shippingButton(state.show?'Close stage':'Open '+shippingStages[state.stage],'open'):'';
    const pending=new Set(state.rows.filter(r=>r.load.ptr!=='Set Complete').map(r=>r.trip));
    const ready=full && pending.size ? shippingButton('Ready for PTR · '+pending.size,'ptrQueue'):'';
    host.hidden=!full && !alerts;
    host.classList.toggle('ship-tv',wall);
    host.innerHTML=`<header>${controls}${badge}${ready}<div data-broadcast>${alerts}</div></header><output role="status">${esc(state.error)}</output>${panel}`;
}

function shippingSelect(visit,stage,trip='') {
    const state=visit.state;
    Object.assign(state,{stage,selected:trip,page:0,query:'',show:true,target:''});
    if (visit.route==='docks' && stage!==2) return switchView('shipping');
    if (visit.route==='shipping' && stage===2 && !trip && canAccessView('docks')) return switchView('docks');
    if (stage===1 && visit.route==='shipping') visit.host.parentElement.querySelector('[data-shipping-action="order-pulling"]')?.click();
    if (stage===3) visit.host.parentElement.querySelector('[data-shipping-action="truck-loading"]')?.click();
    void shippingWake(visit);
    paintShippingHub(visit);
    scheduleShippingRead(visit);
}

async function runShippingControl(visit,button) {
    const {state}=visit;
    const field=button.dataset.ship;
    const container=button.closest('[data-shipping-row]');
    const row=state.byId.get(container?.dataset.shippingRow);
    if (field==='ptrQueue') return shippingSelect(visit,0);
    if (field==='open' && !state.show) return shippingSelect(visit,state.stage);
    if (field==='open') {
        state.show=false;
        if (state.stage===5) state.stage=0;
        void shippingWake(visit);
        return paintShippingHub(visit);
    }
    if (field==='exit') return shippingSelect(visit,0);
    if (field==='page') {
        state.page++;
        return paintShippingHub(visit);
    }
    if (field==='refresh') {
        await shippingRead(state);
        return paintShippingHub(visit);
    }
    if (!row) throw Error('Refresh this Shipping line');
    if (field==='checkerCopy') return shippingSelect(visit,2,row.trip);
    if (field==='trip') {
        state.selected=state.selected===row.trip?'':row.trip;
        return paintShippingHub(visit);
    }
    if (field==='focusIssue') return container.querySelector('[data-edit="issue"]').focus();
    if (field==='location') return openCompactDockOrderLocation(row.id);
    if (field==='history') await shippingHistory(state,row,button.dataset.value || undefined);
    else {
        const value=button.closest('label')?.querySelector('input')?.value ?? button.dataset.value;
        const note=container.querySelector('[data-override]')?.value || '';
        await shippingChange(state,row,field,value,note);
        if (visit.route==='docks') scheduleDocksRender(0);
    }
    paintShippingHub(visit);
}

async function shippingWake(visit) {
    const active=()=>shippingMonitor===visit && !document.hidden && visit.route==='shipping' && visit.state.stage===5;
    try {
        if (!active()) {
            await visit.lock?.release();
            visit.lock=null;
            return;
        }
        if (!visit.lock || visit.lock.released) {
            const lock=await navigator.wakeLock?.request('screen');
            if (!active()) await lock?.release();
            else visit.lock=lock;
        }
    } catch {
        visit.lock=null;
    }
}

function scheduleShippingRead(visit) {
    clearTimeout(visit.timer);
    if (shippingMonitor!==visit || document.hidden || !visit.host.isConnected) return;
    const ms=visit.state.stage===5 && visit.route==='shipping'?15000:55000;
    const delay=Math.min(240000,ms*2**visit.state.retry);
    visit.timer=setTimeout(()=>refreshShippingHub(visit,true),delay);
}

async function refreshShippingHub(visit,tick) {
    const {state,host,route}=visit;
    if (shippingMonitor!==visit || document.hidden || state!==shippingWorkspace() || route!==getCurrentVisibleViewId()) return;
    const prior=state.revision;
    await shippingRead(state);
    if (shippingMonitor!==visit || document.hidden || !host.isConnected) return;
    if (tick && state.stage===5) state.page++;
    if (!visit.dirty && !host.querySelector('input:focus')) paintShippingHub(visit);
    else host.querySelector('[data-broadcast]').innerHTML=shippingAlerts(state,route);
    if (prior!==state.revision && route==='docks') scheduleDocksRender(0);
    if (prior!==state.revision && route==='request') {
        markViewDirty('request');
        if (document.querySelector('#request-suspend-tag-results')) renderRequest();
    }
    scheduleShippingRead(visit);
}

function bindShippingControls(visit) {
    const {state,host}=visit;
    host.oninput=event=>{visit.dirty=event.target.matches('[data-edit],[data-override]');};
    host.onchange=event=>{
        const node=event.target;
        if (node.matches('[data-ship-stage]')) return shippingSelect(visit,Number(node.value));
        if (node.matches('[data-phase]')) state.phase=Number(node.value);
        else if (node.matches('[data-find]')) state.query=node.value;
        else return;
        state.selected='';
        state.page=0;
        paintShippingHub(visit);
    };
    host.onkeydown=event=>{
        if (event.key==='Enter' && event.target.matches('[data-edit]')) event.target.nextElementSibling.click();
    };
    host.onclick=async event=>{
        const button=event.target.closest('[data-ship]');
        if (!button || state.write || shippingMonitor!==visit) return;
        try {
            await runShippingControl(visit,button);
            visit.dirty=false;
        } catch(error) {
            host.querySelector('output').textContent=error.message;
        }
    };
}

/** @param {string} route Active surface. @returns {void} Owns the stage selector and refresh lifecycle. */
function mountShippingHub(route) {
    const prior=shippingMonitor;
    shippingMonitor=null;
    if (prior) {
        prior.controller.abort();
        clearTimeout(prior.timer);
        prior.host.remove();
        void shippingWake(prior);
    }
    if (!['home','request','docks','shipping','tagging'].includes(route) || !nativeAuthSessionActive
        || !usesScopedProductionSoc() || borrowedHelpPreview() || isBloomscapesDriveTour()) return;
    const root=document.getElementById('view-'+route);
    if (!root) return;
    const state=shippingWorkspace();
    if (route==='docks') Object.assign(state,{stage:2,show:false});
    if (route==='shipping' && prior?.route!=='docks') Object.assign(state,{stage:0,show:false,selected:''});
    if (route==='shipping' && prior?.route==='docks' && !state.show) state.stage=0;
    const host=document.createElement('div');
    host.className='ship-hub';
    root.prepend(host);
    const visit={route,state,host,controller:new AbortController()};
    shippingMonitor=visit;
    bindShippingControls(visit);
    document.addEventListener('visibilitychange',()=>{
        clearTimeout(visit.timer);
        void shippingWake(visit);
        if (!document.hidden) void refreshShippingHub(visit,false);
    },{signal:visit.controller.signal});
    paintShippingHub(visit);
    if (route==='shipping' && state.stage===5) void shippingWake(visit);
    void refreshShippingHub(visit,false);
}
