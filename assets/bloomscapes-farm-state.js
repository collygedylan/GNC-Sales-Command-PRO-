const BLOOMSCAPES_IDLE_STAGGER_MS = 150;
const BLOOMSCAPES_IDLE_EXPIRY_MS = 120000;
const bloomscapesIdleJobs = new Map();
let bloomscapesIdleTimer;
let bloomscapesIdleRunning = false;

/** @param {string} key @param {Function} run @param {Function} current
 * @param {number} [delay] @param {Function} [discard] @returns {void}
 */
function scheduleBloomscapesIdleTask(key, run, current, delay = 0, discard) {
    bloomscapesIdleJobs.get(key)?.discard?.();
    bloomscapesIdleJobs.set(key,{run,current,discard,expires:Date.now()+BLOOMSCAPES_IDLE_EXPIRY_MS,due:Date.now()+delay});
    armBloomscapesIdleTasks(delay);
}

function armBloomscapesIdleTasks(delay = BLOOMSCAPES_IDLE_STAGGER_MS) {
    if (bloomscapesIdleTimer || bloomscapesIdleRunning || !bloomscapesIdleJobs.size) return;
    bloomscapesIdleTimer = setTimeout(drainBloomscapesIdleTasks,Math.max(BLOOMSCAPES_IDLE_STAGGER_MS,delay));
}

function busyBloomscapesIdleTasks() {
    return document.hidden || navigator.onLine === false || shouldDeferInteractiveBackgroundWork();
}

async function drainBloomscapesIdleTasks() {
    bloomscapesIdleTimer = null;
    const now = Date.now();
    for (const [key,job] of bloomscapesIdleJobs) {
        if (!job.current() || job.expires <= now) {
            bloomscapesIdleJobs.delete(key);
            job.discard?.();
        }
    }
    const next = [...bloomscapesIdleJobs].find(([,job])=>job.due <= now);
    if (!next || busyBloomscapesIdleTasks()) return armBloomscapesIdleTasks();
    bloomscapesIdleJobs.delete(next[0]);
    bloomscapesIdleRunning = true;
    try { await next[1].run(); }
    catch (error) { globalThis.GncRuntimeWatchdog?.capture(error,'idle-prewarm'); }
    finally {
        bloomscapesIdleRunning = false;
        armBloomscapesIdleTasks();
    }
}

/** @param {object} cache Current account farm cache. @returns {void} */
function queueBloomscapesFarmPrewarm(cache) {
    const current = () => cache===getBloomscapesFarmCache() && nativeAuthSessionActive;
    scheduleBloomscapesIdleTask('farm-prewarm',()=>runBloomscapesFarmPrewarm(cache),current);
}

async function runBloomscapesFarmPrewarm(cache) {
    if (cache!==getBloomscapesFarmCache() || !nativeAuthSessionActive) return;
    const activeFarm = getBloomscapesFarm();
    const farms = getBloomscapesAllowedFarms().filter(farm=>farm!==activeFarm && !cache.snapshots.has(farm)
        && (cache.prewarmFailures.get(farm)?.count || 0)<3);
    if (!farms.length) { cache.cancelPrewarm?.(); cache.cancelPrewarm=null; return; }
    if (!window.BloomscapesBatteryGovernor.canPrewarm() || bloomscapesFarmPrewarmDelay()>0) return;
    const farm = farms.find(candidate=>Date.now()>=(cache.prewarmFailures.get(candidate)?.retryAt || 0));
    if (!farm) return;
    try {
        await ensureBloomscapesWarmFarm(farm,false,0,true);
        cache.prewarmFailures.delete(farm);
    } catch(error) {
        if (isObsoleteBloomscapesPreparation(cache,error) || error.name==='AbortError' || error.code==='REQUEST_ABORTED') return;
        const count = (cache.prewarmFailures.get(farm)?.count || 0)+1;
        cache.prewarmFailures.set(farm,{count,retryAt:Date.now()+BLOOMSCAPES_FARM_PREWARM_RETRY_MS*2**(count-1)});
        globalThis.reportHandledRuntimeIssue?.('farm_prewarm',error.code || 'FARM_PREWARM_FAILED');
    }
}

function bloomscapesFarmPrewarmDelay() {
    const quietMs = Date.now()-lastUserInteractionAt;
    if (quietMs<BLOOMSCAPES_FARM_PREWARM_IDLE_MS) return BLOOMSCAPES_FARM_PREWARM_IDLE_MS-quietMs;
    return bloomscapesFarmState.busy || shouldDeferInteractiveBackgroundWork() ? BLOOMSCAPES_FARM_PREWARM_IDLE_MS : 0;
}

const SHORTCUT_WRITE_DEBOUNCE_MS = 800;

function createBloomscapesShortcutWriter(hooks) {
    const state = {hooks,pending:null,flight:false,timer:null};
    return (shortcuts,container,current) => {
        state.pending = {shortcuts,container,current,retries:0};
        scheduleBloomscapesShortcutWrite(state);
    };
}

function scheduleBloomscapesShortcutWrite(state) {
    clearTimeout(state.timer);
    if (state.flight || !state.pending) return;
    const delay = SHORTCUT_WRITE_DEBOUNCE_MS * 2 ** state.pending.retries;
    state.timer = setTimeout(()=>flushBloomscapesShortcutWrite(state),delay);
}

async function flushBloomscapesShortcutWrite(state) {
    const job = state.pending;
    state.pending = null;
    if (!job?.current() || state.hooks.revision() == null) return;
    state.flight = true;
    try {
        job.command ||= {commandId:state.hooks.commandId(),expectedRevision:state.hooks.revision()};
        const saved = await state.hooks.send(job.shortcuts,job.command);
        if (!job.current()) return;
        state.hooks.adopt(saved);
        if (!state.pending) state.hooks.status(job.container,'Shortcuts saved and the dock is updated.');
    } catch (error) {
        if (job.current() && !state.pending) retryBloomscapesShortcutWrite(state,job,error);
    } finally {
        state.flight = false;
        scheduleBloomscapesShortcutWrite(state);
    }
}

function retryBloomscapesShortcutWrite(state,job,error) {
    const transient = error.code==='TRANSPORT_TIMEOUT' || error.name==='TypeError';
    if (transient && job.retries < 3) {
        job.retries++;
        state.pending = job;
    } else {
        state.hooks.status(job.container,'Shortcuts kept on this device. '+state.hooks.message(error));
    }
}

/** @returns {boolean} Whether the production farm transaction owns selection. */
function preferAtomicFarmSwitch() {
    return typeof usesScopedProductionSoc === 'function' && usesScopedProductionSoc();
}

/** @param {Function} publish Synchronous state and render commit. @returns {Promise<unknown>} The committed result. */
function commitFarmFrame(publish) {
    if (globalThis.document?.hidden) return Promise.resolve(false);
    const frame = globalThis.requestAnimationFrame;
    if (!frame) return Promise.resolve().then(publish);
    return new Promise((resolve,reject) => {
        frame(() => {
            if (document.hidden) return resolve(false);
            try { resolve(publish()); }
            catch (error) { reject(error); }
        });
    });
}

/** @param {string} farm Destination farm. @param {object} state Active account state. @returns {Promise<string|boolean>} Committed selection. */
function switchFarmAtomic(farm,state) {
    if (state.loaded && !state.allowed.includes(farm)) return Promise.reject(new Error('Choose one of your permitted farms.'));
    clearExplicitFarmReadCooldown(farm);
    return startAtomicFarmSwitch(farm,state);
}

function startAtomicFarmSwitch(farm,state,retry = false) {
    if (state.pendingFarm === farm && state.selection) return state.selection;
    if (state.pendingFarm && state.pendingFarm !== farm) cancelBloomscapesFarmRead(state.pendingFarm);
    const sequence = ++warehouseSwitchSeq;
    Object.assign(state,{selectionToken:sequence,pendingFarm:farm,busy:true});
    state.selection = hydrateAtomicFarmSwitch(state,farm,sequence,retry);
    return state.selection;
}

async function hydrateAtomicFarmSwitch(state,farm,sequence,retry) {
    const current = () => isBloomscapesWarehouseSwitchCurrent(state,sequence);
    try {
        if (!state.loaded) await ensureBloomscapesFarmAccess();
        if (!current()) return false;
        if (!state.allowed.includes(farm)) throw new Error('Choose one of your permitted farms.');
        state.confirmed = true;
        const snapshot = getBloomscapesWarmFarm(farm) || await ensureBloomscapesWarmFarm(farm);
        if (!current()) return false;
        return await publishAtomicFarmFrame(state,farm,sequence,snapshot,current);
    } catch (error) {
        const obsolete = error.name === 'AbortError' || ['REQUEST_ABORTED','FARM_SNAPSHOT_SCOPE_CHANGED',
            'DATASET_READ_SCOPE_CHANGED','FARM_SNAPSHOT_REVISION_CHANGED'].includes(error.code);
        if (!current() || document.hidden || obsolete || globalThis.navigator?.onLine === false) return false;
        if (error.code === 'SUPABASE_READ_COOLDOWN' || isRetryableFarmReadTransport(error)) {
            if (!retry) retryAtomicFarmSwitch(state,farm,sequence,error);
            return false;
        }
        throw error;
    } finally {
        if (current()) Object.assign(state,{pendingFarm:'',busy:false,selection:null});
    }
}

async function publishAtomicFarmFrame(state,farm,sequence,snapshot,current) {
    const publish=receipt=>commitFarmFrame(()=>current() && state.allowed.includes(farm)
        && commitAtomicFarmSwitch(state,farm,receipt,sequence));
    try {
        return await publish(snapshot);
    } catch (error) {
        if (error.code!=='FARM_SNAPSHOT_SCOPE_CHANGED' || !current() || !state.allowed.includes(farm)) throw error;
        const replacement=getBloomscapesWarmFarm(farm) || await ensureBloomscapesWarmFarm(farm);
        return publish(replacement);
    }
}

function retryAtomicFarmSwitch(state,farm,sequence,error) {
    const scope = window.AgMetricLifecycle.createScope({lifetime:'session',foreground:true});
    const delay = Math.min(5 * 60 * 1000,Math.max(1500,Number(error.retryAfterMs) || 1500));
    scope.timeout(() => {
        scope.dispose();
        if (document.hidden || navigator.onLine === false || !state.allowed.includes(farm)
            || !isBloomscapesWarehouseSwitchCurrent(state,sequence)) return;
        void startAtomicFarmSwitch(farm,state,true).catch(failure => {
            globalThis.reportHandledRuntimeIssue?.('farm_refresh',failure.code || 'FARM_REFRESH_FAILED');
        });
    },delay);
}

/** @param {string} farm Explicit destination. @returns {void} Clears transport backoff for the authorized farm. */
function clearExplicitFarmReadCooldown(farm) {
    if (typeof supabaseReadFailureCooldowns === 'undefined') return;
    const parts = JSON.parse(getSupabaseReadIdentityScope());
    parts[parts.length-1] = farm;
    const prefix = '['+JSON.stringify(JSON.stringify(parts))+',';
    for (const key of supabaseReadFailureCooldowns.keys()) {
        if (key.startsWith(prefix)) supabaseReadFailureCooldowns.delete(key);
    }
}

function commitAtomicFarmSwitch(state,farm,snapshot,sequence) {
    if (state.readyFarm !== farm) {
        rememberBloomscapesFarmPublication();
        const previous = state.farm;
        state.farm = farm;
        try { activateBloomscapesWarmFarm(snapshot); }
        catch (error) { state.farm = previous; throw error; }
        if (previous !== farm) resetBloomscapesFarmNavigation();
        state.readyFarm = farm;
    }
    persistBloomscapesSessionFarm(state);
    const selector = document.getElementById('bloomscapes-farm-selector');
    if (selector) selector.value = farm;
    globalThis.dispatchEvent?.(new CustomEvent('bloomscapes-farm-ready'));
    renderBloomscapesFarmNavigation();
    scheduleBloomscapesFarmRevalidation(state,farm,null,sequence);
    return farm;
}

let bloomscapesFarmState = {owner:'',farm:'10-PH',busy:false,allowed:['10-PH'],confirmed:false,loaded:false};
let warehouseSwitchSeq = 0;
const BLOOMSCAPES_FARM_SCOPES = ['10-PH','60-HL','20-TX','40-NC'];
const BLOOMSCAPES_SESSION_FARM_KEY = 'gnc_bloomscapes_session_farm_v1';
/** @returns {string} The active account's selected farm. */
function getBloomscapesFarm() {
    const owner = String(typeof currentUser === 'undefined' ? '' : currentUser);
    if (owner !== bloomscapesFarmState.owner) {
        const savedFarm = owner ? readBloomscapesSessionFarm({owner,allowed:BLOOMSCAPES_FARM_SCOPES}) : '';
        bloomscapesFarmState = {owner,savedFarm,farm:savedFarm || '10-PH',busy:false,allowed:['10-PH'],confirmed:false,loaded:false};
    }
    return bloomscapesFarmState.farm;
}
/** @param {object} row Physical inventory row. @returns {boolean} Whether the row belongs to the selected farm. */
function bloomscapesFarmRowIsVisible(row) {
    const farm = getBloomscapesFarm();
    const rowFarm = bloomscapesRowFarm(row);
    return rowFarm === farm;
}
/** @param {string} farm Requested farm. @returns {Promise<string|boolean>} Selected farm or a superseded selection result. */
function selectBloomscapesFarm(farm) {
    getBloomscapesFarm();
    const state = bloomscapesFarmState;
    if (state.loaded && !getBloomscapesAllowedFarms().includes(farm)) return Promise.reject(new Error('Choose one of your permitted farms.'));
    if (typeof preferAtomicFarmSwitch === 'function' && preferAtomicFarmSwitch()) return switchFarmAtomic(farm,state);
    if (state.busy && farm===state.farm) return state.selection;
    const sequence = ++warehouseSwitchSeq;
    state.selectionToken = sequence;
    if (!state.loaded) return ensureBloomscapesFarmAccess().then(()=>{
        if (!isBloomscapesWarehouseSwitchCurrent(state,sequence)) return false;
        if (!getBloomscapesAllowedFarms().includes(farm)) throw new Error('Choose one of your permitted farms.');
        return startBloomscapesFarmSelection(state,farm,sequence);
    });
    return startBloomscapesFarmSelection(state,farm,sequence);
}
/** @param {object} state Selection owner. @param {number} sequence Selection token. @returns {boolean} Whether the selection still belongs to the active account. */
function isBloomscapesWarehouseSwitchCurrent(state,sequence) {
    return state===bloomscapesFarmState && state.owner===String(currentUser) && state.selectionToken===sequence;
}
function startBloomscapesFarmSelection(state,farm,sequence) {
    const previous = state.readyFarm || state.farm;
    if (state.busy || state.farm!==farm) cancelBloomscapesFarmRead(state.farm);
    rememberBloomscapesFarmPublication();
    state.farm = farm;
    state.confirmed = true;
    state.busy = true;
    persistBloomscapesSessionFarm(state);
    const selector = document.getElementById('bloomscapes-farm-selector');
    if (selector) selector.value = farm;
    if (previous!==farm) resetBloomscapesFarmNavigation();
    const visit = typeof getCurrentVisibleViewId==='function' ? currentDocksReadVisit() : null;
    state.selection = hydrateBloomscapesChosenFarm(state,farm,previous,visit,sequence);
    return state.selection;
}

async function hydrateBloomscapesChosenFarm(state,farm,previous,visit,token = state.selectionToken) {
    const selectionIsCurrent = () => isBloomscapesWarehouseSwitchCurrent(state,token);
    try {
        const snapshot = getBloomscapesWarmFarm(farm) || await ensureBloomscapesWarmFarm(farm);
        if (!selectionIsCurrent() || state.farm!==farm) return false;
        activateBloomscapesWarmFarm(snapshot);
        state.readyFarm = farm;
        globalThis.dispatchEvent?.(new CustomEvent('bloomscapes-farm-ready'));
        renderBloomscapesFarmNavigation();
        globalThis.prepareBloomscapesFarmAvBrowse?.(farm);
        scheduleBloomscapesFarmRevalidation(state,farm,visit,token);
        return farm;
    } catch (error) {
        if (!selectionIsCurrent() || document.hidden) return false;
        if (state.readyFarm!==farm) {
            state.farm=previous;
            persistBloomscapesSessionFarm(state);
            if (farm!==previous) renderBloomscapesFarmNavigation();
        }
        if (error.name==='AbortError' || ['REQUEST_ABORTED','FARM_SNAPSHOT_SCOPE_CHANGED','DATASET_READ_SCOPE_CHANGED'].includes(error.code)) return false;
        if (globalThis.navigator?.onLine === false) return false;
        if (previous===farm && error.code==='FARM_SNAPSHOT_REVISION_CHANGED') return farm;
        throw error;
    } finally {
        if (selectionIsCurrent()) { state.busy = false; state.selection = null; }
    }
}

function scheduleBloomscapesFarmRevalidation(state,farm,visit,sequence) {
    const current = () => isBloomscapesWarehouseSwitchCurrent(state,sequence) && state.readyFarm===farm;
    if (!visit?.aborted) scheduleBloomscapesIdleTask('farm-revalidation',()=>refreshBloomscapesWarmFarm(farm,visit,current),current);
    prewarmBloomscapesFarms();
    if (typeof ensureBloomscapesFieldQueue==='function') {
        scheduleBloomscapesIdleTask('field-work-queue',ensureBloomscapesFieldQueue,current);
    }
}
/** @returns {boolean} Whether the selected farm still needs hydration. */
function bloomscapesFarmNeedsHydration() {
    return !bloomscapesFarmState.busy && bloomscapesFarmState.readyFarm!==getBloomscapesFarm();
}
/** @returns {string[]} The active account's permitted farms. */
function getBloomscapesAllowedFarms() {
    getBloomscapesFarm();
    return globalThis.GncUserRosterAccess?.filterRosterFarms(bloomscapesFarmState.allowed) ?? [...bloomscapesFarmState.allowed];
}
/** @returns {boolean} Whether the active farm still needs confirmation. */
function bloomscapesFarmNeedsConfirmation() {
    getBloomscapesFarm();
    return bloomscapesFarmState.loaded && bloomscapesFarmState.allowed.length > 1 && !bloomscapesFarmState.confirmed;
}
/** @param {string} farm Selected farm. @returns {boolean} Whether the selected farm is confirmed. */
function confirmBloomscapesFarmSession(farm) {
    if (farm !== getBloomscapesFarm() || !bloomscapesFarmState.allowed.includes(farm)) return false;
    bloomscapesFarmState.confirmed = true;
    return true;
}
/** @returns {Promise<object>} The current account's verified farm access state. */
async function ensureBloomscapesFarmAccess() {
    getBloomscapesFarm();
    const state = bloomscapesFarmState;
    if (state.loaded) return state;
    if (state.pending) return state.pending;
    state.pending = readBloomscapesFarmAccess(state);
    try { return await state.pending; }
    finally { state.pending = null; }
}

async function readBloomscapesFarmAccess(state) {
    const { owner } = await requireBloomscapesSession();
    const current = () => state === bloomscapesFarmState && currentUser === state.owner && nativeAuthProfile?.id === owner;
    if (!current()) throw new Error('Signed-in account changed.');
    const data = await supabaseRpc('get_my_app_permissions_v1', {}, { timeoutMs: 10000 });
    if (!current()) throw new Error('Signed-in account changed.');
    const allowed = data?.allowed_farms;
    if (!Array.isArray(allowed) || !allowed.length
        || allowed.some(farm=>!BLOOMSCAPES_FARM_SCOPES.includes(farm))) throw new Error('Farm permissions could not load.');
    state.allowed = [...new Set(allowed)];
    const savedFarm = state.allowed.includes(state.savedFarm) ? state.savedFarm : '';
    state.farm = savedFarm || (allowed.includes(data.default_farm) ? data.default_farm : allowed[0]);
    state.confirmed = allowed.length === 1 || Boolean(savedFarm);
    state.loaded = true;
    return state;
}

function readBloomscapesSessionFarm(state) {
    try {
        const saved = JSON.parse(globalThis.sessionStorage?.getItem(BLOOMSCAPES_SESSION_FARM_KEY)
            || globalThis.localStorage?.getItem(BLOOMSCAPES_SESSION_FARM_KEY) || 'null');
        return saved?.owner===state.owner && state.allowed.includes(saved.farm) ? saved.farm : '';
    } catch {
        globalThis.reportHandledRuntimeIssue?.('farm_session_restore','HANDLED_OPERATION_FAILURE');
        return '';
    }
}

function persistBloomscapesSessionFarm(state) {
    try {
        const saved=JSON.stringify({owner:state.owner,farm:state.farm});
        globalThis.sessionStorage?.setItem(BLOOMSCAPES_SESSION_FARM_KEY,saved);
        globalThis.localStorage?.setItem(BLOOMSCAPES_SESSION_FARM_KEY,saved);
    } catch {
        globalThis.reportHandledRuntimeIssue?.('farm_session_save','HANDLED_OPERATION_FAILURE');
    }
}
/** @returns {string} The current authenticated read identity and farm scope. */
function getSupabaseReadIdentityScope() {
    return JSON.stringify([
        typeof SUPABASE_URL === 'string' ? SUPABASE_URL : '',
        typeof nativeAuthSessionActive !== 'undefined' && !!nativeAuthSessionActive,
        typeof nativeAuthProfile !== 'undefined' ? nativeAuthProfile?.id || '' : '',
        typeof currentUser !== 'undefined' ? String(currentUser || '').trim().toLowerCase() : '',
        typeof currentRole !== 'undefined' ? String(currentRole || '').trim().toLowerCase() : '',
        typeof currentUserDivision !== 'undefined' ? String(currentUserDivision || '') : '',
        typeof getCurrentLoginCacheScopeKey === 'function' ? getCurrentLoginCacheScopeKey() : '',
        // A learned revision hash is not a session boundary. Reads keep
        // their account owner while server-side permission checks refresh.
        productionLiveSyncReadAuthEpoch,
        getBloomscapesFarm()
    ]);
}

/** @param {Array} [items] Candidate dock rows. @param {string} [cacheScopeKey] Source snapshot identity. @returns {Array} Dock rows visible in the current scope. */
function getScopedDocksItems(items = socInventory, cacheScopeKey = '') {
    const { isAdmin, isRep, isQcSupervisor, isQc } = getRoleAccessState();
    // Docks is an operational snapshot, not a date report. A missing or
    // old PLANSTART value must never hide a currently imported dock row.
    const scopeKey = String(firstNonEmptyValue(cacheScopeKey, items === socInventory ? getDatasetLoadSignature('soc') : '', '')).trim();
    const canUseCache = !!scopeKey;
    const cacheKey = canUseCache ? [
        resolvedViewStateEpoch,
        dockWorkflowStateEpoch,
        scopeKey,
        getBloomscapesFarm(),
        currentUser,
        currentUserDisplay,
        isAdmin ? '1' : '0',
        isRep ? '1' : '0',
        isQcSupervisor ? '1' : '0',
        isQc ? '1' : '0'
    ].join('|') : '';
    if (canUseCache && docksScopedItemsCacheKey === cacheKey && Array.isArray(docksScopedItemsCache)) {
        incrementInternalPerfCounter('viewStateCacheHits');
        return docksScopedItemsCache.slice();
    }
    let nextItems = getActiveSuspendDockRows(Array.isArray(items) ? items : []).filter((row) => {
        const dock = normalizeDockViewDockKey(firstNonEmptyValue(row && row.DOCK, row && row.dock, row && row.DOCK_NUM, row && row.dock_num, ''));
        return dock !== 'Unassigned' && bloomscapesFarmRowIsVisible(row);
    });
    if (isRep) {
        nextItems = nextItems.filter(item => isMyRep(firstNonEmptyValue(item && item.SALESREPNAME, item && item.SALESREP, item && item.SALES_REP, item && item.SALESREPID, '')));
    }
    if (canUseCache) {
        docksScopedItemsCacheKey = cacheKey;
        docksScopedItemsCache = nextItems.slice();
    }
    return nextItems;
}

const bloomscapesJobBoardFilters = new Map();
/** @param {string} [tab] Job Board tab. @returns {object} Its current filters. */
function getBloomscapesJobBoardFilters(tab=activeReqTab) {
    const key = getSupabaseReadIdentityScope()+':'+tab;
    if (!bloomscapesJobBoardFilters.has(key)) bloomscapesJobBoardFilters.set(key,{assigned:'all',block:'',search:''});
    return bloomscapesJobBoardFilters.get(key);
}
/** @param {string} key Filter field. @param {string} value Selected value. @returns {void} */
function setBloomscapesJobBoardFilter(key,value) {
    if (!['assigned','block','search','priorityStatus'].includes(key)) return;
    getBloomscapesJobBoardFilters()[key] = String(value || '');
    scheduleTrackedSearchViewRender('request','job-board-filter',String(value || ''),{force:true,debounceDelay:1,typingDelay:18});
}
/** @param {object} row Candidate Job Board row. @returns {boolean} Whether the row matches the active filters. */
function matchesBloomscapesJobBoardFilters(row) {
    const filter = getBloomscapesJobBoardFilters();
    const farm = row.farm_code || bloomscapesRowFarm(row);
    if (farm!==getBloomscapesFarm()) return false;
    if (filter.priorityStatus && !bloomscapesJobPriorityStatus(row).includes(filter.priorityStatus)) return false;
    const rawOwner = row.work_view ? row.assigned_to : typeof getAssignedQueueOwner==='function'
        ? getAssignedQueueOwner(row) : row.ASSIGNEDTO || row.assignedto || row.EVAL_USER || row.eval_user || '';
    const owner = String(typeof normalizeEvalAssignableUser==='function' ? normalizeEvalAssignableUser(rawOwner) : rawOwner || '').trim().toLowerCase();
    const selected = filter.assigned==='mine' ? String(currentUser).toLowerCase() : filter.assigned;
    if (selected==='unassigned' && owner && !['unassigned','none','null','n_a'].includes(owner)) return false;
    if (!['all','unassigned'].includes(selected) && owner!==selected) return false;
    const members = row.source_rows || [];
    const locations = [row.LOCATIONCODE,row.locationcode,row.target_location,...members.map(member=>member.locationcode)].filter(Boolean).join(' ').toLowerCase();
    if (filter.block && !locations.includes(filter.block.toLowerCase().trim())) return false;
    const text = [row.ITEMCODE,row.itemcode,row.COMMONNAME,row.commonname,row.action_type,row.instructions,locations,row.command?.media,row.command?.fertilizer].filter(Boolean).join(' ').toLowerCase();
    return filter.search.toLowerCase().trim().split(/\s+/).every(term=>text.includes(term));
}

function bloomscapesJobPriorityStatus(row) {
    const priority = row.PRIORITY || row.priority || row.priority_code;
    const status = row.STATUS || row.status || row.workflow_status || row.REQUEST_STATUS;
    return [priority && 'Priority '+priority,status && 'Status '+status].filter(Boolean);
}
