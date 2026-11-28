function renderFulfilledDockOrderCard(row) {
    const card = generateCard(getDockCardLiveInventoryDisplayRow(row),'docks','status-orange');
    const original = row.SUBBED_FROM_ITEMCODE || row.subbed_from_itemcode;
    if (!original) return card;
    const badge = '<span class="rounded bg-emerald-900 px-2 py-1 text-xs font-semibold text-white">🔀 SUB FROM '+pullHtml(original)+'</span>';
    return '<section data-dock-substitution>'+badge+card+'</section>';
}

function getBloomscapesDockRowEvidenceSignature(rows) {
    return JSON.stringify(rows.map(row => {
        const live = getQueueDisplayEvidenceRow({...row,SOURCE_TABLE:'ph_soc_master'}) || {};
        return [row.UNIQUE_ID,row.ITEMCODE,row.LOCATIONCODE,row.LOTCODE,row.QUANTITYORDERED,row.SUBBED_FROM_ITEMCODE,live.UNIQUE_ID,live.PHOTO_LINK,live.SPEC,live.AV_NOTE,live.MATCH,live.LOC_MATCH_QTY,live.PTRONHAND,live.LAST_UPDATED];
    }));
}

function renderBloomscapesDockDropRows(container, crumb, label, dockRows) {
    const selected = normalizeDockViewStopKey(selectedDockStop);
    const rows = dockRows.filter(item => normalizeDockViewStopKey(item?.STOPNUMBER) === selected);
    rememberOperationalExport('docks',rows);
    if (!rows.length) {
        dockViewLevel = 1;
        selectedDockStop = null;
        scheduleDocksRender(0);
        return;
    }
    const crumbText = `${label} › Drop ${selectedDockStop}`;
    const prefixHtml = renderBloomscapesDockDropTools(selectedDockNum,selectedDockStop);
    const signature = buildDocksStopItemsRenderSignature(label,selectedDockStop,rows)
        + getBloomscapesDockRowEvidenceSignature(rows) + ':' + bloomscapesDockBoardRevision();
    renderBloomscapesDockPage('docks-stop-items',container,crumb,rows,crumbText,
        renderFulfilledDockOrderCard,{
            prefixHtml,approxCardHeight:265,
            emptyHtml:'<div class="p-8 text-center text-gray-400">No rows remain in this drop.</div>',
            renderSignature:signature,verifyRowSelector:'[data-docks-stop-card]',reserveSpace:true
        });
    restoreBloomscapesDockDrafts(container);
}

const bloomscapesDockLabelCollator=new Intl.Collator(undefined,{numeric:true});
const bloomscapesDockNameCollator=new Intl.Collator(undefined,{sensitivity:'base'});

/** @returns {void} Renders the authorized Docks browse level from the current workspace state. */
function renderBloomscapesDocksBrowse() {
    if (ensureViewDataForRender('docks')) return;
    const container = document.getElementById('docks-content');
    const crumb = document.getElementById('docks-crumb');
    rememberOperationalExport('docks',[]);
    updateDockModeToggleUi();
    mountBloomscapesDockDropEvents();
    const access = getRoleAccessState();
    const awaitingProgress = access.isQc && !access.isAdmin && !access.isQcSupervisor;
    requestBloomscapesDockBrowseMetadata();
    const term = document.getElementById('docks-search').value.toLowerCase().trim();
    if (renderBloomscapesDockPipeline(container,crumb,term)) return;
    if (dockViewMode === 'mistakes' || dockViewMode === 'dropoff') {
        renderBloomscapesLegacyDockExceptions(container,crumb,term);
        return;
    }

    const items = getBloomscapesDockBrowseRows(term);
    if (!items.length) return showEmptyBloomscapesDockBrowse(container,crumb,awaitingProgress);
    if (dockViewLevel === 0) {
        renderBloomscapesDockList(container,crumb,items);
        return;
    }
    renderBloomscapesSelectedDock(container,crumb,items);
}

function renderBloomscapesLegacyDockExceptions(container, crumb, term) {
    document.querySelector('[data-dock-filter-status]')?.classList.add('hidden');
    if (dockIssueStatusSchemaReady === false || dockIssueAllocationSchemaReady === false) {
        container.innerHTML = '<div class="p-8 text-center text-gray-400">The shared Dock mistake queue is unavailable.</div>';
        crumb.innerText = 'Dock Setup Required';
        return;
    }
    if (dockViewMode === 'dropoff') {
        selectedDockIssueUid = null;
        selectedDockIssueAllocationId = '';
        renderDockDropOffQueue(container,crumb,term);
    } else if (selectedDockIssueUid) renderDockMistakeDetail(container,crumb,term);
    else renderDockMistakeQueue(container,crumb,term);
}

function getBloomscapesDockBrowseRows(term) {
    const scopedRows = getBloomscapesDockBrowseSource();
    syncDockFilterControls(scopedRows);
    let items = applyDockStructuredFilters(scopedRows);
    if (term) items = filterBySearch(items,term,'docks');
    updateDockFilterSummary(scopedRows,items,term);
    return items;
}

function sortBloomscapesDockLabels(a, b) {
    const left = parseFloat(String(a).replace(/[^0-9.]/g,''));
    const right = parseFloat(String(b).replace(/[^0-9.]/g,''));
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return left - right;
    return bloomscapesDockLabelCollator.compare(String(a),String(b));
}

function sortBloomscapesDockRows(a, b) {
    const stop = row => parseFloat(normalizeDockViewStopKey(firstNonEmptyValue(row.STOPNUMBER,row.stopnumber,'')));
    const location = row => firstNonEmptyValue(row.LOCATIONCODE,row.locationcode,'');
    const line = row => firstNonEmptyValue(row.ORDERLINE,row.orderline,row.ORDER_LINE,row.order_line,row.LINENO,row.lineno,
        row.LINE_NUMBER,row.line_number,row.LINESEQ,row.lineseq,row.SEQUENCE,row.sequence,'');
    return (stop(b) || 0) - (stop(a) || 0)
        || compareLocationCodeValues(location(a),location(b))
        || pullRouteByLocation(line(a),line(b))
        || bloomscapesDockNameCollator.compare(a.COMMONNAME || '',b.COMMONNAME || '')
        || pullRouteByLocation(a.CONTSIZE,b.CONTSIZE);
}

function collectBloomscapesDocks(items) {
    const docks = new Map();
    for (const item of items) {
        const dockNum = normalizeDockViewDockKey(item?.DOCK_NUM);
        if (!docks.has(dockNum)) docks.set(dockNum,[]);
        docks.get(dockNum).push(item);
    }
    return docks;
}

function summarizeBloomscapesDockCard(dockNum, rows) {
    const tripCounts = new Map();
    for (const row of rows) {
        const trip = String(row.TRIPNUMBER || '').trim();
        if (trip) tripCounts.set(trip,(tripCounts.get(trip) || 0) + 1);
    }
    const trips = [...tripCounts.keys()].sort(sortBloomscapesDockLabels)
        .map(tripNumber => ({tripNumber,count:tripCounts.get(tripNumber),savedInfo:getDockTeamInfo(tripNumber)}));
    const states = [...new Set(rows.map(getDockCardStateValue).filter(Boolean))].sort(sortBloomscapesDockLabels);
    const planStartDates = [...new Set(rows.map(row => formatDockCardPlanStartValue(getDockCardPlanStartValue(row))).filter(Boolean))]
        .sort(compareDockPlanStartLabels);
    const consignee = row => firstNonEmptyValue(row.CONSIGNEENAME,row.CONSIGNEE,row.CUSTOMERNAME,'');
    const rep = row => firstNonEmptyValue(row.SALESREPNAME,row.SALESREPID,row.SALESREP,'');
    const names = selector => [...new Set(rows.map(row => String(selector(row) || '').trim()).filter(Boolean))].slice(0,3).join(', ');
    return {
        dockNum,dockLabel:formatDockViewDockLabel(dockNum),count:rows.length,summary:buildDockBrowseSummary(rows),
        consigneeSummary:names(consignee) || 'Unknown Consignee',repSummary:names(rep) || 'Unknown Rep',
        states,planStartDates,trips,dockTeamRenderVersion:dockTeamStatusRenderVersion
    };
}

function renderBloomscapesDockList(container, crumb, items) {
    rememberOperationalExport('docks',items.slice(),(a,b)=>sortBloomscapesDockLabels(a.DOCK_NUM,b.DOCK_NUM) || sortBloomscapesDockRows(a,b));
    const cards = Array.from(collectBloomscapesDocks(items),([dock,rows]) => summarizeBloomscapesDockCard(dock,rows));
    cards.sort((a,b) => sortBloomscapesDockLabels(a.dockNum,b.dockNum));
    const tripIndex = new Map((currentBloomscapesDockBoard()?.trips || []).map(trip => [pullTripIdentity(trip.dock,trip.trip),trip]));
    const canEdit = canEditDockWorkflow();
    renderBloomscapesDockPage('docks-main',container,crumb,cards,'Select a Dock',
        card => renderBloomscapesCompactDockCard(card,canEdit,tripIndex),{
            approxCardHeight:130,
            emptyHtml:'<div class="p-8 text-center text-gray-400">No dock items found.</div>',
            renderSignature:buildRowsRenderSignature('docks-main|Select a Dock',cards,['dockNum','dockTeamRenderVersion']) + ':' + bloomscapesDockBoardRevision()
        });
}

function renderBloomscapesSelectedDock(container, crumb, items) {
    const selectedDockKey = normalizeDockViewDockKey(selectedDockNum);
    const label = formatDockViewDockLabel(selectedDockNum);
    const rows = items.filter(item => normalizeDockViewDockKey(item?.DOCK_NUM) === selectedDockKey).sort(sortBloomscapesDockRows);
    if (!rows.length) {
        dockViewLevel = 0;
        selectedDockNum = null;
        selectedDockStop = null;
        scheduleDocksRender(0);
        return;
    }
    if (dockViewLevel === 1) {
        renderBloomscapesDockDrops(container,crumb,label,rows);
        return;
    }
    renderBloomscapesDockDropRows(container,crumb,label,rows);
}

function countBloomscapesCompletedDockRows(rows) {
    return rows.filter(item => {
        const progress = getDockItemProgress(item.UNIQUE_ID);
        return progress.checker && progress.inspector;
    }).length;
}

function getBloomscapesDockDropIdentity(row = {}) {
    return {
        rep:row.SALESREPNAME || row.SALESREPID || 'Unknown Rep',cust:row.CUSTOMERNAME || 'Unknown Customer',
        cons:row.CONSIGNEENAME || row.CONSIGNEE || '',state:row.CONSIGNEESTATE || row.STATE || 'N/A'
    };
}

function renderBloomscapesDockDrops(container, crumb, label, rows) {
    rememberOperationalExport('docks',rows);
    const grouped = new Map();
    for (const row of rows) {
        const stop = normalizeDockViewStopKey(row?.STOPNUMBER);
        if (!grouped.has(stop)) grouped.set(stop,[]);
        grouped.get(stop).push(row);
    }
    const cards = Array.from(grouped,([stop,items]) => ({
        stop,items,summary:buildDockBrowseSummary(items),done:countBloomscapesCompletedDockRows(items),
        identity:getBloomscapesDockDropIdentity(items[0]),planStarts:[...new Set(items.map(getDockCardPlanStartValue).filter(Boolean))]
    })).sort((a,b) => sortBloomscapesDockLabels(b.stop,a.stop));
    renderBloomscapesDockPage('docks-stops',container,crumb,cards,label + ' › Select a Drop',
        card => renderBloomscapesDockDropCard(card,label),{
            approxCardHeight:140, emptyHtml:'<div class="p-8 text-center text-gray-400">No stops remain in this Dock.</div>'
        });
}

function renderBloomscapesDockDropStart(value) {
    const info = getDockSuspendDcRequestPlanstartInfo({PLANSTART:value});
    const colors = {monday:'#7C3AED',tuesday:'#DC2626',wednesday:'#16A34A',thursday:'#2563EB',friday:'#64748B'};
    return `<span class="rounded px-2 py-1 text-white" style="background:${colors[info.tone] || '#475569'}">Plan Start ${pullHtml(formatDockCardPlanStartValue(value))}</span>`;
}

function renderBloomscapesDockDropCard(card, label) {
    const {stop,summary,done,identity,items,planStarts} = card;
    const statuses = [['Suspended',summary.suspended],['Approved',summary.approved],['Ready',summary.ready]];
    const badges = statuses.filter(([,qty]) => qty).map(([name,qty]) => `<span>${name} ${pullHtml(qty)}</span>`).join('');
    return `<button type="button" class="bloomscapes-dock-card mb-2 block w-full space-y-1 p-3 text-left"
        data-docks-drop-card="${pullHtml(stop)}" ${buildFastInvokeAttrs('selectDockStop',[stop],`Open Drop ${stop}`)}>
        <span class="flex items-center justify-between"><strong>Drop ${pullHtml(stop)}</strong><span class="text-xs">${done}/${items.length} Done</span></span>${phDockUnloadBadge(items)}
        <span class="block text-xs">${pullHtml(label)} · ${items.length} Rows · Qty ${pullHtml(summary.quantity)}</span>
        <strong class="block text-sm">${pullHtml(identity.cust)}${identity.cons && identity.cons !== identity.cust ? ' · '+pullHtml(identity.cons) : ''}</strong>
        <span class="flex flex-wrap items-center gap-2 text-xs"><span>${pullHtml(identity.rep)} · ${pullHtml(identity.state)}</span>${badges}${planStarts.map(renderBloomscapesDockDropStart).join('')}</span></button>`;
}

function renderBloomscapesDockPage(key,container,crumb,rows,label,render,options) {
    const search = document.getElementById('docks-search').value.trim().toLowerCase();
    const page = getClientBrowsePage('docks',dockBrowsePageKey(key,label,search),rows,dockBrowsePageLimit(key));
    const pager = renderClientBrowsePageFooter('docks',page.key,rows.length,page);
    const prefixHtml = options.prefixHtml || '';
    const renderSignature = (options.renderSignature || buildRowsRenderSignature(key,rows,['stop']))+':'+page.pageIndex;
    const firstGroups = key !== 'docks-stop-items' && getContainerUiState(container) === 'empty';
    return renderMarkupChunkedByKey(key,container,crumb,page.rows,label,render,{
        ...options,prefixHtml,renderSignature,_backgroundStage:firstGroups,
        onComplete:()=> {
            options.onComplete?.();
            if (pager) container.insertAdjacentHTML('beforeend',pager);
        }
    });
}
