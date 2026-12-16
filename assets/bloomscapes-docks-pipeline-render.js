const dockHandoffLabels = {send_to_tagging:'Send to Tagging',tag:'Tagging Done',mta_done:'MARK MTA DONE',
    mta_yes:'Mark MTA customer',mta_no:'Clear MTA flag',racks:'Save rack count',complete_loading:'Loaded / Done'};

function handoffButton(action,id) {
    return '<button type="button" data-dock-pipeline-action="'+action+'" data-order-id="'+escapeHtml(id)
        +'" class="dock-handoff-button">'+dockHandoffLabels[action]+'</button>';
}

/** @param {string} view Active Docks stage. @param {object} snapshot Authorized drop snapshot. @param {boolean} readOnly Read-only visit.
 * @returns {string} Drop handoff actions and status from the verified receipt. */
function renderDockHandoffControls(view,snapshot,readOnly) {
    if (!snapshot?.anchor) return '';
    const {anchor,record,ready,reviewer,needs_mta:needsMta,paperwork} = snapshot;
    let controls = '';
    if (record?.drop_status === 'mta_hold') controls += '<strong>MTA HOLD · LOADING STOPPED</strong>';
    if (record?.drop_status === 'tagged_waiting') controls += '<strong>Waiting for higher MTA drop</strong>';
    if (record?.drop_status === 'loaded') controls += '<strong>Loaded</strong>';
    if (paperwork || record?.paperwork_changes_ready) controls += '<span>Paperwork Changes Ready</span>';
    if (needsMta || record?.is_mta_customer) controls += '<span>MTA customer</span>';
    if (readOnly) return controls;
    if (!record && ready && view === 'docks_inspector_copy') controls += handoffButton('send_to_tagging',anchor);
    if (view === 'docks_tagging_view' && snapshot.rows?.length) controls += handoffButton('tag',anchor);
    if (record?.drop_status === 'tagging' && reviewer) controls += handoffButton(record.is_mta_customer ? 'mta_no' : 'mta_yes',anchor);
    if (record?.drop_status === 'mta_hold' && reviewer) controls += handoffButton('mta_done',anchor);
    if (record?.drop_status === 'ready_to_load' && view === 'docks_loading_crew') controls +=
        '<label>Racks <input data-dock-racks type="number" min="0" max="1000" step="1" inputmode="numeric" value="'
        +record.rack_count+'"></label>'+handoffButton('racks',anchor)+handoffButton('complete_loading',anchor);
    return controls;
}

/** @param {object} state Docks visit. @param {object} receipt Current realtime record. @param {object} previous Prior realtime record.
 * @returns {void} Alerts the appropriate crew and refreshes the existing view. */
function notifyDockHandoffChange(state,receipt,previous) {
    const key = JSON.stringify([receipt.dock_number,receipt.trip_number,receipt.stop_number]);
    const knownStatus = state.noticeByDrop?.get(key) ?? previous?.drop_status;
    state.noticeByDrop ||= new Map();
    if (state.noticeByDrop.size >= 50) state.noticeByDrop.delete(state.noticeByDrop.keys().next().value);
    state.noticeByDrop.set(key,receipt.drop_status);
    if (receipt.drop_status !== knownStatus) {
        const label = 'Dock '+receipt.dock_number+' · Drop '+receipt.stop_number;
        if (receipt.drop_status === 'mta_hold' && ['dylan_collyge','jd_jones'].includes(currentUser)) showToast('MTA hold',label,true);
        if (receipt.drop_status === 'ready_to_load' && state.permissions?.docks_loading_crew === 'Y') showToast('Ready to load',label);
    }
    state.pages.clear();
    if (isViewVisible('docks')) scheduleDocksRender(0);
}

/** @param {object} row Verified Tagging line. @returns {string} Source tag, line position and field color. */
function displayDockTaggingBadge(row) {
    const code = String(row.tagcode || '').trim();
    const position = '#'+row.line_number+'/'+row.line_count;
    const color = String(row.fieldtagcolor || '').trim();
    const tone = /^(red|orange|yellow|green|blue|purple|pink|white|black)$/i.test(color) ? color.toLowerCase() : '';
    return '<div class="pull-card-badges"><span data-pull-tag-code>'+escapeHtml(code ? 'TAG: '+code+' · '+position : position)
        +'</span><span data-pull-field-tag="'+tone+'">FIELD TAG: '+escapeHtml(color || 'No I.D')+'</span></div>';
}

/** @param {object} row Verified Tagging line. @returns {string} Read-only tag evidence for the active drop. */
function renderDockTaggingRow(row) {
    const title = row.commonname || row.itemcode;
    const tag = displayDockTaggingBadge(row);
    const facts = [
        ['Dock',row.dock],['Status',({live:'Live Driver',trailer:'Trailer',blank:'Blank'})[row.dock_status]],
        ['Drop',row.stopnumber],['Quantity',row.quantity],['Location',row.locationcode],['ItemCode',row.itemcode]
    ];
    return '<article class="dock-handoff-tag" data-checker-copy-card data-tagging-row="'+escapeHtml(row.unique_id)+'"><div><strong>'
        +escapeHtml(title)+'</strong>'+tag+'</div><dl>'+facts.filter(([,value])=>value != null && value !== '')
        .map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+escapeHtml(String(value))+'</dd></div>').join('')+'</dl></article>';
}

/** @param {object} row Active order and signed Tag Room state. @returns {Array} Dock status and available next action. */
function dockTaggingAction(row) {
    const status=row.tag_state?.dock_tagging_status;
    if (status==='TAGGED') return ['Tagged',''];
    return row.inspector_pass === true ? ['Ready on Dock','tag-lines'] : ['Pending Tag Room',''];
}

/** @param {object} line Signed active order. @returns {string} Exact trip and stop key. */
function tagRoomStopIdentity(line) {
    return JSON.stringify([line.dock_number,line.trip_number,line.stop_number]);
}

function tagRoomAction(line) {
    const status=line.tag_state?.tag_room_status;
    if (status==='DELIVERED_TO_DOCK') return ['Delivered to Dock',''];
    return status==='TAGS_PULLED' ? ['Tags Pulled','deliver-tags'] : ['Pending','pull-tags'];
}

function tagWorkflowButton(key,operation,label,attribute='data-tag-line') {
    const intent=operation ? ' data-tag-operation="'+operation+'"' : '';
    return '<button type="button" '+attribute+'="'+esc(key)+'"'+intent+'>'+esc(label)+'</button>';
}

function tagOrderCard(line,room) {
    const [label,operation]=room ? tagRoomAction(line) : dockTaggingAction(line);
    const actionLabel=operation==='pull-tags'?'Tags Pulled':operation==='deliver-tags'
        ? 'Delivered to Dock #'+line.dock_number : 'Tagged';
    return '<article class="agmetric-tagging-row"><strong>'+esc(line.commonname || line.itemcode)+'</strong>'+
        '<span>'+esc(line.itemcode)+' · '+esc(line.contsize)+'</span>'+
        (line.formatted_upc ? '<span>UPC '+esc(line.formatted_upc)+'</span>' : '')+
        '<span>'+line.allocated_qty+' pieces '+(line.is_short?'<b>SHORT</b>':'')+'</span><small>'+label+'</small>'+
        (operation ? tagWorkflowButton(line.order_line_key,operation,actionLabel) : '')+'</article>';
}

function tagStopTools(state,rows,room) {
    if (!rows.length) return '';
    const unpulled=rows.some(row=>tagRoomAction(row)[1]==='pull-tags');
    const delivery=!unpulled && rows.some(row=>tagRoomAction(row)[1]==='deliver-tags');
    const tagged=rows.every(row=>dockTaggingAction(row)[0]!=='Pending Tag Room')
        && rows.some(row=>dockTaggingAction(row)[1]==='tag-lines');
    const group=(operation,title)=>tagWorkflowButton(state.stop,operation,title,'data-tag-batch');
    if (room) return unpulled?group('pull-tags','Pull All on Stop'):delivery?group('deliver-tags','Deliver Stop to Dock #'+state.dock):'';
    return tagged?group('tag-lines','Tag All on Stop'):'';
}

function renderTagDockChoices(rows) {
    const docks=[...new Set(rows.map(row=>row.dock_number))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    return docks.map(dock=>tagWorkflowButton(dock,'','Dock #'+dock,'data-tag-dock')).join('');
}

function renderTagStopChoices(rows) {
    const stops=new Map(rows.map(row=>[tagRoomStopIdentity(row),row]));
    return Array.from(stops,([key,row])=>tagWorkflowButton(key,'',
        'Stop #'+row.stop_number+' · '+(row.consigneename || row.customername)+' · Trip '+row.trip_number,'data-tag-stop')).join('');
}

/** @param {object} state Current dock, stop and canonical workflow rows. @returns {string} Current drill level. */
function renderAgMetricTagDrill(state) {
    const room=state.mode==='room';
    const rows=state.rows.filter(row=>(room || row.inspector_pass === true) && (!room || !state.upcOnly || row.formatted_upc)
        && (!state.dock || row.dock_number===state.dock) && (!state.stop || tagRoomStopIdentity(row)===state.stop));
    if (!rows.length) return '<p>No active order lines match.</p>';
    if (!state.dock) return renderTagDockChoices(rows);
    const heading='<h2>Dock #'+esc(state.dock)+'</h2>';
    if (!state.stop) return heading+renderTagStopChoices(rows);
    const stop=rows[0];
    return heading+'<h3>Stop #'+esc(stop.stop_number)+' · '+esc(stop.consigneename || stop.customername)+'</h3>'+
        tagStopTools(state,rows,room)+rows.map(row=>tagOrderCard(row,room)).join('');
}

let taggingWorkspace;
let taggingRevision=0;

/** @returns {number} Current confirmed Tagging revision for the Docks view. */
function agMetricTaggingRevision() {
    return taggingRevision;
}


/** @param {object} profile Signed native profile. @param {object} matrix Signed access resolution.
 * @returns {object} Standalone route, settings and read-only Docks status permissions. */
function agMetricTaggingGrant(profile,matrix) {
    const active=!!profile?.id && !profile.disabled_at && !profile.must_change_password && matrix?.verified===true
        && matrix.username===profile.username && matrix.active!==false && (!matrix.profile_id || matrix.profile_id===profile.id);
    const owner=active && profile.role==='super-admin';
    const settings=owner || active && matrix.can_manage_tag_room==='Y';
    const open=settings || active && matrix.can_access_tagging==='Y';
    return {open,settings,badges:open || active && matrix.can_assign_docks==='Y'};
}

/** @returns {object} Effective tagging access of the signed, non-preview visitor. */
function currentAgMetricTaggingGrant() {
    if (!usesScopedProductionSoc() || !nativeAuthSessionActive || borrowedHelpPreview() || nativeAuthProfile?.username!==currentUser) {
        return {open:false,settings:false,badges:false};
    }
    return agMetricTaggingGrant(nativeAuthProfile,resolveUserAccessMatrix());
}

/** @param {string} view Primary route. @returns {string} Returns the route and creates its standalone root when needed. */
function prepareAgMetricTaggingView(view) {
    if (view!=='tagging' || !currentAgMetricTaggingGrant().open || document.getElementById('view-tagging')) return view;
    const wrapper=document.getElementById('view-wrapper');
    if (!wrapper) return view;
    const root=wrapper.appendChild(document.createElement('section'));
    root.id='view-tagging';
    root.className='hidden';
    return view;
}

/** @param {object} scope Signed transport scope. @param {object} options Read cursor lifetime and route.
 * @returns {Promise<Array>} Complete bounded collection of active line states. */
async function readAgMetricTaggingRows(scope,options={}) {
    const rows=[];
    let after='';
    for (let page=0;page<12;page++) {
        const batch=await readShippingWorkPage(scope,'tagging',{...options,after});
        rows.push(...batch);
        if (batch.length<100) return rows;
        after=batch.at(-1).order_line_key;
    }
    throw Error('Choose a dock to narrow the Tagging list.');
}

function paintTaggingWorkspace(state) {
    const {root,mode,upcOnly}=state;
    for (const button of root.querySelectorAll('[data-tag-mode],[data-tag-upc]')) {
        button.setAttribute('aria-pressed',String(button.dataset.tagMode===mode || button.dataset.tagUpc===String(upcOnly)));
    }
    root.querySelector('[data-tag-filter-row]').hidden=mode!=='room';
    root.querySelector('[data-tag-drill]').innerHTML=renderAgMetricTagDrill(state);
}

async function initializeAgMetricTagging(state) {
    try {
        state.scope=await openShippingServiceScope();
        if (!state.current()) return;
        const [rows,settings]=await Promise.all([readAgMetricTaggingRows(state.scope),readTagRoomSettings(state.scope)]);
        if (!state.current()) return;
        Object.assign(state,{rows,upcOnly:settings.require_formatted_upc===true});
        const setting=state.root.querySelector('[data-tag-default]');
        if (setting) setting.checked=state.upcOnly;
        state.status.textContent='';
        paintTaggingWorkspace(state);
    } catch(error) {if(state.current()) state.status.textContent=error.message;}
}

function applyTagRoomState(state,receipt) {
    const updates=new Map(receipt.rows.map(row=>[row.order_line_key,row]));
    state.rows=state.rows.map(line=>updates.has(line.order_line_key)
        ? {...line,tag_state:updates.get(line.order_line_key)} : line);
    taggingRevision++;
}

async function runTaggingWorkspaceAction(state,operation,input) {
    if (!state.scope || state.writing || !state.current()) return;
    state.writing=true;
    const key=JSON.stringify([operation,input]), id=state.commands.get(key) || crypto.randomUUID();
    state.commands.set(key,id);
    try {
        const receipt=await runTagRoomWorkflowCommand(state.scope,operation,input,id);
        if (!state.current()) return;
        state.commands.delete(key);
        if (operation==='save-settings') state.upcOnly=receipt.require_formatted_upc;
        else applyTagRoomState(state,receipt);
        state.status.textContent='';
        paintTaggingWorkspace(state);
    } catch(error) {
        if (!state.current()) return;
        state.status.textContent=error.message;
        const setting=state.root.querySelector('[data-tag-default]');
        if (operation==='save-settings' && setting) setting.checked=!input.require_formatted_upc;
    } finally {state.writing=false;}
}

function dispatchTaggingWorkflow(state,data) {
    const line=data.tagLine ? state.rows.find(row=>row.order_line_key===data.tagLine)
        : state.rows.find(row=>tagRoomStopIdentity(row)===data.tagBatch);
    if (!line) return;
    const {dock_number,trip_number,stop_number}=line;
    void runTaggingWorkspaceAction(state,data.tagOperation,{dock_number,trip_number,stop_number,
        order_line_key:data.tagLine,upc_only:state.mode==='room' && state.upcOnly});
}

function bindAgMetricTagging(state) {
    const {root}=state;
    root.onclick=event=>{
        const data=event.target.closest('button')?.dataset;
        if (!data || !state.current() || state.writing) return;
        if (data.tagOperation) return dispatchTaggingWorkflow(state,data);
        if (data.tagMode) Object.assign(state,{mode:data.tagMode,dock:'',stop:''});
        if (data.tagDock) Object.assign(state,{dock:data.tagDock,stop:''});
        if (data.tagStop) state.stop=data.tagStop;
        if (data.tagUpc) state.upcOnly=data.tagUpc==='true';
        paintTaggingWorkspace(state);
        updateGlobalBackButton();
    };
    root.onchange=event=>{
        if (event.target.hasAttribute('data-tag-default') && currentAgMetricTaggingGrant().settings) {
            void runTaggingWorkspaceAction(state,'save-settings',{require_formatted_upc:event.target.checked});
        }
    };
}

/** @param {Element|null} anchor Business areas in the mounted or parked drawer. @returns {void} Renders the granted entry. */
function syncAgMetricTaggingMenu(anchor) {
    if (!anchor?.parentElement) return;
    const open=currentAgMetricTaggingGrant().open;
    let tile=anchor.parentElement.querySelector(':scope > #drawer-tagging-btn');
    if (!tile && open) {
        tile=document.createElement('button');
        tile.type='button';
        tile.id='drawer-tagging-btn';
        tile.className='drawer-item';
        tile.textContent='Tagging';
        tile.onclick=()=>{setMenuOpenState(false);switchView('tagging');};
        anchor.before(tile);
    }
    if (tile) tile.hidden=!open;
}

function renderFieldTaggingTab() {
    if (!canOpenFieldTagging()) return '';
    const attrs=buildFastInvokeAttrs('switchView',[fieldTaggingRoute],'Open Field Tagging');
    return '<button type="button" '+attrs+'>Field Tagging</button>';
}

/** @returns {void} Renders the authorized Tagging workspace for the current account. */
function openAgMetricTaggingWorkspace() {
    const root=document.getElementById('view-tagging'),permissions=currentAgMetricTaggingGrant();
    if (!root || !permissions.open) return;
    const identity=getSupabaseReadIdentityScope(),farm=getBloomscapesFarm();
    const current=()=>root.isConnected && getCurrentVisibleViewId()==='tagging' && identity===getSupabaseReadIdentityScope()
        && farm===getBloomscapesFarm() && currentAgMetricTaggingGrant().open && taggingWorkspace===state;
    root.classList.add('agmetric-tagging');
    root.innerHTML='<nav aria-label="Tagging view"><button type="button" data-tag-mode="room">Tag Room</button>'+
        '<button type="button" data-tag-mode="dock">Dock Tagging</button>'+renderFieldTaggingTab()+'</nav><div data-tag-filter-row>'+
        '<button type="button" data-tag-upc="false">All Dock-Assigned</button><button type="button" data-tag-upc="true">UPC Only</button>'+
        (permissions.settings?'<label><input type="checkbox" data-tag-default> Default to UPC only</label>':'')+
        '</div><p role="status">Loading active orders…</p><section data-tag-drill></section>';
    const state={root,current,status:root.querySelector('[role=status]'),mode:'room',dock:'',stop:'',
        upcOnly:false,rows:[],commands:new Map()};
    taggingWorkspace=state;
    bindAgMetricTagging(state);
    void initializeAgMetricTagging(state);
}

/** @param {object} context Universal header Back context. @returns {boolean|undefined} One drill step or shared view history. */
function backAgMetricTaggingSurface(context) {
    const state=taggingWorkspace;
    if (!state?.current() || !state.dock) {
        if (!context.restoreViewBack()) fastBackHome();
        return false;
    }
    if (state.stop) state.stop='';
    else state.dock='';
    paintTaggingWorkspace(state);
    updateGlobalBackButton();
    return false;
}

const dockPipelineFields = [
    ['qacode','QA Code'],['wingdingunits','WINGDINGUNITS'],['dock','DOCK'],['stopnumber','STOPNUMBER'],
    ['picknote','PICKNOTE'],['itemcode','ITEMCODE'],['descriptorcode','DESCRIPTORCODE'],
    ['printedcontainercode','PRINTEDCONTAINERCODE'],['locationcode','LOCATIONCODE'],['lotcode','LOTCODE']
];

/** @param {string[]} field Name and label. @param {object} row Order. @returns {string} Fact markup. */
function dockPipelineFact([key,label], row) {
    return `<div><dt class="text-emerald-200">${label}</dt><dd class="break-words">${pullHtml(row[key])}</dd></div>`;
}

/** @param {object} row Order. @param {string} view Stage. @param {boolean} readOnly Preview. @returns {string} Stage controls. */
function dockPipelineRowButtons(row, view, readOnly) {
    const actions = row.stage === 'loaded' || readOnly || view === 'docks_loading_crew' && usesScopedProductionSoc() ? [] : dockPipelineActions[view] || [];
    return actions.map(([action,label]) => `<button type="button" data-dock-pipeline-action="${action}"
        data-order-id="${pullHtml(row.unique_id)}" class="rounded-lg border border-emerald-400 px-3 py-2">${label}</button>`).join('');
}

/** @param {object} row Order. @param {string} view Stage. @param {boolean} readOnly Preview. @returns {string} Order card. */
function renderDockPipelineCard(row, view, readOnly) {
    const fieldMarkup = dockPipelineFields.map(field=>dockPipelineFact(field,row)).join('');
    const strip = ['docks_loading_crew','docks_order_pulling'].includes(view) ? renderOrderPullLine(row) : '';
    const fixed = view === 'docks_inspector_copy' && row.fixed_at ? '<p>🔧 Mistake Fixed — Re-Inspect</p>' : '';
    const loaded = row.stage === 'loaded' ? '<p>✓ Loaded</p>' : '';
    return `<article class="space-y-3 rounded-xl border border-emerald-700 bg-emerald-950 p-3 text-white" data-dock-pipeline-row="${pullHtml(row.unique_id)}">
        <h3 class="text-base font-bold">${pullHtml(row.commonname || row.itemcode)}</h3>
        ${fixed}${loaded}<dl class="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">${fieldMarkup}</dl>
        ${strip}<div class="flex flex-wrap gap-2">${dockPipelineRowButtons(row,view,readOnly)}</div></article>`;
}

/** @param {object[]} source Authorized SOC. @param {number} level Current directory depth.
 * @returns {Map} Active lines by normalized dock, trip and stop. */
function loadingDropIndex(source,level) {
    const groups = new Map();
    if (level !== 1) return groups;
    for (const row of activePlanStartRows(source)) {
        const key = dockPlanKey(row,level);
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(row);
    }
    return groups;
}

/** @param {object} group Group. @param {number} index Directory index. @param {number} level Browse depth. @param {Map} drops Drop lines. @returns {string} Directory button. */
function renderDockPipelineGroup(group, index, level, drops) {
    const lines = drops?.size ? drops.get(dockPlanKey(group,level)) : null;
    const label = level ? 'STOPNUMBER '+(group.stopnumber || 'Unassigned') : 'DOCK '+(group.dock || 'Unassigned');
    const trip = level && group.trip ? ` · Trip ${pullHtml(group.trip)}` : '';
    const progress = level && group.total ? ` · ${Math.floor(100*group.completed/group.total)}% inspector complete` : '';
    return `<button type="button" data-dock-pipeline-group="${index}"
        class="block w-full rounded-xl border border-emerald-700 bg-emerald-950 p-3 text-left text-white">
        <strong>${pullHtml(label)}</strong>${trip} · ${group.rows} rows${progress}${dockLoadingNotes([group,...(group.loadLines ?? lines?.map(generalDockInstruction) ?? [])])}</button>`;
}

/** @param {HTMLElement} container Docks lane. @param {HTMLElement} crumb Docks summary. @param {object} state Verified drop state. @returns {void} Updates the Docks lane. */
function paintDockPipeline(container, crumb, {view, page, query, error, busy, readOnly, writing}) {
    const level = Object.hasOwn(query,'stopnumber') ? 2 : Number(Object.hasOwn(query,'dock'));
    const source = typeof getBloomscapesDockBrowseSource==='function' ? getBloomscapesDockBrowseSource() : [];
    const {rows,groups} = scopedDockPlanStartRows(page,source,level);
    const loading = view === 'docks_loading_crew';
    const drops = loading && loadingDropIndex(source,level);
    const orders = (loading || view === 'docks_order_pulling') && level === 2 && new Map(source.map(row=>[dockStageUid(row),row]));
    const visible = orders ? rows.map(row=>orderPullSource(row,orders)) : rows;
    const title = level ? 'DOCK '+(query.dock || 'Unassigned') : 'Select a Dock';
    crumb.textContent = level === 2 ? title+' › STOPNUMBER '+(query.stopnumber || 'Unassigned') : title;
    container.setAttribute('aria-busy',String(busy));
    const tag = page?.handoff && (rows.length || !page.rows?.length) ? renderDockHandoffControls(view,page.handoff,readOnly) : rows.length && view === 'docks_tagging_view' && !readOnly
        ? `<button type="button" data-dock-pipeline-action="tag" data-order-id="${pullHtml(rows[0].unique_id)}"
            class="rounded-lg border border-emerald-700 p-3">✓ Tagging Done — Send STOPNUMBER to Loading Crew</button>` : '';
    const notes = loading && orders ? dockLoadingNotes(visible) : '';
    const summary = page?.summary;
    const completion = summary?.total ? `<p>${summary.completed}/${summary.total} Inspector completed (${Math.floor(summary.completed*100/summary.total)}%)</p>` : '';
    const message = error || (writing ? 'Saving change…' : busy && !page ? 'Loading orders…' : !rows.length && !groups.length ? 'No orders in this view.' : '');
    const tagging = Boolean(page?.handoff && view === 'docks_tagging_view');
    const blocked = ['mta_hold','tagged_waiting'].includes(page?.handoff?.record?.drop_status);
    container.innerHTML = '<div '+(tagging ? 'data-legacy-docks-tagging ' : '')+'class="space-y-2"><p role="status">'+pullHtml(message)
        +'</p>'+notes+completion+'<div class="dock-handoff-controls" data-checker-copy-card>'+tag+'</div>'
        +(groups.length ? '<div data-dock-pipeline-directory></div>' : '<div data-dock-pipeline-cards></div>')+'</div>';
    const locked = new Set(source.filter(dockStageSuspended).map(dockStageUid));
    const blocksStage = ['docks_checker_copy','docks_inspector_copy'].includes(view);
    const cards = container.querySelector('[data-dock-pipeline-cards]');
    if (cards) renderBloomscapesScrollCards(cards,visible,row=>bloomscapesListNode(tagging ? renderDockTaggingRow(row) : renderDockPipelineCard(row,view,readOnly || blocked || blocksStage && locked.has(row.unique_id))),
        {size:20,estimate:180});
    const list = container.querySelector('[data-dock-pipeline-directory]');
    if (list) renderBloomscapesScrollCards(list,groups,
        ({group,index})=>bloomscapesListNode(renderDockPipelineGroup(group,index,level,drops)),{size:40,estimate:60});
}
