const dockSetupMounts = new WeakMap();

function dockSetupContainerPills(containers) {
    return (containers || []).map(item=>'<span class="traffic-pill">'+pullHtml(item.printed_container_code)+
        ' · Qty '+pullHtml(item.qty_sum ?? '—')+' · '+pullHtml(item.line_count)+' lines</span>').join('');
}

function dockSetupDrop(row,config) {
    const instructions = (row.load_instructions || []).map(item=>'<p>'+pullHtml(item)+'</p>').join('');
    return '<section class="traffic-card"><h3>Drop '+pullHtml(row.drop_number)+'</h3><p>Drop Weight: '+
        pullHtml(row.drop_weight ?? 'Unavailable')+'</p><dl><dt>Customer Name</dt><dd>'+
        pullHtml(row.customer_names?.join(', ') || 'Unavailable')+'</dd><dt>Consignee Name</dt><dd>'+
        pullHtml(row.consignee_names?.join(', ') || 'Unavailable')+'</dd></dl><div class="traffic-actions">'+
        dockSetupContainerPills(row.containers)+'</div>'+(instructions?'<aside class="traffic-instructions"><strong>'+
        config.instructions+'</strong>'+instructions+'</aside>':'')+'</section>';
}

function dockSetupTrip(trip,rows,config) {
    const first = rows[0];
    return '<article class="traffic-card"><header><h2>Trip '+pullHtml(trip)+'</h2><p>Total Trip Weight: '+
        pullHtml(first.trip_weight ?? 'Unavailable')+' · '+pullHtml(first.trip_line_count)+' lines</p></header>'+
        '<div class="traffic-actions">'+dockSetupContainerPills(first.trip_containers)+'</div>'+
        rows.map(row=>dockSetupDrop(row,config)).join('')+'<form data-dock-assignment="'+pullHtml(trip)+'" class="traffic-actions">'+
        '<label>Dock # <input name="dock" inputmode="numeric" pattern="[1-9][0-9]{0,3}" required maxlength="4"></label>'+
        '<button type="submit">Assign Dock</button></form></article>';
}

function groupDockSetupTrips(rows) {
    const trips = new Map();
    for (const row of rows) {
        if (!trips.has(row.trip_number)) trips.set(row.trip_number,[]);
        trips.get(row.trip_number).push(row);
    }
    return trips;
}

function paintDockSetup(state) {
    const trips = groupDockSetupTrips(state.rows);
    state.host.querySelector('[data-setup-list]').innerHTML = trips.size
        ? [...trips].map(([trip,rows])=>dockSetupTrip(trip,rows,state.config)).join('')
        : '<p>No unassigned trips currently synced for '+pullHtml(state.farm)+'.</p>';
    state.host.querySelector('[data-setup-more]').hidden = trips.size >= state.total;
    state.setCount(state.total);
}

async function refreshDockSetup(state,append = false) {
    if (!state.current() || state.pending) return;
    state.pending = true;
    try {
        state.scope ??= await openTrafficServiceScope(state.farm);
        if (!state.scope || !state.current()) return;
        if (!state.permitted) state.permitted = (await readTrafficAccess(state.scope)).setup;
        if (!state.current()) return;
        if (!state.permitted) { state.status.textContent = 'Dock Set Up access is unavailable.'; return; }
        const result = await readTrafficWorkspace(state.scope,'setup',{
            after:append ? state.rows.at(-1)?.trip_number : '',signal:state.controller.signal
        });
        if (!state.current()) return;
        state.rows = append ? state.rows.concat(result.rows) : result.rows;
        state.total = result.total;
        state.status.textContent = '';
        paintDockSetup(state);
    } catch (error) {
        if (state.current()) state.status.textContent = error.message || 'Dock Set Up could not refresh.';
    } finally {
        state.pending = false;
    }
}

async function submitDockSetup(event,state) {
    const form = event.target.closest('[data-dock-assignment]');
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector('button');
    if (button.disabled || !state.current() || !state.permitted) return;
    button.disabled = true;
    try {
        await assignTrafficDock(state.scope,form.dataset.dockAssignment,new FormData(form).get('dock'));
        if (!state.current()) return;
        markViewDirty('docks');
        queueVisibleDatasetCatchup(0);
        await refreshDockSetup(state);
    } catch (error) {
        if (state.current()) state.status.textContent = error.message || 'The dock assignment could not be saved.';
    } finally {
        button.disabled = false;
    }
}

/** @param {HTMLElement} host Shipping Dock Set Up panel. @param {Function} setCount Updates its waiting-trip indicator.
 * @returns {void} Opens the farm-scoped setup workspace. */
function mountAgMetricDockSetup(host,setCount = () => {}) {
    if (renderTrafficNonShipping(host)) return;
    const farm = getBloomscapesFarm();
    const config = farmShippingConfig(farm);
    if (!config) return;
    const owner = getSupabaseReadIdentityScope();
    if (dockSetupMounts.get(host)?.owner === owner && dockSetupMounts.get(host)?.farm === farm
        && host.querySelector('[data-setup-list]')) return;
    host.innerHTML = '<section class="traffic-panel"><div class="traffic-actions"><button type="button" data-setup-refresh>Refresh</button></div>'+
        '<p role="status">Loading Dock Set Up…</p><section data-setup-list></section><button type="button" data-setup-more hidden>Load more trips</button></section>';
    const state = {host,setCount,farm,owner,config,controller:new AbortController(),status:host.querySelector('[role="status"]'),rows:[]};
    state.current = () => host.isConnected && dockSetupMounts.get(host) === state && getCurrentVisibleViewId() === 'shipping'
        && farm === getBloomscapesFarm() && owner === getSupabaseReadIdentityScope() && !host.closest('[hidden]');
    dockSetupMounts.set(host,state);
    host.querySelector('[data-setup-refresh]').onclick = () => void refreshDockSetup(state);
    host.querySelector('[data-setup-more]').onclick = () => void refreshDockSetup(state,true);
    host.onsubmit = event => void submitDockSetup(event,state);
    void refreshDockSetup(state);
}

/** @returns {void} Releases the departed Shipping Dock Set Up visit. */
function cancelAgMetricDockSetupOnExit() {
    const host=document.querySelector('#view-shipping [data-shipping-panel], #view-shipping [data-regional-setup]');
    const state=host && dockSetupMounts.get(host);
    if (!state) return;
    state.controller.abort('view_navigation');
    state.rows=[];
    dockSetupMounts.delete(host);
    if (!host.querySelector('[data-setup-list]')) return;
    host.onsubmit=null;
    host.replaceChildren();
}

/** @param {HTMLElement} root Shipping view. @returns {boolean} Whether the farm's setup panel opened. */
function renderAgMetricRegionalShipping(root) {
    if (!canOpenAgMetricTraffic('setup')) return false;
    root.onclick = null;
    if (!root.querySelector('[data-regional-setup]')) {
        root.innerHTML = '<section class="traffic-panel"><nav aria-label="Shipping views">'+
            '<button type="button" aria-pressed="true">Dock Set Up<span data-setup-count></span></button></nav>'+
            '<div data-regional-setup></div></section>';
    }
    mountAgMetricDockSetup(root.querySelector('[data-regional-setup]'),count=>{
        root.querySelector('[data-setup-count]').textContent = ' ('+count+')';
    });
    return true;
}

/** @param {HTMLElement} root Shipping view. @param {object} state Current visit. @param {number} count Active loads.
 * @returns {void} Renders the existing Shipping and Dock Set Up controls. */
function paintPhShippingToolbar(root,state,count) {
    const toolbar = root.querySelector('[data-shipping-tools]');
    let buttons = '';
    if (state.manager) {
        buttons = state.selected && state.tab === 'loads' ? renderCompactToolbarButton('data-shipping-action','back','← All Active Loads ('+count+')')
            : renderCompactToolbarButton('data-shipping-action','loads','Active Loads ('+count+')',state.tab === 'loads')
            +(state.edit ? renderCompactToolbarButton('data-shipping-action','teams','Teams & Dispatch',state.tab === 'teams')+renderCompactToolbarButton('data-shipping-action','signs','QR Signs',state.tab === 'signs') : '');
        if (state.tab === 'loads') buttons += renderCompactToolbarButton('data-shipping-action','filters','⚙ Filters',state.filterOpen);
    } else buttons = state.tab==='daily' ? renderCompactToolbarButton('data-shipping-action','loads','Native Loads')
        : '<strong>My WingDing load</strong>'+renderCompactToolbarButton('data-shipping-action','refresh','Refresh');
    if (!state.preview && usesScopedProductionSoc() && agMetricShippingPanelAccess(nativeAuthProfile,phShippingGrant()).canOpen) {
        buttons+=renderCompactToolbarButton('data-shipping-action','daily','Daily Shipping',state.tab==='daily');
    }
    if (!state.preview && canOpenAgMetricTraffic('setup')) {
        const countLabel = Number.isInteger(state.setupTotal) ? ' ('+state.setupTotal+')' : '';
        buttons+=renderCompactToolbarButton('data-shipping-action','dock-setup','Dock Set Up'+countLabel,state.tab==='dock-setup');
    }
    toolbar.innerHTML = buttons;
    if (state.teamOnly && state.edit) paintPhQrScanHeader(state);
    root.querySelector('[data-shipping-filters]').hidden = !state.manager || state.tab !== 'loads' || !state.filterOpen;
}

/** @param {object} state Dispatch form. @param {string} action Requested edit. @param {HTMLElement} target Command control. @returns {Array} RPC and parameters. */
function phWorkTeamCommand(state,action,target) {
    const id = action === 'release' ? target.dataset.teamId : state.draft.id;
    const existing = state.snapshot.teams.find(team => team.team_id === id);
    const base = existing ? {p_team:id,p_expected:existing.updated_at} : {};
    if (action === 'release') return ['release_ph_puller_buggy_team_v1',base];
    if (!state.draft.unit || !state.draft.primary) throw new Error('Select a unit and primary puller.');
    const rpc = existing ? 'update_or_swap_ph_puller_buggy_team_v1' : 'assign_ph_puller_buggy_team_v1';
    return [rpc,{...base,p_unit:state.draft.unit,p_primary:state.draft.primary,p_helper:state.draft.helper || null}];
}

/** @param {object|null} team Selected team. @returns {object} Editable assignment fields. */
function phWorkDraft(team) {
    return {id:team?.team_id || '',unit:team?.unit_number || '',
        primary:team?.puller_primary || '',helper:team?.puller_helper || ''};
}

function phSelectNativeSlot(state,visible) {
    const chosen = state.root.querySelector('[data-ph-dispatch-team]').value;
    const [plan] = phScheduledDispatchPlans(state.snapshot,visible,chosen || null,true);
    state.selected = new Set(plan?.load.rows.map(row=>row.pull_tag_id));
    state.status.textContent = plan ? '' : 'No complete eligible load matches this selection.';
    paintPhWorkRows(state,visible);
}

async function phAssignNativeSlots(state,visible) {
    const plans = phScheduledDispatchPlans(state.snapshot,visible);
    if (!plans.length) {
        state.status.textContent = 'No ready teams and complete eligible loads match this selection.';
        return;
    }
    const current = ()=>phWorkScopeIsCurrent(state);
    state.status.textContent = 'Assigning ready teams…';
    state.pending = dispatchPhReadyTeams(plans,current,receipt=>phAcceptWorkSnapshot(state,receipt),()=>state.dockRevision);
    paintPhWorkState(state,phWorkVisibleRows(state));
    try {
        const count = await state.pending;
        if (current()) state.status.textContent = count+' buggy load'+(count===1 ? '' : 's')+' assigned.';
    } catch (error) {
        if (current()) state.status.textContent = error.message;
    } finally {
        state.pending = null;
        if (current()) {
            paintPhWorkLoadPanel(state);
            paintPhWorkState(state,phWorkVisibleRows(state));
            if (state.refreshAfterCommand) {
                state.refreshAfterCommand = false;
                refreshPhWorkAfterDockCommit(state);
            }
        }
    }
}

function phNativeSlotClick(state,action) {
    if (state.pending || !phWorkScopeIsCurrent(state)) return;
    const visible = phWorkVisibleRows(state);
    if (action==='auto') phSelectNativeSlot(state,visible);
    else void phAssignNativeSlots(state,visible);
}

/** @param {object} state Mounted Park Hill work screen. @returns {void} Connect native slot commands when the receipt supplies them. */
function phSyncNativeSlotControls(state) {
    if (!Array.isArray(state.snapshot.queued_loads)) return;
    const native = state.snapshot.rows.some(row=>Object.hasOwn(row,'dispatch_slot'));
    for (const action of ['auto','auto-dispatch']) {
        const selector = '[data-ph-slot-action="'+action+'"]';
        const control = state.root.querySelector(selector) || state.root.querySelector('[data-ph-action="'+action+'"]');
        if (!control || !native && !control.hasAttribute('data-ph-slot-action')) continue;
        if (!control.hasAttribute('data-ph-slot-action')) {
            control.removeAttribute('data-ph-action');
            control.dataset.phSlotAction = action;
            control.onclick = ()=>phNativeSlotClick(state,action);
        }
        control.disabled = Boolean(state.pending);
    }
}

function phSocTripMarkup(stops) {
    const first = stops[0];
    const known = stops.filter(stop=>stop.node_code && phRouteNode(stop.locationcode)?.x_m===stop.x_m
        && phRouteNode(stop.locationcode)?.y_m===stop.y_m);
    const mapped = new Set(known);
    const ordered = phSortPullStops(known,first.dock);
    const pending = stops.filter(stop=>!mapped.has(stop));
    const stopMarkup = stop=>'<li data-soc-stop data-corridor="'+esc(phRouteNode(stop.locationcode).mainRoad || '')+'">'
        +esc(stop.locationcode)+' · Stop '+esc(stop.stopnumber)+' · '+esc(stop.order_lines)+' lines</li>';
    const trip = String(first.tripnumber || '').trim();
    const label = (trip ? esc(trip)+' · ' : '')+'Dock '+esc(first.dock);
    const group = JSON.stringify([trip,first.dock]);
    return '<details data-soc-trip="'+esc(group)+'"><summary>'+label+' · '+stops.reduce((count,row)=>count+row.order_lines,0)+' order lines</summary><ol>'
        +ordered.map(stopMarkup).join('')+'</ol>'+pending.map(stop=>'<p data-soc-location-pending>'+esc(stop.locationcode || 'Location missing')
        +' · Stop '+esc(stop.stopnumber)+' · '+esc(stop.order_lines)+' lines · Location needs confirmation</p>').join('')+'</details>';
}

/** @param {object} state Current Shipping state. @param {Function} repaint Repaint the active Shipping view. @returns {Promise<void>} */
async function refreshPhShippingSoc(state,repaint) {
    if (state.socPending || !state.manager || state.preview
        || !document.documentElement.hasAttribute('data-agmetric-shadow')) return;
    state.socPending = true;
    state.socStatus = 'Refreshing SOC trips…';
    try {
        state.socStops = await readPhSocShippingStops();
        state.socStatus = state.socStops.length ? '' : 'No current docked SOC trips.';
    } catch {
        state.socStatus = state.socStops?.length
            ? 'SOC trips could not refresh. Showing the previous routes.'
            : 'SOC trips could not refresh.';
    } finally {
        state.socPending = false;
        repaint();
    }
}

/** @param {HTMLElement} root Shipping view. @param {object} state Current Shipping state. @param {boolean} show Show SOC for the authorized load list. @returns {void} */
function paintPhSocRoutes(root,state,show) {
    const rows = show ? state.socStops : null;
    root.querySelector('[data-shipping-soc-status]').textContent = show ? state.socStatus || '' : '';
    let panel=root.querySelector('[data-ph-soc-routes]');
    if (!Array.isArray(rows) || !rows.length) { panel?.remove(); return; }
    if (panel?.sourceRows===rows) return;
    if (!panel) {
        panel=document.createElement('section');
        panel.setAttribute('data-ph-soc-routes','');
        root.querySelector('[data-shipping-header]').after(panel);
    }
    const groups=new Map();
    for (const row of rows) {
        const key=JSON.stringify([row.tripnumber,row.dock]);
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(row);
    }
    const expanded = new Set([...panel.querySelectorAll('details[open]')].map(el=>el.dataset.socTrip));
    panel.innerHTML='<h3>Open SOC trips ('+groups.size+')</h3>'+[...groups.values()].map(phSocTripMarkup).join('');
    for (const el of panel.querySelectorAll('details')) el.open=expanded.has(el.dataset.socTrip);
    panel.sourceRows=rows;
}

/**
 * @param {object} receipt Current farm pull receipt.
 * @param {string} username Signed-in operator.
 * @param {boolean} manager Whether all teams are visible.
 * @returns {object} Routes and rows visible to this operator.
 */
function phShippingScopedReceipt(receipt,username,manager) {
    const routes = receipt.load_routes || {};
    const mine = receipt.buggy?.buggy_id;
    const ownRoute = routes[mine];
    const handle = normalizePullerId(username);
    const crew = [ownRoute?.lead_puller ?? ownRoute?.puller_primary,ownRoute?.partner_puller ?? ownRoute?.puller_helper];
    const member = Boolean(handle && crew.some(value=>normalizePullerId(value) === handle));
    const allowed = id => Boolean(id && routes[id] && (manager || id === mine && member));
    const load_routes = Object.fromEntries(Object.entries(routes).filter(([id])=>allowed(id)));
    const rows = activePlanStartRows(receipt.rows).filter(row=>isShippingPullLocationReady(row)
        && (!row.warehouse || row.warehouse === '10-PH') && allowed(row.buggy_id));
    return {...receipt,rows,load_routes,buggy:allowed(mine) ? receipt.buggy : null};
}

function phShippingGroupEntries(rows) {
    const result = new Map();
    for (const row of rows) {
        if (!row.buggy_id) continue;
        if (!result.has(row.buggy_id)) result.set(row.buggy_id,[]);
        result.get(row.buggy_id).push(row);
    }
    return result;
}

function phShippingSeries(runs,options) {
    if (!runs?.length) return null;
    const estimates = runs.map(run=>phEstimateShippingTrips(run.rows,{...options,origin:run.origin}));
    if (estimates.some(estimate=>!estimate)) return null;
    const sum = field=>estimates.reduce((total,estimate)=>total+estimate[field],0);
    return {fuelGal:sum('fuelGal'),getLoadMin:sum('getLoadMin'),unloadMin:sum('unloadMin'),trips:runs.length};
}

function phShippingLoad(receipt,id,rows) {
    const route = receipt.load_routes?.[id] || {};
    const manifest = route.load_manifest || receipt.rows.filter(row=>row.buggy_id === id);
    const water = typeof visiblePhWaterStatus === 'function' && visiblePhWaterStatus();
    const hidden = new Set(receipt.rows.filter(row=>row.buggy_id===id && water && phShippingTagPaused(row,water)).map(row=>row.pull_tag_id));
    const visibleManifest = activePlanStartRows(hidden.size ? manifest.filter(row=>!hidden.has(row.pull_tag_id)) : manifest);
    const options = {origin:route.load_origin,hasPartner:route.has_partner ?? Boolean(receipt.partner)};
    const estimate = phEstimateShippingTrips(visibleManifest,options);
    const stops = estimate?.rows || phSortPullStops(visibleManifest);
    const positions = new Map(stops.map((r,i)=>[r.pull_tag_id,i+1]));
    const sorted = [...rows].sort((a,b)=>positions.get(a.pull_tag_id)-positions.get(b.pull_tag_id));
    return {id,route,manifest:visibleManifest,estimate,series:phShippingSeries(route.shuttle_runs,options),positions,rows:sorted};
}

/**
 * @param {object} receipt Park Hill dispatch receipt.
 * @param {object[]} rows Visible pull tags.
 * @returns {object[]} Assigned loads in unit order.
 */
function phShippingLoads(receipt,rows) {
    if (receipt?.warehouse !== '10-PH') return [];
    const groups = phShippingGroupEntries(activePlanStartRows(rows));
    return [...groups].map(([id,items])=>phShippingLoad(receipt,id,items))
        .sort((a,b)=>Number(a.route.unit_number)-Number(b.route.unit_number));
}

function decoratePhShippingStop(card,entry,state,activeScan) {
    if (!card || card.dataset.orderPullTag !== entry.row.pull_tag_id) return;
    const head = card.querySelector('header') || card;
    const label = document.createElement('strong');
    label.className = 'ph-pull-stop';
    label.textContent = 'STOP '+entry.stop+' OF '+entry.total;
    const side = phPullSideLabel(entry.row);
    if (side) label.textContent += ' · Pull Side: '+side;
    (head.firstElementChild || head).prepend(label);
    const water = typeof visiblePhWaterStatus === 'function' && visiblePhWaterStatus();
    if (water && phWaterTagDisposition(entry.row,water) === 'override') head.insertAdjacentHTML('beforeend',phWetTagBadgeHtml());
    paintPhQrScanStop(card,entry.row,state,activeScan);
}

/**
 * @param {object} load Ordered load manifest.
 * @param {object[]} rows Tags in the visible window.
 * @param {Function} mount Existing window renderer.
 * @param {object} state Current dispatch view.
 * @returns {object} Visible stop entries and their mount callback.
 */
function phPullLoadWindow(load,rows,mount,state) {
    const entries = rows.map(row=>({row,stop:load.positions.get(row.pull_tag_id),total:load.manifest.length}));
    const activeScan = state.teamOnly && activePhQrSession(state.receipt,load.id);
    return {rows:entries,mount(section,items) {
        mount(section,items.map(entry=>entry.row));
        const cards = section.querySelectorAll('[data-order-pull-tag]');
        items.forEach((entry,index)=>decoratePhShippingStop(cards[index],entry,state,activeScan));
    }};
}

let stopPhWorkWater;
/**
 * @param {object} state Current dispatch view.
 * @returns {object[]} Tags eligible for loading under current water status.
 */
function phWorkDryRows(state) {
    phSyncNativeSlotControls(state);
    const water = currentPhWaterState();
    const eligible = activePlanStartRows(state.snapshot.rows);
    const rows = eligible.filter(row => !isTagHiddenByActiveWater(row,water));
    const paused = state.root.querySelector('[data-ph-wet-paused]');
    const count = eligible.length-rows.length;
    if (paused) {
        paused.hidden = !count;
        paused.textContent = '💧 Wet-Block Paused: '+count;
    }
    return rows;
}

/**
 * @param {object} state Mounted dispatch view.
 * @returns {void}
 */
function watchPhWorkWater(state) {
    stopPhWorkWater?.();
    const mounted = new WeakRef(state);
    stopPhWorkWater = observePhWaterUpdates(() => {
        const current = mounted.deref();
        if (!current?.root.isConnected) return stopPhWorkWater();
        if (!phWorkScopeIsCurrent(current)) return;
        const allowed = new Set(phWorkDryRows(current).map(row => row.pull_tag_id));
        current.selected = new Set([...current.selected].filter(tag => allowed.has(tag)));
        paintPhWorkRows(current,phWorkVisibleRows(current));
        paintPhWorkSelection(current);
    });
    syncPhWaterRefresh();
}
