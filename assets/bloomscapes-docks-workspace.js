/** @param {HTMLFormElement} form Dock command form. @returns {string} Durable draft key. */
function bloomscapesDockDraftKey(form) {
    return JSON.stringify([form.dataset.pullCommand,...Array.from(form.elements)
        .filter(control => control.name && control.type === 'hidden').map(control => [control.name,control.value])]);
}

/** @param {object} state Dock workspace. @param {HTMLFormElement} form Dock command form. @param {string} key Draft key. @returns {object} Saved controls and request identity. */
function storeBloomscapesDockDraft(state, form, key) {
    const fields = Array.from(form.elements).filter(control => control.name && control.type !== 'hidden');
    const values = Object.fromEntries(fields.map(control => [control.name,control.value]));
    const previous = state.drafts.get(key);
    const requestId = JSON.stringify(previous?.values) === JSON.stringify(values) ? previous.requestId : '';
    const draft = {values,requestId};
    state.drafts.set(key,draft);
    return draft;
}

/** @param {Event} event Form input event. @returns {void} Saves the edited draft. */
function saveBloomscapesDockDraft(event) {
    const form = event.target.closest('form[data-pull-command]');
    if (form) storeBloomscapesDockDraft(getBloomscapesDockBoardState(),form,bloomscapesDockDraftKey(form));
}

/** @param {HTMLElement} host Dock workspace. @returns {void} Restores retained draft inputs. */
function restoreBloomscapesDockDrafts(host) {
    const drafts = getBloomscapesDockBoardState().drafts;
    for (const form of host.querySelectorAll('form[data-pull-command]')) {
        const draft = drafts.get(bloomscapesDockDraftKey(form));
        if (!draft) continue;
        const details = form.closest('details');
        if (details) details.open = true;
        for (const [name,value] of Object.entries(draft.values)) {
            const control = form.elements.namedItem(name);
            if (!control) continue;
            if (control.matches('[data-bloom-choice-value]')) setBloomscapesChoiceFieldValue(control,value);
            else control.value = value;
        }
    }
}

let bloomscapesDockBoardState = null;

const bloomscapesDockWorkspaceTitles = {
    'pull-tags':'Pull Tags',
    'mistake-fix':'Mistake Fix',
    'traffic-office':'Traffic Office'
};

/** @returns {object} Current account and farm workspace state. */
function getBloomscapesDockBoardState() {
    const identity = getSupabaseReadIdentityScope();
    const farm = getBloomscapesFarm();
    if (bloomscapesDockBoardState?.identity !== identity || bloomscapesDockBoardState?.farm !== farm) {
        bloomscapesDockBoardState = {
            identity,farm,board:null,read:null,write:null,error:'',filters:{},revision:0,urgent:new Map(),drafts:new Map(),openDisclosures:new Set()
        };
    }
    return bloomscapesDockBoardState;
}

/** @param {object} state Dock workspace. @returns {boolean} Whether the state still belongs to the active account. */
function isBloomscapesDockStateCurrent(state) {
    return getBloomscapesDockBoardState() === state && nativeAuthSessionActive;
}

/** @param {boolean} force Whether to bypass a fresh cached board. @returns {Promise<object|undefined>} Current board refresh. */
function refreshBloomscapesDockBoard(force=false) {
    const state = getBloomscapesDockBoardState();
    if (!isBloomscapesDockStateCurrent(state)) return Promise.resolve();
    if (!force && state.board && Date.now()-(state.readyAt || 0)<45000) return Promise.resolve(state.board);
    if (!state.read) state.read = loadBloomscapesDockBoard(state);
    return state.read;
}

/** @param {object} state State. @returns {Promise<object|undefined>} Load dock board. */
async function loadBloomscapesDockBoard(state) {
    let changed = false;
    try {
        const board = await readBloomscapesDockBoard(state.farm,state.identity);
        if (!isBloomscapesDockStateCurrent(state)) return;
        changed = !!state.error;
        state.error = '';
        state.readyAt = Date.now();
        if (JSON.stringify(state.board) !== JSON.stringify(board)) {
            changed = true;
            state.board = board;
            state.revision += 1;
            state.urgent = new Map(board.suspend.filter(tag => tag.urgent === true).map(tag => [String(tag.id),tag]));
            state.tagIndex = new Map(board.tags.map(tag=>[String(tag.id),tag]));
            state.tagsByDrop = pullTagsByDrop(board.tags);
            state.tripIndex = new Map(board.trips.map(trip=>[pullKey(trip),trip]));
            state.trafficIndex = new Map(board.traffic.map(receipt=>[pullTrafficKey(receipt),receipt]));
            state.hasPullers = board.people.some(person=>person.puller_eligible===true);
        }
    } catch (error) {
        if (!isBloomscapesDockStateCurrent(state)) return;
        window.GncRuntimeWatchdog?.capture?.(error,{rpcName:'gnc_pull_board',action:'dock_board_load'});
        changed = state.error!==error.message || (error.code==='42501' && !!state.board);
        state.error = error.message;
        if (error.code === '42501' && state.board) {
            state.board = null;
            state.urgent.clear();
            state.revision += 1;
        }
    } finally {
        state.read = null;
        if (changed && isBloomscapesDockStateCurrent(state)) publishBloomscapesDockBoard(state);
    }
}

/** @param {object} row Physical row. @returns {object|null} Matching urgent tag. */
function getBloomscapesUrgentSuspendTag(row) {
    const state = getBloomscapesDockBoardState();
    if (!isBloomscapesDockStateCurrent(state)) return null;
    return state.urgent.get(String(getItemUniqueId(row) || ''))
        || state.urgent.get(String(getDockSuspendDcRequestSourceUid(row) || ''));
}

/** @param {string} viewId Staff Dock route. @returns {boolean} Whether the workspace rendered. */
function renderBloomscapesDocksWorkspace(viewId) {
    if (!Object.hasOwn(bloomscapesDockWorkspaceTitles,viewId)) return false;
    const host = document.getElementById('view-'+viewId);
    if (!host) return false;
    mountBloomscapesDockWorkspaceEvents(host);
    const state = getBloomscapesDockBoardState();
    if (viewId === 'traffic-office') startDockHandoffSubscription(currentDockPipelineState());
    bindBloomscapesDockChoiceFields(host,state);
    paintBloomscapesDocksWorkspace(host,viewId,state);
    return true;
}

/** @param {string} dock Dock number. @param {string} trip Trip number. @param {string} edit Requested command. @returns {false} Cancels the originating event after routing. */
function openBloomscapesDockTrip(dock,trip,edit = '') {
    const state = getBloomscapesDockBoardState();
    state.filters = {dock, trip};
    state.edit = edit;
    markViewDirty('pull-tags');
    switchView('pull-tags');
    return false;
}

/** @param {HTMLElement} host Host. @returns {void} Mount dock workspace events. */
function mountBloomscapesDockWorkspaceEvents(host) {
    if (host.dataset.dockWorkspaceBound) return;
    host.dataset.dockWorkspaceBound = 'true';
    host.addEventListener('submit',handleBloomscapesDockSubmit);
    host.addEventListener('click',handleBloomscapesDockClick);
    host.addEventListener('change',handleBloomscapesDockFilter);
    host.addEventListener('input',saveBloomscapesDockDraft);
    host.addEventListener('toggle',handleBloomscapesDockDisclosure,true);
}

/** @param {Event} event Event. @returns {void} Handle dock disclosure. */
function handleBloomscapesDockDisclosure(event) {
    const details = event.target;
    if (!details.isConnected || !details.matches('[data-pull-disclosure],[data-pull-list-section]')) return;
    const state = getBloomscapesDockBoardState();
    if (details.matches('[data-pull-list-section]')) return paintBloomscapesDockListSection(details,state);
    const key=details.dataset.pullDisclosure+':'+details.dataset.pullDisclosureKey;
    if (details.open) state.openDisclosures.add(key);
    else state.openDisclosures.delete(key);
    paintBloomscapesDockDisclosure(details,state);
}

/** @returns {void} Mounts the existing drop command handler once. */
function mountBloomscapesDockDropEvents() {
    const host = document.getElementById('docks-content');
    if (!host) return;
    mountBloomscapesDockWorkspaceEvents(host);
    bindBloomscapesDockChoiceFields(host,getBloomscapesDockBoardState());
}

/** @param {HTMLElement} host Workspace. @param {HTMLElement} button Drill control. @param {object} state Farm board. @returns {void} Updates the Traffic selection only. */
function navigateTrafficDock(host,button,state) {
    const action = button.dataset.pullClick;
    if (action === 'traffic-dock') {
        state.trafficDock = button.closest('[data-docks-dock-card]').dataset.docksDockCard;
        state.trafficStop = null;
    } else if (action === 'traffic-drop') state.trafficStop = button.dataset.docksDropCard;
    else if (state.trafficStop != null) state.trafficStop = null;
    else state.trafficDock = null;
    paintBloomscapesDocksWorkspace(host,'traffic-office',state);
}

/** @param {Event} event Workspace click. @returns {void} Dispatches the selected command. */
function handleBloomscapesDockClick(event) {
    const button = event.target.closest('[data-pull-click]');
    if (!button) return;
    const state = getBloomscapesDockBoardState();
    if (button.dataset.pullClick.startsWith('traffic-')) return navigateTrafficDock(event.currentTarget,button,state);
    if (button.dataset.pullClick === 'refresh') void refreshBloomscapesDockBoard(true);
    if (button.dataset.pullClick === 'reset') {
        state.filters = {};
        state.edit = '';
        paintBloomscapesDocksWorkspace(event.currentTarget,'pull-tags',state);
    }
    if (button.dataset.pullClick === 'borrow') {
        const details = event.currentTarget.querySelector('[data-pull-borrow]');
        if (details) details.open = true;
        details?.querySelector('[data-bloom-choice-source]')?.focus();
    }
    if (button.dataset.pullClick === 'print') printBloomscapesCheckerCopy(button);
    if (button.dataset.pullClick === 'print-browse') printDockBrowseCheckerCopy(button);
}

/** @param {Event} event Event. @returns {void} Handle dock filter. */
function handleBloomscapesDockFilter(event) {
    const filter = event.target.closest('[data-pull-filter]');
    if (!filter) {
        if (event.target.matches('[data-bloom-choice-value]')) saveBloomscapesDockDraft(event);
        return;
    }
    if (filter.name === 'route') return;
    const state = getBloomscapesDockBoardState();
    state.filters[filter.name] = filter.value;
    if (filter.name === 'dockDay') {
        delete state.filters.dock;
        delete state.filters.trip;
        state.edit = '';
    }
    paintBloomscapesDocksWorkspace(event.currentTarget,'pull-tags',state);
    const current = event.currentTarget.querySelector('[data-pull-filter][name="'+filter.name+'"]');
    (current?.matches('[data-bloom-choice-value]') ? current.previousElementSibling : current)?.focus();
}

/** @param {Event} event Event. @returns {void} Handle dock submit. */
function handleBloomscapesDockSubmit(event) {
    const form = event.target.closest('form[data-pull-command]');
    if (!form) return;
    event.preventDefault();
    const state = getBloomscapesDockBoardState();
    if (!state.board || state.write) return;
    const input = Object.fromEntries(new FormData(form));
    const action = form.dataset.pullCommand;
    const key = bloomscapesDockDraftKey(form);
    if (action === 'borrow' && input.id) {
        const tag = state.tagIndex.get(String(input.id));
        if (!tag) return;
        Object.assign(input,{dock:tag.dock,trip:tag.trip,drop:tag.drop});
    }
    if (action === 'fix_mistake') {
        const draft = storeBloomscapesDockDraft(state,form,key);
        draft.requestId ||= crypto.randomUUID();
        input.request_id = draft.requestId;
    }
    void applyBloomscapesDockCommand({state,form,input,action,key,host:event.currentTarget});
}

/** @param {object} options Options. @returns {Promise<void>} Apply dock command. */
async function applyBloomscapesDockCommand({state,form,input,action,key,host}) {
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    const status = host.querySelector('[data-pull-status]');
    if (status) status.textContent = 'Saving…';
    const submittedDraft = state.drafts.get(key);
    state.write = sendBloomscapesDockCommand(state.farm,state.identity,action,input);
    try {
        await state.write;
        if (state.drafts.get(key) === submittedDraft) state.drafts.delete(key);
        await state.read;
        if (!isBloomscapesDockStateCurrent(state)) return;
        await refreshBloomscapesDockBoard(true);
        if (action !== 'set_team' && action !== 'set_truck' && action !== 'auto_assign') void refreshBloomscapesBorrowedRoutes();
        if (isBloomscapesDockStateCurrent(state)) showToast('Docks','Saved.');
    } catch (error) {
        if (isBloomscapesDockStateCurrent(state)) {
            window.GncRuntimeWatchdog?.capture?.(error,{rpcName:'gnc_pull_command',action});
            if (status) status.textContent = error.message;
            showToast('Docks',error.message,true);
        }
    } finally {
        state.write = null;
        if (submit) submit.disabled = false;
    }
}
