/** @param {object} row @param {*} actions @returns {string} */
function suspendInventoryCard(row,actions) {
    const canonical = resolveCanonicalInventoryRow(row) || row;
    const links = currentCanonicalAvPhotoUrls(canonical);
    const image = links.length ? '<button type="button" data-photo aria-label="View inventory photo"><img loading="lazy" decoding="async" src="'
        +esc(links[0])+'" alt="Inventory photo"></button>' : '';
    const fields = [['SPEC',suspendField(canonical,'spec')],['Hold Stop Code',suspendField(canonical,'holdstopcode')],
        ['AV Note',suspendField(canonical,'av_note')]];
    const facts = fields.map(([name,value])=>'<div><b>'+name+'</b> '+esc(value || '—')+'</div>').join('');
    const metrics = buildInventoryQuantityChipsHtml(canonical,{layout:'row',compact:true,canonical:true,sourceView:'drive',
        locationMetricItem:canonical,preserveUnknown:true});
    return buildSharedInventoryCardLayout(canonical,{photoHtml:image,headerHtml:buildEvalOwnerBadge(canonical),
        metricsHtml:metrics,detailsHtml:'<div class="suspend-choice-facts">'+facts+'</div>'+actions});
}

/** @returns {*} */
function prepareSuspendPickerCatalog() {
    const source = activeDriveMode==='ok' ? getDriveModeItems() : rowsInBloomscapesPersonalScope(buildDriveModeRows(fullInventory));
    const physical = source.flatMap(row=>row.__physicalInventoryRows || [row]);
    return physical.filter(row=>bloomscapesFarmRowIsVisible(row) && row.present_in_drive!==false && row.PRESENT_IN_DRIVE!==false
        && row.is_drive_row!==false && row.IS_DRIVE_ROW!==false).map(row=>{
        const code = suspendField(row,'itemcode'), loc = suspendField(row,'locationcode');
        return {row,code,loc,location:(loc+' '+suspendField(row,'lotcode')).toUpperCase(),falseBlock:isFalseBlockLocation(loc),
            item:(code+' '+suspendField(row,'commonname')).toUpperCase(),available:Number(suspendField(row,'ptravailable') || 0),
            onHand:Number(suspendField(row,'ptronhand') || 0)};
    }).sort((a,b)=>b.available-a.available || b.onHand-a.onHand);
}

/** @param {*} source @param {object} filters @param {object} [catalog] @returns {Array<object>} */
function suspendPickerRows(source,filters,catalog=prepareSuspendPickerCatalog()) {
    const search = String(filters.item || '').trim().toUpperCase().split(/\s+/).filter(Boolean);
    const location = String(filters.location || '').trim().toUpperCase(), code = suspendField(source,'itemcode');
    if (filters.sub && !search.length) return [];
    return catalog.filter(entry=>entry.loc && (filters.falseBlocks || !entry.falseBlock) && entry.location.includes(location)
        && (filters.sub ? search.every(term=>entry.item.includes(term)) : isSuspendPullItemMatch(entry.code,code))).map(entry=>entry.row);
}

function suspendCardSubAction(item) {
    if (getBloomscapesFarm()!=='10-PH') return '';
    const from = suspendField(item,'subbed_from_itemcode');
    const quantity = suspendField(item,'suspend_candidate_state')==='option' ? '<span>Order Qty: '+suspendOrderQuantity(item)+'</span>' : '';
    const badge = from ? '<span data-suspend-sub-for="'+esc(from)+'">🔀 SUB FOR '+esc(from)+'</span>' : '';
    const button = '<div class="app-suspend-tag-actions"><button type="button" data-fast-press-ignore class="app-suspend-tag-action"'
        +' onpointerdown="return stopNestedCardActionPress(event)" ontouchstart="return stopNestedCardActionPress(event)"'
        +' onmousedown="return stopNestedCardActionPress(event)" data-action="sub-itemcode" data-unique-id="'+esc(item.UNIQUE_ID)+'">🔀 Sub Itemcode</button></div>';
    return quantity+badge+(resolveCanonicalRowAccess(currentUser,item).canManageLocations ? button : '');
}

/** @param {object|null} [item] @returns {string} */
function buildDockSuspendDcRequestCardDataHtml(item = null) {
    if (!item || !isDockSuspendDcRequestMirrorRow(item)) return '';
    const sourceRow = findDockSuspendDcRequestSourceRow(item) || item;
    syncDockSuspendDcRequestPhotoAliases(item, sourceRow);
    const values = getDockSuspendDcRequestCompletionValues(item, sourceRow);
    const spec = String(firstNonEmptyValue(values.spec, getItemDisplayValue(item, 'SPEC', 'request'), sourceRow && sourceRow.DOCK_SPEC, sourceRow && sourceRow.dock_spec, '') || '').trim();
    const caliper = String(firstNonEmptyValue(values.caliper, getItemDisplayValue(item, 'CALIPER', 'request'), sourceRow && sourceRow.DOCK_CALIPER, sourceRow && sourceRow.dock_caliper, '') || '').trim();
    const avNote = String(firstNonEmptyValue(values.avNote, getItemDisplayValue(item, 'AV_NOTE', 'request'), item.AV_NOTE, item.av_note, sourceRow && sourceRow.AV_NOTE, sourceRow && sourceRow.av_note, '') || '').trim();
    const dockNote = String(firstNonEmptyValue(item.DOCK_NOTE, item.dock_note, sourceRow && sourceRow.DOCK_NOTE, sourceRow && sourceRow.dock_note, item.DOCK_ISSUE_NOTE, item.dock_issue_note, sourceRow && sourceRow.DOCK_ISSUE_NOTE, sourceRow && sourceRow.dock_issue_note, '') || '').trim();
    const pickNote = String(firstNonEmptyValue(item.REQ_PICK, item.req_pick, item.REQ_PIC_NOTE, item.req_pic_note, item.PIC_NOTE, item.pic_note, sourceRow && sourceRow.REQ_PICK, sourceRow && sourceRow.req_pick, sourceRow && sourceRow.PIC_NOTE, sourceRow && sourceRow.pic_note, '') || '').trim();
    const chips = [
        spec ? `<span class="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">SPEC: <span class="text-slate-900">${escapeQueueNoteText(spec)}</span></span>` : '',
        caliper ? `<span class="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">CALIPER: <span class="text-slate-900">${escapeQueueNoteText(caliper)}</span></span>` : ''
    ].filter(Boolean).join('');
    const chipsHtml = chips ? `<div class="app-suspend-tag-data-chips mt-2 flex flex-wrap gap-1.5 text-[10px] font-black uppercase tracking-[0.08em]">${chips}</div>` : '';
    const dockNoteHtml = dockNote ? `<div class="app-suspend-tag-data-note mt-2 rounded border border-sky-200 bg-sky-50 p-2 text-[12px] font-semibold text-sky-800 shadow-sm whitespace-pre-wrap"><span class="font-black">DOCK NOTE:</span> ${escapeQueueNoteText(dockNote)}</div>` : '';
    const pickNoteHtml = pickNote ? `<div class="app-suspend-tag-data-note mt-2 rounded border border-emerald-200 bg-emerald-50 p-2 text-[12px] font-semibold text-emerald-800 shadow-sm whitespace-pre-wrap"><span class="font-black">PICK NOTE:</span> ${escapeQueueNoteText(pickNote)}</div>` : '';
    const avNoteHtml = avNote ? `<div class="app-suspend-tag-data-note mt-2 rounded border border-blue-200 bg-blue-50 p-2 text-[12px] font-semibold text-blue-800 shadow-sm whitespace-pre-wrap"><span class="font-black">AV NOTE:</span> ${escapeQueueNoteText(avNote)}</div>` : '';
    return chipsHtml + dockNoteHtml + pickNoteHtml + avNoteHtml + suspendCardSubAction(item);
}

let suspendTagCardActionDelegationBound = false;
/** @param {Function} [handler] @returns {void} */
function initializeSuspendTagCardActionDelegation(handler=dispatchSuspendTagCardAction) {
    if (suspendTagCardActionDelegationBound || typeof document==='undefined') return;
    suspendTagCardActionDelegationBound = true;
    document.addEventListener('click',handler,true);
}

/** @param {object} row Candidate or inventory row. @returns {string} Exact item, location and lot. */
function suspendPickerChoiceKey(row) {
    const {itemcode,locationcode,lotcode} = suspendPhysicalChoice(row);
    return JSON.stringify([itemcode,locationcode,lotcode].map(value=>value.toUpperCase()));
}

/** @param {Map} selected Local choices. @param {object} choice Exact row and entry mode. @returns {void} */
function toggleSuspendPickerSelection(selected,choice) {
    const key = suspendPickerChoiceKey(choice.row);
    if (!selected.delete(key)) selected.set(key,choice);
}

/** @param {Map} selected Staged choices. @param {Function} submit Durable candidate command. @returns {Promise<void>} */
async function saveSelectedSuspendPickerLocations(selected,submit) {
    for (const [key,choice] of selected) {
        const receipt = await submit(choice);
        if (!receipt) throw new Error('The server did not confirm this location.');
        selected.delete(key);
    }
}

/** @returns {string} Sticky controls for the current picker. */
function suspendPickerBatchFooter() {
    return '<footer data-suspend-picker-footer><button type="button" data-add-selected disabled>+ Add Selected Locations (0)</button>'
        +'<button type="button" data-done>Done</button></footer>';
}

/** @param {object} state Current picker state. @returns {void} Renders the pending selection count. */
function paintSuspendPickerBatchFooter(state) {
    const button = state.dialog.querySelector('[data-add-selected]');
    button.textContent = '+ Add Selected Locations ('+state.selected.size+')';
    button.disabled = state.busy || state.selected.size === 0;
    state.dialog.querySelector('[data-done]').disabled = state.busy;
}

/**
 * @param {object} row Exact inventory option. @param {object} state Picker selection and available actions.
 * @returns {string} Candidate card keyed to one item, location and lot.
 */
function suspendPickerCard(row,state) {
    const uid = esc(getRequestItemCodeOptionMasterId(row));
    const key = suspendPickerChoiceKey(row);
    const selected = state.selected.has(key);
    const existing = state.existing.has(key);
    const location = suspendPhysicalChoice(row).locationcode;
    const disabled = state.busy || isFalseBlockLocation(location) ? ' disabled' : '';
    const add = existing ? '<button type="button" data-remove'+disabled+'>✕ Remove from Que</button>'
        : '<button type="button" data-add aria-pressed="'+selected+'"'+disabled+'>'+(selected
            ? '✓ Added to Que — Tap to Remove' : state.sub ? '+ Add Sub Option to Que' : '+ Add Location to Que')+'</button>';
    const replace = state.addingOnly || existing ? '' : '<button type="button" data-replace'+disabled+'>'
        +(state.sub ? 'Replace / Sub Itemcode' : 'Replace Location')+'</button>';
    return '<article class="app-smart-card app-drive-compact-card app-shared-drive-layout" data-suspend-picker-card data-suspend-master="'+uid+'">'
        +suspendInventoryCard(row,'<div class="suspend-choice-buttons">'+add+replace+'</div>')+'</article>';
}

/** @param {string} title Dialog label. @param {string} markup Escaped contents. @param {boolean} inlineModal Completion panel.
 * @returns {HTMLDialogElement} Mounted dialog. */
function createSuspendWorkDialog(title,markup,inlineModal=false) {
    const dialog = document.createElement('dialog');
    dialog.className = 'suspend-work-dialog';
    dialog.dataset.fastPressIgnore = '';
    dialog.setAttribute('aria-label',title);
    dialog.innerHTML = '<header><h2>'+esc(title)+'</h2><button type="button" data-cancel aria-label="Close">×</button></header>';
    dialog.querySelector('[data-cancel]').onclick = ()=>dialog.close();
    if (inlineModal) mountSuspendCompletionSurface(dialog);
    else {
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        document.body.append(dialog);
        dialog.showModal();
    }
    dialog.insertAdjacentHTML('beforeend',markup);
    return dialog;
}

function suspendPickerForm(addingOnly,canSub,batch) {
    const sub = canSub ? '<button type="button" data-suspend-sub aria-pressed="false">🔀 Sub Itemcode</button>' : '';
    return '<div class="suspend-choice-filters">'+sub+'<label hidden data-item-filter>ItemCode or Common Name'
        +'<input type="search" name="itemSearch" autocomplete="off"></label><label>LocationCode or Lot'
        +'<input type="search" name="locationSearch" autocomplete="off"></label><label class="suspend-choice-check">'
        +'<input type="checkbox" name="falseBlocks"> Show false blocks</label></div>'
        +'<details data-manual><summary>Enter a location and lot</summary><label>LocationCode <input name="manualLocation"></label>'
        +'<label>Lot <input name="manualLot"></label><div class="suspend-choice-buttons"><button type="button" data-manual-add>Add Location to Que</button>'
        +(addingOnly ? '' : '<button type="button" data-manual-replace>Replace Location</button>')+'</div></details>'
        +'<p role="status"></p><section data-locations></section><button type="button" data-more hidden>Show more locations</button>'
        +(batch ? suspendPickerBatchFooter() : '');
}

function paintSuspendPicker(state) {
    const {dialog,source,sub} = state;
    if (!dialog.open || state.scope!==suspendWorkspaceScope()) return;
    const value = name=>dialog.querySelector('[name="'+name+'"]').value;
    const filters = {sub,item:value('itemSearch'),location:value('locationSearch'),falseBlocks:dialog.querySelector('[name="falseBlocks"]').checked};
    const revision = getDatasetLoadSignature('master');
    if (!state.catalog || state.revision!==revision) {
        const rows = prepareSuspendPickerCatalog();
        state.catalog = state.splitStock ? rows.filter(row=>!row.falseBlock && row.onHand>0) : rows;
        state.revision = revision;
    }
    const rows = suspendPickerRows(source,filters,state.catalog);
    const visible = rows.slice(0,state.limit);
    state.rows = new Map(visible.map(row=>[getRequestItemCodeOptionMasterId(row),row]));
    const node = dialog.querySelector('[data-locations]');
    const current = findDockSuspendDcRequestMirrorRowByUniqueId(source.UNIQUE_ID);
    if (state.batch && current) state.source = current;
    state.existing = new Map((state.batch ? suspendGroupMirrors(state.source) : [])
        .filter(row=>!isFalseBlockLocation(suspendField(row,'locationcode')))
        .map(row=>[suspendPickerChoiceKey(row),row]));
    node.innerHTML = visible.map(row=>suspendPickerCard(row,state)).join('');
    if (state.batch) paintSuspendPickerBatchFooter(state);
    dialog.querySelector('[data-more]').hidden = rows.length<=state.limit;
    dialog.querySelector('[data-item-filter]').hidden = !sub;
    dialog.querySelector('[data-manual]').hidden = sub || state.splitStock;
    dialog.querySelector('[data-suspend-sub]')?.setAttribute('aria-pressed',String(sub));
    dialog.querySelector('[role="status"]').textContent = sub && !filters.item.trim() ? 'Search by item code or common name.'
        : rows.length ? rows.length+' matching location'+(rows.length===1?'':'s') : 'No matching locations.';
}

function manualSuspendChoice(state) {
    const locationcode = state.dialog.querySelector('[name="manualLocation"]').value.trim().toUpperCase();
    const lotcode = state.dialog.querySelector('[name="manualLot"]').value.trim().toUpperCase();
    if (!locationcode || !lotcode || isFalseBlockLocation(locationcode)) throw new Error('Enter a real location and its lot.');
    const matches = suspendPickerRows(state.source,{location:locationcode},state.catalog).filter(row=>suspendField(row,'locationcode').toUpperCase()===locationcode
        && suspendField(row,'lotcode').toUpperCase()===lotcode);
    if (matches.length>1) throw new Error('Choose the exact inventory card below.');
    return matches.length ? {row:matches[0],manual:false} : {row:{...suspendPhysicalChoice(state.source),locationcode,lotcode},manual:true};
}

function readSuspendPickerChoice(state,button) {
    const uid = button.closest('[data-suspend-master]')?.dataset.suspendMaster;
    return uid ? {row:state.rows.get(uid),manual:false} : manualSuspendChoice(state);
}

async function commitSuspendPickerBatch(state,button) {
    state.busy = true;
    const starting = state.selected.size;
    paintSuspendPicker(state);
    try {
        await saveSelectedSuspendPickerLocations(state.selected,choice=>{
            if (state.scope!==suspendWorkspaceScope()) throw staleSupabaseReadScopeError();
            return submitSuspendCandidate(state.source,choice.row,'add',choice.manual);
        });
        if (button.matches('[data-done]') && state.scope===suspendWorkspaceScope()) state.dialog.close();
    } finally {
        state.busy = false;
        if (state.scope===suspendWorkspaceScope()) {
            if (state.selected.size!==starting) state.onSaved?.();
            paintSuspendPicker(state);
        }
    }
}

async function removeSuspendPickerLocation(state,row) {
    const candidate = state.existing.get(suspendPickerChoiceKey(row));
    if (!candidate) throw new Error('Refresh the Suspend locations and choose this row again.');
    state.busy = true;
    paintSuspendPicker(state);
    try {
        await submitSuspendCandidateRemoval(candidate);
        if (state.scope===suspendWorkspaceScope()) state.onSaved?.();
    } finally {
        state.busy = false;
        paintSuspendPicker(state);
    }
}

async function runSuspendPickerAction(state,button) {
    if (state.busy) return;
    if (button.matches('[data-add-selected],[data-done]')) return commitSuspendPickerBatch(state,button);
    if (!button.matches('[data-add],[data-replace],[data-remove],[data-manual-add],[data-manual-replace]')) return;
    const choice = readSuspendPickerChoice(state,button);
    if (!choice.row) return;
    if (button.matches('[data-remove]')) return removeSuspendPickerLocation(state,choice.row);
    const add = button.matches('[data-add],[data-manual-add]');
    if (!state.batch || !add) return saveSuspendPickerChoice(state,button,choice,add);
    const key = suspendPickerChoiceKey(choice.row);
    if (!state.existing.has(key)) toggleSuspendPickerSelection(state.selected,choice);
    paintSuspendPicker(state);
    const uid = button.closest('[data-suspend-master]')?.dataset.suspendMaster;
    if (uid) state.dialog.querySelector('[data-suspend-master="'+CSS.escape(uid)+'"] [data-add]')?.focus({preventScroll:true});
}

async function saveSuspendPickerChoice(state,button,{row,manual},add) {
    state.busy = true;
    button.disabled = true;
    try {
        if (getBloomscapesFarm()==='10-PH') await submitSuspendCandidate(state.source,row,add?'add':'replace',manual);
        else await saveOtherFarmSuspendChoice(state.source,row,add,manual);
        if (state.scope!==suspendWorkspaceScope()) return;
        state.dialog.close();
        state.onSaved?.();
    } finally {
        state.busy = false;
        button.disabled = false;
    }
}

async function saveOtherFarmSuspendChoice(source,row,add,manual) {
    const custom = manual ? {locationcode:row.locationcode,lotcode:row.lotcode} : null;
    if (add) return addSelectedDockSuspendDcRequestOptions(manual?[]:[row],source,custom?[custom]:[]);
    return changeSuspendPullLocation(source.UNIQUE_ID,manual?'':getRequestItemCodeOptionMasterId(row),'replace_location',null,custom);
}

function handleSuspendPickerClick(state,event) {
    const button = event.target.closest('button');
    if (!button || !state.dialog.open) return;
    if (state.scope!==suspendWorkspaceScope()) {state.dialog.close();return;}
    if (button.matches('[data-suspend-sub],[data-more]')) {
        changeSuspendPickerFilter(state,button);
        return;
    }
    if (button.matches('[data-photo]')) {
        const row = state.rows.get(button.closest('[data-suspend-master]').dataset.suspendMaster);
        openAvPhotoViewer(currentCanonicalAvPhotoUrls(row),suspendField(row,'commonname'),0,button);
        return;
    }
    void runSuspendPickerAction(state,button).catch(error=>{
        if (state.scope===suspendWorkspaceScope()) state.dialog.querySelector('[role="status"]').textContent=suspendTagErrorMessage(error);
    });
}

/** @param {object} source Exact tag. @param {object} options Picker scope and post-save callback. @returns {boolean} Prevents the default card action. */
function openSuspendFulfillmentPicker(source,options={}) {
    if (!source || !canReadSuspendQueue() || !resolveCanonicalRowAccess(currentUser,source).canManageLocations) return false;
    const addingOnly = !!options.onSaved;
    const splitStock = options.splitStock === true;
    const batch = getBloomscapesFarm()==='10-PH';
    const dialog = createSuspendWorkDialog(splitStock?'Split Locations':'Change / Add Location',suspendPickerForm(addingOnly,!splitStock && batch,batch));
    const state = {dialog,source,scope:suspendWorkspaceScope(),addingOnly,sub:!splitStock && !!options.sub,limit:18,
        splitStock,onSaved:options.onSaved,batch,selected:new Map(),existing:new Map()};
    if (splitStock) dialog.querySelector('.suspend-choice-check').hidden = true;
    dialog.onclick = event=>handleSuspendPickerClick(state,event);
    dialog.oninput = ()=>{state.limit=18;paintSuspendPicker(state);};
    paintSuspendPicker(state);
    if (state.sub) dialog.querySelector('[name="itemSearch"]').focus();
    if (getDatasetState('master')?.rowCompleteness!=='complete') void ensureDatasetLoaded('master','full',{preserveRequestedMode:true})
        .then(()=>paintSuspendPicker(state)).catch(error=>{
            if (dialog.open && state.scope===suspendWorkspaceScope()) dialog.querySelector('[role="status"]').textContent=suspendTagErrorMessage(error);
        });
    return false;
}

/** @param {string} uniqueId Exact source tag key. @returns {*} Result from the authorized location workflow. */
function selectSuspendFulfillmentLocation(uniqueId) {
    const row = findDockSuspendDcRequestMirrorRowByUniqueId(uniqueId);
    if (!row) return;
    if (getBloomscapesFarm()==='10-PH') return closeDockSuspendDcRequestFromCard(uniqueId);
    const selected = getRequestItemCodeOptionRows(row).filter(candidate=>suspendField(candidate,'locationcode')===suspendField(row,'locationcode')
        && suspendField(candidate,'lotcode')===suspendField(row,'lotcode'));
    if (selected.length===1) return changeSuspendPullLocation(uniqueId,getRequestItemCodeOptionMasterId(selected[0]),'replace_location');
    return openSuspendPullPicker(uniqueId);
}

function changeSuspendPickerFilter(state,button) {
    if (button.hasAttribute('data-more')) state.limit+=18;
    else {
        state.sub=!state.sub;
        state.limit=18;
    }
    paintSuspendPicker(state);
    if (state.sub && button.hasAttribute('data-suspend-sub')) state.dialog.querySelector('[name="itemSearch"]').focus();
}

function mountSuspendCompletionSurface(dialog) {
    const previous = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className='suspend-work-overlay';
    const background = [...document.body.children].filter(node=>node instanceof HTMLElement && !node.inert
        && !['SCRIPT','LINK','STYLE','TEMPLATE','NOSCRIPT'].includes(node.tagName));
    background.forEach(node=>{node.inert=true;});
    dialog.setAttribute('aria-modal','true');
    overlay.append(dialog);
    document.body.append(overlay);
    dialog.open=true;
    const focus = requestAnimationFrame(()=>{if (dialog.open) dialog.querySelector('[data-cancel]').focus({preventScroll:true});});
    dialog.addEventListener('keydown',event=>{
        if (event.key==='Escape') {event.preventDefault();event.stopPropagation();dialog.close();return;}
        if (event.key==='Tab') keepSuspendModalFocus(dialog,event);
    });
    dialog.addEventListener('close',()=>{
        cancelAnimationFrame(focus);
        overlay.remove();
        background.forEach(node=>{node.inert=false;});
        if (previous?.isConnected && !document.querySelector('dialog[open]')) previous.focus({preventScroll:true});
    },{once:true});
}

function keepSuspendModalFocus(dialog,event) {
    const targets = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)')].filter(node=>node.getClientRects().length);
    const first=targets[0], last=targets.at(-1);
    if (!first) return;
    if (event.shiftKey && document.activeElement===first) {event.preventDefault();last.focus();}
    if (!event.shiftKey && document.activeElement===last) {event.preventDefault();first.focus();}
}

function suspendCompleteHeader(source,quantity) {
    const group = getDockSuspendDcRequestGroupParts(source);
    return '<p class="suspend-order-heading">Order Qty: '+esc(String(quantity))+' · Dock '+esc(group.dock)
        +' · Drop/Stop '+esc(group.drop)+' · '+esc(group.customer)+' / '+esc(group.consignee)+' · Rep: '
        +esc(getDockSuspendDcRequestSalesRepName(source))+'</p>';
}

function suspendSplitCard(state,tag) {
    const uid = getDockSuspendDcRequestSourceUid(tag);
    const choice = suspendPhysicalChoice(tag);
    const target = {ITEMCODE:choice.itemcode,LOCATIONCODE:choice.locationcode,LOTCODE:choice.lotcode,WAREHOUSEID:'10-PH'};
    const physical = resolveCanonicalInventoryRow(target);
    const rawWeight = suspendField(physical || tag,'wingdingunits');
    if (rawWeight) state.weights.set(uid,Number(rawWeight.replaceAll(',','')));
    const field = '<label>Qty from '+esc(choice.locationcode)+'<input type="number" inputmode="numeric" step="1" min="0" max="'
        +state.quantity+'" data-allocate="'+esc(uid)+'" value="'+esc(String(state.selected.get(uid) ?? ''))+'"></label>'
        +(state.shipping ? '<output data-split-wingding></output>' : '');
    return '<article class="app-smart-card app-drive-compact-card app-shared-drive-layout" data-suspend-allocation="'+esc(uid)+'">'
        +suspendInventoryCard(physical || target,field)+'</article>';
}

function paintSuspendSplit(state) {
    const current = findDockSuspendDcRequestMirrorRowByUniqueId(state.source.UNIQUE_ID);
    if (!current || state.scope!==suspendWorkspaceScope()) {state.dialog.close();return;}
    state.source = current;
    state.rows = suspendGroupMirrors(current);
    state.weights.clear();
    state.dialog.querySelector('[data-split-rows]').innerHTML = state.rows.map(row=>suspendSplitCard(state,row)).join('');
    if (state.shipping) state.dialog.querySelectorAll('[data-allocate]').forEach(control=>paintSuspendWeight(state,control));
    state.choices = state.rows.map(row=>({...suspendPhysicalChoice(row),source_uid:getDockSuspendDcRequestSourceUid(row)}));
    updateSuspendRemaining(state);
}

function paintSuspendWeight(state,control) {
    const factor = state.weights.get(control.dataset.allocate);
    const qty = state.selected.get(control.dataset.allocate) || 0;
    const total = Number.isFinite(factor) && factor>=0 ? (qty*factor).toLocaleString() : '—';
    control.closest('[data-suspend-allocation]').querySelector('[data-split-wingding]').textContent = total+' WingDing units';
}

function suspendModalAllocations(state) {
    return state.choices.map(row=>({...row,qty:state.selected.get(row.source_uid) ?? 0})).filter(row=>row.qty!==0);
}

function updateSuspendRemaining(state) {
    const entries = suspendModalAllocations(state);
    const total = entries.reduce((sum,row)=>sum+row.qty,0);
    const percentage = state.quantity && Number.isFinite(total) ? (100*total/state.quantity).toFixed(0) : '—';
    const text = 'Allocated '+(Number.isFinite(total)?total:'—')+' / '+state.quantity+' ('+percentage+'%)';
    state.dialog.querySelector('[data-remaining]').textContent = state.shipping ? text : 'Remaining Needed: '+(state.quantity-total);
    state.dialog.querySelector('[data-submit-split]').disabled = state.busy
        || entries[0]?.source_uid!==getDockSuspendDcRequestSourceUid(state.source)
        || !suspendAllocationValid(entries,state.quantity,state.shipping && entries.length===1 ? 'full' : 'partial',state.shipping);
}

async function commitSuspendModal(state,mode,button,selected,confirmShort=false) {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    try {
        await submitSuspendAllocation(state.source,selected,mode,confirmShort);
        if (state.scope===suspendWorkspaceScope()) {state.dialog.close();showToast('Tag Complete','The allocation is saved in Docks.');}
    } catch (error) {
        if (state.scope===suspendWorkspaceScope()) state.dialog.querySelector('[role="status"]').textContent=suspendTagErrorMessage(error);
    } finally {
        state.busy=false;
        button.disabled=false;
        if (state.dialog.open && state.choices.length) updateSuspendRemaining(state);
    }
}

function showSuspendShortConfirmation(state,allocated) {
    const confirmation = state.dialog.querySelector('[data-short-confirmation]');
    state.dialog.querySelector('[data-split]').hidden = true;
    confirmation.querySelector('p').textContent = 'Allocated '+allocated+' of '+state.quantity+' ordered — Short by '+(state.quantity-allocated);
    confirmation.hidden = false;
    confirmation.querySelector('[data-edit-short]').focus({preventScroll:true});
}

function dispatchSuspendCompletion(state,button) {
    if (button.matches('[data-full]')) {
        const uid = getDockSuspendDcRequestSourceUid(state.source);
        void commitSuspendModal(state,'full',button,new Map([[uid,state.quantity]]));
        return;
    }
    if (button.matches('[data-edit-short]')) {
        state.dialog.querySelector('[data-short-confirmation]').hidden = true;
        state.dialog.querySelector('[data-split]').hidden = false;
        state.dialog.querySelector('[data-submit-split]').focus({preventScroll:true});
        return;
    }
    const entries = suspendModalAllocations(state);
    const mode = state.shipping && entries.length===1 ? 'full' : 'partial';
    const total = entries.reduce((sum,row)=>sum+row.qty,0);
    if (!suspendAllocationValid(entries,state.quantity,mode,state.shipping)) return;
    const confirmed = button.matches('[data-confirm-short]');
    if (state.shipping && total<state.quantity && !confirmed) showSuspendShortConfirmation(state,total);
    else void commitSuspendModal(state,mode,button,state.selected,confirmed);
}

function handleSuspendCompletionClick(state,event) {
    const button = event.target.closest('button');
    if (!button || !state.dialog.open || state.busy) return;
    if (state.scope!==suspendWorkspaceScope()) {state.dialog.close();return;}
    if (button.matches('[data-partial]')) {
        state.dialog.querySelector('[data-split]').hidden=false;
        paintSuspendSplit(state);
        return;
    }
    if (button.matches('[data-pick]')) {
        openSuspendFulfillmentPicker(state.source,{splitStock:state.shipping,onSaved:()=>{if (state.dialog.open) paintSuspendSplit(state);}});
        return;
    }
    if (button.matches('[data-full],[data-submit-split],[data-confirm-short],[data-edit-short]')) {
        dispatchSuspendCompletion(state,button);
        return;
    }
    if (button.matches('[data-photo]')) {
        const key=button.closest('[data-suspend-allocation]').dataset.suspendAllocation;
        const tag=state.rows.find(row=>getDockSuspendDcRequestSourceUid(row)===key);
        const {itemcode,locationcode,lotcode} = suspendPhysicalChoice(tag);
        openAvPhotoViewer(currentCanonicalAvPhotoUrls({itemcode,locationcode,lotcode,WAREHOUSEID:'10-PH'}),locationcode,0,button);
    }
}

/** @param {object} source Selected exact tag. @returns {boolean} Prevents the default card action. */
function openSuspendFulfillmentDialog(source) {
    const quantity = suspendOrderQuantity(source);
    const disabled = !quantity || isFalseBlockLocation(suspendField(source,'locationcode'));
    const shipping = usesScopedProductionSoc();
    const body = suspendCompleteHeader(source,quantity)+'<div class="suspend-choice-buttons"><button type="button" data-full'
        +(disabled?' disabled':'')+'>✅ Complete in Full ('+quantity+')</button><button type="button" data-partial'
        +(quantity<2 && !shipping?' disabled':'')+'>'+(shipping?'Split Locations':'➗ Partial Fill (Split Order)')+'</button></div>'
        +'<section data-split hidden><p data-remaining aria-live="polite"></p><div data-split-rows></div>'
        +'<button type="button" data-pick>+ Pick Another Drive Mode Location / Sub</button>'
        +'<button type="button" data-submit-split disabled>Complete Split</button></section>'
        +'<section data-short-confirmation hidden aria-label="Confirm short allocation"><p aria-live="polite"></p>'
        +'<button type="button" data-edit-short>Edit Allocations</button><button type="button" data-confirm-short>Complete Short</button></section>'
        +'<p role="status">'
        +(disabled?'Choose a real fill location on the tag before completing.':'')+'</p>';
    const dialog = createSuspendWorkDialog('Complete Suspend Tag',body,true);
    const state = {source,dialog,scope:suspendWorkspaceScope(),quantity,shipping,rows:[],choices:[],weights:new Map(),selected:new Map(),busy:false};
    if (shipping && quantity) {
        dialog.querySelector('[data-split]').hidden = false;
        paintSuspendSplit(state);
    }
    dialog.onclick=event=>handleSuspendCompletionClick(state,event);
    dialog.oninput=event=>{
        if (!event.target.matches('[data-allocate]')) return;
        state.selected.set(event.target.dataset.allocate,event.target.value==='' ? 0 : event.target.valueAsNumber);
        if (state.shipping) paintSuspendWeight(state,event.target);
        updateSuspendRemaining(state);
    };
    return false;
}
