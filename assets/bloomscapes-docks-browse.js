/** @param {object} row Order. @param {Map} positions Sequence. @param {Map} trips Dispatch. @param {object} firstCancel First canceled order. @param {object} split Allocation. @param {object} evidence Exact pipeline fields. @returns {string} Card. */
function renderFulfilledDockOrderCard(row,positions,trips,firstCancel,split,evidence) {
    const status = trips.get(pullTripIdentity(row.DOCK_NUM,row.TRIPNUMBER))?.truck;
    const __pullDockStatus = {live:'Live Driver',trailer:'Trailer',blank:'Blank'}[status];
    const source = {...row,__dockPullEvidence:evidence,__pullStopPosition:positions.get(row.UNIQUE_ID),__pullDockStatus};
    const heading = row === firstCancel ? '<h3 class="pull-card-cancels">CANCELS</h3>' : '';
    const card = heading + generateCard(getDockCardLiveInventoryDisplayRow(source),'docks','status-orange');
    const original = row.SUBBED_FROM_ITEMCODE || row.subbed_from_itemcode;
    const qty = formatDockSplitQuantity(split);
    if (!original && !qty) return card;
    const badge = original ? '<span class="rounded bg-emerald-900 px-2 py-1 text-xs font-semibold text-white">🔀 SUB FROM '+pullHtml(original)+'</span>' : '';
    const allocation = qty ? '<p class="dock-split-quantity">'+qty+'</p>' : '';
    const identity = original ? 'data-dock-substitution' : 'data-dock-allocation';
    return '<section '+identity+'>'+badge+allocation+card+'</section>';
}

/** @param {object[]} rows Visible drop lines. @returns {Map} Role-scoped detail evidence by SOC identity. */
function selectedDockPullEvidence(rows) {
    const state = currentDockPipelineState();
    if (state.view || state.preview || state.permissions?.docks_order_pulling !== 'Y') return new Map();
    const trips = new Set(rows.map(row=>row.TRIPNUMBER || row.tripnumber));
    const [trip] = trips;
    if (!trip || trips.size !== 1) return new Map();
    const query = {view:'docks_order_pulling',search:'',offset:0,dock:String(selectedDockNum),
        trip:String(trip),stopnumber:String(selectedDockStop)};
    const {page} = getDockPipelinePage(state,query);
    return new Map((page?.rows || []).map(line=>[dockStageUid(line),line]));
}

/** @param {object[]} rows Drop lines. @returns {string} Evidence and command revision. */
function getBloomscapesDockRowEvidenceSignature(rows) {
    return JSON.stringify(rows.map(row => {
        const live = getQueueDisplayEvidenceRow({...row,SOURCE_TABLE:'ph_soc_master'}) || {};
        const {inventory,available} = readDockOrderMetrics(row);
        const progress = dockDisplayProgress(row.UNIQUE_ID);
        return [progress.checker,progress.inspector,progress.pending,row.__dockChoosingLocation,row.SUSPEND,row.suspend,
            inventory?.UNIQUE_ID,inventory?.PHOTO_LINK,inventory?.SPEC,inventory?.SOURCE,inventory?.SPECIALPULLER,available,
            currentDockPipelineState().work?.[dockStageUid(row)],row.UNIQUE_ID,row.ITEMCODE,row.LOCATIONCODE,row.LOTCODE,row.QUANTITYORDERED,row.SUBBED_FROM_ITEMCODE,live.UNIQUE_ID,live.PHOTO_LINK,live.SPEC,live.AV_NOTE,live.MATCH,live.LOC_MATCH_QTY,live.PTRONHAND,live.LAST_UPDATED];
    }));
}

/** @param {HTMLElement} container Docks results. @param {HTMLElement} crumb Docks breadcrumb. @param {string} label Dock label. @param {object[]} dockRows Visible Dock rows. @returns {void} Renders the selected drop. */
function renderBloomscapesDockDropRows(container, crumb, label, dockRows) {
    const selected = normalizeDockViewStopKey(selectedDockStop);
    const rows = dockRows.filter(item => normalizeDockViewStopKey(item?.STOPNUMBER) === selected);
    rows.sort((a,b)=>Number(pullOrderCanceled(a))-Number(pullOrderCanceled(b)));
    rememberOperationalExport('docks',rows);
    if (!rows.length) {
        dockViewLevel = 1;
        selectedDockStop = null;
        scheduleDocksRender(0);
        return;
    }
    const crumbText = `${label} › Drop ${selectedDockStop}`;
    const complete = visibleDockWork(getBloomscapesDockBrowseSource()).filter(matchesSelectedDockDrop).sort(sortBloomscapesDockRows);
    const positions = pullStopLineIndex(complete.length ? complete : rows);
    const trips = new Map((currentBloomscapesDockBoard()?.trips || []).map(trip=>[pullTripIdentity(trip.dock,trip.trip),trip]));
    const pullEvidence = selectedDockPullEvidence(rows);
    const firstCancel = rows.find(pullOrderCanceled);
    const splits = getDockSplitReceiptIndex(complete);
    const checkerCopy = canViewBloomscapesCheckerCopy() ? renderDockBrowseCheckerCopy(label,selectedDockStop,complete,splits) : '';
    const prefixHtml = checkerCopy + renderBloomscapesDockDropTools(selectedDockNum,selectedDockStop,Boolean(checkerCopy));
    const signature = String(getManagerAssignedColumnState().dataEpoch) + ':' + buildDocksStopItemsRenderSignature(label,selectedDockStop,rows)
        + JSON.stringify([...pullEvidence]) + getBloomscapesDockRowEvidenceSignature(rows) + ':' + bloomscapesDockBoardRevision() + ':' + checkerCopy + ':' + JSON.stringify([...splits]);
    renderBloomscapesDockPage('docks-stop-items',container,crumb,rows,crumbText,
        row=>renderFulfilledDockOrderCard(row,positions,trips,firstCancel,splits.get(getDockSuspendDcRequestSourceUid(row)),
            pullEvidence.get(dockStageUid(row))),{
            prefixHtml,approxCardHeight:265,
            emptyHtml:'<div class="p-8 text-center text-gray-400">No rows remain in this drop.</div>',
            renderSignature:signature,verifyRowSelector:'[data-docks-stop-card]',reserveSpace:true
        });
    restoreBloomscapesDockDrafts(container);
}

/** @param {object} row Order. @returns {boolean} Current drop membership. */
function matchesSelectedDockDrop(row) {
    return normalizeDockViewDockKey(row.DOCK_NUM) === normalizeDockViewDockKey(selectedDockNum)
        && normalizeDockViewStopKey(row.STOPNUMBER) === normalizeDockViewStopKey(selectedDockStop);
}

/** @param {object} row Visible order. @param {object} target Canonical stock. @returns {boolean} Current photo authority. */
function dockPhotoEligible(row,target) {
    if (dockStageSuspended(row) || borrowedHelpPreview() || isBloomscapesDriveTour()) return false;
    const team = getDockTeamInfo(row.TRIPNUMBER || row.tripnumber);
    const assigned = [team.checker || row.ASSIGNEDTO || row.assignedto || row.assigned_to,team.inspector];
    return dockStageAdmin() || assigned.some(user=>user && isAssignedToCurrentUser(user))
        || canEditEvidenceWorkflow('lsn-',target,'docks');
}

/** @param {object} item Order. @param {string} thumbnail Canonical image. @returns {string} Current photo or capture control. */
function dockPhotoSlot(item,thumbnail) {
    if (!isViewVisible('docks') || getRoleAccessState().isRep || dockStageSuspended(item)) return thumbnail;
    const {inventory,captureUid} = readDockOrderMetrics(item);
    if (!captureUid || !dockPhotoEligible(item,inventory)) return thumbnail;
    const uid = escapeHtml(dockStageUid(item));
    const links = getDockOwnedPhotoLinkCsv(item,{includePending:false});
    const uploaded = links && thumbnail;
    const badge = '<span class="rounded bg-emerald-800 px-1 text-xs text-white">✓ UPLOADED</span>';
    const label = uploaded ? 'Retake' : 'NO PHOTO · Take photo';
    const capture = `<button type="button" data-fast-press-ignore data-dock-camera="${uid}">${label}</button>`;
    return (uploaded ? thumbnail+badge : '')+capture;
}

/** @param {object} item Order. @returns {string} Available commands. */
function compactDockOrderActions(item) {
    if (!resolveCanonicalRowAccess(currentUser,item).canManageLocations) return '';
    const id = getDockSuspendDcRequestSourceUid(item);
    if (!id) return '';
    const uid = escJsAttrValue(id);
    return `<button type="button" data-fast-press-ignore onclick="event.stopPropagation();return openCompactDockOrderLocation('${uid}')">Loc / Sub</button>
        <button type="button" data-fast-press-ignore onclick="event.stopPropagation();return reviewEvaluatedDrop('${uid}')">Rep</button>`;
}

let salesRepDockBrowse;

function salesRepDockBrowseScope() {
    return {identity:getSupabaseReadIdentityScope(),farm:getBloomscapesFarm(),username:effectiveSalesRepUsername(),
        preview:Boolean(borrowedHelpPreview()),dock:dockViewLevel > 0 ? String(selectedDockNum || '') : '',
        drop:dockViewLevel > 1 ? String(selectedDockStop || '') : ''};
}

/** @param {HTMLElement} container Docks body. @param {HTMLElement} crumb Docks heading. @returns {void} Renders the read-only order drill. */
function renderSalesRepDockBrowse(container,crumb) {
    if (globalThis.AgMetricRepDocks) return globalThis.AgMetricRepDocks.liveOrders(container,crumb);
    const scope = salesRepDockBrowseScope();
    const key = JSON.stringify(scope);
    if (salesRepDockBrowse?.key !== key) {
        cancelChunkRenderWorkForView('docks');
        salesRepDockBrowse = {key,scope,rows:[],offset:0,hasMore:true,pending:false,error:''};
    }
    const state = salesRepDockBrowse;
    setSalesRepDockControls(crumb,true);
    paintSalesRepDockBrowse(container,crumb,state);
    if (scope.username && state.hasMore && !state.offset && !state.error) void loadSalesRepDockBrowse(container,crumb,state);
}

/** @param {HTMLElement} container Docks body. @param {HTMLElement} crumb Docks heading. @returns {void} Restores staff chrome after a lens transition. */
function clearSalesRepDockBrowse(container,crumb) {
    if (globalThis.AgMetricRepDocks) return globalThis.AgMetricRepDocks.clearLiveOrders();
    if (!salesRepDockBrowse) return;
    salesRepDockBrowse = null;
    setSalesRepDockControls(crumb,false);
    container.replaceChildren();
}

function setSalesRepDockControls(crumb, enabled) {
    const panel = crumb.parentElement;
    for (const node of panel.children) {
        if (node === crumb) continue;
        node.inert = enabled;
        node.style.display = enabled ? 'none' : '';
    }
}

function salesRepDockBrowseIsCurrent(state, container) {
    return salesRepDockBrowse === state && container.isConnected && getCurrentVisibleViewId() === 'docks'
        && isBloomscapesDriveTour() && JSON.stringify(salesRepDockBrowseScope()) === state.key;
}

async function loadSalesRepDockBrowse(container,crumb,state) {
    if (state.pending || !state.hasMore || !salesRepDockBrowseIsCurrent(state,container)) return;
    state.pending = true;
    state.error = '';
    paintSalesRepDockBrowse(container,crumb,state);
    try {
        const receipt = await readSalesRepDockOrders(state.scope,state.offset);
        if (!salesRepDockBrowseIsCurrent(state,container)) return;
        state.rows.push(...receipt.rows);
        state.offset += receipt.rows.length;
        state.hasMore = receipt.hasMore;
    } catch (error) {
        if (salesRepDockBrowseIsCurrent(state,container)) state.error = error.message || 'Order rows could not load.';
    } finally {
        state.pending = false;
        if (salesRepDockBrowseIsCurrent(state,container)) paintSalesRepDockBrowse(container,crumb,state);
    }
}

function paintSalesRepDockBrowse(container,crumb,state) {
    const {scope,rows,pending,error,hasMore} = state;
    crumb.textContent = [scope.dock ? 'Dock '+scope.dock : 'Select a Dock',
        scope.drop ? 'Drop '+scope.drop : scope.dock && 'Select a Drop',scope.drop && 'Order Rows'].filter(Boolean).join(' › ');
    const cards = rows.map(row=>scope.drop ? makeSalesRepOrderCard(row) : makeSalesRepDockGroup(row,scope));
    if (!scope.username || pending || error || !rows.length) cards.push(salesRepDockStatus(state));
    if (scope.username && !pending && hasMore && (rows.length || error)) {
        const action = document.createElement('button');
        action.type = 'button';
        action.textContent = error ? 'Retry' : 'Load more';
        action.onclick = () => void loadSalesRepDockBrowse(container,crumb,state);
        cards.push(action);
    }
    container.replaceChildren(...cards);
}

function salesRepDockStatus(state) {
    const status = document.createElement('p');
    status.setAttribute('role','status');
    status.textContent = !state.scope.username ? 'Select a sales rep to view orders.'
        : state.error || (state.pending || state.hasMore ? 'Loading order rows…' : 'No orders in this selection.');
    return status;
}

function makeSalesRepDockGroup(row,scope) {
    const button = document.createElement('button');
    const isDrop = Boolean(scope.dock);
    const group = String(isDrop ? row.drop : row.dock);
    button.type = 'button';
    button.className = 'bloomscapes-dock-card mb-2 block w-full p-3 text-left';
    button.dataset[isDrop ? 'docksDropCard' : 'docksDockCard'] = group;
    button.textContent = (isDrop ? 'Drop ' : 'Dock ')+group+' · '+row.line_count+' Order Rows';
    button.onclick = () => isDrop ? selectDockStop(group) : selectDock(group);
    return button;
}

function makeSalesRepOrderCard(row) {
    const card = document.createElement('article');
    card.className = 'bloomscapes-dock-card mb-2 p-3';
    card.dataset.docksStopCard = row.unique_id;
    card.appendChild(document.createElement('h3')).textContent = [row.commonname,row.contsize].filter(Boolean).join(' · ');
    card.appendChild(document.createElement('p')).textContent = [row.itemcode,row.locationcode,row.lotcode,'Qty '+row.quantityordered].filter(Boolean).join(' · ');
    card.appendChild(document.createElement('p')).textContent = [...new Set([row.customername,row.consigneename].filter(Boolean))].join(' · ');
    return card;
}

let dockTaggingRead;

/** @param {object[]} rows Exact active order lines for the Dock or Drop. @returns {string} Tagging progress. */
function dockTaggingRollup(rows) {
    if (!rows.length) return '';
    const statuses=rows.map(row=>row.tag_state?.dock_tagging_status);
    if (statuses.every(status=>status==='TAGGED')) return 'All Tagged';
    if (statuses.every(status=>status==='TAGGED' || status==='READY_ON_DOCK')) return 'Tags on Dock';
    return 'Tags Pending';
}

/** @param {string} dock Exact displayed dock. @param {string} stop Optional displayed drop. @returns {string} Scoped status element. */
function agMetricDockTaggingSlot(dock,stop='') {
    return '<span class="agmetric-dock-tag-badge" data-agmetric-tag-dock="'+pullHtml(String(dock))+
        '" data-agmetric-tag-stop="'+pullHtml(String(stop))+'" hidden></span>';
}

function dockTaggingGroupKey(dock,stop='') {
    return JSON.stringify([normalizeDockViewDockKey(dock),stop && normalizeDockViewStopKey(stop)]);
}

function groupDockTaggingRows(rows) {
    const groups=new Map();
    for (const row of rows) {
        for (const stop of ['',row.stop_number]) {
            const key=dockTaggingGroupKey(row.dock_number,stop);
            if (!groups.has(key)) groups.set(key,[]);
            groups.get(key).push(row);
        }
    }
    return groups;
}

function assignDockTaggingBadges(slots,rows) {
    const groups=groupDockTaggingRows(rows);
    for (const slot of slots) {
        const key=dockTaggingGroupKey(slot.dataset.agmetricTagDock,slot.dataset.agmetricTagStop);
        const display=dockTaggingRollup(groups.get(key) || []);
        slot.textContent=display;
        slot.classList.toggle('dock-tag-pending',display==='Tags Pending');
        slot.hidden=!display;
    }
}

/** @param {Element} host Current Docks card host. @returns {Promise<void>} Hydrates read-only status for all displayed cards. */
async function refreshAgMetricDockTaggingBadges(host) {
    const slots=host.querySelectorAll('[data-agmetric-tag-dock]');
    if (!slots.length) return;
    if (!currentAgMetricTaggingGrant().badges) return assignDockTaggingBadges(slots,[]);
    const account=getSupabaseReadIdentityScope(),farm=getBloomscapesFarm(),key=JSON.stringify([account,farm,agMetricTaggingRevision()]);
    const current=()=>host.isConnected && getCurrentVisibleViewId()==='docks' &&
        getSupabaseReadIdentityScope()===account && getBloomscapesFarm()===farm && currentAgMetricTaggingGrant().badges;
    if (dockTaggingRead?.key!==key || dockTaggingRead.expires<=Date.now()) {
        const request={key,expires:Infinity};
        request.promise=openShippingServiceScope().then(scope=>readAgMetricTaggingRows(scope)).finally(()=>{request.expires=Date.now()+5000;});
        dockTaggingRead=request;
    }
    try {
        const rows=await dockTaggingRead.promise;
        if (current()) assignDockTaggingBadges(host.querySelectorAll('[data-agmetric-tag-dock]'),rows);
    } catch(error) {
        if (current() && error.name!=='AbortError') globalThis.reportHandledRuntimeIssue?.('Docks Tagging status',error.code || 'TAG_READ_FAILED');
    }
}

/** @returns {void} Renders the authorized Docks browse level from the current workspace state. */
function renderBloomscapesDocksBrowse() {
    const container = document.getElementById('docks-content');
    const crumb = document.getElementById('docks-crumb');
    if (isBloomscapesDriveTour()) return renderSalesRepDockBrowse(container,crumb);
    clearSalesRepDockBrowse(container,crumb);
    mountDockCapture(container);
    requestBloomscapesDockBrowseMetadata();
    if (ensureViewDataForRender('docks')) return;
    rememberOperationalExport('docks',[]);
    updateDockModeToggleUi();
    mountBloomscapesDockDropEvents();
    const access = getRoleAccessState();
    const awaitingProgress = access.isQc && !access.isAdmin && !access.isQcSupervisor;
    const term = document.getElementById('docks-search').value.toLowerCase().trim();
    if (renderBloomscapesDockPipeline(container,crumb,term)) return;
    if (dockViewMode === 'mistakes' || dockViewMode === 'dropoff') {
        renderBloomscapesLegacyDockExceptions(container,crumb,term);
        return;
    }

    const items = getBloomscapesDockBrowseRows(term);
    if (!items.length && (!isDatasetLoaded('soc','full') || currentDockPipelineState().meta)) {
        setContainerHtml(container,'<div role="status" class="p-8 text-center">Loading dock items…</div>');
        setContainerUiState(container,'loading');
        crumb.innerText = 'Loading Docks';
        return;
    }
    if (!items.length) return showEmptyBloomscapesDockBrowse(container,crumb,awaitingProgress);
    if (dockViewLevel === 0) {
        renderBloomscapesDockList(container,crumb,items);
        return;
    }
    renderBloomscapesSelectedDock(container,crumb,items);
}

/** @param {Array} items Visible dock rows. @returns {object} Ordered groups and trip lookup used by display and audit. */
function orderedDockBrowseCards(items) {
    const cards = Array.from(collectBloomscapesDocks(items),([dock,rows]) => summarizeBloomscapesDockCard(dock,rows));
    const tripIndex = new Map((currentBloomscapesDockBoard()?.trips || []).map(trip => [pullTripIdentity(trip.dock,trip.trip),trip]));
    const priorities = new Map(cards.map(card => [card,getDockBrowseUrgency(card,tripIndex)]));
    cards.sort((a,b) => priorities.get(a)-priorities.get(b) || sortBloomscapesDockLabels(a.dockNum,b.dockNum));
    return {cards,tripIndex};
}

/** @param {HTMLElement} container Results. @param {HTMLElement} crumb Trail. @param {string} term Search. @returns {void} Paints exceptions. */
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

/** @param {object[]} rows Active SOC rows. @returns {object[]} Assigned actionable lines or oversight browse. */
function visibleDockWork(rows) {
    if (!usesScopedProductionSoc() || getRoleAccessState().isRep) return rows;
    const complete = currentBloomscapesDockBoard()?.loaded_orders || [];
    const loaded = new Set(complete.map(line=>line.id));
    rows = rows.filter(row=>!loaded.has(dockStageUid(row)));
    if (dockStageAdmin()) return rows;
    return rows.filter(row=>dockStageAllowed(row,'checker',true) || dockStageAllowed(row,'inspector',true));
}

/** @param {string} term Search. @returns {object[]} Visible orders. */
function getBloomscapesDockBrowseRows(term) {
    const scopedRows = visibleDockWork(getActiveBloomscapesDockBrowseRows());
    syncDockFilterControls(scopedRows);
    let items = applyDockStructuredFilters(scopedRows);
    if (term) items = filterBySearch(items,term,'docks');
    updateDockFilterSummary(scopedRows,items,term);
    return items;
}

/** @param {HTMLElement} container Results. @param {HTMLElement} crumb Trail. @param {object[]} items Orders. @returns {void} Paints the current level. */
function renderBloomscapesDockList(container, crumb, items) {
    rememberOperationalExport('docks',items.slice(),(a,b)=>sortBloomscapesDockLabels(a.DOCK_NUM,b.DOCK_NUM) || sortBloomscapesDockRows(a,b));
    const {cards,tripIndex} = orderedDockBrowseCards(items);
    const canEdit = canEditDockWorkflow();
    renderBloomscapesDockPage('docks-main',container,crumb,cards,'Select a Dock',
        card => renderBloomscapesCompactDockCard(card,canEdit,tripIndex),{
            approxCardHeight:130,
            emptyHtml:'<div class="p-8 text-center text-gray-400">No dock items found.</div>',
            renderSignature:buildRowsRenderSignature('docks-main|Select a Dock',cards,['dockNum','dockTeamRenderVersion']) + ':' + bloomscapesDockBoardRevision()
        });
}

/** @param {HTMLElement} container Results. @param {HTMLElement} crumb Trail. @param {object[]} items Orders. @returns {void} Paints the current level. */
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

/** @param {HTMLElement} container Results. @param {HTMLElement} crumb Trail. @param {string} label Dock. @param {object[]} rows Orders. @returns {void} Paints the current level. */
function renderBloomscapesDockDrops(container, crumb, label, rows) {
    rememberOperationalExport('docks',rows);
    const cards = dockDropCards(rows);
    renderBloomscapesDockPage('docks-stops',container,crumb,cards,label + ' › Select a Drop',
        card => renderBloomscapesDockDropCard(card,label),{
            renderSignature:buildRowsRenderSignature('docks-stops',cards,['stop','done']),
            approxCardHeight:140, emptyHtml:'<div class="p-8 text-center text-gray-400">No stops remain in this Dock.</div>'
        });
}

/** @param {string} value Plan date. @returns {string} Date badge. */
function renderBloomscapesDockDropStart(value) {
    const info = getDockSuspendDcRequestPlanstartInfo({PLANSTART:value});
    const colors = {monday:'#7C3AED',tuesday:'#DC2626',wednesday:'#16A34A',thursday:'#2563EB',friday:'#64748B'};
    return `<span class="rounded px-2 py-1 text-white" style="background:${colors[info.tone] || '#475569'}">Plan Start ${pullHtml(formatDockCardPlanStartValue(value))}</span>`;
}

/** @param {object} card Drop. @param {string} label Dock label. @param {string} [trafficDock] Read-only dock. @returns {string} Drop markup. */
function renderBloomscapesDockDropCard(card, label, trafficDock) {
    const {stop,summary,done,identity,items,planStarts} = card;
    const statuses = [['Suspended',summary.suspended],['Approved',summary.approved],['Ready',summary.ready]];
    const badges = statuses.filter(([,qty]) => qty).map(([name,qty]) => `<span>${name} ${pullHtml(qty)}</span>`).join('');
    return `<button type="button" class="bloomscapes-dock-card mb-2 block w-full space-y-1 p-3 text-left"
        data-docks-drop-card="${pullHtml(stop)}" ${trafficDock ? 'data-pull-click="traffic-drop"' : buildFastInvokeAttrs('selectDockStop',[stop],`Open Drop ${stop}`)}>
        <span class="flex items-center justify-between"><strong>Drop ${pullHtml(stop)}</strong><span class="text-xs">${trafficDock ? items.length : done}/${items.length} Done</span></span>${phDockUnloadBadge(items)}${agMetricDockTaggingSlot(trafficDock || selectedDockNum,stop)}${trafficDock ? dockLoadingNotes(items) : ''}
        <span class="block text-xs">${pullHtml(label)} · ${items.length} Rows · Qty ${pullHtml(summary.quantity)}</span>
        <strong class="block text-sm">${pullHtml(identity.cust)}${identity.cons && identity.cons !== identity.cust ? ' · '+pullHtml(identity.cons) : ''}</strong>
        <span class="flex flex-wrap items-center gap-2 text-xs"><span>${pullHtml(identity.rep)} · ${pullHtml(identity.state)}</span>${badges}${planStarts.map(renderBloomscapesDockDropStart).join('')}</span></button>`;
}

/** @param {string} key List. @param {HTMLElement} container Results. @param {HTMLElement} crumb Trail.
 * @param {object[]} rows Page source. @param {string} label Dock. @param {Function} render Card.
 * @param {object} options Layout. @returns {*} Chunked render result. */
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
            if (key!=='docks-stop-items') void refreshAgMetricDockTaggingBadges(container);
        }
    });
}

/** @param {string} viewId Active workspace route. @returns {void} Starts the authorized staff Dock refresh. */
function activateBloomscapesDocksWorkspace(viewId) {
    if (!nativeAuthSessionActive || isBloomscapesDriveTour()) return;
    const supportView = ['docks','sales-office','bloomscapes-sales-vault'].includes(viewId)
        || (viewId === 'request' && activeReqTab === 'suspend-tag');
    if ((Object.hasOwn(bloomscapesDockWorkspaceTitles,viewId) && canOpenBloomscapesDocksWorkspace(viewId)) || supportView) {
        void refreshBloomscapesDockBoard();
    }
}
