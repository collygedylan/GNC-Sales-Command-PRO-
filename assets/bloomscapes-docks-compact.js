const bloomscapesDockBrowseMetadata={owner:'',visit:null,checkedAt:0};

function bloomscapesDockBrowseMetadataOwner() {
    return JSON.stringify([getSupabaseReadIdentityScope(),getBloomscapesFarm()]);
}

function bloomscapesDockBrowseMetadataRevision() {
    return [dockWorkflowStateEpoch,dockTeamStatusRenderVersion,dockTeamStatusLoaded,dockItemProgressLoaded,
        dockIssueDataLoaded,dockTeamSchemaReady,dockItemSchemaReady,dockIssueStatusSchemaReady,dockIssueAllocationSchemaReady].join('|');
}

function requestBloomscapesDockBrowseMetadata() {
    const visit=currentDocksReadVisit();
    if (!visit || visit.aborted) return;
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

function compactDockTripStatus(saved,workflow) {
    if (workflow?.truck === 'live') return 'LIVE DRIVER';
    const status = String(saved.status || workflow?.status || '').toUpperCase();
    if (status === 'LOADING NOW') return 'LOADING';
    return status || (workflow?.truck === 'trailer' ? 'DROP TRAILER' : '—');
}

function dockCompactFact(label,value,fallback = '—') {
    return `<div><dt>${label}</dt><dd${value ? '' : ' class="dock-level1-missing"'}>${pullHtml(value || fallback)}</dd></div>`;
}

function renderBloomscapesCompactTrip(card, trip, canEdit, workflow, showTripHeading) {
    const {tripNumber,savedInfo,count} = trip;
    const edit = workflow ? pullAllowed(workflow,'set_team') || pullAllowed(workflow,'set_truck') : canEdit;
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
            ${buildFastInvokeAttrs('selectDock',[card.dockNum],`Open ${card.dockLabel}`)}>
            <span class="dock-level1-badges">
                <strong class="dock-level1-title">${pullHtml(card.dockLabel)}</strong>
                ${singleTrip ? dockLevelOneHeaderBadges(singleTrip,workflowFor(singleTrip)) : ''}
                <span class="dock-level1-pill">${summary.dropCount} DROPS · ${summary.rowCount} ROWS · QTY ${pullHtml(summary.quantity)}</span>
                ${summary.suspended ? `<span class="dock-level1-pill">SUSPENDED ${pullHtml(summary.suspended)}</span>` : ''}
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
