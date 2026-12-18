const trafficDockStatuses = {
    SCHEDULED:'Scheduled',CHECKED_IN:'Checked In',TRAILER_DROPPED:'Trailer Dropped',
    AT_DOCK_LOADING:'At Dock / Loading',LOADED_READY:'Loaded / Ready',DEPARTED:'Departed',HOLD:'Hold'
};

function trafficCheckinOptions(choices,selected) {
    return Object.entries(choices).map(([key,label])=>'<option value="'+key+'"'+(selected===key?' selected':'')+'>'+label+'</option>').join('');
}

function trafficCheckinMarkup(row) {
    return '<form method="dialog"><h2>Check In Driver / Trailer</h2><label>Trip <input name="trip_number" required maxlength="80" value="'+pullHtml(row.trip_number)+'"></label>'+
        '<label>Dock # <input name="dock_number" inputmode="numeric" pattern="[1-9][0-9]{0,3}" value="'+pullHtml(row.dock_number)+'"></label>'+
        '<label>Check-in type <select name="checkin_type">'+trafficCheckinOptions({DRIVER:'Driver',TRAILER:'Trailer Drop',BOTH:'Driver and Trailer'},row.checkin_type)+'</select></label>'+
        '<label>Status <select name="dock_status">'+trafficCheckinOptions(trafficDockStatuses,row.dock_status || 'CHECKED_IN')+'</select></label>'+
        '<label>Driver Name <input name="driver_name" maxlength="120" value="'+pullHtml(row.driver_name)+'"></label>'+
        '<label>Phone <input name="driver_phone" type="tel" maxlength="40" value="'+pullHtml(row.driver_phone)+'"></label>'+
        '<label>Carrier <input name="carrier_name" maxlength="120" value="'+pullHtml(row.carrier_name)+'"></label>'+
        '<label>Trailer # <input name="trailer_number" maxlength="40" value="'+pullHtml(row.trailer_number)+'"></label>'+
        '<output role="status"></output><div class="traffic-actions"><button type="submit">Save check-in</button>'+
        '<button type="button" data-traffic-cancel>Cancel</button></div></form>';
}

function trafficDockStatusCard(row,index) {
    return '<article class="traffic-card"><header><strong>Trip '+pullHtml(row.trip_number)+'</strong> · '+(row.dock_number?'Dock '+pullHtml(row.dock_number):'No dock assigned')+
        ' <span class="traffic-pill">'+pullHtml(trafficDockStatuses[row.dock_status] || 'Scheduled')+'</span></header>'+
        '<p>'+[row.driver_name,row.carrier_name,row.trailer_number].filter(Boolean).map(pullHtml).join(' · ')+'</p>'+
        '<button type="button" data-traffic-checkin="'+index+'">Check-in / status</button></article>';
}

async function submitTrafficCheckin(event,dialog,scope,current,refresh) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    if (button.disabled || !current()) return;
    const {trip_number,...payload} = Object.fromEntries(new FormData(form));
    button.disabled = true;
    try {
        await saveTrafficCheckin(scope,trip_number.trim(),payload);
        if (!current()) return;
        dialog.close();
        refresh();
    } catch (error) {
        if (current()) form.querySelector('output').textContent = error.message || 'The check-in could not be saved.';
    } finally {
        button.disabled = false;
    }
}

/** @param {HTMLElement} host Traffic board. @param {object[]} rows Signed trips. @param {object} scope Farm scope.
 * @param {Function} current Current route fence. @param {Function} refresh Reloads the active board. @returns {void} */
function renderTrafficDockStatusPanel(host,rows,scope,current,refresh) {
    host.innerHTML = '<p role="status"></p><button type="button" data-traffic-checkin="-1">+ Check In Driver / Trailer</button>'+
        (rows.length ? rows.map(trafficDockStatusCard).join('') : '<p>No active trips or docks for '+pullHtml(scope.farm)+'.</p>')+
        '<dialog class="traffic-dialog" aria-label="Check In Driver / Trailer"></dialog>';
    const dialog = host.querySelector('dialog');
    host.onclick = event=>{
        const button = event.target.closest('[data-traffic-checkin]');
        if (!button || !current()) return;
        dialog.innerHTML = trafficCheckinMarkup(rows[Number(button.dataset.trafficCheckin)] || {});
        dialog.querySelector('[data-traffic-cancel]').onclick = () => dialog.close();
        dialog.querySelector('form').onsubmit = event=>void submitTrafficCheckin(event,dialog,scope,current,refresh);
        dialog.showModal();
    };
}

function trafficCheckerItem(item) {
    const identity = [item.itemcode,item.commonname,item.container].filter(Boolean).map(pullHtml).join(' · ');
    const restriction = item.restriction && !['N','false','0'].includes(item.restriction);
    return '<li>'+identity+' · Qty '+pullHtml(item.quantity ?? '—')+
        (restriction?'<span class="traffic-alert"> STATE RESTRICTION</span>':'')+'</li>';
}

function trafficCheckerDrop(drop) {
    return '<details class="traffic-card"><summary>Drop '+pullHtml(drop.drop_number)+' · '+pullHtml(drop.rows)+' rows · Weight '+
        pullHtml(drop.drop_weight ?? 'Unavailable')+'</summary><ul>'+(drop.items || []).map(trafficCheckerItem).join('')+'</ul></details>';
}

function trafficCheckerPacket(row,index) {
    return '<article class="traffic-card"><h2>Trip '+pullHtml(row.trip_number)+' · Dock '+pullHtml(row.dock_number)+'</h2>'+
        '<p>Checker '+pullHtml(row.checker || 'Unassigned')+' · Inspector '+pullHtml(row.inspector || 'Unassigned')+
        ' · Mistake Guy '+pullHtml(row.mistake_guy || 'Unassigned')+'</p>'+
        '<p>'+pullHtml(row.total_drops)+' drops · '+pullHtml(row.total_rows)+' rows · Trip Weight '+pullHtml(row.total_weight ?? 'Unavailable')+
        (row.state_restriction_count?'<strong class="traffic-alert"> STATE RESTRICTION</strong>':'')+'</p>'+
        (row.drops || []).map(trafficCheckerDrop).join('')+'<div class="traffic-actions">'+
        '<button type="button" data-traffic-print>Print trip</button>'+
        (row.traffic_status==='RELEASED'?'<span class="traffic-pill">Released</span>'
            :'<button type="button" data-traffic-release="'+index+'">Mark Verified &amp; Release Truck</button>')+'</div></article>';
}

function printTrafficCheckerPacket(article) {
    const opened = [...article.querySelectorAll('details:not([open])')];
    for (const section of opened) section.open = true;
    article.setAttribute('data-traffic-printing','');
    try { window.print(); }
    finally {
        article.removeAttribute('data-traffic-printing');
        for (const section of opened) section.open = false;
    }
}

async function releaseTrafficPacket(host,button,row,scope,current,refresh) {
    button.disabled = true;
    try {
        await releaseTrafficCheckerCopy(scope,row.trip_number,row.dock_number);
        if (current()) refresh();
    } catch (error) {
        if (current()) host.querySelector('[role="status"]').textContent = error.message || 'The truck release could not be saved.';
    } finally {
        button.disabled = false;
    }
}

/** @param {HTMLElement} host Truck release receipts. @param {object[]} rows Signed packets. @param {object} scope Farm scope.
 * @param {Function} current Current route fence. @param {Function} refresh Reloads the active board. @returns {void} */
function renderTrafficCheckerCopyPanel(host,rows,scope,current,refresh) {
    host.innerHTML = '<p role="status"></p>'+(rows.length?rows.map(trafficCheckerPacket).join(''):'<p>No truck releases received for '+pullHtml(scope.farm)+'.</p>');
    host.onclick = event=>{
        if (!current()) return;
        const print = event.target.closest('[data-traffic-print]');
        if (print) return printTrafficCheckerPacket(print.closest('article'));
        const release = event.target.closest('[data-traffic-release]');
        if (!release || release.disabled) return;
        const row = rows[Number(release.dataset.trafficRelease)];
        if (row) void releaseTrafficPacket(host,release,row,scope,current,refresh);
    };
}

const trafficEntryRoles = new Set(['super-admin','admin','manager','traffic','shipping']);
let trafficGrant;
let trafficGrantFlight;
let trafficPanel;

function trafficSessionKey() {
    return nativeAuthSessionActive && nativeAuthProfile?.id && !borrowedHelpPreview() && usesScopedProductionSoc()
        ? getSupabaseReadIdentityScope() : '';
}

/** @param {string} [key] Workspace capability. @returns {boolean} Whether to show the signed workspace entry. */
function canOpenAgMetricTraffic(key = 'traffic') {
    const owner = trafficSessionKey();
    if (!owner) return false;
    const farm = getBloomscapesFarm();
    if (trafficGrant?.owner === owner && (trafficGrant.farm === farm || farm === '60-HL')) return trafficGrant[key] === true;
    return trafficEntryRoles.has(nativeAuthProfile.role);
}

/** @returns {Promise<void>|undefined} Coalesced refresh of the current signed Traffic grant. */
function refreshAgMetricTrafficGrant() {
    const owner = trafficSessionKey();
    const farm = getBloomscapesFarm();
    if (!owner || !farmShippingConfig(farm) || (trafficGrant?.owner === owner && trafficGrant.farm === farm)) return;
    if (trafficGrantFlight?.owner === owner && trafficGrantFlight.farm === farm) return trafficGrantFlight.promise;
    const flight = {owner,farm};
    trafficGrantFlight = flight;
    flight.promise = loadTrafficNavigationGrant(flight);
    return flight.promise;
}

async function loadTrafficNavigationGrant(flight) {
    try {
        const scope = await openTrafficServiceScope(flight.farm);
        if (!scope) return;
        const grant = await readTrafficAccess(scope);
        if (trafficGrantFlight !== flight || flight.owner !== trafficSessionKey() || flight.farm !== getBloomscapesFarm()) return;
        trafficGrant = {...grant,owner:flight.owner,farm:flight.farm};
        syncRoleAccessUi(getRoleAccessState());
    } catch (error) {
        if (trafficGrantFlight === flight && flight.farm === getBloomscapesFarm() && error.name !== 'AbortError') {
            globalThis.GncRuntimeWatchdog?.capture?.(error,{rpcName:'get_traffic_access_v1'});
        }
    } finally {
        if (trafficGrantFlight === flight) trafficGrantFlight = null;
    }
}

/** @param {HTMLElement} host Shipping or Traffic panel. @returns {boolean} Whether the HL notice was rendered. */
function renderTrafficNonShipping(host) {
    if (getBloomscapesFarm() !== '60-HL') return false;
    const choices = shippingFarmCodes().filter(farm=>getBloomscapesAllowedFarms().includes(farm));
    host.innerHTML = '<section class="traffic-panel"><p>60-HL · HL, OK (Farm 60) does not ship customer trucks directly. Switch to 10-PH, 20-TX, or 40-NC to manage Docks, Dock Set Up, and Traffic.</p>'+
        '<div class="traffic-actions">'+choices.map(farm=>'<button type="button" data-traffic-farm="'+farm+'">'+farm+'</button>').join('')+'</div></section>';
    host.querySelector('[data-traffic-farm]')?.parentElement.addEventListener('click',event=>{
        const farm = event.target.closest('[data-traffic-farm]')?.dataset.trafficFarm;
        const select = document.getElementById('bloomscapes-farm-selector');
        if (!select || !choices.includes(farm)) return;
        select.value = farm;
        changeBloomscapesFarmSelection(select);
    });
    return true;
}

function trafficPanelState(host,view) {
    const owner = trafficSessionKey();
    const farm = getBloomscapesFarm();
    const state = {host,view,owner,farm,controller:new AbortController()};
    state.current = () => host.isConnected && trafficPanel === state && owner === trafficSessionKey()
        && farm === getBloomscapesFarm() && getCurrentVisibleViewId() === 'traffic';
    return state;
}

async function loadTrafficPanel(state) {
    if (state.pending || !state.current()) return;
    const host = state.host;
    state.pending = true;
    try {
        const scope = await openTrafficServiceScope(state.farm);
        if (!scope || !state.current()) return;
        await refreshAgMetricTrafficGrant();
        if (!state.current()) return;
        if (trafficGrant?.owner !== state.owner || trafficGrant.farm !== state.farm || !trafficGrant.traffic) {
            host.textContent = 'Traffic access is unavailable.';
            return;
        }
        const result = await readTrafficWorkspace(scope,state.view,{signal:state.controller.signal});
        if (!state.current()) return;
        const current = ()=>state.current();
        const refresh = ()=>void loadTrafficPanel(state);
        renderTrafficDockStatusPanel(host,result.rows,scope,current,refresh);
        mountTruckReleases(host,state,scope,refresh);
    } catch (error) {
        if (state.current() && error.name !== 'AbortError') {
            const status = host.querySelector('[role="status"]');
            if (status) status.textContent = 'Traffic could not refresh. Try Refresh again.';
        }
    } finally {
        state.pending = false;
    }
}

/** @param {HTMLElement} host Dock status. @param {object} state Active visit. @param {object} scope Signed traffic scope.
 * @param {Function} refresh Refresh status. @returns {void} Keep truck release receipts available on demand. */
function mountTruckReleases(host,state,scope,refresh) {
    const section = document.createElement('details');
    section.innerHTML = '<summary>Truck releases</summary><div role="status">Loading releases…</div>';
    host.append(section);
    const current = ()=>state.current() && section.isConnected;
    section.ontoggle = async ()=>{
        if (!section.open || !current()) return;
        section.ontoggle = null;
        const target = section.lastElementChild;
        try {
            const result = await readTrafficWorkspace(scope,'checker',{signal:state.controller.signal});
            if (current()) renderTrafficCheckerCopyPanel(target,result.rows,scope,current,refresh);
        } catch (error) {
            if (current()) target.textContent = error.message || 'Refresh to retry truck releases.';
        }
    };
}

/** @returns {boolean} Whether the selected Traffic workspace mounted. */
function renderAgMetricTraffic() {
    const root = document.getElementById('view-traffic');
    if (!root || getCurrentVisibleViewId() !== 'traffic') return false;
    trafficPanel?.controller.abort('view_navigation');
    trafficPanel = null;
    if (renderTrafficNonShipping(root)) return true;
    root.innerHTML = '<section class="traffic-panel"><nav class="traffic-actions" aria-label="Traffic views">'+
        '<button type="button" data-traffic-tab="docks" aria-pressed="true">Dock Status</button>'+
        '<button type="button" data-traffic-refresh>Refresh</button></nav><section data-traffic-board><p role="status">Loading Traffic…</p></section></section>';
    const panel = trafficPanelState(root.querySelector('[data-traffic-board]'),'docks');
    trafficPanel = panel;
    root.querySelector('[data-traffic-tab]').onclick = () => void loadTrafficPanel(panel);
    root.querySelector('[data-traffic-refresh]').onclick = () => void loadTrafficPanel(panel);
    void loadTrafficPanel(panel);
    return true;
}

/** @param {string} view Newly mounted route. @returns {void} Cancels obsolete Traffic reads. */
function cancelAgMetricTrafficOnExit(view) {
    if (view === 'traffic' || !trafficPanel) return;
    trafficPanel.controller.abort('view_navigation');
    trafficPanel.host.closest('#view-traffic')?.replaceChildren();
    trafficPanel = null;
}

if (typeof window !== 'undefined') window.addEventListener('bloomscapes-farm-ready',()=>{
    void refreshAgMetricTrafficGrant();
    if (getCurrentVisibleViewId() === 'shipping') renderPhShipping(true);
    else renderAgMetricTraffic();
});

const bloomscapesDockProgressFlights = new Map();

/** @param {object} row Visible SOC line. @returns {string} Physical order identity independent of inventory evidence. */
function dockStageUid(row) {
    return String(row?.UNIQUE_ID || row?.unique_id || '').trim();
}

/** @returns {boolean} Whether this signed operator has Docks oversight. */
function dockStageAdmin() {
    return currentUser === 'dylan_collyge' || /^(super[-_ ]?admin|admin|administrator)$/i.test(nativeAuthProfile?.role);
}

/** @param {object} row Current SOC order. @returns {boolean} Whether the order is awaiting release. */
function dockStageSuspended(row) {
    if (row.__dockChoosingLocation) return true;
    const receipt=typeof shippingReceiptFor==='function' && shippingReceiptFor(row);
    if (receipt?.closed || row.suspend_completed || row.SUSPEND_COMPLETED) return false;
    if (typeof suspendTagInventory!=='undefined' && suspendTagInventory?.length) {
        const tag = getDockSuspendDcSourceRowLookup(suspendTagInventory).get(dockStageUid(row));
        if (tag && !isPhysicalSuspendTagClosed(tag) && isDockSuspendDcRequestSource(tag)) return true;
    }
    const state = String(row.SUSPEND_CANDIDATE_STATE || row.suspend_candidate_state || '').toLowerCase();
    if (['approved','fulfilled'].includes(state)) return false;
    if (/^(esp|suspend(ed)?)$/i.test(String(row.SUSPEND || row.suspend || '').trim())) return true;
    return String(row.LOCATIONCODE || row.locationcode || '').trim()==='0.00.111'
        && !(row.DATE_COMPLETED || row.date_completed);
}

/** @param {object} row Live order. @param {string} stage Selected operation. @returns {string} Confirmation text. */
function dockStageMessage(row,stage) {
    const dock = row.DOCK_NUM || row.dock_num || row.DOCK || row.dock;
    const drop = row.STOPNUMBER ?? row.stopnumber ?? row.DROP_NUMBER ?? row.drop_number;
    const name = row.COMMONNAME || row.commonname || '';
    const size = row.CONTSIZE || row.contsize || row.PRINTEDCONTAINERCODE || row.printedcontainercode || '';
    const qty = row.QTYORDERED ?? row.qtyordered ?? row.QUANTITYORDERED ?? row.quantityordered ?? row.order_qty;
    const verb = stage==='checker' ? 'verifying' : 'inspecting';
    return `By clicking OK, you are ${verb} that on Dock ${dock}, Drop ${drop} you have ${name} ${size} (Qty: ${qty}).`;
}

/** @param {string} message Exact order summary. @returns {Promise<boolean>} Only OK authorizes a write. */
function askDockStage(message) {
    const dialog = document.createElement('dialog');
    dialog.className = 'm-auto max-w-sm rounded-2xl bg-emerald-950 p-6 text-white shadow-xl';
    dialog.setAttribute('aria-label','Confirm Dock order');
    dialog.innerHTML = '<p class="font-bold"></p><form method="dialog" class="mt-5 flex justify-end gap-4">'
        + '<button value="cancel" autofocus>Cancel</button>'
        + '<button class="rounded-lg bg-emerald-700 px-5 py-2 text-white" value="ok">OK</button></form>';
    dialog.querySelector('p').textContent = message;
    document.body.append(dialog);
    return new Promise(resolve=>{
        dialog.addEventListener('close',()=>{
            dialog.remove();
            resolve(dialog.returnValue==='ok');
        },{once:true});
        dialog.showModal();
    });
}

/** @param {object} row Order. @param {string} stage Selected stage. @returns {Promise<object|null>} Revalidated order. */
async function confirmDockStage(row,stage) {
    const message = dockStageMessage(row,stage);
    const owner = getSupabaseReadIdentityScope();
    const farm = getBloomscapesFarm();
    if (!await askDockStage(message)) return null;
    if (owner!==getSupabaseReadIdentityScope() || farm!==getBloomscapesFarm()) {
        explainDockBlock('Account or farm changed. Review the current order.');
        return null;
    }
    if (!requireCurrentDocksWriteProof()) return null;
    const current = getBloomscapesDockBrowseSource().find(item=>dockStageUid(item)===dockStageUid(row));
    const reason = dockStageBlock(current,stage,false);
    if (reason || dockStageMessage(current,stage)!==message) {
        explainDockBlock(reason || 'Review the current Dock order before confirming.');
        return null;
    }
    return current;
}

/** @param {object} row SOC line. @param {string} stage Requested stage. @param {boolean} visibilityOnly Include locked rows in work lists. @returns {string} Empty when eligible. */
function dockStageBlock(row,stage,visibilityOnly) {
    const id = dockStageUid(row);
    if (!id) return 'The order is no longer on this Dock. Refresh the drop.';
    if (isBloomscapesDriveTour() || borrowedHelpPreview()) return 'Preview is view only. Return to your own account.';
    const matrix = resolveUserAccessMatrix(currentUser);
    if (!visibilityOnly && ['VIEW_ONLY','HIDDEN'].includes(matrix?.module_access?.docks)) return 'Your Docks access is view only.';
    if (!visibilityOnly && dockStageSuspended(row)) return 'Complete the Suspend tag before changing Dock progress.';
    const progress = getDockItemProgress(id);
    if (progress[stage]) return stage === 'checker' ? 'Already verified.' : 'Already inspected.';
    if (pullOrderCanceled(row)) return 'This order is canceled.';
    if (/^(complete[d]?|deleted)$/i.test(row.STATUS || row.status || '')) return 'This order is closed.';
    const saved=typeof shippingReceiptFor==='function' && shippingReceiptFor(row);
    if (stage!=='flag' && saved && shippingBlocked(saved)) return 'Resolve the active Shipping hold first.';
    if (getDockIssueStatus(id)?.issueState === 'open') return 'Resolve the open issue before continuing.';
    if (stage === 'inspector' && !progress.checker) return 'Verify this order first.';
    if (!usesScopedProductionSoc()) return canCurrentUserMarkDockStage(row,stage) ? '' : 'You cannot edit this stage.';
    if (!bloomscapesFarmRowIsVisible(row)) return 'This order is outside the active farm.';
    const state = currentDockPipelineState();
    if (dockStageAdmin() || matrix?.edit_any_row === 'Y') return '';
    if (state.work?.[id] === stage && !saved?.load?.[stage]) return '';
    const team = getDockTeamInfo(row.TRIPNUMBER || row.tripnumber);
    const assigned=saved?.load?.checker || team.checker;
    if (['checker','flag'].includes(stage) && assigned && isAssignedToCurrentUser(assigned)) return '';
    if (['inspector','flag'].includes(stage) && saved?.load?.inspector===currentUser) return '';
    if (state.work && stage==='inspector') return 'This stage is outside your current Dock assignment.';
    if (stage==='checker' && team.inspector && isAssignedToCurrentUser(team.inspector)) return '';
    const owner = saved?.load?.[stage] || team[stage] || (stage === 'checker' && (row.ASSIGNEDTO || row.assignedto || row.assigned_to));
    return owner && isAssignedToCurrentUser(owner) ? '' : 'You are not assigned as '+stage+' for this order.';
}

/** @param {object} row SOC line. @param {string} stage Requested operation. @param {boolean} [visibilityOnly] Include suspended work. @returns {boolean} Stage access. */
function dockStageAllowed(row,stage,visibilityOnly=false) {
    return !dockStageBlock(row,stage,visibilityOnly);
}

/** @param {string} uid Order identity. @returns {string} Account and farm scoped single-flight key. */
function dockFlightKey(uid) {
    return JSON.stringify([getSupabaseReadIdentityScope(),getBloomscapesFarm(),uid]);
}

/** @param {string} uid Order identity. @returns {object} Display only. Pending checks never grant permission to inspect or load. */
function dockDisplayProgress(uid) {
    const progress = getDockItemProgress(uid);
    const pending = bloomscapesDockProgressFlights.get(dockFlightKey(uid));
    return pending ? {...progress,[pending]:true,pending} : progress;
}

/** @returns {void} Refreshes role-scoped queues after a durable transition. */
function invalidateDockStagePages() {
    const state = currentDockPipelineState();
    state.pages.clear();
    state.work = null;
    state.meta = null;
    state.page = null;
    state.offset = 0;
    signalProductionLiveSync('dock-pipeline-receipt',0);
}

let dockNoticeSequence = 0;

/** @param {string} message Actionable reason. @param {boolean} [failure] Unconfirmed write. @returns {false} Leave the current drop open. */
function explainDockBlock(message,failure=false) {
    const fingerprint = 'dock-action-' + ++dockNoticeSequence;
    showToast('Dock progress',message,true,{fingerprint,requestInputGuidance:!failure});
    return false;
}

/** @param {string} uid Order identity. @param {string} type Docks command. @returns {Promise<boolean>} Stay on the card. */
async function toggleDockItemState(uid,type) {
    const key = dockFlightKey(uid);
    if (bloomscapesDockProgressFlights.has(key)) return explainDockBlock('This order already has a change in progress.');
    const stage = type;
    if (!['checker','inspector','flag'].includes(stage)) return explainDockBlock('Unknown Dock action. Refresh the drop.');
    bloomscapesDockProgressFlights.set(key,null);
    try {
        const row = getBloomscapesDockBrowseSource().find(item=>dockStageUid(item) === uid);
        const reason = dockStageBlock(row,stage,false);
        if (reason) return explainDockBlock(reason);
        if (!requireCurrentDocksWriteProof()) return false;
        if (type === 'flag') return openDockItemMistakeModal(row.DOCK_ISSUE_SOURCE_UID || uid);
        const confirmed = await confirmDockStage(row,stage);
        if (!confirmed) return false;
        bloomscapesDockProgressFlights.set(key,stage);
        scheduleDocksRender(0);
        const receipt = usesScopedProductionSoc() && typeof shippingReceiptFor==='function' && shippingReceiptFor(confirmed)
            ? await shippingVerify(confirmed,stage) : await saveBloomscapesDockProgress(confirmed,stage);
        if (key!==dockFlightKey(uid)) return explainDockBlock('Account or farm changed. Review progress on the original Dock.');
        cacheDockItemProgress(uid,normalizeDockItemProgress(receipt));
        invalidateDockStagePages();
        publishPhPullDockStatus(getBloomscapesFarm(),getSupabaseReadIdentityScope(),{kind:'item-progress'});
        markViewDirty('docks');
    } catch (error) {
        if (key===dockFlightKey(uid)) return explainDockBlock(error.message || 'Save failed. Review this order and retry.',true);
        return explainDockBlock('Account or farm changed. Review the original Dock.');
    } finally {
        const pending = bloomscapesDockProgressFlights.get(key);
        bloomscapesDockProgressFlights.delete(key);
        if (pending && key===dockFlightKey(uid)) scheduleDocksRender(16);
    }
    return false;
}

/** @param {object} state Confirmed dock board state. @returns {void} Paints the visible board and refreshes dependent controls. */
function publishBloomscapesDockBoard(state) {
    const viewId = getCurrentVisibleViewId();
    const host = document.getElementById('view-'+viewId);
    if (host && Object.hasOwn(bloomscapesDockWorkspaceTitles,viewId)) paintBloomscapesDocksWorkspace(host,viewId,state);
    if (viewId === 'docks') {
        if (!isDatasetLoaded('soc','full')) invalidateDockWorkflowResolvedState();
        scheduleDocksRender(0,180,true);
    }
    if (viewId === 'request' && activeReqTab === 'suspend-tag') {
        markViewDirty('request');
        scheduleRequestRender(0);
    }
}

/** @returns {object|null} Current account and farm board when available. */
function currentBloomscapesDockBoard() {
    const state = getBloomscapesDockBoardState();
    return isBloomscapesDockStateCurrent(state) ? state.board : null;
}

/** @returns {number} Current board revision or zero before a confirmed board. */
function bloomscapesDockBoardRevision() {
    const state = getBloomscapesDockBoardState();
    return isBloomscapesDockStateCurrent(state) ? state.revision : 0;
}
