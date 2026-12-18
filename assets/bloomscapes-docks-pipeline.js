const DOCK_PIPELINE_PAGE_TTL_MS = 45000;
const DOCK_PIPELINE_PAGE_LIMIT = 24;
let dockPipelineState;

/**  @returns {object} Current dock pipeline state. */
function currentDockPipelineState() {
    const identity = getSupabaseReadIdentityScope();
    const preview = borrowedHelpPreview()?.username || '';
    const farm = getBloomscapesFarm();
    const permission = appAccessSnapshotState.snapshot?.dataPermissionVersion || '';
    const key = JSON.stringify([identity,farm,preview,permission]);
    if (dockPipelineState?.key !== key) dockPipelineState?.stopHandoff?.();
    if (dockPipelineState?.key !== key) dockPipelineState = {key,farm,preview,view:'',trip:'',offset:0,pages:new Map()};
    return dockPipelineState;
}

/** @param {object} state State. @returns {boolean} Pipeline is current. */
function pipelineIsCurrent(state) {
    return state === currentDockPipelineState() && isViewVisible('docks');
}

/** @param {object} state State. @param {HTMLElement} rail Rail. @returns {void} Apply pipeline permissions. */
function applyPipelinePermissions(state, rail) {
    if (state.work || state.meta || state.metaRetryAt > Date.now() || !nativeAuthSessionActive) return;
    const input = state.preview ? {preview:state.preview} : {};
    const flight = requestDockPipeline(state.farm,'meta',input).then(receipt=>{
        if (!pipelineIsCurrent(state) || state.meta !== flight) return;
        state.permissions = receipt.permissions;
        state.work = receipt.work || {};
        drawPipelineSelector(rail,state);
        scheduleDocksRender(0);
    }).catch(error=>{
        if (!pipelineIsCurrent(state) || state.meta !== flight) return;
        window.GncRuntimeWatchdog?.capture?.(error,{rpcName:'gnc_dock_pipeline',action:'meta'});
        if (Number(error.status) === 403 || error.code === '42501') state.permissions = {};
        else state.metaRetryAt = Date.now() + 3000;
    }).finally(()=>{if (state.meta === flight) state.meta = null;});
    state.meta = flight;
}

/** @returns {boolean} Whether the current actor has an authorized Checker or Inspector view. */
function canViewBloomscapesCheckerCopy() {
    if (!borrowedHelpPreview() && canEditDockWorkflow()) return true;
    const {permissions} = currentDockPipelineState();
    return permissions?.docks_checker_copy === 'Y' || permissions?.docks_inspector_copy === 'Y';
}

/** @param {Event} event Event. @returns {void} Select pipeline view. */
function selectPipelineView(event) {
    const state = currentDockPipelineState();
    state.view = event.target.value;
    state.trip = '';
    state.offset = 0;
    state.page = null;
    state.queryKey = '';
    resetDockView(false);
    scheduleDocksRender(0);
    updateGlobalBackButton();
}

/** @param {Event} event Event. @returns {void} Refresh pipeline selection. */
function refreshPipelineSelection(event) {
    if (!event.target.closest('[data-dock-pipeline-refresh]')) return;
    const state = currentDockPipelineState();
    if (!state.view || state.read || state.writing) return;
    state.pages.delete(state.queryKey);
    scheduleDocksRender(0);
}

/** @param {object} state State. @param {string} term Term. @returns {object} Pipeline inputs. */
function pipelineInputs(state,term) {
    if (state.search !== term || state.level !== dockViewLevel) state.offset = 0;
    state.search = term;
    state.level = dockViewLevel;
    return dockPipelineQuery(state,term,{level:dockViewLevel,dock:selectedDockNum ?? '',stop:selectedDockStop ?? ''});
}

/** @param {HTMLElement} container Docks results. @param {HTMLElement} crumb Docks breadcrumb. @param {string} term Active search. @returns {boolean} Whether a pipeline view was drawn. */
function renderBloomscapesDockPipeline(container,crumb,term) {
    const state = currentDockPipelineState();
    const visit = currentDocksReadVisit();
    if (state.visit !== visit || state.epoch !== dockWorkflowStateEpoch) {
        state.visit = visit;
        state.epoch = dockWorkflowStateEpoch;
        state.pages.clear();
        state.work = null;
        state.meta = null;
    }
    const rail = mountPipelineSelector(container,state,{selectPipelineView,refreshPipelineSelection,handleDockPipelineClick});
    drawPipelineSelector(rail,state);
    applyPipelinePermissions(state,rail);
    const active = state.permissions?.[state.view] === 'Y' && dockViewMode === 'docks';
    rail.querySelector('[data-dock-pipeline-refresh]').hidden = !active;
    container.toggleAttribute('data-dock-pipeline-active',active);
    startDockHandoffSubscription(state);
    if (!active) {
        container.removeAttribute('aria-busy');
        return false;
    }
    const query = pipelineInputs(state,term);
    const read = getDockPipelinePage(state,query);
    paintDockPipeline(container,crumb,{...state,...read,query,readOnly:!!state.preview || !!state.writing});
    return true;
}

/** @param {object} state State. @param {object} query Query. @returns {object} Get dock pipeline page. */
function getDockPipelinePage(state,query) {
    const key = JSON.stringify(query);
    state.queryKey = key;
    let entry = state.pages.get(key);
    if (!state.writing && !entry?.pending && !(entry?.expiresAt > Date.now())) {
        entry = loadDockPipelinePage(state,query,key,entry?.page);
    }
    state.page = entry?.page;
    state.read = entry?.pending && !entry.page;
    return {page:state.page,busy:!!entry?.pending,error:state.writeError || entry?.error};
}

/** @param {object} state State. @param {object} query Query. @param {string} key Key. @param {object} page Page. @returns {object} Load dock pipeline page. */
function loadDockPipelinePage(state,query,key,page) {
    const entry = {page,expiresAt:0,pending:true};
    state.pages.delete(key);
    if (state.pages.size >= DOCK_PIPELINE_PAGE_LIMIT) state.pages.delete(state.pages.keys().next().value);
    state.pages.set(key,entry);
    void readDockPipelineVisit(state,query,key).then(receipt=>{
        if (state.queryKey !== key || !pipelineIsCurrent(state)) return;
        entry.page = receipt;
        const current = ()=>state.pages.get(key) === entry && state.queryKey === key && pipelineIsCurrent(state);
        void populateLoadingDrops(query,entry,current,readDockPipelineList.bind(null,state.farm));
        entry.expiresAt = Date.now() + DOCK_PIPELINE_PAGE_TTL_MS;
    }).catch(error=>{
        entry.error = error.message;
        entry.expiresAt = Date.now() + 5000;
    }).finally(()=>{
        entry.pending = false;
        if (state.pages.get(key) === entry && state.queryKey === key && pipelineIsCurrent(state)) scheduleDocksRender(0);
    });
    return entry;
}

/** @param {object} state State. @param {object} group Group. @returns {*} Open dock pipeline group. */
function openDockPipelineGroup(state,group) {
    if (!group) return;
    state.offset = 0;
    state.trip = group.trip;
    const level = dockViewLevel === 0 ? 1 : 2;
    return runDirectTrackedNavigation('docks','dock-pipeline:'+JSON.stringify([group.dock,group.trip,group.stopnumber]),()=>{
        selectedDockNum = group.dock;
        selectedDockStop = level === 2 ? group.stopnumber : null;
        dockViewLevel = level;
    },{delay:0,typingDelay:180});
}

/** @param {Event} event Event. @returns {void} Handle dock pipeline click. */
function handleDockPipelineClick(event) {
    const button = event.target.closest('button');
    const state = currentDockPipelineState();
    if (!button || !state.view || state.read || state.writing) return;
    const {dockPipelineGroup:group,dockPipelineAction:action,orderId:id} = button.dataset;
    if (group !== undefined) return openDockPipelineGroup(state,state.page?.groups[Number(group)]);
    if (['check','inspect'].includes(action) && id && !state.preview) {
        void toggleDockItemState(id,action==='check' ? 'checker' : 'inspector');
        return;
    }
    if (action && id && !state.preview) void commitDockPipelineAction(state,action,id,
        button.closest('#docks-content')?.querySelector('[data-dock-racks]')?.valueAsNumber);
}

/** @param {object} state State. @param {string} action Action. @param {string} id Id. @param {number} racks Racks. @returns {Promise<void>} Commit dock pipeline action. */
async function commitDockPipelineAction(state,action,id,racks) {
    state.writing = true;
    state.writeError = '';
    scheduleDocksRender(0);
    try {
        if (usesScopedProductionSoc()) await guardShippingHandoff(action,id);
        if (usesScopedProductionSoc() && ['send_to_tagging','mta_done','mta_yes','mta_no','racks','complete_loading'].includes(action)) {
            const needsRacks = action === 'racks' || action === 'complete_loading';
            if (needsRacks && (!Number.isInteger(racks) || racks < 0 || racks > 1000)) throw Error('Enter 0 to 1000 racks.');
            await writeDockDropHandoff(state.farm,action,{id,racks,record:state.page?.handoff?.record});
        } else await requestDockPipeline(state.farm,action,{id});
        if (state !== currentDockPipelineState()) return;
        invalidateDockStagePages();
        if (action === 'complete_loading') {
            refreshLoadedDockBoard();
            if (pipelineIsCurrent(state) && state.view === 'docks_loading_crew') resetDockView(false);
        }
    } catch (error) {
        state.writeError = error.message;
    } finally {
        state.writing = false;
        if (pipelineIsCurrent(state)) scheduleDocksRender(0);
    }
}

/** @param {object} state State. @param {object} query Query. @param {string} key Key. @returns {Promise<object>} Read dock pipeline visit. */
async function readDockPipelineVisit(state,query,key) {
    const current = () => pipelineIsCurrent(state) && state.queryKey === key;
    if (!usesScopedProductionSoc() || state.preview) return readDockPipelineList(state.farm,query,current);
    if (query.view === 'docks_tagging_view') {
        const handoff = await readDockDropHandoff(state.farm,query);
        return {...handoff,handoff};
    }
    const scoped = Object.hasOwn(query,'stopnumber') && ['docks_inspector_copy','docks_loading_crew'].includes(query.view);
    const [page,handoff] = await Promise.all([
        readDockPipelineList(state.farm,query,current),scoped ? readDockDropHandoff(state.farm,query) : null
    ]);
    return {...page,handoff};
}

/** @returns {void} Refresh once after any older board read, coalescing receipt bursts. */
function refreshLoadedDockBoard() {
    const board = getBloomscapesDockBoardState();
    board.readyAt = 0;
    if (board.loadingRefresh) return;
    if (!board.read) {
        void refreshBloomscapesDockBoard(true);
        return;
    }
    board.loadingRefresh = board.read.then(()=>{
        board.loadingRefresh = null;
        if (isBloomscapesDockStateCurrent(board)) void refreshBloomscapesDockBoard(true);
    });
}

/** @param {object} state Pipeline visit. @param {object} receipt Confirmed handoff. @param {object} previous Prior status. @returns {void} Invalidates affected views. */
function publishLoadingHandoff(state,receipt,previous) {
    notifyDockHandoffChange(state,receipt,previous);
    if (receipt.drop_status === 'loaded') refreshLoadedDockBoard();
}

/** @param {object} state Active account and farm. @returns {void} Subscribes once. */
function startDockHandoffSubscription(state) {
    if (!usesScopedProductionSoc() || state.preview || state.stopHandoff || state.handoffFlight
        || state.handoffRetryAt > Date.now()) return;
    const current = () => state === currentDockPipelineState() && nativeAuthSessionActive;
    state.handoffFlight = subscribeDockDropHandoffs(state.farm,current,(receipt,previous)=>publishLoadingHandoff(state,receipt,previous))
        .then(stop => { if (current()) state.stopHandoff = stop; else stop(); })
        .catch(error => {
            state.handoffRetryAt = Date.now()+15000;
            window.GncRuntimeWatchdog?.capture?.(error,{action:'dock_handoff_subscription'});
        })
        .finally(() => { state.handoffFlight = null; });
}
