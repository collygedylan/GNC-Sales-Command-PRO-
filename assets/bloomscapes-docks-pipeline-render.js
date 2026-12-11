const dockHandoffLabels = {send_to_tagging:'Send to Tagging',tag:'Tagging Done',mta_done:'MARK MTA DONE',
    mta_yes:'Mark MTA customer',mta_no:'Clear MTA flag',racks:'Save rack count'};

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
    if (paperwork || record?.paperwork_changes_ready) controls += '<span>Paperwork Changes Ready</span>';
    if (needsMta || record?.is_mta_customer) controls += '<span>MTA customer</span>';
    if (readOnly) return controls;
    if (!record && ready && view === 'docks_inspector_copy') controls += handoffButton('send_to_tagging',anchor);
    if (record?.drop_status === 'tagging' && view === 'docks_tagging_view') controls += handoffButton('tag',anchor);
    if (record?.drop_status === 'tagging' && reviewer) controls += handoffButton(record.is_mta_customer ? 'mta_no' : 'mta_yes',anchor);
    if (record?.drop_status === 'mta_hold' && reviewer) controls += handoffButton('mta_done',anchor);
    if (record?.drop_status === 'ready_to_load' && view === 'docks_loading_crew') controls +=
        '<label>Racks <input data-dock-racks type="number" min="0" max="1000" step="1" inputmode="numeric" value="'
        +record.rack_count+'"></label>'+handoffButton('racks',anchor);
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

const dockPipelineFields = [
    ['qacode','QA Code'],['wingdingunits','WINGDINGUNITS'],['dock','DOCK'],['stopnumber','STOPNUMBER'],
    ['picknote','PICKNOTE'],['itemcode','ITEMCODE'],['descriptorcode','DESCRIPTORCODE'],
    ['printedcontainercode','PRINTEDCONTAINERCODE'],['locationcode','LOCATIONCODE'],['lotcode','LOTCODE']
];

function dockPipelineFact([key,label], row) {
    return `<div><dt class="text-emerald-200">${label}</dt><dd class="break-words">${pullHtml(row[key])}</dd></div>`;
}

function dockPipelineRowButtons(row, view, readOnly) {
    const actions = row.stage === 'loaded' || readOnly ? [] : dockPipelineActions[view] || [];
    return actions.map(([action,label]) => `<button type="button" data-dock-pipeline-action="${action}"
        data-order-id="${pullHtml(row.unique_id)}" class="rounded-lg border border-emerald-400 px-3 py-2">${label}</button>`).join('');
}

function renderDockPipelineCard(row, view, readOnly) {
    const fieldMarkup = dockPipelineFields.map(field=>dockPipelineFact(field,row)).join('');
    const instructions = view === 'docks_loading_crew' ? [
        ['generalloadinstr','GENERALLOADINSTR'],['okloadinstructions','OKLOADINSTRUCTIONS']
    ].map(field=>dockPipelineFact(field,row)).join('') : '';
    const fixed = view === 'docks_inspector_copy' && row.fixed_at ? '<p>🔧 Mistake Fixed — Re-Inspect</p>' : '';
    const loaded = row.stage === 'loaded' ? '<p>✓ Loaded</p>' : '';
    return `<article class="space-y-3 rounded-xl border border-emerald-700 bg-emerald-950 p-3 text-white" data-dock-pipeline-row="${pullHtml(row.unique_id)}">
        <h3 class="text-base font-bold">${pullHtml(row.commonname || row.itemcode)}</h3>
        ${fixed}${loaded}<dl class="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">${fieldMarkup}</dl>
        <dl class="space-y-2 text-sm">${instructions}</dl><div class="flex flex-wrap gap-2">${dockPipelineRowButtons(row,view,readOnly)}</div></article>`;
}

function renderDockPipelineGroup(group, index, level) {
    const label = level ? 'STOPNUMBER '+(group.stopnumber || 'Unassigned') : 'DOCK '+(group.dock || 'Unassigned');
    const trip = level && group.trip ? ` · Trip ${pullHtml(group.trip)}` : '';
    const progress = level && group.total ? ` · ${Math.floor(100*group.completed/group.total)}% inspector complete` : '';
    return `<button type="button" data-dock-pipeline-group="${index}"
        class="block w-full rounded-xl border border-emerald-700 bg-emerald-950 p-3 text-left text-white">
        <strong>${pullHtml(label)}</strong>${trip} · ${group.rows} rows${progress}</button>`;
}

/** @param {HTMLElement} container Docks lane. @param {HTMLElement} crumb Docks summary. @param {object} state Verified drop state. @returns {void} Updates the Docks lane. */
function paintDockPipeline(container, crumb, {view, page, query, error, busy, readOnly, writing}) {
    const level = Object.hasOwn(query,'stopnumber') ? 2 : Number(Object.hasOwn(query,'dock'));
    const source = typeof getBloomscapesDockBrowseSource==='function' ? getBloomscapesDockBrowseSource() : [];
    const {rows,groups} = scopedDockPlanStartRows(page,source,level);
    const title = level ? 'DOCK '+(query.dock || 'Unassigned') : 'Select a Dock';
    crumb.textContent = level === 2 ? title+' › STOPNUMBER '+(query.stopnumber || 'Unassigned') : title;
    container.setAttribute('aria-busy',String(busy));
    const tag = page?.handoff && (rows.length || !page.rows?.length) ? renderDockHandoffControls(view,page.handoff,readOnly) : rows.length && view === 'docks_tagging_view' && !readOnly
        ? `<button type="button" data-dock-pipeline-action="tag" data-order-id="${pullHtml(rows[0].unique_id)}"
            class="rounded-lg border border-emerald-700 p-3">✓ Tagging Done — Send STOPNUMBER to Loading Crew</button>` : '';
    const summary = page?.summary;
    const completion = summary?.total ? `<p>${summary.completed}/${summary.total} Inspector completed (${Math.floor(summary.completed*100/summary.total)}%)</p>` : '';
    const message = error || (writing ? 'Saving change…' : busy && !page ? 'Loading orders…' : !rows.length && !groups.length ? 'No orders in this view.' : '');
    const tagging = Boolean(page?.handoff && view === 'docks_tagging_view');
    const blocked = ['mta_hold','tagged_waiting'].includes(page?.handoff?.record?.drop_status);
    container.innerHTML = '<div '+(tagging ? 'id="view-tagging" ' : '')+'class="space-y-2"><p role="status">'+pullHtml(message)
        +'</p>'+completion+'<div class="dock-handoff-controls" data-checker-copy-card>'+tag+'</div>'
        +(groups.length ? '<div data-dock-pipeline-directory></div>' : '<div data-dock-pipeline-cards></div>')+'</div>';
    const cards = container.querySelector('[data-dock-pipeline-cards]');
    if (cards) renderBloomscapesScrollCards(cards,rows,row=>bloomscapesListNode(tagging ? renderDockTaggingRow(row) : renderDockPipelineCard(row,view,readOnly || blocked)),
        {size:20,estimate:180});
    const list = container.querySelector('[data-dock-pipeline-directory]');
    if (list) renderBloomscapesScrollCards(list,groups,
        ({group,index})=>bloomscapesListNode(renderDockPipelineGroup(group,index,level)),{size:40,estimate:60});
}
