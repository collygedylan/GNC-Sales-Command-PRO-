const shippingPullStates = new Set(['PULLED','VERIFIED']);

/** @param {Map} groups Trucks by dock and trip. @param {object} row Scoped line.
 * @param {string} state Consignee state. @returns {void} Accumulate physical drop totals and their lines. */
function recordShippingDrop(groups,row,state) {
    const {dock_number:dock,trip_number:trip,stop_number:stop,order_line_key:key}=row;
    if (!dock || !trip || !stop || !key) return;
    const id=JSON.stringify([dock,trip]);
    if (!groups.has(id)) groups.set(id,{dock,trip,planStart:row.plan_start,drops:new Map()});
    const truck=groups.get(id);
    if (row.plan_start && row.plan_start<truck.planStart) truck.planStart=row.plan_start;
    if (!truck.drops.has(stop)) truck.drops.set(stop,{stop,total:0,pulled:0,staged:0,
        planStart:row.plan_start,consignees:new Set(),states:new Set(),remaining:[],lines:[]});
    const drop=truck.drops.get(stop);
    if (row.plan_start && row.plan_start<drop.planStart) drop.planStart=row.plan_start;
    drop.total+=1;
    drop.lines.push(row);
    if (row.consigneename) drop.consignees.add(row.consigneename);
    if (state) drop.states.add(state);
    const available=!row.is_short && Number(row.allocated_qty)>0;
    if (available && shippingPullStates.has(row.assignment?.status)) drop.pulled+=1;
    else drop.remaining.push({key,line:row});
    if (available && row.assignment?.status==='VERIFIED') drop.staged+=1;
}

function orderShippingStops(left,right) {
    return String(left.planStart||'9999-12-31').localeCompare(String(right.planStart||'9999-12-31'))
        || String(left.dock||left.stop).localeCompare(String(right.dock||right.stop),undefined,{numeric:true});
}

/** @param {object[]} rows Full verified current farm line cohort. @param {Map} states Consignee state by physical line.
 * @returns {object[]} Exact dock, trip and drop totals. */
function projectAgMetricShippingDrops(rows,states=new Map()) {
    const docks=new Map(),seen=new Set();
    const orders=orderPullIndex();
    for (const row of rows) {
        if (seen.has(row.order_line_key)) throw Error('Shipping returned duplicate line identities.');
        seen.add(row.order_line_key);
        const line=orderPullSource(row,orders);
        const state=states.get(row.order_line_key) || line.CONSIGNEESTATE || line.consigneestate;
        if (state) line.CONSIGNEESTATE=state;
        recordShippingDrop(docks,line,state);
    }
    return [...docks.values()].map(truck=>({...truck,drops:[...truck.drops.values()].sort(orderShippingStops)})).sort(orderShippingStops);
}

/** @param {object} drop Confirmed drop. @returns {string} Summary of plan, consignee and state. */
function shippingDropMetadata(drop) {
    return '<p>Plan Start '+esc(drop.planStart||'Unavailable')+' · '+
        esc([...drop.consignees].join(', ')||'Consignee unavailable')+' · '+
        esc([...drop.states].join(', ')||'State unavailable')+'</p>';
}

/** @param {object} truck Active dock and trip. @param {object} drop Verified drop totals.
 * @param {boolean} openDock Whether Docks can be opened. @returns {string} In-progress shipping card. */
function renderAgMetricPullingDrop(truck,drop,openDock) {
    const percentage=Math.floor(drop.pulled/drop.total*100);
    return '<div class="wingding-progress">Dock '+esc(truck.dock)+' • Drop '+esc(drop.stop)+' • <strong>'+drop.pulled+' / '+drop.total+
        ' rows pulled · '+percentage+'% Complete</strong>'+shippingDropMetadata(drop)+
        (openDock?shippingDockButton(truck,drop):'')+'</div>';
}

/** @param {object} truck Exact dock and trip. @param {object} drop Selected drop. @returns {string} Docks link button. */
function shippingDockButton(truck,drop) {
    return '<button type="button" data-board-dock="'+esc(truck.dock)+'" data-board-stop="'+esc(drop?.stop||'')+'">Open in Docks</button>';
}

/** @param {object} row Signed order. @returns {string} Farm zone or leading block alpha. */
function wingdingZone(row) {
    return String(row.farm_zone || row.BLOCKALPHA || row.blockalpha || row.LOCATIONCODE?.match(/^[a-z]+/i)?.[0] || '—').toUpperCase();
}

/** @param {object} row Signed line. @returns {boolean} Whether this tag is still suspended. */
function wingdingSuspended(row) {
    return /^(y|yes|true|1|suspend)$/i.test(String(row.SUSPEND ?? row.suspend ?? '').trim())
        || Boolean(row.SUSPEND_TO || row.suspend_to) || ['option','candidate'].includes(row.suspend_candidate_state);
}

/** @param {object} row Physical line. @param {number} cap Trailer capacity. @returns {object} Immutable routing inputs. */
function wingdingEntry(row,cap) {
    const units = Math.round(Number(row.QUANTITYORDERED)*Number(row.WINGDINGUNITS || 0));
    const zone = wingdingZone(row);
    const plan = row.plan_start || row.PLANSTART || '';
    const suspended = wingdingSuspended(row);
    const blocked = suspended || !row.LOCATIONCODE || row.LOCATIONCODE==='0.00.111' || row.is_short
        || !(row.allocated_qty>0) || !Number.isFinite(units) || units<0 || units>cap;
    const group = [plan,row.DOCK_NUM,row.TRIPNUMBER,zone,blocked?'blocked':row.assignment?.shift_id || 'ready'];
    return {row,units,zone,plan,blocked,suspended,key:JSON.stringify(group)};
}

/** @param {object[]} lines Prepared physical lines. @param {number} cap Unit limit. @returns {object[]} Whole-tag loads. */
function planWingdingLoads(lines,cap) {
    const compare = new Intl.Collator('en-US',{numeric:true}).compare;
    const ordered = lines.map(row=>wingdingEntry(row,cap)).sort((a,b)=>compare(a.key,b.key)
        || compare(String(b.row.STOPNUMBER),String(a.row.STOPNUMBER))
        || compare(a.row.LOCATIONCODE,b.row.LOCATIONCODE) || compare(a.row.order_line_key,b.row.order_line_key));
    const loads = [];
    for (const tag of ordered) {
        let load = loads.at(-1);
        if (load?.key!==tag.key || load.used+tag.units>cap) {
            load = {key:tag.key,number:loads.length+1,zone:tag.zone,plan:tag.plan,used:0,cap,tags:[],blocked:tag.blocked};
            loads.push(load);
        }
        load.tags.push(tag);
        load.used+=Number.isFinite(tag.units) ? tag.units : 0;
    }
    return loads;
}

/** @param {object} load Selected trailer. @returns {string} Weekday and plan date. */
function wingdingDay(load) {
    const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const colors = ['#64748B','#7C3AED','#DC2626','#16A34A','#2563EB','#64748B','#64748B'];
    const index = new Date(load.plan+'T12:00:00Z').getUTCDay();
    return '<strong style="--plan:'+(colors[index] || colors[0])+'">Plan '+(days[index] || '')+' '+esc(load.plan || '—')+'</strong>';
}

/** @param {object} load Physical trailer. @returns {string} Filter name and occupancy. */
function wingdingLabel(load) {
    return 'Wingding Load #'+load.number+' • Zone '+load.zone+' ('+load.used+'/'+load.cap+' U • '+load.tags.length+' Cards)'
        +(load.blocked?' • Review':'');
}

/** @param {object} state Mounted board. @returns {string} Load selector and assignment shift controls. */
function wingdingToolbar(state) {
    const {loads,load,shifts}=state;
    const options=loads.map(entry=>'<option value="'+entry.number+'" '+(entry===load?'selected':'')+'>'+esc(wingdingLabel(entry))+'</option>');
    const crews=Array.from(shifts.values(),shift=>'<option value="'+esc(String(shift.id))+'">'+esc(shift.puller_username+' • '+shift.unit_number)+'</option>');
    const disabled = !state.assignable || !crews.length ? 'disabled' : '';
    return '<div class="wingding-toolbar"><select data-wingding-load aria-label="Wingding load">'+options.join('')+'</select>'
        +wingdingDay(load)+'<select data-wingding-assign aria-label="Assign Wingding Load" '+disabled+'>'
        +'<option value="">Assign Wingding Load ▾</option>'+crews.join('')+'</select></div>';
}

/** @param {object} tag Physical line. @param {object} load Trailer. @returns {string} Dock and destination. */
function wingdingRoute({row},load) {
    const carrier = row.CARRIER || row.carrier;
    return 'Wingding Load #'+load.number+' ('+load.zone+') • Dock '+row.DOCK_NUM+' • '+row.TRIPNUMBER
        +(carrier?' ('+carrier+')':'')+' • Drop '+(row.drop_number || row.DROP_NUMBER || row.STOPNUMBER)+' / STOP ('+row.STOPNUMBER+')';
}

/** @param {object} tag Physical order. @param {object} state Mounted board. @returns {string} Independent card. */
function wingdingCard(tag,state) {
    const {row,units,suspended}=tag;
    const metrics = readDockOrderMetrics(row);
    const fields = formatDockOrderCardFields(buildPullTagCardFields(row,{...metrics,dock:true}),row);
    const pull = fields.pull;
    const key = esc(row.order_line_key);
    const name = row.assignment?.puller_username;
    const label = name ? dockOwnerInitials(name) : 'UNASSIGNED';
    const controls = wingdingControls(tag,state);
    const owner = '<div class="wingding-owner"><span data-pull-tag-code>TAG: '+esc(pull.tagCodeFormatted || '—')+'</span>'
        +controls.assign('PULLER: '+esc(label)+' ▾')+'</div>';
    const reason = suspended ? pull.suspendBanner || 'SUSPEND '+(row.suspend_to || '') : fields.held && (/ Hold$/.test(pull.repStateHold) ? pull.repStateHold : 'STOP');
    const badges = reason ? '<strong>'+esc(reason)+'</strong>' : '';
    fields.pulling=true;
    fields.rep='';
    fields.route=wingdingRoute(tag,state.load);
    fields.values[0]=['ORDERED / UNITS',row.QUANTITYORDERED+' EA • '+(Number.isFinite(units)?units:'—')+' U'];
    const photo = renderPullCardPhoto(metrics.inventory);
    return '<article data-wingding-card data-shipping-order="'+key+'">'+renderDockOrderLayout({fields,photo,owner,badges,actions:controls.actions})+'</article>';
}

/** @param {object} state Current board. @returns {void} Render a bounded window of sibling cards. */
function paintWingdingLoad(state) {
    const {list,load,visible}=state;
    state.more.hidden=!load || load.tags.length<=visible;
    state.more.textContent='Show more cards';
    const tags=load?.tags.slice(0,visible) || [];
    const first=tags[0]?.row;
    const progress=first && state.dropIndex.get(first.order_line_key);
    const summary=progress ? renderAgMetricPullingDrop(progress.truck,progress.drop,canAccessView('docks')) : '';
    list.innerHTML=load ? wingdingToolbar(state)+summary+tags.map(tag=>wingdingCard(tag,state)).join('') : '';
}

/** @param {object} state Mounted shipping visit. @returns {void} Prepare route groups. */
function prepareWingdingBoard(state) {
    const lines=[];
    state.dropIndex=new Map();
    for (const {truck,drops} of state.results) {
        for (const drop of drops) {
            for (const item of drop.remaining) {
                state.dropIndex.set(item.key,{truck,drop});
                lines.push(item.line);
            }
        }
    }
    state.capacity ||= 600;
    state.loads=planWingdingLoads(lines,state.capacity);
    state.selection=state.loads[state.selection-1] ? state.selection : 1;
    state.load=state.loads[state.selection-1] || state.loads[0];
    state.tags=new Map();
    state.assignable=false;
    state.ready=false;
    state.shifts ||= new Map();
    state.visible=24;
    paintWingdingLoad(state);
}

/** @param {object} tag Prepared tag. @returns {boolean} Missing order details in the common feed. */
function needsWingdingDetail({row}) {
    return !(row.TAGCODE || row.tagcode) || !('QA_CODE' in row || 'qa_code' in row || row.SUSPEND_PULL_TAG);
}

/** @param {object} state Active visit. @param {Map} details Signed detail receipt. @returns {void} Join only matching lines. */
function applyWingdingEvidence(state,details) {
    for (const [key,detail] of details) {
        const tag=state.tags.get(key);
        if (!tag) continue;
        const row=orderPullSource({...tag.row,...detail},details);
        Object.assign(tag,wingdingEntry(row,state.load.cap),{confirmed:true});
        if (row.consigneestate) state.dropIndex.get(key).drop.states.add(row.consigneestate);
    }
    state.ready=true;
    state.assignable=state.load.tags.every(tag=>!tag.blocked && !tag.row.assignment && (!needsWingdingDetail(tag) || tag.confirmed));
    paintWingdingLoad(state);
}

/** @param {object} state Current visit. @returns {Promise<void>} Single read for a new card window. */
async function showWingdingWindow(state) {
    const selected=state.loads[state.selection-1] || state.loads[0];
    if (!selected) return;
    const generation=state.windowId=1+(state.windowId || 0);
    state.load=selected;
    state.note.textContent='';
    state.more.disabled=true;
    state.tags=new Map(selected.tags.map(tag=>[tag.row.order_line_key,tag]));
    state.ready=false;
    state.assignable=false;
    paintWingdingLoad(state);
    const keys=[];
    for (const tag of selected.tags.slice(Math.max(0,state.visible-24),state.visible)) {
        if (needsWingdingDetail(tag) && !tag.confirmed) keys.push(tag.row.order_line_key);
        else tag.confirmed=true;
    }
    try {
        const details=keys.length ? await readWingdingDetails(state.scope,keys,state.controller.signal) : new Map();
        if (state.current() && generation===state.windowId) applyWingdingEvidence(state,details);
    } catch (error) {
        if (state.current() && generation===state.windowId) state.note.textContent='Order details unavailable. '+error.message;
    } finally {
        if (state.current() && generation===state.windowId) state.more.disabled=false;
    }
}

const agMetricShippingBoardMounts=new WeakMap();
const agMetricShippingBoardPageSize=24;
const agMetricShippingBoardNames=Object.freeze({'order-pulling':'Order Pulling','truck-loading':'Truck Loading'});

/** @param {string} tab Shipping section key. @returns {boolean} Whether the progress board owns the section. */
function isAgMetricShippingBoardTab(tab) {
    return Object.hasOwn(agMetricShippingBoardNames,tab);
}

/** @returns {boolean} Whether the signed user can read full progress for this farm. */
function canOpenAgMetricShippingBoard() {
    return usesScopedProductionSoc() && nativeAuthSessionActive && !borrowedHelpPreview()
        && nativeAuthProfile?.username===currentUser && agMetricShippingPanelAccess(nativeAuthProfile,phShippingGrant()).manager;
}

/** @param {string} selected Active section. @returns {string} Authorized Shipping progress tab controls. */
function renderAgMetricShippingBoardTabs(selected) {
    if (!canOpenAgMetricShippingBoard()) return '';
    return Object.entries(agMetricShippingBoardNames).map(([key,name])=>
        renderCompactToolbarButton('data-shipping-action',key,name,key===selected)).join('');
}

/** @param {object[]} trucks Verified complete cohort by dock and trip. @param {string} tab Active section.
 * @returns {object[]} Truck and drop entries eligible for the selected phase. */
function agMetricShippingBoardRows(trucks,tab) {
    const loading=tab==='truck-loading';
    return trucks.map(truck=>({truck,
        ready:loading && truck.drops.length>0 && truck.drops.every(drop=>drop.total>0 && drop.total===drop.staged),
        drops:truck.drops.filter(drop=>loading ? drop.total>0 && drop.total===drop.staged : drop.pulled<drop.total)
    })).filter(entry=>entry.drops.length);
}

function loadingCheckin(info) {
    if (!info) return 'Driver and trailer status unavailable';
    return [String(info.dock_status||'SCHEDULED').replaceAll('_',' '),info.driver_name,info.trailer_number].filter(Boolean).join(' · ');
}

function loadingTeam(truck,state) {
    if (state.teamStatus!=='ready') return 'Checker, Inspector and Mistake Guy status '+state.teamStatus;
    const team=getDockTeamInfo(truck.trip);
    return ['Checker '+(team.checker||'Unassigned'),'Inspector '+(team.inspector||'Unassigned'),
        'Mistake Guy '+(team.mistake||'Unassigned')].map(esc).join(' · ');
}

/** @param {object} truck Active trip. @param {object} drop Fully staged lines. @param {boolean} openDock Docks access.
 * @returns {string} Loading summary with one instruction strip per drop. */
function renderAgMetricLoadingDrop(truck,drop,openDock) {
    return '<article class="traffic-card"><h3>Drop '+esc(drop.stop)+'</h3><strong>100% Complete</strong>'+
        shippingDropMetadata(drop)+dockLoadingNotes(drop.lines)+(openDock?shippingDockButton(truck,drop):'')+'</article>';
}

/** @param {object} entry Loading truck. @param {object} state Board. @param {number} budget Remaining rows. @returns {string} Loading summary. */
function renderAgMetricShippingBoardTruck(entry,state,budget) {
    const {truck,drops,ready}=entry;
    const heading='<header><h2>Dock '+esc(truck.dock)+' · Trip '+esc(truck.trip)+'</h2>'+
        '<p>Plan Start '+esc(truck.planStart||'Unavailable')+'</p>'+
        (ready?'<strong>Truck ready · 100% Complete</strong>':'')+'</header>';
    const status='<p>'+esc(loadingCheckin(state.traffic.get(truck.trip)))+'</p><p>'+loadingTeam(truck,state)+'</p>';
    const items=drops.slice(0,budget).map(drop=>renderAgMetricLoadingDrop(truck,drop,canAccessView('docks'))).join('');
    return '<section class="traffic-card">'+heading+status+items+'</section>';
}

/** @param {object} state Board. @returns {void} Paint the active stage. */
function applyAgMetricShippingBoard(state) {
    if (state.tab==='order-pulling') return prepareWingdingBoard(state);
    let remaining=state.visible;
    const output=[];
    for (const entry of state.results) {
        if (remaining<=0) break;
        output.push(renderAgMetricShippingBoardTruck(entry,state,remaining));
        remaining-=entry.drops.length;
    }
    state.list.innerHTML=output.join('');
    state.more.hidden=state.results.reduce((sum,item)=>sum+item.drops.length,0)<=state.visible;
}

async function readAgMetricShippingCohort(scope,state) {
    const rows=[];
    let after='';
    for (let page=0;page<16;page++) {
        const items=await readShippingWorkPage(scope,'pulling',{after,dock:state.dock||null,signal:state.controller.signal,board:true});
        rows.push(...items);
        if (items.length<100) return rows;
        const next=items.at(-1).order_line_key;
        if (!next || next===after) throw Error('Shipping pagination did not advance.');
        after=next;
    }
    throw Error('Choose a dock to verify all of its order rows.');
}

async function readAgMetricShippingTraffic(state) {
    if (!canOpenAgMetricTraffic()) return [];
    const scope=await openTrafficServiceScope(state.farm);
    if (!scope || !state.current()) return [];
    return (await readTrafficWorkspace(scope,'docks',{signal:state.controller.signal})).rows;
}

function paintAgMetricShippingDockFilter(state,rows) {
    const docks=[...new Set(rows.map(row=>row.dock_number).filter(Boolean))]
        .sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}));
    state.filter.replaceChildren(new Option('All docks',''),...docks.map(dock=>new Option('Dock '+dock,dock)));
    state.filter.value=state.dock;
}

/** @param {object} state Mounted board. @returns {Promise<void>} Populate dock filters independently of order totals. */
async function loadShippingBoardTraffic(state) {
    try {
        const rows=await readAgMetricShippingTraffic(state);
        if (!state.current()) return;
        state.traffic=new Map(rows.map(row=>[row.trip_number,row]));
        paintAgMetricShippingDockFilter(state,rows);
    } catch (error) {
        if (state.current() && error?.name!=='AbortError') state.traffic.clear();
    }
}

/** @param {object} state Mounted visit. @param {object} scope Verified actor and farm.
 * @param {object[]} rows Complete order lines. @returns {Promise<void>} Fill optional metadata without losing expanded drops. */
async function enrichShippingBoard(state,scope,rows) {
    if (!state.results.length) return;
    if (state.tab==='order-pulling') {
        state.scope=scope;
        state.refresh=()=>loadAgMetricShippingBoard(state);
        state.show=()=>showWingdingWindow(state);
        const cap=await loadWingdingShifts(state);
        if (state.current() && cap && cap!==state.capacity) {
            state.capacity=cap;
            prepareWingdingBoard(state);
        }
        if (state.current()) await state.show();
        return;
    }
    const keys=rows.map(row=>row.order_line_key);
    let states;
    try {
        states=await readShippingBoardStates(scope,keys,state.controller.signal);
    } catch (error) {
        if (state.current() && error?.name!=='AbortError') state.note.textContent='Consignee states unavailable.';
        return;
    }
    if (!state.current() || !states.size) return;
    state.results=agMetricShippingBoardRows(projectAgMetricShippingDrops(rows,states),state.tab);
    applyAgMetricShippingBoard(state);
}

/** @param {object} state Mounted shipping visit. @returns {Promise<void>} Render only a complete, verified cohort. */
async function loadAgMetricShippingBoard(state) {
    if (state.pending || !state.current()) return;
    state.pending=true;
    state.windowId=(state.windowId || 0)+1;
    state.status.textContent='Loading '+agMetricShippingBoardNames[state.tab]+'…';
    const traffic=loadShippingBoardTraffic(state);
    try {
        const scope=await openShippingServiceScope();
        if (!state.current()) return;
        const rows=await readAgMetricShippingCohort(scope,state);
        if (!state.current()) return;
        state.results=agMetricShippingBoardRows(projectAgMetricShippingDrops(rows),state.tab);
        applyAgMetricShippingBoard(state);
        if (state.note) state.note.textContent='';
        state.status.textContent=state.results.length ? '' : 'No drops meet this stage for the selected farm.';
        await enrichShippingBoard(state,scope,rows);
    } catch (error) {
        if (state.current()) state.status.textContent=error?.message || 'Shipping could not refresh.';
    } finally {
        await traffic;
        state.pending=false;
    }
    if (state.current() && state.tab==='truck-loading' && state.results.length) {
        applyAgMetricShippingBoard(state);
        void refreshAgMetricShippingTeam(state);
    }
}

async function refreshAgMetricShippingTeam(state) {
    if (!canAccessView('docks') || state.teamPending || !state.current()) return;
    state.teamPending=true;
    try {
        await ensureDockTeamStatusLoaded();
        if (state.current()) state.teamStatus='ready';
    } catch {
        if (state.current()) state.teamStatus='unavailable';
    } finally {
        state.teamPending=false;
        if (state.current()) applyAgMetricShippingBoard(state);
    }
}

/** @param {Event} event Board click. @param {object} state Visit. @returns {void} Delegate through board commands. */
function handleAgMetricShippingBoardClick(event,state) {
    const button=event.target.closest('button');
    if (!button || !state.current() || state.writing) return;
    if (button.dataset.wingdingStep) return handleWingdingAction(state,button);
    if (button.matches('[data-board-refresh]')) return void loadAgMetricShippingBoard(state);
    if (button.matches('[data-board-more]')) {
        state.visible+=agMetricShippingBoardPageSize;
        if (state.tab==='order-pulling') return void state.show();
        return applyAgMetricShippingBoard(state);
    }
    if (button.hasAttribute('data-board-dock')) return openAgMetricShippingDock(button.dataset.boardDock,button.dataset.boardStop);
}

/** @param {HTMLElement|null} host Current Shipping panel. @param {string} tab Selected board.
 * @returns {boolean} The same mounted board still owns this connected, authorized farm visit. */
function isCurrentShippingBoard(host,tab) {
    const board=agMetricShippingBoardMounts.get(host);
    return Boolean(board && board.tab===tab && board.current());
}

/** @param {HTMLElement} host Shipping tab host. @returns {void} Cancels the read and drops the departed projection. */
function unmountAgMetricShippingBoard(host) {
    const state=host && agMetricShippingBoardMounts.get(host);
    if (!state) return;
    state.controller.abort('view_navigation');
    state.results=[];
    state.traffic.clear();
    agMetricShippingBoardMounts.delete(host);
    host.onclick=null;
    host.onchange=null;
}

/** @param {HTMLElement} host Shipping tab host. @param {string} tab Board section.
 * @param {string} dock Optional dock filter. @returns {void} Starts a bounded visit and paints the tab. */
function mountAgMetricShippingBoard(host,tab,dock='') {
    unmountAgMetricShippingBoard(host);
    if (renderTrafficNonShipping(host)) return;
    if (!canOpenAgMetricShippingBoard()) return;
    const farm=getBloomscapesFarm(),owner=getSupabaseReadIdentityScope();
    host.innerHTML='<section class="traffic-panel"><h2>'+agMetricShippingBoardNames[tab]+'</h2><div class="traffic-actions">'+
        '<label>Dock <select data-board-filter><option value="">All docks</option></select></label>'+
        '<button type="button" data-board-refresh>Refresh</button></div><p role="status"></p><span data-board-note></span>'+
        '<div data-board-list></div><button type="button" data-board-more hidden>Load more drops</button></section>';
    const state={host,tab,dock,farm,owner,selection:1,shifts:new Map(),receipts:new Map(),controller:new AbortController(),visible:agMetricShippingBoardPageSize,results:[],
        teamStatus:'unavailable',traffic:new Map(),filter:host.querySelector('[data-board-filter]'),status:host.querySelector('[role="status"]'),
        note:host.querySelector('[data-board-note]'),list:host.querySelector('[data-board-list]'),more:host.querySelector('[data-board-more]')};
    state.current=()=>agMetricShippingBoardMounts.get(host)===state && host.isConnected && getCurrentVisibleViewId()==='shipping'
        && farm===getBloomscapesFarm() && owner===getSupabaseReadIdentityScope() && canOpenAgMetricShippingBoard();
    agMetricShippingBoardMounts.set(host,state);
    host.onclick=event=>handleAgMetricShippingBoardClick(event,state);
    if (tab==='order-pulling') host.onchange=event=>handleWingdingSelection(state,event.target);
    state.filter.onchange=()=>mountAgMetricShippingBoard(host,tab,state.filter.value);
    void loadAgMetricShippingBoard(state);
}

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
    unmountAgMetricShippingBoard(host);
    cancelDockSetupMount(host);
}

function cancelDockSetupMount(host) {
    const state=host && dockSetupMounts.get(host);
    if (!state) return;
    state.controller.abort('view_navigation');
    state.rows=[];
    dockSetupMounts.delete(host);
    if (!host.querySelector('[data-setup-list]')) return;
    host.onsubmit=null;
    host.replaceChildren();
}

function renderShippingDocksTab() {
    if (!nativeAuthSessionActive || !canAccessView('docks')) return '';
    return '<button type="button" '+buildFastInvokeAttrs('switchView',['docks'],'Open Docks')+'>Docks</button>';
}

function paintRegionalShippingTab(root,tab) {
    const controls=root.querySelector('nav');
    const panel=root.querySelector('[data-regional-setup]');
    const setup=canOpenAgMetricTraffic('setup');
    controls.innerHTML=(setup?renderCompactToolbarButton('data-shipping-action','dock-setup','Dock Set Up',tab==='dock-setup'):'')
        +renderAgMetricShippingBoardTabs(tab)+renderShippingDocksTab();
    unmountAgMetricShippingBoard(panel);
    cancelDockSetupMount(panel);
    panel.replaceChildren();
    if (tab==='dock-setup' && setup) mountAgMetricDockSetup(panel,count=>{
        controls.querySelector('[data-shipping-action="dock-setup"]').textContent='Dock Set Up ('+count+')';
    });
    if (isAgMetricShippingBoardTab(tab)) mountAgMetricShippingBoard(panel,tab);
}

/** @param {HTMLElement} root Shipping view. @returns {boolean} Whether the signed regional Shipping view opened. */
function renderAgMetricRegionalShipping(root) {
    const setup=canOpenAgMetricTraffic('setup'),board=canOpenAgMetricShippingBoard();
    if (!setup && !board) return false;
    if (getBloomscapesFarm()==='60-HL') return renderTrafficNonShipping(root);
    if (root.querySelector('[data-regional-setup]')) return true;
    root.innerHTML='<section class="traffic-panel"><nav aria-label="Shipping views"></nav><div data-regional-setup></div></section>';
    root.onclick=event=>{
        const tab=event.target.closest('nav [data-shipping-action]')?.dataset.shippingAction;
        if (tab) paintRegionalShippingTab(root,tab);
    };
    paintRegionalShippingTab(root,setup?'dock-setup':'order-pulling');
    return true;
}

/** @param {HTMLElement} root Shipping view. @param {object} state Current visit. @param {number} count Active loads.
 * @returns {void} Renders the existing Shipping and Dock Set Up controls. */
function paintPhShippingToolbar(root,state,count) {
    const toolbar = root.querySelector('[data-shipping-tools]');
    let buttons = '';
    if (state.manager) {
        const queueLabel=usesScopedProductionSoc() ? 'Shipping Queue' : 'Active Loads';
        buttons = state.selected && state.tab === 'loads' ? renderCompactToolbarButton('data-shipping-action','back','← All Active Loads ('+count+')')
            : renderCompactToolbarButton('data-shipping-action','loads',queueLabel+' ('+count+')',state.tab === 'loads')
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
    const docks=usesScopedProductionSoc() ? renderShippingDocksTab() : '';
    toolbar.innerHTML = buttons+renderAgMetricShippingBoardTabs(state.tab)+docks;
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

/** @param {string} label Caption. @param {string} field Action. @param {string} value Payload. @returns {string} Control. */
function shippingButton(label,field,value='Y') {
    return `<button type="button" data-ship="${field}" data-value="${esc(String(value))}">${esc(label)}</button>`;
}

function shippingInput(row,field,label,type='text') {
    const value=row[shippingFieldOwner(field)][field] || '';
    return `<label>${esc(label)}<input type="${type}" data-edit="${field}" value="${esc(value)}" maxlength="300">
        ${shippingButton('Save '+label,field,'')}</label>`;
}

function shippingToggle(row,key,label) {
    const set=row[shippingFieldOwner(key)][key]==='Y';
    return shippingButton(label+(set?' ✓':' · Pending'),key,set?'N':'Y');
}

function shippingStamp(row,key,label) {
    const at=row[shippingFieldOwner(key)][key];
    return at ? `<span>${esc(label)} · ${esc(new Date(at).toLocaleString())}</span>` : shippingButton(label,key);
}

function shippingPtrPanel(row) {
    const l=row.load;
    const next=l.ptr==='In Review'?'Set Complete':'In Review';
    const delta=Number(l.final || 0)-Number(l.early || 0);
    return shippingInput(row,'dock','Dock #','number')+shippingToggle(row,'keyed','InSight Dock Keyed')
        +['Original Load','Add-On','Added Drop'].map(batch=>shippingButton(batch,'batch',batch)).join('')
        +shippingInput(row,'set','Set #')+shippingInput(row,'initials','Reviewer initials')+shippingInput(row,'dot','DOT #')
        +shippingInput(row,'early','Early tags','number')+shippingInput(row,'final','Final tags','number')
        +`<b>Print delta ${delta>0?'+':''}${delta} · Review ${shippingElapsed(l.reviewAt,l.finished)}</b>`
        +(l.ptr==='Set Complete'?'':shippingButton(next,'ptr',next))
        +shippingInput(row,'checker','Checker')+shippingInput(row,'inspector','Inspector')+shippingInput(row,'puller','Puller')
        +shippingButton('Assign me as Checker','checker',currentUser);
}

function shippingTags(row) {
    const w=row.work;
    const tag=w.scan || w.range?.split('-')[0] || row.tag || '';
    return shippingInput(row,'range','Tag range (start-end)')+shippingInput(row,'scan','Scan or enter tag')
        +shippingButton('Missing Tag '+tag,'missing',tag)+shippingButton('Returned Tag '+tag,'returned',tag)
        +(w.missing?`<strong>Missing #${esc(w.missing)}</strong>`:'');
}

function shippingLine(row,stage) {
    const info=`<h4>${esc(row.item)} · ${esc(row.name || '')} · ${esc(row.loc || 'No location')} · Qty ${esc(row.qty || '0')}</h4>
        <p>EVAL: ${esc(row.owner || 'Unassigned')} · ${row.verified?'VERIFIED':'Unchecked'} · ${row.inspected?'Inspected':'Awaiting inspection'}
        ${row.esp && !row.closed?' · SUSPEND':''} ${row.work.help==='Y'?' · Maintenance / Need Help':''}
        ${esc(row.externalIssue || row.work.issue || '')}</p>`;
    let actions='';
    if (stage===1 || stage===2) actions=shippingTags(row);
    if (stage===2) actions+=shippingButton('Location Change','location')+shippingInput(row,'checkedQty','Qty Checked','number')
        +shippingInput(row,'issue','Issue')+shippingToggle(row,'help','Maintenance / Need Help')
        +(row.verified?'':shippingButton('VERIFIED','verified'))+(row.inspected?'':shippingButton('INSPECT','inspected'))
        +shippingButton('FLAG ISSUE','focusIssue');
    if (stage===4) actions=shippingInput(row,'pickQty','Pick quantity','number')+shippingToggle(row,'backorder','Backorder')
        +shippingToggle(row,'removed','Removed line')+shippingToggle(row,'consult','Consult Verifier')
        +(row.valid?'':'<strong>Check inventory location before closeout</strong>');
    return `<article data-shipping-row="${esc(row.id)}">${info}<div class="ship-actions">${actions}</div></article>`;
}

function shippingDropActions(row,stage) {
    if (stage===1) return shippingStamp(row,'ready','Tag Hut Ready')+shippingStamp(row,'arrived','Truck Arrived');
    if (stage===2) return shippingStamp(row,'checking','Checking Started')+shippingStamp(row,'checked','Checking Complete')
        +shippingInput(row,'rackType','Rack type')+shippingInput(row,'shelves','Shelf configuration')
        +shippingInput(row,'racks','Customer racks','number')+shippingStamp(row,'approved','Inspector Final Approval');
    if (stage===3) return shippingStamp(row,'loading','Loading Started')+shippingStamp(row,'loaded','Loading Complete')
        +'<label>Supervisor override reason<input data-override maxlength="300"></label>';
    if (stage===4) return shippingInput(row,'added','Added line · item, location, qty')+shippingToggle(row,'freight','InSight Freight')
        +shippingToggle(row,'charge','Charge')+shippingToggle(row,'printed','Receipt Printed')+shippingStamp(row,'confirmed','Pick Confirm');
    return '';
}

function shippingHistoryPanel(state,rows) {
    if (!rows.some(r=>r.id===state.target)) return '';
    const entries=state.history.map(h=>`<li>${esc(new Date(h.changed_at).toLocaleString())} · ${esc(h.actor)} · ${esc(h.stage)}
        · ${esc(h.field)} · ${esc(h.old_value || '—')} → ${esc(h.new_value)} ${esc(h.note)}</li>`);
    const more=entries.length===50?shippingButton('Older changes','history',state.history.at(-1).id):'';
    return `<ol>${entries.join('') || '<li>No changes yet</li>'}</ol>${more}`;
}

function shippingDropCard(state,rows) {
    const {first,owners,esp,missing}=shippingSummary(rows);
    const d=first.drop;
    const hold=rows.some(r=>shippingBlocked(r) || !r.verified || !r.inspected) || !d.approved;
    const racks=[d.rackType,d.shelves,d.racks].filter(Boolean).join(' · ');
    const lines=state.stage ? rows.filter(row=>shippingFind(row,state.query)).map(row=>shippingLine(row,state.stage)).join(''):'';
    return `<section data-shipping-row="${esc(first.id)}">
      <h3>Drop ${esc(first.stop)} · ${esc(first.customer || '')} · ${hold?'Hold':d.loaded?'Loaded':'Ready to load'}</h3>
      ${shippingButton('Checker Copy · Suspend '+esp+' · Missing '+missing+' · EVAL: '+(owners.join(', ') || 'Unassigned'),'checkerCopy')}
      <p>${esc(racks)} · Inspector ${d.approved?'approved':'pending'} · Checking ${shippingElapsed(d.checking,d.checked)} · Loading ${shippingElapsed(d.loading,d.loaded)}</p>
      <div class="ship-actions">${shippingDropActions(first,state.stage)}${shippingButton('Change History','history','')}</div>
      ${shippingHistoryPanel(state,rows)}${lines}</section>`;
}

/** @param {object} state Visit. @param {object} group Trip. @returns {string} Load summary. */
function shippingLoadCard(state,group) {
    const {first:r,load:l,owners,esp,missing,dock,pending,done,stops,phase}=group;
    const open=state.selected===r.trip && state.stage!==5;
    const drops=open?[...stops.values()].map(rows=>shippingDropCard(state,rows)).join(''):'';
    const fields=open && !state.stage ? shippingPtrPanel(r):'';
    const status=done===stops.size?'Traffic':shippingPhases[phase];
    const alerts=group.rows.some(row=>row.work.help==='Y' || row.work.issue || row.externalIssue)?' · NEEDS HELP':'';
    const waits=shippingElapsed(l.ready,l.arrived);
    return `<section data-shipping-row="${esc(r.id)}">
      <h3>${esc(r.trip)} · <mark class="${pending?'new-dock':''}">Dock ${esc(dock)}</mark> · ${done}/${stops.size} drops · ${esc(status)}</h3>
      <b>${esc(l.batch || 'Original Load')} · ${esc(l.ptr || 'Ready for PTR · Pending Review')} ${group.rows.some(x=>x.credit)?' · CREDIT HOLD':''}</b>
      <p>Puller ${esc(l.puller || '—')} · Checker ${esc(l.checker || r.team.checker || '—')} · Inspector ${esc(l.inspector || r.team.inspector || '—')}</p>
      <p>Truck ${shippingElapsed(l.arrived)} · Loading ${shippingElapsed(r.drop.loading,r.drop.loaded)} · Tag Hut wait ${waits}${alerts} · Suspend ${esp} · Missing ${missing} · EVAL: ${esc(owners.join(', ') || 'Unassigned')}</p>
      ${state.stage===5?'':shippingButton(open?'Close trip':'Open trip','trip')+shippingButton('Checker Copy','checkerCopy')}
      <div class="ship-actions">${fields}</div>${drops}</section>`;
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
