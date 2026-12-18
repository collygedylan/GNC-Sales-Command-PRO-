const bloomscapesDockBrowseMetadata={owner:'',visit:null,checkedAt:0};

/** @param {object} visit Active Docks navigation. @returns {Promise<void>} Shared farm projection reads. */
function warmDockEvidence(visit) {
    const owner = bloomscapesDockBrowseMetadataOwner();
    const state = bloomscapesDockBrowseMetadata;
    if (state.warmVisit===visit && state.warmOwner===owner) return state.warming;
    state.warmVisit = visit;
    state.warmOwner = owner;
    const current = ()=>!visit.aborted && owner===bloomscapesDockBrowseMetadataOwner();
    const reads = ['master','warehouseAssignedItems'].map(async key=>{
        if (isDatasetLoaded(key,'full')) return;
        try {
            await ensureDatasetLoaded(key,'full',{preserveRequestedMode:true,signal:visit});
            if (!current()) return;
            if (key==='warehouseAssignedItems') getBloomscapesAssignmentIndex();
            scheduleDocksRender(0);
        } catch (error) {
            if (current()) window.GncRuntimeWatchdog?.capture?.(error,{action:'docks-evidence',tableName:key});
        }
    });
    state.warming = Promise.all(reads).then(()=>undefined);
    return state.warming;
}

/** @returns {string} Account and farm key. */
function bloomscapesDockBrowseMetadataOwner() {
    return JSON.stringify([getSupabaseReadIdentityScope(),getBloomscapesFarm()]);
}

/** @returns {string} Current board readiness. */
function bloomscapesDockBrowseMetadataRevision() {
    return [dockWorkflowStateEpoch,dockTeamStatusRenderVersion,dockTeamStatusLoaded,dockItemProgressLoaded,
        dockIssueDataLoaded,dockTeamSchemaReady,dockItemSchemaReady,dockIssueStatusSchemaReady,dockIssueAllocationSchemaReady].join('|');
}

/** @returns {void} Start shared Docks reads for this visit. */
function requestBloomscapesDockBrowseMetadata() {
    const visit=currentDocksReadVisit();
    if (!visit || visit.aborted) return;
    if (usesScopedProductionSoc()) void warmDockEvidence(visit);
    const owner=bloomscapesDockBrowseMetadataOwner();
    const state=bloomscapesDockBrowseMetadata;
    if (state.owner===owner && state.visit===visit && Date.now()-state.checkedAt<45000) return;
    const jobs=[];
    if (!dockTeamStatusLoaded && !dockTeamStatusPromise && dockTeamSchemaReady!==false) jobs.push(ensureDockTeamStatusLoaded);
    if (!dockItemProgressLoaded && !dockItemProgressPromise && dockItemSchemaReady!==false) jobs.push(ensureDockItemStatusLoaded);
    if (!dockIssueDataLoaded && !dockIssueDataPromise && dockIssueStatusSchemaReady!==false && dockIssueAllocationSchemaReady!==false) {
        jobs.push(ensureDockIssueDataLoaded);
    }
    if (!jobs.length) return;
    state.owner=owner;
    state.visit=visit;
    state.checkedAt=Date.now();
    const revision=bloomscapesDockBrowseMetadataRevision();
    const current=()=>!visit.aborted && owner===bloomscapesDockBrowseMetadataOwner();
    const dispatch=read=>Promise.resolve().then(()=>current() ? read() : undefined);
    void Promise.allSettled(jobs.map(dispatch)).then(()=>{
        if (!current()) return;
        if (revision!==bloomscapesDockBrowseMetadataRevision()) scheduleDocksRender(0);
    });
}

const dockCompactTripTeam = [['checker','Checker'],['inspector','Inspector'],['mistake_guy','Mistake Guy']];

/** @param {object} saved Trip. @param {object} workflow Driver state. @returns {string} Truck status. */
function compactDockTripStatus(saved,workflow) {
    if (workflow?.truck === 'live') return 'LIVE DRIVER';
    const status = String(saved.status || workflow?.status || '').toUpperCase();
    if (status === 'LOADING NOW') return 'LOADING';
    return status || (workflow?.truck === 'trailer' ? 'DROP TRAILER' : '—');
}

/** @param {string} label Title. @param {*} value Fact. @param {string} fallback Missing value. @returns {string} Definition markup. */
function dockCompactFact(label,value,fallback = '—') {
    return `<div><dt>${label}</dt><dd${value ? '' : ' class="dock-level1-missing"'}>${pullHtml(value || fallback)}</dd></div>`;
}

/** @param {object} card Dock. @param {object} trip Trip. @param {boolean} canEdit Access. @param {object} workflow Assignment. @param {boolean} showTripHeading Multiple trips. @returns {string} Trip markup. */
function renderBloomscapesCompactTrip(card, trip, canEdit, workflow, showTripHeading) {
    const {tripNumber,savedInfo,count} = trip;
    const edit = !card.traffic && (workflow ? pullAllowed(workflow,'set_team') || pullAllowed(workflow,'set_truck') : canEdit);
    const attrs = edit ? buildFastInvokeAttrs(workflow ? 'openBloomscapesDockTrip' : 'openDockInfoModal',
        workflow ? [workflow.dock,tripNumber,'Team & Status'] : [card.dockNum,tripNumber],'Edit Trip Team & Status') : '';
    const team = dockCompactTripTeam.map(([key,label]) => {
        const name = workflow ? workflow[key] : savedInfo[key === 'mistake_guy' ? 'mistake' : key];
        return dockCompactFact(label,name,'Unassigned');
    }).join('');
    return `<section class="dock-level1-trip" data-dock-trip-strip aria-label="Trip ${pullHtml(tripNumber)} team">
        ${showTripHeading ? `<div class="dock-level1-badges">
            <strong class="dock-level1-pill">TRIP ${pullHtml(tripNumber)}</strong>
            <span class="dock-level1-pill dock-level1-status">${pullHtml(compactDockTripStatus(savedInfo,workflow))}</span>
            <span>${count ?? card.count} ROWS</span>
        </div>` : ''}
        <dl class="dock-level1-facts dock-level1-team">${team}</dl>
        ${edit ? `<button type="button" class="dock-level1-edit" ${attrs}>✏️ Edit Trip Team &amp; Status</button>` : ''}
    </section>`;
}

/** @param {object} trip Trip. @param {object} workflow Assignment. @returns {string} Header badges. */
function dockLevelOneHeaderBadges(trip,workflow) {
    return `<span class="dock-level1-pill">TRIP ${pullHtml(trip.tripNumber)}</span>
        <span class="dock-level1-pill dock-level1-status">${pullHtml(compactDockTripStatus(trip.savedInfo,workflow))}</span>`;
}

/** @param {object} card Dock summary and trips. @param {boolean} canEdit Team-edit permission.
 * @param {Map} tripIndex Workflows keyed by dock and trip. @returns {string} Dock card markup. */
function renderBloomscapesCompactDockCard(card, canEdit, tripIndex = new Map()) {
    const {summary} = card;
    const workflowFor = trip => tripIndex.get(pullTripIdentity(card.dockNum,trip.tripNumber));
    const singleTrip = card.trips.length === 1 ? card.trips[0] : null;
    const trips = card.trips.map(trip=>renderBloomscapesCompactTrip(card,trip,canEdit,workflowFor(trip),!singleTrip)).join('');
    return `<article data-docks-dock-card="${pullHtml(card.dockNum)}" class="bloomscapes-dock-card dock-level1-card">
        <button type="button" class="dock-level1-open"
            ${card.traffic ? 'data-pull-click="traffic-dock"' : buildFastInvokeAttrs('selectDock',[card.dockNum],`Open ${card.dockLabel}`)}>
            <span class="dock-level1-badges">
                <strong class="dock-level1-title">${pullHtml(card.dockLabel)}</strong>
                ${singleTrip ? dockLevelOneHeaderBadges(singleTrip,workflowFor(singleTrip)) : ''}
                <span class="dock-level1-pill">${summary.dropCount} DROPS · ${summary.rowCount} ROWS · QTY ${pullHtml(summary.quantity)}</span>
                ${card.shipping || (summary.suspended ? `<span class="dock-level1-pill">SUSPENDED ${pullHtml(summary.suspended)}</span>` : '')}
                ${agMetricDockTaggingSlot(card.dockNum)}
            </span>
            <i class="ph-bold ph-caret-right" aria-hidden="true"></i>
        </button>
        <dl class="dock-level1-facts">
            ${dockCompactFact('Consignee(s)',card.consigneeSummary)}
            ${dockCompactFact('Sales Rep(s)',card.repSummary)}
            ${dockCompactFact('States',card.states.join(', '))}
            ${dockCompactFact('<i class="ph-bold ph-calendar-blank" aria-hidden="true"></i> Plan Start',card.planStartDates.join(', '))}
        </dl>
        ${trips}
    </article>`;
}

/** @param {string} dock Dock key. @param {string} trip Trip number. @returns {string} Composite lookup key. */
function pullTripIdentity(dock, trip) {
    return JSON.stringify([normalizeDockViewDockKey(dock),String(trip || '')]);
}

/** @param {object} row Dock order row. @returns {string} Live-driver badge when an urgent tag matches. */
function renderBloomscapesDockUrgency(row) {
    const match = getBloomscapesUrgentSuspendTag(row);
    return match ? `<span class="rounded bg-red-800 px-2 py-1 text-xs font-bold text-white">🚨 LIVE DRIVER · STOPNUMBER ${pullHtml(match.drop)}</span>` : '';
}

/** @param {object[]} rows Suspend rows. @returns {object[]} Rows ordered by live-driver urgency and drop. */
function sortBloomscapesUrgentSuspendTags(rows) {
    if (!currentBloomscapesDockBoard()?.suspend.length) return rows;
    const rank = new Map(rows.map(row => [row,getBloomscapesUrgentSuspendTag(row)]));
    return rows.slice().sort((left,right) => {
        const a = rank.get(left);
        const b = rank.get(right);
        return Number(!!b) - Number(!!a) || (a && b ? Number(b.drop) - Number(a.drop) : 0);
    });
}

const bloomscapesDockLabelCollator=new Intl.Collator(undefined,{numeric:true});
const bloomscapesDockNameCollator=new Intl.Collator(undefined,{sensitivity:'base'});

/** @param {string} a @param {string} b @returns {number} Label order. */
function sortBloomscapesDockLabels(a, b) {
    const left = parseFloat(String(a).replace(/[^0-9.]/g,''));
    const right = parseFloat(String(b).replace(/[^0-9.]/g,''));
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return left - right;
    return bloomscapesDockLabelCollator.compare(String(a),String(b));
}

/** @param {object} a @param {object} b @returns {number} Order within a dock. */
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

/** @param {Array} items @returns {Map} Active lines by dock. */
function collectBloomscapesDocks(items) {
    const docks = new Map();
    for (const item of items) {
        const dockNum = normalizeDockViewDockKey(item?.DOCK_NUM);
        if (!docks.has(dockNum)) docks.set(dockNum,[]);
        docks.get(dockNum).push(item);
    }
    return docks;
}

/** @param {string} dockNum @param {Array} rows @returns {object} Card summary. */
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
        shipping:shippingDockBadges(rows),dockNum,dockLabel:formatDockViewDockLabel(dockNum),count:rows.length,summary:buildDockBrowseSummary(rows),
        consigneeSummary:names(consignee) || 'Unknown Consignee',repSummary:names(rep) || 'Unknown Rep',
        states,planStartDates,trips,dockTeamRenderVersion:dockTeamStatusRenderVersion
    };
}

/** @param {object} card @param {Map} tripIndex @returns {number} Priority. */
function getDockBrowseUrgency(card,tripIndex) {
    return card.trips.reduce((priority,trip) => {
        const workflow = tripIndex.get(pullTripIdentity(card.dockNum,trip.tripNumber));
        return Math.min(priority,pullTagDockUrgency(workflow?.truck || trip.savedInfo?.status));
    },pullTagDockUrgency(null));
}

/** @param {Array} rows @returns {number} Verified rows in the checker summary only. */
function countBloomscapesVerifiedDockRows(rows) {
    return rows.filter(item => dockDisplayProgress(item.UNIQUE_ID).checker).length;
}

/** @param {object} row @returns {object} Delivery identity. */
function getBloomscapesDockDropIdentity(row = {}) {
    return {
        rep:row.SALESREPNAME || row.SALESREPID || 'Unknown Rep',cust:row.CUSTOMERNAME || 'Unknown Customer',
        cons:row.CONSIGNEENAME || row.CONSIGNEE || '',state:row.CONSIGNEESTATE || row.STATE || 'N/A'
    };
}

/** @param {object} row SOC or Loading line. @returns {object} General instructions without Oklahoma aliases. */
function generalDockInstruction(row) {
    const projected = row.SUSPEND_PULL_TAG ?? row.suspend_pull_tag;
    return {generalloadinstr:row.GENERALLOADINSTR || row.generalloadinstr,
        general_load_instr:row.GENERAL_LOAD_INSTR || row.general_load_instr,
        suspend_pull_tag:{generalloadinstr:projected?.generalloadinstr}};
}

/** @param {object[]} rows Active order lines. @returns {string} Escaped, distinct drop notes. */
function dockLoadingNotes(rows) {
    const notes = collectDropLoadInstructions(rows);
    if (!notes.length) return '';
    const general = collectDropLoadInstructions(rows.map(generalDockInstruction));
    const keys = new Set(general.map(note=>note.toUpperCase()));
    const ok = notes.filter(note=>!keys.has(note.toUpperCase()));
    const group = (label,values)=>values.length ? '<b>'+label+'</b>'+pullHtml(values.join(' · ')) : '';
    return '<span class="drop-load-notes">'+group('GENERALLOADINSTR',general)
        +group('OKLAHOMALOADINGINSTRUCTIONS',ok)+'</span>';
}

/** @param {object} query Selected dock. @param {object} entry Current directory.
 * @param {Function} current Visit fence. @param {Function} read Scoped detail command.
 * @returns {Promise<void>} Enrich authorized drops from the existing detail reader, one at a time. */
async function populateLoadingDrops(query,entry,current,read) {
    if (query.view !== 'docks_loading_crew' || !query.dock || !entry.page.groups?.length) return;
    const groups = entry.page.groups.slice();
    try {
        for (const [index,group] of groups.entries()) {
            if (!current()) return;
            const detail = {...query,trip:group.trip,stopnumber:group.stopnumber,offset:0};
            const page = await read(detail,current);
            if (!current()) return;
            groups[index] = {...group,loadLines:page.rows.map(generalDockInstruction)};
        }
    } catch (error) {
        if (current()) entry.error = 'Could not refresh loading notes. '+error.message;
    }
    if (!current()) return;
    entry.page = {...entry.page,groups};
    scheduleDocksRender(0);
}

/** @param {object[]} rows Full dock. @returns {object[]} Drop summaries in Docks order. */
function dockDropCards(rows) {
    const grouped = new Map();
    for (const row of rows) {
        const stop = normalizeDockViewStopKey(row?.STOPNUMBER);
        if (!grouped.has(stop)) grouped.set(stop,[]);
        grouped.get(stop).push(row);
    }
    return Array.from(grouped,([stop,items]) => ({
        stop,items,summary:buildDockBrowseSummary(items),done:countBloomscapesVerifiedDockRows(items),
        identity:getBloomscapesDockDropIdentity(items[0]),planStarts:[...new Set(items.map(getDockCardPlanStartValue).filter(Boolean))]
    })).sort((a,b) => sortBloomscapesDockLabels(b.stop,a.stop));
}

/** @param {Array} rows Visible order lines. @returns {string} Current evaluator and tag counts. */
function shippingDockBadges(rows) {
    if (typeof shippingReceiptFor!=='function') return '';
    const matches=rows.map(shippingReceiptFor).filter(Boolean);
    if (!matches.length || matches.length!==rows.length) return '';
    const {esp,missing,owners}=shippingSummary(matches);
    return `<span class="dock-level1-pill">Suspend ${esp} · Missing ${missing} · EVAL: ${pullHtml(owners.join(', ') || 'Unassigned')}</span>`;
}
