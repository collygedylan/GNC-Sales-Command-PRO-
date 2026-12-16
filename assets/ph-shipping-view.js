/**
 * @param {object} fields Display values and prepared card sections.
 * @returns {string} Shared compact order card markup.
 */
function renderBloomscapesOrderCardLayout({name, size, identity, photo, badges, strip, route, metrics, actions, details = ''}) {
    const title = normalizeEscapedDisplayText(String(name || 'Unknown'));
    return `<div class="app-drive-card-grid app-drive-card-grid--no-actions flex-grow">
        <div class="app-drive-card-photo">${photo}</div>
        <div class="app-drive-card-main">
            <div class="app-drive-card-header">
                <div class="app-drive-card-title">${escapeHtml(title)} <span class="app-drive-card-title-size">${escapeHtml(size || '—')}</span></div>
                <div class="app-drive-card-itemcode">${escapeHtml(identity.join(' · '))}</div>
                ${badges}
            </div>
            <div class="app-suspend-tag-order-strip" data-compact-order-strip>${escapeHtml(strip || '')}${route ? `<div class="pull-card-route">${escapeHtml(route)}</div>` : ''}</div>
            <div class="app-drive-card-quantity-band">${metrics}</div>
            ${actions ? `<div class="bloomscapes-order-card-actions">${actions}</div>` : ''}
            ${details}
        </div>
    </div>`;
}

/**
 * @param {object} row Order line.
 * @returns {number|string|null} Ordered quantity as supplied by the source line.
 */
function phShippingOrderedQty(row) {
    return row.orderedqty ?? row.qty_ordered ?? row.quantityordered ?? null;
}

function phShippingTile(label,value,detail = '') {
    return '<div class="ph-shipping-tile"><small>'+esc(label)+'</small><strong>'+esc(String(value))+'</strong>'
        +(detail ? '<span>'+esc(detail)+'</span>' : '')+'</div>';
}

function phTripQuantity(row) {
    return row.trip_total > 1 ? row.pull_qty : phShippingOrderedQty(row);
}

function phShippingTripBadge(row) {
    if (!(row.trip_total > 1 || row.wingdingunits > 650 && row.pull_qty === 1)) return '';
    const title = row.trip_total > 1 ? '🔁 TRIP '+row.trip_index+' OF '+row.trip_total : 'HEAVY HAUL';
    return '<strong class="ph-pull-stop" data-ph-shuttle-trip>'+esc(title+' · PULL QTY '+row.pull_qty
        +' (OF '+phShippingOrderedQty(row)+') · '+Number(row.wingdingunits).toFixed(2)+' / 650 WDU')+'</strong>';
}

/**
 * @param {object} row Physical pull tag.
 * @param {object} state Active team and edit scope.
 * @param {Map} orders Physical lines from this load render.
 * @returns {HTMLElement} Stop card.
 */
function phShippingStopCard(row,state,orders=new Map()) {
    const bay = phQrBayNumber(row.locationcode,row.bay_number);
    const drop = phQrPullDrop(row);
    const destination = drop || formatDockViewDockLabel(row.dock)+' · Drop '+row.stopnumber;
    const name = normalizeEscapedDisplayText(String(row.common_name || row.itemcode || ''));
    const urgent = phPullDockLabel(row.dock_status) === 'Live Driver';
    const release = shippingSuspendReleaseLabel(row);
    const badge = release ? '<strong class="rounded border border-emerald-600 px-2 py-1" data-suspend-released>'+esc(release)+'</strong>' : '';
    const note = [row.spec && 'Spec · '+row.spec,row.pick_note && 'Pick note · '+row.pick_note].filter(Boolean);
    const manual = state.teamOnly && state.edit && row.pull_status === 'claimed' && Number(row.priority) < 5;
    return bloomscapesListNode('<article class="ph-shipping-stop" data-order-pull-tag="'+esc(row.pull_tag_id)+'">'
        +'<header class="app-drive-card-header"><div><b>'+esc([name,row.container_size].filter(Boolean).join(' '))+'</b>'
        +'<small>'+esc([row.itemcode,row.lotcode].filter(Boolean).join(' · '))+'</small></div><aside data-ph-stop-qr></aside></header>'
        +'<div class="ph-shipping-tiles">'+phShippingTile('Location','📍 '+(row.locationcode || '—'),Number(bay)>0 ? 'Bay '+bay : '')
        +phShippingTile('Ordered Qty (Pull)',phTripQuantity(row) ?? '—',String(row.wingdingunits)+' WDU')
        +phShippingTile('Dock / Drop','🚚 '+destination,row.consignee)+'</div>'
        +renderOrderPullLine(orderPullSource(row,orders))
        +badge+phShippingTripBadge(row)+(urgent ? '<b class="ph-live-driver">🚨 LIVE DRIVER</b>' : '')
        +note.map(line=>'<p>'+esc(line)+'</p>').join('')
        +(manual ? '<button type="button" data-pull-action="pull" data-pull-key="'+esc(row.pull_tag_id)+'">✓ Pulled onto Buggy</button>' : '')
        +'</article>');
}

/**
 * @param {object} load Current WingDing load.
 * @returns {number} The load's estimated or recorded WingDing unit total.
 */
function phShippingLoadWdu(load) {
    return load.estimate?.totalWdu ?? Number(load.manifest.reduce((sum,row)=>sum+Number(row.wingdingunits),0).toFixed(3));
}

/**
 * @param {object|null} receipt The current puller's scoped Shipping receipt.
 * @returns {string} The Home shortcut and exact load summary.
 */
function phShippingHomeCard(receipt) {
    const route = receipt?.load_routes?.[receipt.buggy?.buggy_id];
    const manifest = route?.load_manifest || receipt?.rows || [];
    const summary = route ? ' (Unit '+route.unit_number+' · '+manifest.length+' Stops · '+phShippingLoadWdu({manifest})+' / 650 WDU)' : '';
    return `<button type="button" class="home-dashboard-tile" onclick="return switchView('shipping')">${escapeHtml('🚚 Open My WingDing Load'+summary)}</button>`;
}

function phShippingSeriesSummary(series) {
    if (!series) return '';
    return '<small data-ph-shuttle-totals>'+series.trips+' shuttle trips · ⛽ '+series.fuelGal.toFixed(2)
        +' gal · ⏱️ Get '+series.getLoadMin.toFixed(1)+'m · 📦 Unload '+series.unloadMin.toFixed(1)+'m</small>';
}

/**
 * @param {object} load Assigned load.
 * @param {boolean} drill Whether the summary opens a drill-down.
 * @returns {string} Load summary markup.
 */
function phShippingSummary(load,drill = true) {
    const route = load.route;
    const crew = [route.puller_primary,route.puller_helper].filter(Boolean).join(' + ');
    const heading = 'Unit '+(route.unit_number || '—');
    const weight = phShippingLoadWdu(load);
    const total = load.rows.every(row=>phTripQuantity(row) != null)
        ? load.rows.reduce((sum,row)=>sum+Number(phTripQuantity(row)),0) : '—';
    const start = drill ? '<button type="button" data-shipping-load="'+esc(load.id)+'"' : '<header data-ph-load-header="'+esc(load.id)+'"';
    return start+' class="ph-shipping-summary"><span><b>'+esc(heading)+'</b> '+esc(crew)
        +'</span><strong class="ph-shipping-wdu">'+weight+' / 650 WDU</strong><small>'+load.manifest.length+' Stops · Total Qty '+total+'</small>'
        +(phSignedInTripTelemetry() ? (phBuggyMetricPills(load.estimate,2) || '<small>Route estimate unavailable</small>')
            +phShippingSeriesSummary(load.series) : '')
        +(drill ? '<i aria-hidden="true">›</i></button>' : '</header>');
}

/**
 * @param {object} state Team dispatch view.
 * @returns {string} Available unload controls.
 */
function phShippingUnloadMarkup(state) {
    const receipt = state.receipt;
    const groups = orderPullUnloadStops(receipt);
    if (!state.teamOnly || !state.edit || !groups.length) return '';
    const active = activePhQrSession(receipt,receipt.buggy.buggy_id);
    return '<section class="ph-shipping-unload"><b>📦 Ready for dock drop-off</b>'
        +groups.map((group,i)=>'<div>'+esc(phQrPullDrop(group) || formatDockViewDockLabel(group.dock)+' · Drop '+group.stopnumber)
            +' <button type="button" data-pull-action="drop_off" data-pull-key="'+i+'"'
            +(active || groups[i-1]?.dock === group.dock ? ' disabled' : '')+'>Drop Off</button></div>').join('')+'</section>';
}
/** @param {object} state Current Shipping state. @param {boolean} hasRows Whether the active filter matched stops. @returns {string} Load status. */
function phShippingStatus(state,hasRows) {
    if (state.error) return state.error;
    if (!state.receipt && (state.pending || state.openingQueue)) return 'Loading WingDing loads…';
    if (hasRows) return '';
    if (state.filter) return 'No matching loads or stops.';
    return state.teamOnly && !state.receipt?.buggy
        ? 'Standby — No Active WingDing Load Assigned Yet' : 'No active WingDing stops.';
}

/** @param {HTMLElement} root Shipping view. @param {object} state Visit. @param {object} load Selected load.
 * @returns {boolean} Whether the selected load has visible stops. */
function paintPhShippingStops(root,state,load) {
    const list = root.querySelector('[data-shipping-list]');
    const rows = state.filter ? orderPullRows({...state.receipt,rows:load.rows},'all',state.filter) : load.rows;
    root.querySelector('[data-shipping-header]').innerHTML = phShippingSummary(load,false)+phShippingUnloadMarkup(state);
    const orders = orderPullIndex();
    const mount = (section,items)=>mountChunkedList(section,items,row=>phShippingStopCard(row,state,orders));
    const window = phPullLoadWindow(load,rows,mount,state);
    mountBloomscapesScrollWindow(list,window.rows,{size:20,estimate:178,scrollRoot:root.closest('#main-scroll-area'),mount:window.mount});
    return Boolean(rows.length);
}

/** @param {HTMLElement} root Shipping view. @param {object} state Visit. @param {object[]} loads Authorized loads.
 * @returns {boolean} Whether any loads match the active filter. */
function paintPhShippingBoard(root,state,loads) {
    const list = root.querySelector('[data-shipping-list]');
    const filtered = state.filter ? new Set(orderPullRows(state.receipt,'all',state.filter).map(row=>row.buggy_id)) : null;
    const matches = loads.filter(load=>!filtered || filtered.has(load.id)
        || [load.route.unit_number,load.route.puller_primary,load.route.puller_helper].join(' ').toLowerCase().includes(state.filter.toLowerCase()));
    list.innerHTML = matches.map(load=>phShippingSummary(load)).join('');
    return Boolean(matches.length);
}

/** @param {object} line Current order and its signed assignment. @param {object} access Verified workspace grant.
 * @param {string} username Signed puller. @param {object|null} shift Active shift. @returns {Array} Next permitted controls. */
function shippingQueueActions(line,access,username,shift) {
    const assigned=line.assignment;
    if (!assigned) {
        if (!(line.allocated_qty>0)) return [];
        if (access.manager) return [['assign-line','Assign to shift']];
        return shift?.shift_status==='ACTIVE' ? [['claim-line','Claim and start']] : [];
    }
    if (assigned.status==='PULLED' && access.verify) return [['VERIFIED','Confirm physical unload and verify']];
    if (!(access.manager || (shift?.shift_status==='ACTIVE' && assigned.puller_username===username))) return [];
    if (assigned.status==='ASSIGNED') return [['PULLING','Start pulling']];
    return assigned.status==='PULLING' ? [['PULLED','Mark pulled']] : [];
}

/** @param {object[]} rows Confirmed assignments for a shift. @returns {object} Load and piece-work totals. */
function summarizeShippingShift(rows) {
    const totals={occupied:0,pullerPieces:0,helperPieces:0};
    for (const row of rows) {
        if (row.status!=='VERIFIED') totals.occupied+=Number(row.wingding_total)||0;
        if (!['PULLED','VERIFIED'].includes(row.status)) continue;
        const pieces=Number(row.allocated_qty)||0;
        const helper=row.helper_username ? pieces*(Number(row.helper_split_pct)||0)/100 : 0;
        totals.helperPieces+=helper;
        totals.pullerPieces+=pieces-helper;
    }
    return totals;
}

function shippingQuantity(value) {
    return Number(value).toLocaleString('en-US',{maximumFractionDigits:2});
}

/** @param {object} line Order. @param {object} state Active shift. @param {Map} orders Scoped SOC.
 * @returns {string} Puller controls and printable order details. */
function shippingOrderLine(line,state,orders) {
    const {access,username,day,roster}=state;
    const shift=roster.shifts.find(row=>row.puller_username===username && row.shift_date===day);
    const label=esc(line.commonname || line.itemcode);
    const release = shippingSuspendReleaseLabel(line);
    const badge = release ? '<small class="rounded border border-emerald-600 px-2 py-1 font-bold" data-suspend-released>'+esc(release)+'</small>' : '';
    const buttons=shippingQueueActions(line,access,username,shift).map(([action,title])=>
        '<button type="button" data-ship-line="'+esc(line.order_line_key)+'" data-ship-step="'+action+'">'+title+'</button>').join('');
    return '<article class="agmetric-shipping-line" data-shipping-order="'+esc(line.order_line_key)+'"><strong>'+label+
        '</strong><small>'+esc([line.itemcode,line.contsize,line.locationcode].filter(Boolean).join(' · '))+
        '</small><span>Dock '+esc(line.dock_number)+' · Stop '+esc(line.stop_number)+' · '+esc(line.plan_start)+
        '</span><span>'+shippingQuantity(line.allocated_qty)+' / '+shippingQuantity(line.ordered_qty)+' pieces'+
        (line.is_short ? ' · <b>SHORT</b>' : '')+' · '+shippingQuantity(line.allocated_qty*line.wingding_units_per_qty)+' WDU</span>'+
        (line.assignment ? '<small>'+esc(line.assignment.puller_username+' · '+line.assignment.status)+'</small>' : '')+badge+
        renderOrderPullLine(orderPullSource(line,orders))+buttons+'</article>';
}

/** @param {object} state Scope, current shift and paged orders. @returns {string} Queue and unit capacity presentation. */
function renderAgMetricShippingQueue(state) {
    const {roster,access,totals,shiftId,more,day}=state;
    const rows=state.rows.filter(isShippingPullLocationReady);
    const orders=orderPullIndex();
    const shifts=roster.shifts.filter(row=>row.shift_date===day && row.shift_status==='ACTIVE');
    const unit=roster.units.find(row=>row.unit_number===shifts.find(s=>String(s.id)===shiftId)?.unit_number);
    const shiftPicker=access.manager ? '<label>Assignment shift<select data-ship-shift><option value="">Choose a shift</option>'+
        shifts.map(row=>'<option value="'+esc(String(row.id))+'" '+(String(row.id)===shiftId?'selected':'')+'>'+
            esc(row.puller_username+' · Unit '+row.unit_number)+'</option>').join('')+'</select></label>' : '';
    const capacity=unit ? '<meter min="0" max="'+unit.max_wingding_units+'" value="'+totals.occupied+'" aria-label="Unit capacity"></meter>'+
        '<span>'+shippingQuantity(totals.occupied)+' / '+shippingQuantity(unit.max_wingding_units)+' WingDing units</span>' : '';
    const summary='<section class="agmetric-shipping-summary">'+shiftPicker+capacity+
        '<span>Puller pieces '+shippingQuantity(totals.pullerPieces)+' · Helper pieces '+shippingQuantity(totals.helperPieces)+'</span></section>';
    return summary+(rows.length?rows.map(row=>shippingOrderLine(row,state,orders)).join(''):'<p>No active lines on this page.</p>')+
        (more?'<button type="button" data-ship-more>Load more lines</button>':'');
}

/** @param {object} tag Physical tag. @param {object} state Active signed board. @returns {object} Allowed queue actions. */
function wingdingControls(tag,state) {
    const key=esc(tag.row.order_line_key);
    const permitted=state.ready && tag.confirmed && !tag.blocked && !state.writing;
    const [next]=shippingQueueActions(tag.row,{manager:permitted},state.username,null);
    const button=(step,title,active)=>'<button type="button" data-wingding-step="'+step+'" data-ship-line="'+key+'" '
        +(active?'':'disabled')+'>'+title+'</button>';
    const assign=title=>button('assign',title,permitted && next?.[0]==='assign-line' && state.shifts.size);
    const mark=button('pull','MARK PULLED',permitted && ['PULLING','PULLED'].includes(next?.[0]));
    const issue=button('issue','FLAG SHORT / ISSUE',!tag.suspended && canAccessView('docks'));
    return {assign,actions:'<div class="pull-card-checks">'+mark+assign('ASSIGN PULLER')+issue+'</div>'};
}

/** @param {object} state Signed visit. @param {string} task Queue command. @param {object} input Confirmed target.
 * @returns {Promise<object>} Durable matching command receipt. */
async function submitWingdingCommand(state,task,input) {
    if (!state.current() || !state.ready) throw Error('Shipping changed. Refresh the load.');
    const key=JSON.stringify([task,input]);
    const id=state.receipts.get(key) || crypto.randomUUID();
    state.receipts.set(key,id);
    const receipt=await runPullerWorkflowCommand(state.scope,task,input,id);
    if (task==='advance-line' && receipt.status!==input.status) throw Error('Pull status was not confirmed.');
    if (task==='assign-line' && String(receipt.shift_id)!==String(input.shift_id)) throw Error('Shift was not confirmed.');
    state.receipts.delete(key);
    return receipt;
}

/** @param {object} state Active visit. @param {object} tag Physical order. @returns {Promise<void>} Advance in the signed sequence. */
async function markWingdingPulled(state,tag) {
    let assignment=tag.row.assignment;
    if (tag.blocked || !['ASSIGNED','PULLING'].includes(assignment?.status)) throw Error('Choose an assigned, ready tag.');
    if (assignment.status==='ASSIGNED') {
        assignment=await submitWingdingCommand(state,'advance-line',{line_id:assignment.id,status:'PULLING'});
    }
    await submitWingdingCommand(state,'advance-line',{line_id:assignment.id,status:'PULLED'});
}

/** @param {object} state Active visit. @param {string} id Shift. @param {object[]} tags Chosen lines.
 * @returns {Promise<void>} Stop on the first unconfirmed assignment. */
async function assignWingding(state,id,tags) {
    const shift=state.shifts.get(id);
    if (!shift || tags.some(tag=>tag.blocked || tag.row.assignment)) throw Error('Choose unassigned, ready tags.');
    const used=tags.reduce((total,tag)=>total+tag.units,0);
    if (used>shift.cap) throw Error('This load exceeds the selected trailer capacity.');
    for (const tag of tags) {
        await submitWingdingCommand(state,'assign-line',{order_line_key:tag.row.order_line_key,shift_id:Number(id)});
    }
}

/** @param {object} state Active visit. @param {Function} command Signed write. @returns {Promise<void>} Refresh once after writes. */
async function commitWingding(state,command) {
    if (state.writing || state.pending || !state.current() || !state.ready) return;
    state.writing=true;
    state.status.textContent='Saving load…';
    let failure='';
    try {
        await command();
    } catch (error) {
        failure=error.message;
    } finally {
        state.writing=false;
    }
    if (!state.current()) return;
    await state.refresh();
    if (failure && state.current()) state.status.textContent=failure;
}

/** @param {object} state Board. @param {object} tag Selected line. @returns {void} Choose a signed active shift. */
function chooseWingdingPuller(state,tag) {
    const dialog=document.createElement('dialog');
    const picker=state.list.querySelector('[data-wingding-assign]').cloneNode(true);
    picker.disabled=false;
    picker.firstElementChild.textContent='Assign puller ▾';
    picker.setAttribute('aria-label','Assign puller');
    const close=document.createElement('button');
    close.textContent='Cancel';
    close.onclick=()=>dialog.close();
    picker.onchange=()=>{
        dialog.close();
        if (picker.value && state.tags.get(tag.row.order_line_key)===tag) {
            void commitWingding(state,()=>assignWingding(state,picker.value,[tag]));
        }
    };
    dialog.append(picker,close);
    dialog.onclose=()=>dialog.remove();
    state.list.append(dialog);
    dialog.showModal();
}

/** @param {object} state Current visit. @param {HTMLElement} button Selected tag command. @returns {void} Route through the verified queue. */
function handleWingdingAction(state,button) {
    const {shipLine,wingdingStep}=button.dataset;
    const tag=state.tags.get(shipLine);
    if (!tag || button.disabled || state.writing || !state.current()) return;
    if (wingdingStep==='issue' && !tag.suspended && canAccessView('docks')) return openDockItemMistakeModal(shipLine);
    if (tag.blocked || !state.ready || state.pending) return;
    if (wingdingStep==='assign' && !tag.row.assignment) return chooseWingdingPuller(state,tag);
    if (wingdingStep==='pull') void commitWingding(state,()=>markWingdingPulled(state,tag));
}

/** @param {object} state Current visit. @param {HTMLSelectElement} picker Toolbar. @returns {void} Filter or dispatch. */
function handleWingdingSelection(state,picker) {
    if (!state.current() || state.writing) return;
    if (picker.hasAttribute('data-wingding-load')) {
        state.visible=24;
        state.selection=Number(picker.value);
        state.show();
    } else if (picker.hasAttribute('data-wingding-assign') && state.assignable && picker.value) {
        const shift=picker.value;
        picker.value='';
        void commitWingding(state,()=>assignWingding(state,shift,state.load.tags));
    }
}

/** @param {object} state Verified board visit. @returns {Promise<number|undefined>} Smallest available trailer capacity. */
async function loadWingdingShifts(state) {
    const {scope}=state;
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
    const [shifts,units]=await Promise.all(['ph_puller_daily_shifts','ph_puller_units']
        .map(table=>readPullerPage(scope,table,{signal:state.controller.signal})));

    if (!state.current()) return;
    const capacity=new Map();
    state.shifts.clear();
    for (const unit of units) {
        if (unit.status==='ACTIVE') capacity.set(unit.unit_number,Math.max(500,Math.min(700,Number(unit.max_wingding_units)||600)));
    }
    for (const shift of shifts) {
        if (shift.shift_date!==today || shift.shift_status!=='ACTIVE' || !capacity.has(shift.unit_number)) continue;
        state.shifts.set(String(shift.id),{...shift,cap:capacity.get(shift.unit_number)});
    }
    const limits=Array.from(state.shifts.values(),shift=>shift.cap);
    return limits.length ? Math.min(...limits) : 600;
}

/** @param {string} dock Dock. @param {string} stop Drop. @returns {void} Route to the approved Docks drill. */
function openAgMetricShippingDock(dock,stop) {
    if (!canAccessView('docks')) return;
    switchView('docks');
    if (getCurrentVisibleViewId()!=='docks') return;
    selectDock(dock);
    if (stop) selectDockStop(stop);
}

function shippingCommandDialog(host,title,controls,confirm) {
    host.querySelector('[data-shipping-dialog]')?.remove();
    const dialog=host.appendChild(document.createElement('dialog'));
    dialog.dataset.shippingDialog='true';
    dialog.innerHTML='<form><h3>'+esc(title)+'</h3>'+controls+
        '<div class="agmetric-shipping-dialog-actions"><button type="button">Cancel</button><button type="submit">Confirm</button></div></form>';
    const form=dialog.querySelector('form');
    form.querySelector('button[type=button]').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    form.onsubmit=event=>{
        event.preventDefault();
        const values=Object.fromEntries(new FormData(form));
        dialog.close();
        void confirm(values);
    };
    dialog.showModal();
}

/** @param {Element} host Roster workspace. @param {string} action Exact shift operation.
 * @param {object} shift Signed roster row. @param {object[]} units Current fleet.
 * @param {Function} confirm Confirmed command dispatcher. @returns {void} Opens a scoped shift dialog. */
function openShippingShiftDialog(host,action,shift,units,confirm) {
    if (action==='swap') {
        const eligible=units.filter(unit=>unit.status==='ACTIVE' && unit.unit_number!==shift.unit_number);
        const options=eligible.map(unit=>'<option value="'+unit.unit_number+'">Unit '+unit.unit_number+'</option>').join('');
        shippingCommandDialog(host,'Swap Unit '+shift.unit_number,
            '<label>Replacement<select name="unit" required><option value="">Select active unit</option>'+options+
                '</select></label><label><input type="checkbox" name="markDown"> Mark the original unit down</label>',
            fields=>confirm({shift:shift.id,oldUnit:shift.unit_number,newUnit:Number(fields.unit),markDown:fields.markDown==='on'}));
        return;
    }
    shippingCommandDialog(host,'Reassign or clear helper','<label>Helper username<input name="helper" value="'+esc(shift.helper_username || '')+
        '" placeholder="Leave empty to clear"></label><label>Helper share (%)<input type="number" name="split" min="0" max="100" step="0.01" value="'+
        Number(shift.helper_split_pct ?? 50)+'"></label>',fields=>{
        const helper=fields.helper.trim().toLowerCase() || null;
        return confirm({shift:shift.id,oldHelper:shift.helper_username,newHelper:helper,split:helper?Number(fields.split):null});
    });
}

/** @param {Element} host Queue workspace. @param {object} line Exact pulled line and route.
 * @param {Function} confirm Signed workflow command. @returns {void} Collects physical unload confirmation. */
function openShippingUnloadConfirmation(host,line,confirm) {
    shippingCommandDialog(host,'Confirm physical unload and verify',
        '<p>'+esc(line.itemcode)+' · '+line.allocated_qty+' pieces · Dock '+esc(line.dock_number)+
        ' · Stop '+esc(line.stop_number)+'</p><label><input type="checkbox" name="unloaded" required> All listed pieces are physically unloaded</label>',
        confirm);
}

/** @param {object} profile Native signed profile. @param {object} flags Signed user access row.
 * @returns {object} Roster, verification and queue access. */
function agMetricShippingPanelAccess(profile,flags) {
    const verified=!!profile?.id && (!profile.disabled_at && !profile.must_change_password)
        && (flags?.username===profile.username && flags?.active!==false) && (!flags?.profile_id || flags.profile_id===profile.id);
    const manager=verified && (flags.can_assign_shipping==='Y' || profile.role==='super-admin');
    const verify=manager || (verified && (flags.can_assign_docks==='Y' || flags.docks_checker_copy==='Y'));
    return {manager,verify,canOpen:manager || verify || (verified && isParkHillOrderPuller(profile))};
}

function shipOptions(values,current) {
    return values.map(([value,label])=>'<option value="'+esc(String(value))+'" '+(String(current)===String(value)?'selected':'')+'>'+
        esc(label)+'</option>').join('');
}

function shippingUnitEditor(unit={}) {
    return '<form data-ship-form="save-unit"><label>Unit number<input name="unit_number" type="number" required min="1" value="'+
        (unit.unit_number ?? '')+'" '+(unit.unit_number?'readonly':'')+'></label><label>Max WingDing units<input name="max_wingding_units"'+
        ' type="number" required min="0.01" step="0.01" value="'+(unit.max_wingding_units ?? '')+'"></label><label>Status<select name="status">'+
        shipOptions([['ACTIVE','Active'],['DOWN','Down'],['RETIRED','Retired']],unit.status || 'ACTIVE')+'</select></label>'+
        '<label>Notes<input name="notes" maxlength="2000" value="'+esc(unit.notes || '')+'"></label><button>Save unit</button></form>';
}

function shippingProfileEditor(profile={}) {
    const name=profile.username || '';
    const levels=[['NONE','None'],['SP','SP'],['ESP','ESP']];
    return '<form data-ship-form="save-profile"><label>Puller username<input name="username" required value="'+esc(name)+
        '" '+(name?'readonly':'')+'></label><label>Puller number<input name="puller_number" type="number" min="1" value="'+
        (profile.puller_number ?? '')+'"></label><label>Special Puller<select name="puller_code">'+
        shipOptions(levels,profile.puller_code || 'NONE')+'</select></label><label>Helper split (%)<input name="default_helper_split_pct"'+
        ' type="number" min="0" max="100" step="0.01" value="'+(profile.default_helper_split_pct ?? 50)+'"></label>'+
        '<label><input name="is_dedicated_puller" type="checkbox" '+(profile.is_dedicated_puller?'checked':'')+
        '> Dedicated puller</label><button>Save profile</button>'+
        (name?'<button type="button" data-ship-activate="'+esc(name)+'">Activate Puller Today</button>':'')+'</form>';
}

function shippingRosterShift(row) {
    const id=esc(String(row.id));
    return '<article class="agmetric-shipping-line"><strong>'+esc(row.puller_username)+' · Unit '+row.unit_number+
        '</strong><span>'+esc(row.shift_date)+' · '+esc(row.shift_status)+'</span><small>Helper: '+esc(row.helper_username || 'None')+
        '</small>'+(row.shift_status==='ACTIVE'?'<button type="button" data-ship-roster-step="swap" data-shift-id="'+id+
        '">Swap Unit</button><button type="button" data-ship-roster-step="helper" data-shift-id="'+id+
        '">Reassign / Clear Helper</button><button type="button" data-ship-roster-step="end" data-shift-id="'+id+'">End shift</button>':'')+'</article>';
}

function shippingShiftEditor({profiles,units},day) {
    return '<form data-ship-form="save-shift"><label>Shift date<input type="date" name="shift_date" value="'+day+
        '" min="'+day+'" required></label><label>Puller<select name="puller_username" required><option value="">Choose</option>'+
        shipOptions(profiles.map(row=>[row.username,row.username]),'')+'</select></label><label>Unit<select name="unit_number" required>'+
        '<option value="">Choose</option>'+shipOptions(units.filter(unit=>unit.status==='ACTIVE').map(unit=>[unit.unit_number,'Unit '+unit.unit_number]),'')+
        '</select></label><label>Helper username<input name="helper_username"></label><button>Save shift</button></form>';
}

function paintAgMetricShipping(state) {
    const {host,roster,access,tab,day}=state;
    const control=host.querySelector('[data-work-shipping-tabs]');
    for (const button of control.querySelectorAll('[data-ship-tab]')) button.setAttribute('aria-pressed',String(button.dataset.shipTab===tab));
    const workspace=host.querySelector('[data-work-shipping-body]');
    if (!access.manager || tab==='queue') {
        workspace.innerHTML=renderAgMetricShippingQueue(state);
        return;
    }
    const section=(label,rows)=>'<details><summary>'+label+'</summary>'+rows+'</details>';
    workspace.innerHTML=section('Units',roster.units.map(shippingUnitEditor).join('')+shippingUnitEditor())+
        section('Puller profiles',roster.profiles.map(shippingProfileEditor).join('')+shippingProfileEditor())+
        '<h3>Daily shifts</h3>'+shippingShiftEditor(roster,day)+roster.shifts.filter(row=>row.shift_date>=day).map(shippingRosterShift).join('');
}

async function shippingRoster(state) {
    const {scope,access}=state;
    const current=await Promise.all([
        access.manager ? readPullerPage(scope,'ph_puller_units') : [],
        access.manager ? readPullerPage(scope,'ph_puller_profiles') : [],
        readPullerPage(scope,'ph_puller_daily_shifts')
    ]);
    return {units:current[0],profiles:current[1],shifts:current[2]};
}

async function updateShippingCapacity(state) {
    const {scope,shiftId}=state;
    let lines=[],after;
    if (shiftId) {
        for (let page=0;page<10;page++) {
            const batch=await readShippingServicePage(scope,{table:'ph_puller_load_lines',key:'id',after,filters:{shift_id:shiftId}});
            lines=lines.concat(batch);
            if (batch.length<100) break;
            after=batch.at(-1).id;
        }
    }
    if (state.current() && shiftId===state.shiftId) state.totals=summarizeShippingShift(lines);
}

async function refreshAgMetricShipping(state,append=false) {
    if (state.reading || !state.current()) return;
    state.reading=true;
    state.status.textContent='Loading Shipping…';
    try {
        const after=append ? state.cursor : null;
        const [roster,rows]=await Promise.all([shippingRoster(state),readShippingWorkPage(state.scope,'pulling',{after})]);
        if (!state.current()) return;
        const active=roster.shifts.filter(row=>row.shift_date===state.day && row.shift_status==='ACTIVE');
        const first=active.find(row=>row.puller_username===state.username) || (state.access.manager ? active[0] : null);
        if (!active.some(row=>String(row.id)===state.shiftId)) state.shiftId=first ? String(first.id) : '';
        const visible = rows.filter(isShippingPullLocationReady);
        const merged = new Map((append ? state.rows : []).map(row=>[row.order_line_key,row]));
        for (const row of visible) merged.set(row.order_line_key,row);
        Object.assign(state,{roster,rows:[...merged.values()],cursor:rows.at(-1)?.pull_urgency,more:rows.length===100});
        await updateShippingCapacity(state);
        if (state.current()) {
            state.status.textContent='';
            paintAgMetricShipping(state);
        }
    } catch(error) {if(state.current()) state.status.textContent=error.message;}
    finally {
        state.reading=false;
        if (state.refreshAfterRead) {
            state.refreshAfterRead=false;
            void refreshAgMetricShipping(state);
        }
    }
}

async function runAgMetricShipping(state,operation,input) {
    if (state.writing || state.reading || !state.current()) return;
    state.writing=true;
    const key=JSON.stringify([operation,input]),{scope,receipts}=state;
    const id=receipts.get(key) || crypto.randomUUID();
    receipts.set(key,id);
    try {
        if (operation==='swap') await swapPullerUnit(scope,{...input,commandId:id});
        else if (operation==='helper') await reassignPullerHelper(scope,{...input,commandId:id});
        else await runPullerWorkflowCommand(scope,operation,input,id);
        receipts.delete(key);
        await refreshAgMetricShipping(state);
    } catch(error) {if(state.current()) state.status.textContent=error.message;}
    finally {state.writing=false;}
}

function shippingSetupInput(operation,fields) {
    if (operation==='save-unit') return {...fields,unit_number:Number(fields.unit_number),max_wingding_units:Number(fields.max_wingding_units)};
    if (operation==='save-shift') return {...fields,unit_number:Number(fields.unit_number),helper_username:fields.helper_username || null,shift_status:'ACTIVE'};
    return {...fields,puller_number:fields.puller_number?Number(fields.puller_number):null,
        is_dedicated_puller:fields.is_dedicated_puller==='on',default_helper_split_pct:Number(fields.default_helper_split_pct)};
}

function shippingRosterAction(state,button) {
    const {shipActivate,shipRosterStep,shiftId}=button.dataset;
    if (!state.access.manager) return;
    const execute=(operation,input)=>runAgMetricShipping(state,operation,input);
    if (shipActivate) return void execute('save-profile',{username:shipActivate,active_today_override:state.day});
    const shift=state.roster.shifts.find(row=>String(row.id)===shiftId);
    if (!shift) return;
    if (shipRosterStep==='end') return void execute('save-shift',{shift_date:shift.shift_date,puller_username:shift.puller_username,
        helper_username:shift.helper_username,unit_number:shift.unit_number,shift_status:'ENDED'});
    openShippingShiftDialog(state.host,shipRosterStep,shift,state.roster.units,input=>execute(shipRosterStep,input));
}

function shippingOrderAction(state,button) {
    const {shipLine,shipStep}=button.dataset;
    const line=state.rows.find(row=>row.order_line_key===shipLine);
    if (!line || !isShippingPullLocationReady(line)) return;
    if (!line.assignment) {
        if (!state.shiftId) return void (state.status.textContent='Choose an active shift.');
        return void runAgMetricShipping(state,shipStep,{order_line_key:shipLine,shift_id:Number(state.shiftId)});
    }
    const advance=()=>runAgMetricShipping(state,'advance-line',{line_id:line.assignment.id,status:shipStep});
    if (shipStep==='VERIFIED') return openShippingUnloadConfirmation(state.host,line,advance);
    void advance();
}

function bindAgMetricShipping(state) {
    const {host}=state;
    host.onclick=event=>{
        if (!state.current() || state.writing || state.reading) return;
        const button=event.target.closest('button');
        if (!button) return;
        if (button.dataset.shipTab) {
            state.tab=button.dataset.shipTab;
            return paintAgMetricShipping(state);
        }
        if (button.hasAttribute('data-ship-more')) return void refreshAgMetricShipping(state,true);
        if (button.dataset.shipStep) return shippingOrderAction(state,button);
        shippingRosterAction(state,button);
    };
    host.onchange=event=>{
        if (!event.target.hasAttribute('data-ship-shift') || !state.current()) return;
        state.shiftId=event.target.value;
        void updateShippingCapacity(state).then(()=>{if(state.current())paintAgMetricShipping(state);})
            .catch(error=>{if(state.current())state.status.textContent=error.message;});
    };
    host.onsubmit=event=>{
        const operation=event.target.dataset.shipForm;
        if (!operation) return;
        event.preventDefault();
        if (state.access.manager && state.current()) void runAgMetricShipping(state,operation,
            shippingSetupInput(operation,Object.fromEntries(new FormData(event.target))));
    };
}

let mountedAgMetricShipping;

/** @param {string} owner Signed current scope. @returns {void} Refreshes the mounted queue after a durable release. */
function refreshMountedAgMetricShippingQueue(owner) {
    const state = mountedAgMetricShipping;
    if (!state?.current() || state.scope?.key!==owner) return;
    if (state.reading) state.refreshAfterRead = true;
    else void refreshAgMetricShipping(state);
}

/** @param {Element} parent Shipping view content. @param {object} access Verified roster and queue access.
 * @param {Function} active Current view and account guard. @returns {void} Mounts the signed Shipping workspace. */
function mountAgMetricShippingPanel(parent,access,active) {
    const host=parent.appendChild(document.createElement('section'));
    host.className='agmetric-shipping-work';
    host.innerHTML='<div data-work-shipping-tabs><button type="button" data-ship-tab="queue">Pull Queue</button>'+
        (access.manager?'<button type="button" data-ship-tab="roster">Daily Roster</button>':'')+
        '</div><p role="status">Loading Shipping…</p><div data-work-shipping-body></div>';
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const state={host,access,day,username:currentUser,current:()=>host.isConnected&&active(),status:host.querySelector('[role=status]'),
        tab:'queue',shiftId:'',rows:[],roster:{units:[],profiles:[],shifts:[]},totals:summarizeShippingShift([]),receipts:new Map()};
    mountedAgMetricShipping = state;
    bindAgMetricShipping(state);
    void openShippingServiceScope().then(scope=>{
        if (!state.current()) return;
        state.scope=scope;
        return refreshAgMetricShipping(state);
    }).catch(error=>{if(state.current())state.status.textContent=error.message;});
}

let phShippingState;
/**
 * @returns {object|undefined} Access row matching the signed-in operator.
 */
function phShippingGrant() {
    const profile = nativeAuthProfile;
    return window.GncUserAccessControl?.state?.userAccess?.find(row =>
        row.username === profile?.username && (!row.profile_id || row.profile_id === profile.id));
}
/**
 * @returns {boolean} Whether Shipping is available for the current operator and farm.
 */
function canOpenPhShipping() {
    return canOpenPhNativeShipping() || canOpenAgMetricTraffic('setup') || canOpenAgMetricShippingBoard();
}
function canOpenPhNativeShipping() {
    if (typeof nativeAuthSessionActive === 'undefined' || !nativeAuthSessionActive || !nativeAuthProfile
        || nativeAuthProfile.username !== currentUser || getBloomscapesFarm() !== '10-PH') return false;
    const preview = borrowedHelpPreview();
    if (preview) return isParkHillOrderPuller(preview) && preview.farm_scopes?.includes('10-PH')
        && ['FULL_EDIT','VIEW_ONLY'].includes(preview.shipping_access);
    return (usesScopedProductionSoc() && agMetricShippingPanelAccess(nativeAuthProfile,phShippingGrant()).canOpen)
        || orderPullEligible(nativeAuthProfile,phShippingGrant(),'10-PH',null);
}
/**
 * @returns {void}
 */
function resetPhShippingView() {
    phShippingState = null;
    document.getElementById('view-shipping')?.replaceChildren();
}
/**
 * @returns {object|null} Current Shipping workspace state.
 */
function currentPhShippingState() {
    if (!canOpenPhNativeShipping()) return null;
    const preview = borrowedHelpPreview();
    const profile = effectivePhShippingProfile();
    const owner = getSupabaseReadIdentityScope();
    const manager = !isParkHillOrderPuller(profile) && phPullSupervisorAllowed(profile,'10-PH',preview);
    const edit = !preview && phShippingGrant()?.view_shipping !== 'VIEW_ONLY';
    if (phShippingState?.owner !== owner || phShippingState.preview !== preview
        || phShippingState.manager !== manager || phShippingState.edit !== edit) {
        resetPhShippingView();
        const username = normalizePullerId(profile.username);
        const receipt = preview?.shipping_preview;
        const scoped = receipt?.warehouse === '10-PH' && Array.isArray(receipt.rows) && normalizePullerId(receipt.username) === username
            ? phShippingScopedReceipt(receipt,username,false) : null;
        phShippingState = {owner,manager,edit,preview,teamOnly:!manager,username,tab:'loads',selected:'',
            filter:'',filterOpen:false,receipt:scoped,pending:null,error:'',navigation:null};
    }
    return phShippingState;
}
/**
 * @param {object} state Workspace owning the request.
 * @returns {boolean} Whether its account and farm still match.
 */
function phShippingIsCurrent(state) {
    return getCurrentVisibleViewId() === 'shipping' && currentPhShippingState() === state;
}
/**
 * @returns {void}
 */
function redrawPhShippingView() {
    const state = currentPhShippingState();
    const root = document.getElementById('view-shipping');
    if (!state || !root?.querySelector('[data-shipping-tools]') || !phShippingIsCurrent(state)) return;
    const loads = phShippingLoads(state.receipt,orderPullRows(state.receipt,'all',''));
    if (state.selected && !loads.some(load=>load.id === state.selected)) state.selected = '';
    paintPhShippingToolbar(root,state,loads.length);
    if (state.tab !== 'loads') return;
    const selected = state.teamOnly ? loads[0] : loads.find(load=>load.id === state.selected);
    const header = root.querySelector('[data-shipping-header]');
    const wet = root.querySelector('[data-ph-shipping-wet]');
    const water = state.manager && typeof visiblePhWaterStatus === 'function' && visiblePhWaterStatus();
    wet.textContent = water ? phShippingWetSummary(state.receipt?.rows || [],water) : '';
    header.replaceChildren();
    const hasRows = selected ? paintPhShippingStops(root,state,selected) : paintPhShippingBoard(root,state,loads);
    paintPhSocRoutes(root,state,state.manager && !state.preview && !selected);
    root.querySelector('[data-shipping-status]').textContent = phShippingStatus(state,hasRows);
    if (state.receipt && !state.receipt.buggy && state.teamOnly) {
        header.innerHTML = renderCompactToolbarButton('data-shipping-action','deal','🔄 Get Next Buggy');
        header.firstElementChild.disabled = !state.edit;
    }
    renderPendingSuspendPullAllocations();
}
/**
 * @param {object} state Active dispatch workspace.
 * @param {string} action Dispatch action.
 * @param {object} input Action arguments.
 * @returns {Promise<void>}
 */
async function runPhShippingCommand(state,action,input = {}) {
    if (state.pending || !phShippingIsCurrent(state) || action !== 'list' && !state.edit) return;
    state.openingQueue = false;
    state.error = '';
    try {
        state.pending = state.preview ? requestPhShippingPreview(state.preview) : requestOrderPull(action,input);
        if (!state.receipt) redrawPhShippingView();
        const receipt = await state.pending;
        applyPhShippingReceipt(state,action,receipt);
    } catch (error) {
        if (currentPhShippingState() === state) state.error = error.message || 'Shipping could not refresh.';
    } finally {
        state.pending = null;
        if (phShippingIsCurrent(state)) redrawPhShippingView();
        else if (getCurrentVisibleViewId() === 'home' && currentPhShippingState() === state) renderPhPullerHome();
    }
}

function applyPhShippingReceipt(state,action,receipt) {
    if (currentPhShippingState() !== state) return;
    state.receipt = phShippingScopedReceipt(receipt,state.username,state.manager);
    if (action === 'list' && state.tab === 'loads' && phShippingIsCurrent(state)) {
        void refreshPhShippingSoc(state, () => phShippingIsCurrent(state) && redrawPhShippingView());
    }
}

/**
 * @param {number} revision Installed water revision.
 * @returns {Promise<void>}
 */
async function refreshPhShippingAfterWater(revision) {
    const state = currentPhShippingState();
    if (!state || !phShippingIsCurrent(state) || state.tab !== 'loads' || (state.waterRevision ?? -1) >= revision) return;
    state.waterRevision = revision;
    if (state.pending) await state.pending.catch(()=>{});
    if (phShippingIsCurrent(state) && state.waterRevision===revision) await runPhShippingCommand(state,'list');
}

function changePhShippingTab(root,state,tab) {
    state.openingQueue = false;
    state.tab = tab;
    state.selected = '';
    const panel = root.querySelector('[data-shipping-panel]');
    cancelAgMetricDockSetupOnExit();
    panel.replaceChildren();
    root.querySelector('[data-shipping-board]').hidden = tab !== 'loads';
    if (tab === 'daily') mountAgMetricShippingPanel(panel,agMetricShippingPanelAccess(nativeAuthProfile,phShippingGrant()),
        ()=>phShippingIsCurrent(state) && state.tab==='daily');
    if (tab === 'dock-setup') mountAgMetricDockSetup(panel,count=>{
        state.setupTotal = count;
        redrawPhShippingView();
    });
    if (isAgMetricShippingBoardTab(tab)) mountAgMetricShippingBoard(panel,tab);
    if (tab === 'teams') mountPhBuildWorkOrderPulling(panel);
    if (tab === 'signs') {
        panel.innerHTML = '<div data-ph-status></div>';
        mountPhSignTools({root:panel,owner:state.owner});
    }
    if (tab === 'loads') void runPhShippingCommand(state,'list');
}

function handlePhShippingClick(root,state,event) {
    if (!phShippingIsCurrent(state)) return;
    const button = event.target.closest('[data-shipping-load],[data-shipping-action],[data-pull-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.shippingAction || button.dataset.pullAction;
    const key = button.dataset.pullKey;
    const boardTab=isAgMetricShippingBoardTab(action) && canOpenAgMetricShippingBoard();
    if (boardTab || action==='daily' || action==='dock-setup' || action==='loads' && (['daily','dock-setup'].includes(state.tab) || isAgMetricShippingBoardTab(state.tab))) {
        changePhShippingTab(root,state,action);
        return redrawPhShippingView();
    }
    if (action === 'refresh' || action === 'deal') return void runPhShippingCommand(state,action === 'refresh' ? 'list' : action);
    if (action === 'pull' && state.teamOnly) return void runPhShippingCommand(state,action,{buggy_id:state.receipt.buggy.buggy_id,tag_id:key});
    if (action === 'drop_off' && state.teamOnly) {
        const stop = orderPullUnloadStops(state.receipt)[Number(key)];
        if (stop) void runPhShippingCommand(state,action,stop);
        return;
    }
    if (!state.manager) return;
    if (button.dataset.shippingLoad) state.selected = button.dataset.shippingLoad;
    if (action === 'back') state.selected = '';
    if (action === 'filters') state.filterOpen = !state.filterOpen;
    if (action === 'loads' || state.edit && ['teams','signs'].includes(action)) changePhShippingTab(root,state,action);
    redrawPhShippingView();
    if (action === 'filters' && state.filterOpen) root.querySelector('[data-shipping-filter]').focus();
    if (button.dataset.shippingLoad || action === 'back') root.closest('#main-scroll-area')?.scrollTo?.(0,0);
}

function mountPhShippingShell(root,state) {
    root.innerHTML = '<nav data-shipping-tools aria-label="Shipping views"></nav><div data-shipping-filters hidden>'
        +'<label>Filter loads and stops <input type="search" data-shipping-filter placeholder="Unit, crew, plant, location or dock"></label></div>'
        +'<div data-shipping-scroll><section data-shipping-board><div data-shipping-header></div><div data-suspend-pull-preview hidden></div>'
        +'<output data-ph-shipping-wet></output><p data-shipping-status role="status"></p><p data-shipping-soc-status role="status"></p><div data-shipping-list></div></section><section data-shipping-panel></section></div>';
    root.onclick = event=>handlePhShippingClick(root,state,event);
    root.querySelector('[data-shipping-filter]').oninput = event=>{
        if (!phShippingIsCurrent(state)) return;
        state.filter = event.target.value.trim();
        redrawPhShippingView();
    };
}

/** @param {object} state Current Shipping visit. @returns {void} Start the default queue only while it still owns the visit. */
function openPhShippingQueue(state) {
    if (state.pending || state.tab !== 'loads' || (state.preview && state.receipt)) return;
    if (!state.manager || !state.edit || state.preview) {
        void runPhShippingCommand(state,'list');
        return;
    }
    // A full-edit list can dispatch work. Coalesce rapid tab changes before requesting it.
    const visit = state.navigation;
    state.openingQueue = true;
    scheduleUiRender('view-enter:shipping:loads', () => {
        if (!state.openingQueue || visit !== navTransitionSeq || state.navigation !== visit) return;
        state.openingQueue = false;
        if (state.tab === 'loads' && phShippingIsCurrent(state)) void runPhShippingCommand(state,'list');
    }, 200);
}

/**
 * @param {boolean} entering Whether the user just entered the view.
 * @returns {boolean} Whether the authorized workspace rendered.
 */
function renderPhShipping(entering = false) {
    const root = document.getElementById('view-shipping');
    if (!root) return false;
    const state = currentPhShippingState();
    if (!state && renderAgMetricRegionalShipping(root)) return true;
    if (!state) { resetPhShippingView(); return false; }
    if (entering && state.navigation === navTransitionSeq &&
        isCurrentShippingBoard(root.querySelector('[data-shipping-panel]'),state.tab)) return true;
    const mount = entering || !root.querySelector('[data-shipping-tools]');
    if (!mount && state.navigation === navTransitionSeq) return true;
    if (mount) {
        Object.assign(state,{tab:'loads',selected:'',filter:'',filterOpen:false});
        mountPhShippingShell(root,state);
    }
    state.navigation = navTransitionSeq;
    openPhShippingQueue(state);
    if (state.receipt || !state.pending) redrawPhShippingView();
    return true;
}
