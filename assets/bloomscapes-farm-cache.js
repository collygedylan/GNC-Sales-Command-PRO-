const SNAPSHOT_DATABASE = 'agmetric_snapshot_v1';
const SNAPSHOT_STORE = 'farms';
const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SNAPSHOT_READ_DEADLINE_MS = 90;
const SNAPSHOT_VIEWPORT_SIZE = 125;
const SNAPSHOT_WRITE_SETTLE_MS = 900;
const pendingSnapshotWrites = new Map();

/** Open the single origin-local store for authorized farm snapshots. @param {IDBFactory} factory @returns {Promise<IDBDatabase|null>} */
function openInventorySnapshotDatabase(factory) {
    return new Promise(resolve => {
        const request = factory.open(SNAPSHOT_DATABASE,1);
        let expired = false;
        const finish = database => {
            clearTimeout(deadline);
            resolve(database);
        };
        const deadline = setTimeout(() => {
            expired = true;
            finish(null);
        }, SNAPSHOT_READ_DEADLINE_MS);
        request.onupgradeneeded = () => request.result.createObjectStore(SNAPSHOT_STORE);
        request.onerror = request.onblocked = () => { expired = true; finish(null); };
        request.onsuccess = () => {
            const database = request.result;
            if (expired) return database.close();
            database.onversionchange = () => database.close();
            finish(database);
        };
    });
}

function inventorySnapshotKey(farm,scope,part) {
    return [farm,scope,part];
}

function readInventorySnapshotEntry(database,key,deadlineMs) {
    return new Promise(resolve => {
        const request = database.transaction(SNAPSHOT_STORE).objectStore(SNAPSHOT_STORE).get(key);
        const deadline = setTimeout(() => resolve(null), deadlineMs);
        request.onsuccess = () => {
            clearTimeout(deadline);
            resolve(request.result || null);
        };
        request.onerror = () => {
            clearTimeout(deadline);
            resolve(null);
        };
    });
}

/** Read only a current, exact-scope snapshot or its first viewport. @param {string} farm @param {string} scope @param {boolean|string} [viewport] @param {IDBFactory} [factory] @returns {Promise<object|null>} */
async function readIndexedFarmSnapshot(farm,scope,viewport=false,factory) {
    let database;
    try {
        factory ??= globalThis.indexedDB;
        if (!factory || !farm || !scope) return null;
        database = await openInventorySnapshotDatabase(factory);
        if (!database) return null;
        if (viewport === 'window') {
            const key = inventorySnapshotKey(farm,scope,'window');
            return await readInventorySnapshotEntry(database,key,SNAPSHOT_READ_DEADLINE_MS);
        }
        const part = viewport === true ? 'viewport' : 'snapshot';
        const key = inventorySnapshotKey(farm,scope,part);
        const saved = await readInventorySnapshotEntry(database,key,part === 'viewport' ? SNAPSHOT_READ_DEADLINE_MS : 500);
        if (viewport === false && saved?.masterOnly) return null;
        const age = Date.now() - saved?.loadedAt;
        if (saved?.farm !== farm || saved.cacheScope !== scope || !saved.revision || !saved.lastSyncRevisionAt
            || !Array.isArray(saved.inventory) || saved.inventory.length !== saved.inventoryRowCount
            || !(age >= 0 && age < SNAPSHOT_MAX_AGE_MS)) return null;
        return saved;
    } catch {
        return null;
    } finally {
        database?.close();
    }
}

/** Coalesce checkpoints into the latest settled snapshot for each farm and permission scope.
 * @param {object} snapshot @param {Function} isCurrent @param {IDBFactory} [factory] @returns {void}
 */
function scheduleIndexedFarmSnapshot(snapshot,isCurrent,factory) {
    const key = JSON.stringify([snapshot.farm,snapshot.cacheScope]);
    const prior = pendingSnapshotWrites.get(key);
    if (prior && prior.snapshot.revision === snapshot.revision && !prior.snapshot.masterOnly && snapshot.masterOnly) return;
    clearTimeout(prior?.timer);
    const pending = {snapshot};
    const current = () => pendingSnapshotWrites.get(key) === pending && isCurrent();
    pending.timer = setTimeout(async () => {
        if (current()) await writeIndexedFarmSnapshot(snapshot,factory,current);
        if (pendingSnapshotWrites.get(key) === pending) pendingSnapshotWrites.delete(key);
    },SNAPSHOT_WRITE_SETTLE_MS);
    pendingSnapshotWrites.set(key,pending);
}

function commitInventorySnapshot(database,snapshot,viewport) {
    return new Promise(resolve => {
        const transaction = database.transaction(SNAPSHOT_STORE,'readwrite');
        transaction.oncomplete = () => resolve(true);
        transaction.onabort = transaction.onerror = () => resolve(false);
        const store = transaction.objectStore(SNAPSHOT_STORE);
        store.put(snapshot,inventorySnapshotKey(snapshot.farm,snapshot.cacheScope,'snapshot'));
        store.put(viewport,inventorySnapshotKey(snapshot.farm,snapshot.cacheScope,'viewport'));
    });
}

/** Store the catalog and viewport in one transaction. @param {object} snapshot @param {IDBFactory} [factory]
 * @param {Function} [isCurrent] @returns {Promise<boolean>}
 */
async function writeIndexedFarmSnapshot(snapshot,factory,isCurrent = () => true) {
    let database;
    try {
        factory ??= globalThis.indexedDB;
        if (!factory || !snapshot?.farm || !snapshot.cacheScope || !snapshot.revision || !snapshot.lastSyncRevisionAt
            || !Array.isArray(snapshot.inventory) || snapshot.inventory.length !== snapshot.inventoryRowCount) return false;
        database = await openInventorySnapshotDatabase(factory);
        if (!database || !isCurrent()) return false;
        const {farm,cacheScope,revision,lastSyncRevisionAt,loadedAt} = snapshot;
        const inventory = snapshot.inventory.slice(0,SNAPSHOT_VIEWPORT_SIZE);
        return await commitInventorySnapshot(database,snapshot,{
            farm,cacheScope,revision,lastSyncRevisionAt,loadedAt,inventory,inventoryRowCount:inventory.length
        });
    } catch {
        return false;
    } finally {
        database?.close();
    }
}

/** @returns {object|null} Visible, verified actor and exact farm scope for the display index. */
function farmWindowSession() {
    if (typeof getProductionLiveSyncContext!=='function' || !nativeAuthSessionActive || !nativeAuthProfile?.id || !currentUser) return null;
    const farm=getBloomscapesFarm();
    const context=getProductionLiveSyncContext();
    if (!context.visible || !context.authenticated || context.accessDenied || !context.dataPermissionSnapshotFresh
        || !context.dataPermissionVersion || !context.readIdentity || !getBloomscapesAllowedFarms().includes(farm)) return null;
    const owner=bloomscapesFarmCacheOwner();
    const scope=bloomscapesFarmStorageScope(owner);
    const current=()=>!document.hidden && nativeAuthSessionActive && nativeAuthProfile?.id===nativeAuthSessionUserId
        && owner===bloomscapesFarmCacheOwner() && farm===getBloomscapesFarm()
        && appAccessSnapshotState.status==='ready' && !appAccessSnapshotState.stale
        && !hasConfirmedCurrentAccountRevocation() && getSupabaseReadIdentityScope()===context.readIdentity;
    return {actor:nativeAuthProfile.id,farm,scope,current,context};
}

function verifiedWindowRows(key,context,rows) {
    const state=getDatasetState(key);
    if (!state.liveVerifiedRevision || state.liveVerifiedScope!==context.scope
        || state.liveVerifiedPermission!==context.dataPermissionVersion || state.rowCompleteness!=='complete') return null;
    if (key==='suspendTag' && suspendTagInventoryScope!==context.readIdentity) return null;
    return {rows,revision:state.liveVerifiedRevision};
}

/** @param {object} session Current farm lease. @returns {object} Verified sources for compact display hints. */
function collectFarmWindow(session) {
    const {farm,context}=session;
    const master=getBloomscapesFarmCache().snapshots.get(farm);
    const pulse=master?.lastSyncRevisionAt;
    const published=pulse && master.inventory===fullInventory;
    return {
        ph_master_inventory:published ? {rows:master.inventory,revision:pulse.overrides_max_updated_at,
            epoch:pulse.erp_sync_max_updated_at} : verifiedWindowRows('master',context,fullInventory),
        ph_soc_master:verifiedWindowRows('soc',context,socInventory),
        ph_requests_pending:verifiedWindowRows('requests',context,requestsInventory),
        ph_suspend_tags:verifiedWindowRows('suspendTag',context,suspendTagInventory)
    };
}

function sameSnapshotActor(scope, actor) {
    if (!actor || typeof scope !== 'string') return false;
    try {
        const key = JSON.parse(scope);
        return Array.isArray(key) && key[0] === actor;
    } catch {
        return false;
    }
}

function pruneSnapshotKeys(store, actor, retainedScope, current) {
    const scan = store.openKeyCursor();
    scan.onsuccess = () => {
        const cursor = scan.result;
        if (!cursor || !current()) return;
        const key = cursor.primaryKey;
        if (Array.isArray(key) && key[1] !== retainedScope && sameSnapshotActor(key[1],actor)) {
            store.delete(key);
        }
        cursor.continue();
    };
}

function updateSnapshotWindow(store, change, accepted) {
    const {actor,scope,farm,current,record,expected} = change;
    if (!record) {
        pruneSnapshotKeys(store,actor,null,current);
        return accepted();
    }
    const key = inventorySnapshotKey(farm,scope,'window');
    const read = store.get(key);
    read.onsuccess = () => {
        if (!current() || (read.result?.stamp ?? null) !== expected) return;
        pruneSnapshotKeys(store,actor,scope,current);
        store.put(record,key);
        accepted();
    };
}

function commitSnapshotWindow(database, change) {
    return new Promise(resolve => {
        let applied = false;
        const transaction = database.transaction(SNAPSHOT_STORE,'readwrite');
        transaction.oncomplete = () => resolve(applied);
        transaction.onabort = transaction.onerror = () => resolve(false);
        updateSnapshotWindow(transaction.objectStore(SNAPSHOT_STORE),change,() => { applied = true; });
    });
}

/** @param {object} change Verified, actor-bound window compare-and-swap or sign-out.
 * @param {IDBFactory} factory @returns {Promise<boolean>} Whether the exact change committed. */
async function changeIndexedFarmWindow(change, factory) {
    if (!change.actor) return false;
    if (change.record && (!change.farm || !sameSnapshotActor(change.scope,change.actor))) return false;
    if (!change.record) cancelActorCheckpoints(change.actor);
    if (!factory) return false;
    const database = await openInventorySnapshotDatabase(factory);
    try {
        if (!database || !change.current()) return false;
        return await commitSnapshotWindow(database,change);
    } finally {
        database?.close();
    }
}

function cancelActorCheckpoints(actor) {
    for (const [key,pending] of pendingSnapshotWrites) {
        if (!sameSnapshotActor(pending.snapshot.cacheScope,actor)) continue;
        clearTimeout(pending.timer);
        pendingSnapshotWrites.delete(key);
    }
}

const BLOOMSCAPES_FARM_PREWARM_RECHECK_LIMIT = 15;

function bloomscapesFarmPrewarmPaused() {
    return Object.assign(new Error('Farm prewarming paused.'),{code:'FARM_PREPARATION_PAUSED'});
}

function waitForBloomscapesFarmPrewarm(flight,delay) {
    return new Promise(resolve=>{
        const wake = ()=>{ clearTimeout(timer); flight.resume=null; resolve(); };
        const timer = setTimeout(wake,delay);
        flight.resume = wake;
    });
}

/** @param {object} flight Farm snapshot flight. @param {Function} assertCurrent Owner assertion. @param {Function} prewarmDelay Prewarm pacing. @returns {object} Scoped read controls. */
function bloomscapesFarmFlightContext(flight,assertCurrent,prewarmDelay) {
    const prewarm = flight.speculative ? bloomscapesFarmPrewarmContext(flight,assertCurrent,prewarmDelay) : null;
    const signal = flight.controller.signal;
    const foreground = flight.visit ? AbortSignal.any([signal,flight.visit]) : signal;
    const speculative = prewarm ? AbortSignal.any([foreground,prewarm.signal()]) : foreground;
    return {
        isSpeculative:()=>flight.speculative,
        canShare:()=>!flight.visit && !flight.speculative && !flight.offscreen,
        signal:()=>flight.speculative ? speculative : foreground,
        checkpoint:async()=>{
            assertCurrent();
            if (flight.speculative) await prewarm.checkpoint();
            assertCurrent();
        }
    };
}

function bloomscapesFarmPrewarmContext(flight,assertCurrent,prewarmDelay) {
    const governor = window.BloomscapesBatteryGovernor;
    const signal = governor.signal();
    return {
        isSpeculative:()=>flight.speculative,
        signal:()=>flight.speculative ? signal : governor.viewSignal(),
        checkpoint:async()=>{
            for (let check=0;check<BLOOMSCAPES_FARM_PREWARM_RECHECK_LIMIT;check++) {
                assertCurrent();
                if (!flight.speculative) return;
                if (signal.aborted || !governor.canPrewarm()) throw bloomscapesFarmPrewarmPaused();
                const delay = prewarmDelay();
                if (delay<=0) return;
                await waitForBloomscapesFarmPrewarm(flight,delay);
            }
            assertCurrent();
            if (flight.speculative) throw bloomscapesFarmPrewarmPaused();
        }
    };
}

const BLOOMSCAPES_FARM_PREWARM_IDLE_MS = 12000;
const BLOOMSCAPES_FARM_PREWARM_RETRY_MS = 45000;

function createBloomscapesFarmCache(owner='') {
    return {owner,snapshots:new Map(),masters:new Map(),pending:new Map(),prewarmFailures:new Map(),cancelPrewarm:null};
}
let bloomscapesFarmCache = createBloomscapesFarmCache();

function bloomscapesFarmCacheOwner() {
    return JSON.stringify([nativeAuthProfile?.id || '',currentUser,currentRole,productionLiveSyncReadAuthEpoch,
        appAccessSnapshotState.snapshot?.dataPermissionVersion || '',currentMasterPreparationSeasonKey()]);
}

function getBloomscapesFarmCache() {
    const owner = bloomscapesFarmCacheOwner();
    if (bloomscapesFarmCache.owner!==owner) {
        const retired = bloomscapesFarmCache;
        bloomscapesFarmCache = createBloomscapesFarmCache(owner);
        retired.cancelPrewarm?.();
        for (const flight of retired.pending.values()) {
            flight.controller.abort();
            flight.resume?.();
        }
    }
    return bloomscapesFarmCache;
}

function assertBloomscapesFarmCache(cache,farm) {
    if (cache!==getBloomscapesFarmCache() || !nativeAuthSessionActive || !getBloomscapesAllowedFarms().includes(farm)) {
        throw Object.assign(new Error('Farm snapshot account or permissions changed.'),{code:'FARM_SNAPSHOT_SCOPE_CHANGED'});
    }
}

/** @param {string} farm @returns {object|null} Prepared warm snapshot. */
function getBloomscapesWarmFarm(farm) {
    const cache = getBloomscapesFarmCache();
    assertBloomscapesFarmCache(cache,farm);
    const snapshot = cache.snapshots.get(farm);
    return snapshot?.indexes?.byItemCode && snapshot.indexes.byId ? snapshot : null;
}

/** @param {string} farm @returns {void} */
function cancelBloomscapesFarmRead(farm) {
    const {pending} = getBloomscapesFarmCache();
    const flight = pending.get(farm);
    if (!flight) return;
    pending.delete(farm);
    flight.controller.abort();
    flight.resume?.();
}

function canRetryBloomscapesFarmSnapshot(error,cache,farm,flight) {
    if (flight.speculative || !nativeAuthSessionActive || flight.epoch!==nativeAuthRecoveryEpoch) return false;
    if (!isBloomscapesFarmReadTarget(farm,flight) || !getBloomscapesAllowedFarms().includes(farm)) return false;
    const currentOwner = bloomscapesFarmCacheOwner();
    const identity = owner=>JSON.stringify(JSON.parse(owner).slice(0,2));
    if (identity(cache.owner)!==identity(currentOwner)) return false;
    if (cache.owner!==currentOwner) return true;
    if (error.code==='DATASET_READ_SCOPE_CHANGED') {
        const permission = appAccessSnapshotState.snapshot?.dataPermissionVersion;
        return Boolean(permission && permission!==flight.permission && flight.scope===getSupabaseReadIdentityScope());
    }
    return isRetryableFarmReadTransport(error) || ['FARM_SNAPSHOT_SCOPE_CHANGED','FARM_SNAPSHOT_REVISION_CHANGED'].includes(error.code);
}

/** @param {string} farm @param {boolean} refresh @param {number} attempt
 * @param {boolean} speculative @param {AbortSignal|null} visit @returns {Promise<object>} Prepared snapshot. */
async function ensureBloomscapesWarmFarm(farm,refresh=false,attempt=0,speculative=false,visit=null) {
    visit?.throwIfAborted();
    const cache = getBloomscapesFarmCache();
    assertBloomscapesFarmCache(cache,farm);
    if (!refresh && !speculative && bloomscapesFarmState.confirmed && bloomscapesFarmState.busy && farm===getBloomscapesFarm()) {
        hydrateBloomscapesReferenceSnapshot();
    }
    if (!refresh && cache.snapshots.has(farm)) {
        const snapshot = cache.snapshots.get(farm);
        scheduleBloomscapesWarmAssignments(snapshot);
        return snapshot;
    }
    const pending = cache.pending.get(farm);
    if (pending && (speculative || !pending.speculative) && !pending.visit?.aborted && (!pending.visit || pending.visit===visit)) {
        return visit && !pending.visit ? waitForDocksRead(visit,()=>pending.promise) : pending.promise;
    }
    pending?.controller.abort();
    pending?.resume?.();
    const flight = {visit,speculative,resume:null,promise:null,controller:new AbortController(),scope:getSupabaseReadIdentityScope(),
        epoch:nativeAuthRecoveryEpoch,selection:bloomscapesFarmState.selectionToken,permission:appAccessSnapshotState.snapshot?.dataPermissionVersion || '',
        offscreen:farm!==getBloomscapesFarm()};
    const read = ()=>loadBloomscapesWarmFarm(cache,farm,refresh,flight);
    flight.promise = Promise.resolve().then(()=>visit ? waitForDocksRead(visit,read) : read()).catch(async error=>{
        flight.controller.abort();
        flight.resume?.();
        if (attempt < 2 && cache.pending.get(farm)===flight && !visit?.aborted && canRetryBloomscapesFarmSnapshot(error,cache,farm,flight)) {
            cache.pending.delete(farm);
            const freshRead = error.code==='DATASET_READ_SCOPE_CHANGED' && !hasVerifiedBloomscapesFarmPermission();
            if (appAccessSnapshotLoadPromise) await appAccessSnapshotLoadPromise;
            if (flight.selection !== bloomscapesFarmState.selectionToken || !isBloomscapesFarmReadTarget(farm,flight)) throw error;
            return ensureBloomscapesWarmFarm(farm,refresh || freshRead,attempt+1,false,visit);
        }
        throw error;
    }).finally(()=>{
        if (cache.pending.get(farm)===flight) cache.pending.delete(farm);
    });
    cache.pending.set(farm,flight);
    return flight.promise;
}

async function loadBloomscapesWarmFarm(cache,farm,refresh,flight) {
    const assertCurrent = ()=>{
        assertBloomscapesFarmCache(cache,farm);
        flight.controller.signal.throwIfAborted();
        flight.visit?.throwIfAborted();
        if (cache.pending.get(farm)!==flight) throw new DOMException('Farm refresh superseded.','AbortError');
    };
    const activeBoot = !refresh && !flight.speculative && farm === getBloomscapesFarm();
    if (activeBoot) warmColdDriveFirstPage(getCurrentVisibleViewId()==='drive');
    const background = bloomscapesFarmFlightContext(flight,assertCurrent,bloomscapesFarmPrewarmDelay);
    const existing = cache.snapshots.get(farm);
    if (refresh && existing?.lastSyncRevisionAt) {
        if (Date.now()-existing.verifiedAt < 45000) return existing;
        if (await readBloomscapesFarmRevision(farm,background)===existing.revision) {
            assertCurrent();
            existing.verifiedAt=Date.now();
            return existing;
        }
    }
    if (!refresh && !flight.speculative) restoreRememberedBloomscapesMaster(cache,farm);
    const viewport = activeBoot && await hasIndexedFarmBootViewport(farm,cache.owner);
    const saved = refresh ? null : await readBloomscapesPersistedFarm(farm,cache.owner);
    assertCurrent();
    if (!refresh && !saved && farm===getBloomscapesFarm() && bloomscapesFarmState.confirmed) {
        if (!viewport) await restoreBloomscapesBootMaster(true);
        assertCurrent();
    }
    const master = refresh || saved || flight.speculative ? null
        : await openBloomscapesFarmMasterCheckpoint(cache,farm,assertCurrent);
    const raw = saved?.owners ? saved : saved
        ? {...saved,cacheScope:null,owners:await readBloomscapesAssignedOwnerSnapshot(farm,bloomscapesFarmSnapshotSignal(background),background)}
        : await readBloomscapesFarmSnapshot(farm,assertCurrent,background,refresh ? undefined : publishVerifiedBloomscapesOwners,master);
    assertCurrent();
    if (background) await background.checkpoint();
    const snapshot = await prepareBloomscapesFarmPublication(raw,cache.owner,assertCurrent,background?.checkpoint,!refresh && !flight.offscreen,master?.prepared);
    assertCurrent();
    snapshot.locationNotes = saved?.locationNotes;
    cache.snapshots.set(farm,snapshot);
    cache.masters.delete(farm);
    if (!saved) snapshot.verifiedAt = Date.now();
    persistBloomscapesReadyFarm(raw,cache.owner);
    return snapshot;
}
/** @param {object} snapshot Verified snapshot. @returns {void} */
function activateBloomscapesWarmFarm(snapshot) {
    const cache = getBloomscapesFarmCache();
    assertBloomscapesFarmCache(cache,snapshot.farm);
    if (snapshot.owner!==cache.owner || cache.snapshots.get(snapshot.farm)!==snapshot) {
        throw Object.assign(new Error('Farm snapshot was replaced before publication.'),{code:'FARM_SNAPSHOT_SCOPE_CHANGED'});
    }
    publishPreparedBloomscapesFarm(snapshot);
    snapshot.active = true;
    restoreIndexedFarmNotes(snapshot);
    if (snapshot.farm===getBloomscapesFarm()) hydrateBloomscapesReferenceSnapshot();
}

/** @param {boolean} invalidateDrive @returns {void} */
function rememberBloomscapesFarmPublication(invalidateDrive=false) {
    if (!nativeAuthSessionActive || !bloomscapesFarmState.confirmed) return;
    const cache = getBloomscapesFarmCache(), farm = getBloomscapesFarm();
    const snapshot = cache.snapshots.get(farm);
    if (snapshot?.active && bloomscapesFarmState.readyFarm===farm) {
        captureBloomscapesFarmPublication(snapshot,invalidateDrive);
    } else {
        rememberVerifiedBloomscapesMaster(cache,farm);
    }
}

/** @param {object} snapshot Warm snapshot. @returns {void} */
function scheduleBloomscapesWarmAssignments(snapshot) {
    if (snapshot.assignedMap && snapshot.driveProjection || snapshot.ownersPending) return;
    snapshot.ownersPending = true;
    const prepare = ()=>{
        snapshot.ownersPending = false;
        const cache = getBloomscapesFarmCache();
        if (snapshot.owner!==cache.owner || cache.snapshots.get(snapshot.farm)!==snapshot
            || document.hidden || navigator.onLine===false) return;
        snapshot.assignedMap ||= buildBloomscapesAssignmentIndex(snapshot.farm,snapshot.assigned,snapshot.defaultOwnersByCode.values());
        snapshot.driveProjection ||= prepareBloomscapesDriveProjection(snapshot.inventory);
    };
    if (typeof requestIdleCallback==='function') requestIdleCallback(prepare,{timeout:1500});
    else setTimeout(prepare,200);
}

/** @param {string} farm @param {AbortSignal|null} visit @param {Function} current @returns {Promise<void>} */
async function refreshBloomscapesWarmFarm(farm,visit=null,current=()=>farm===getBloomscapesFarm()) {
    const selection = bloomscapesFarmState.selectionToken;
    const signal = visit ?? globalThis.BloomscapesBatteryGovernor?.signal();
    const isCurrent = () => !signal?.aborted && !globalThis.document?.hidden && selection===bloomscapesFarmState.selectionToken && current();
    if (!isCurrent()) return;
    const cache = getBloomscapesFarmCache();
    const previous = cache.snapshots.get(farm);
    try {
        const snapshot = await ensureBloomscapesWarmFarm(farm,true,0,false,signal);
        const publish = () => {
            if (!isCurrent() || bloomscapesFarmState.busy || snapshot===previous || snapshot.active
                || getBloomscapesFarmCache().snapshots.get(farm)!==snapshot) return false;
            activateBloomscapesWarmFarm(snapshot);
            refreshAffectedViews(['master','soc','reserves','warehouseAssignedItems']);
            return true;
        };
        if (typeof preferAtomicFarmSwitch === 'function' && preferAtomicFarmSwitch()) await commitFarmFrame(publish);
        else publish();
    } catch(error) {
        if (isCurrent() && !isObsoleteBloomscapesPreparation(cache,error)) {
            globalThis.reportHandledRuntimeIssue?.('farm_refresh',error.code || 'FARM_REFRESH_FAILED',{error});
        }
    }
}

/** @returns {void} */
function prewarmBloomscapesFarms() {
    const cache = getBloomscapesFarmCache();
    const governor = window.BloomscapesBatteryGovernor;
    if (cache.cancelPrewarm || !bloomscapesFarmState.loaded || getBloomscapesAllowedFarms().length < 2 || !governor) return;
    cache.cancelPrewarm = governor.schedule('farm-prewarm',()=>queueBloomscapesFarmPrewarm(cache),BLOOMSCAPES_FARM_PREWARM_RETRY_MS);
}

function isObsoleteBloomscapesPreparation(cache,error) {
    return error.name==='AbortError' || error.code==='REQUEST_ABORTED'
        || ['FARM_PREPARATION_PAUSED','REQUEST_SCOPE_CHANGED','FARM_SNAPSHOT_REVISION_CHANGED'].includes(error.code)
        || cache.owner!==bloomscapesFarmCacheOwner();
}

function isBloomscapesFarmReadTarget(farm,flight) {
    return farm === getBloomscapesFarm() || flight.offscreen && farm === bloomscapesFarmState.pendingFarm;
}

function bloomscapesFarmStorageScope(owner) {
    return JSON.stringify(JSON.parse(owner).filter((_,index)=>index!==3 && index!==5));
}

/**
 * @param {string} farm
 * @param {string} [owner]
 * @returns {string} Scoped key for the persisted farm snapshot.
 */
function bloomscapesFarmStorageKey(farm,owner = bloomscapesFarmCacheOwner()) {
    return 'bloomscapes-farm-v3154:'+bloomscapesFarmStorageScope(owner)+':'+farm;
}

/** @param {string} farm @param {string} owner @returns {Promise<object|null>} Verified inventory checkpoint. */
async function readBloomscapesFarmMasterCheckpoint(farm,owner) {
    const scope = bloomscapesFarmStorageScope(owner);
    const saved = usesScopedProductionSoc()
        ? await readIndexedFarmSnapshot(farm,scope,'master')
        : await readFarmSnapshotCache(bloomscapesFarmStorageKey(farm,owner)+':master');
    return isReusableBloomscapesFarmSnapshot(saved,scope,farm) ? saved : null;
}

/** @param {object} raw @param {string} owner @returns {void} Persists the verified inventory independently of support rows. */
function persistBloomscapesFarmMasterCheckpoint(raw,owner) {
    const cacheScope = bloomscapesFarmStorageScope(owner);
    if (raw.cacheScope===cacheScope) return;
    const snapshot = {...raw,cacheScope,inventoryRowCount:raw.inventory.length,loadedAt:Date.now()};
    if (usesScopedProductionSoc()) {
        if (JSON.parse(owner)[4]) scheduleIndexedFarmSnapshot({...snapshot,masterOnly:true},() => bloomscapesFarmCacheOwner() === owner);
        return;
    }
    void writeFarmSnapshotCache(bloomscapesFarmStorageKey(raw.farm,owner)+':master',snapshot);
}

/**
 * @param {string} farm
 * @param {string} owner
 * @returns {Promise<object|null>} Reusable current or legacy farm snapshot.
 */
async function readBloomscapesPersistedFarm(farm,owner) {
    const scope = bloomscapesFarmStorageScope(owner);
    if (usesScopedProductionSoc()) return JSON.parse(owner)[4] ? readIndexedFarmSnapshot(farm,scope) : null;
    const saved = await readFarmSnapshotCache(bloomscapesFarmStorageKey(farm,owner));
    if (isReusableBloomscapesFarmSnapshot(saved,scope,farm)) return saved;
    const legacyScope = JSON.stringify(JSON.parse(owner).filter((_,index)=>index!==3));
    const legacy = await loadCacheValue('bloomscapes-farm-v3111:'+legacyScope+':'+farm);
    return isReusableBloomscapesFarmSnapshot(legacy,legacyScope,farm) ? legacy : null;
}

/**
 * @param {object} raw
 * @param {string} owner
 * @returns {void} Publishes the verified farm snapshot under its scoped key.
 */
function persistBloomscapesReadyFarm(raw,owner) {
    const scope = bloomscapesFarmStorageScope(owner);
    if (raw.cacheScope === scope) return;
    const snapshot = {...raw,cacheScope:scope,inventoryRowCount:raw.inventory.length,loadedAt:Date.now()};
    if (usesScopedProductionSoc()) {
        if (!JSON.parse(owner)[4]) return;
        delete snapshot.soc;
        const state = getManagerAssignedColumnState();
        if (raw.farm === getBloomscapesFarm() && state.noteScope === getSupabaseReadIdentityScope()) {
            snapshot.locationNotes = state.locationSalesNotes;
        }
        scheduleIndexedFarmSnapshot(snapshot,() => bloomscapesFarmCacheOwner() === owner);
        return;
    }
    void writeFarmSnapshotCache(bloomscapesFarmStorageKey(raw.farm,owner),snapshot);
}

/** @param {string} farm @param {string} owner @returns {Promise<object|null>} Scoped first viewport. */
function readBloomscapesIndexedDriveViewport(farm,owner) {
    if (!JSON.parse(owner)[4]) return Promise.resolve(null);
    const scope = bloomscapesFarmStorageScope(owner);
    const key = JSON.stringify([farm,scope]);
    if (indexedDriveViewportRead?.key === key && performance.now() < indexedDriveViewportRead.expires) {
        return indexedDriveViewportRead.promise;
    }
    const early = globalThis.AgMetricEarlyViewport;
    early?.remember(farm,scope);
    const local = () => readIndexedFarmSnapshot(farm,scope,true);
    const promise = early?.join(farm,scope)?.then(saved=>saved || local()) || local();
    const flight = {key,expires:performance.now()+1500,promise};
    indexedDriveViewportRead = flight;
    return flight.promise;
}

let indexedDriveViewportRead;

/** @param {string} farm @param {string} owner @returns {Promise<boolean>} Whether the new preview owns startup display. */
async function hasIndexedFarmBootViewport(farm,owner) {
    return usesScopedProductionSoc() && !!(await readBloomscapesIndexedDriveViewport(farm,owner));
}

/** @param {object} snapshot @returns {void} Seed the canonical scoped notes map from verified evidence. */
function restoreIndexedFarmNotes(snapshot) {
    if (!(snapshot.locationNotes instanceof Map) || snapshot.farm !== getBloomscapesFarm()) return;
    const state = getManagerAssignedColumnState();
    const scope = getSupabaseReadIdentityScope();
    const current = state.noteScope === scope ? state.locationSalesNotes : null;
    state.locationSalesNotes = new Map([...snapshot.locationNotes,...(current || [])]);
    state.noteScope = scope;
}

/** @param {object} cache @param {string} farm @param {Function} assertCurrent @returns {Promise<object>} Checkpoint reader. */
async function openBloomscapesFarmMasterCheckpoint(cache,farm,assertCurrent) {
    const entry = cache.masters.get(farm);
    const checkpoint = {
        async load({revision,lastSyncRevisionAt,readInventory,readRevision}) {
            let raw = entry?.raw || await readBloomscapesFarmMasterCheckpoint(farm,cache.owner);
            assertCurrent();
            if (raw?.revision!==revision) {
                const inventory = await readInventory();
                const confirmed = await readRevision();
                assertCurrent();
                if (confirmed!==revision) throw farmSnapshotRevisionChanged();
                raw = {farm,revision,lastSyncRevisionAt,inventory};
            }
            assertCurrent();
            persistBloomscapesFarmMasterCheckpoint(raw,cache.owner);
            const active = cache.masters.get(farm);
            const prepared = active?.raw===raw ? active.prepared : await prepareBloomscapesFarmMaster(raw,assertCurrent);
            assertCurrent();
            checkpoint.prepared = prepared;
            const current = cache.masters.get(farm);
            cache.masters.set(farm,{...current,raw,prepared});
            publishEarlyBloomscapesInventory(raw,prepared);
            return raw.inventory;
        }
    };
    return checkpoint;
}

/** @param {object} cache @param {string} farm @returns {void} Retains the active verified master projection. */
function rememberVerifiedBloomscapesMaster(cache,farm) {
    const receipt = productionDisplayMasterReceipt;
    const entry = cache.masters.get(farm);
    if (entry?.display===fullInventory) return;
    const master = getDatasetState('master');
    if (!receipt || receipt.rows!==fullInventory || receipt.readScope!==getSupabaseReadIdentityScope()
        || !receipt.permission || receipt.permission!==getPassiveNativeReadPermissionVersion()
        || master.rowCompleteness!=='complete' || !fullInventory.length
        || !fullInventory.every(bloomscapesFarmRowIsVisible)) return;
    cache.masters.set(farm,{...entry,display:fullInventory,fieldCoverage:master.fieldCoverage});
}

/** @param {object} cache @param {string} farm @returns {boolean} Whether a scoped warm projection was applied. */
function restoreRememberedBloomscapesMaster(cache,farm) {
    const entry = cache.masters.get(farm);
    const rows = entry?.display;
    if (!rows || farm!==getBloomscapesFarm() || !bloomscapesFarmState.confirmed) return false;
    return applyColdOperationalDisplay('master',{payload:{data:rows},rowCompleteness:'complete',
        fieldCoverage:entry.fieldCoverage,rowCount:rows.length},getProductionLiveSyncContext(),true);
}

/** @param {object} saved @param {string} scope @param {string} farm @param {number} now @returns {boolean} */
function isReusableBloomscapesFarmSnapshot(saved,scope,farm,now = Date.now()) {
    const age = now - Number(saved?.loadedAt);
    return !!saved?.lastSyncRevisionAt && saved.cacheScope === scope && saved.farm === farm
        && Array.isArray(saved.inventory) && saved.inventoryRowCount === saved.inventory.length
        && Number.isFinite(age) && age >= 0 && age < 604800000;
}

/** @returns {boolean} Whether the selected farm flight owns the current master read. */
function hasPendingBloomscapesFarmMaster() {
    const state = bloomscapesFarmState;
    if (!nativeAuthSessionActive) return false;
    // The production farm selection starts the single bulk read after confirmation.
    if (usesScopedProductionSoc() && !state.confirmed) return true;
    return !!state.pending || state.confirmed && (state.busy || state.loaded && state.selectionToken===undefined);
}

function bootFarmStillSelected(state,farm,account) {
    return nativeAuthSessionActive && nativeAuthProfile?.id===account && nativeAuthSessionUserId===account
        && state===bloomscapesFarmState && state.confirmed && state.allowed.includes(farm)
        && farm===getBloomscapesFarm();
}

async function hydrateVerifiedBootFarm(state,farm,account) {
    if (!bootFarmStillSelected(state,farm,account)) return;
    if (!hasVerifiedBloomscapesFarmPermission()) {
        await (appAccessSnapshotLoadPromise || initializeAppAccessSnapshot({reason:'farm-boot'}));
    }
    if (!bootFarmStillSelected(state,farm,account) || !hasVerifiedBloomscapesFarmPermission()
        || state.selection || !bloomscapesFarmNeedsHydration()) return;
    await selectBloomscapesFarm(farm);
}

function startBloomscapesBootHydration(farm) {
    if (!usesScopedProductionSoc()) {
        void selectBloomscapesFarm(farm).catch(error=>{
            if (farm===getBloomscapesFarm()) window.GncRuntimeWatchdog?.capture?.(error,'farm-boot');
        });
        return;
    }
    const state=bloomscapesFarmState,account=nativeAuthProfile?.id;
    void hydrateVerifiedBootFarm(state,farm,account).catch(error=>{
        if (bootFarmStillSelected(state,farm,account)) window.GncRuntimeWatchdog?.capture?.(error,'farm-boot');
    });
}

/** @returns {Promise<void>} Starts the verified farm owner before legacy cold hydration. */
async function restoreConfirmedBloomscapesBootFarm() {
    if (usesScopedProductionSoc() && nativeAuthSessionActive && nativeAuthProfile?.id === nativeAuthSessionUserId) {
        const owner = bloomscapesFarmCacheOwner();
        const savedFarm = readBloomscapesSessionFarm({owner:currentUser,allowed:BLOOMSCAPES_FARM_SCOPES});
        if (savedFarm) void readBloomscapesIndexedDriveViewport(savedFarm,owner);
    }
    if (!bloomscapesFarmState.loaded) await ensureBloomscapesFarmAccess();
    if (!bloomscapesFarmState.confirmed) return;
    if (usesScopedProductionSoc() && getCurrentVisibleViewId()==='drive') warmColdDriveFirstPage();
    hydrateBloomscapesReferenceSnapshot();
    const farm = getBloomscapesFarm();
    if (bloomscapesFarmNeedsHydration()) startBloomscapesBootHydration(farm);
    if (!await hasIndexedFarmBootViewport(farm,bloomscapesFarmCacheOwner())) await restoreBloomscapesBootMaster();
}

const bloomscapesReferenceFlights = new Map();
let bloomscapesReferenceCurrent;

function getBloomscapesReferenceScope() {
    const profile = nativeAuthProfile;
    const access = getAppAccessSnapshot();
    if (!nativeAuthSessionActive || !profile?.id || !access?.dataPermissionVersion || profile.disabled_at
        || hasConfirmedCurrentAccountRevocation()) return null;
    const farm = getBloomscapesFarm();
    const withCapacity = canViewFieldWorkConsolidation();
    return {farm,withCapacity,key:JSON.stringify([profile.id,currentUser,currentRole,access.dataPermissionVersion,farm,withCapacity])};
}

function getBloomscapesReferenceSnapshot() {
    const scope = getBloomscapesReferenceScope();
    return scope && scope.key === bloomscapesReferenceCurrent?.key ? bloomscapesReferenceCurrent : null;
}

function hydrateBloomscapesReferenceSnapshot() {
    const scope = getBloomscapesReferenceScope();
    if (!scope || bloomscapesReferenceFlights.has(scope.key)) return;
    if (Date.now()-(getBloomscapesReferenceSnapshot()?.checkedAt || 0) < 300000) return;
    const flight = loadBloomscapesReferenceSnapshot(scope).finally(()=>bloomscapesReferenceFlights.delete(scope.key));
    bloomscapesReferenceFlights.set(scope.key,flight);
}

async function loadBloomscapesReferenceSnapshot(scope) {
    const cacheKey = 'bloomscapes-reference-v1:'+scope.key;
    const current = ()=>getBloomscapesReferenceScope()?.key === scope.key;
    const cached = await loadCacheValue(cacheKey);
    if (!current()) return;
    const prior = cached?.key === scope.key ? cached : null;
    if (prior) bloomscapesReferenceCurrent = prior;
    if (navigator.onLine === false) return;
    try {
        const live = await readBloomscapesReferenceSnapshot(scope.farm,scope.withCapacity);
        if (!current()) return;
        const checkedAt = Date.now();
        const complete = live.scheduleSummary && (!scope.withCapacity || live.cpb && live.beds);
        const snapshot = {key:scope.key,checkedAt,verifiedAt:complete ? checkedAt : prior?.verifiedAt,
            scheduleSummary:live.scheduleSummary ?? prior?.scheduleSummary,
            cpb:live.cpb ?? prior?.cpb,beds:live.beds ?? prior?.beds};
        bloomscapesReferenceCurrent = snapshot;
        await saveCacheValue(cacheKey,snapshot);
    } catch (error) {
        if (current() && error.name !== 'AbortError') globalThis.reportHandledRuntimeIssue?.('reference_snapshot',error.code || 'REFERENCE_READ_FAILED');
    }
}

function getCachedFieldWorkCapacity(item) {
    const snapshot = getBloomscapesReferenceSnapshot();
    const cpb = snapshot?.cpb?.find(row=>row.itemcode===item.code);
    return cpb ? {cpb,locations:snapshot.beds || []} : null;
}
