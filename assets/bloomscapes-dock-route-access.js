const farmShippingRegistry = Object.freeze({
    '10-PH':Object.freeze({instructions:'OK Load Instructions',column:'okloadinstructions'}),
    '20-TX':Object.freeze({instructions:'TX Load Instructions',column:'txloadinstructions'}),
    '40-NC':Object.freeze({instructions:'NC Load Instructions',column:'ncloadinstructions'}),
    '60-HL':null
});

/** @param {string} farm Selected farm. @returns {object|null} Shipping configuration. */
function farmShippingConfig(farm) {
    return Object.hasOwn(farmShippingRegistry,farm) ? farmShippingRegistry[farm] : null;
}

/** @returns {string[]} Farms that ship customer orders. */
function shippingFarmCodes() {
    return Object.keys(farmShippingRegistry).filter(farm => farmShippingRegistry[farm]);
}

function requireTrafficScope(scope) {
    if (getBloomscapesFarm() !== scope.farm || getSupabaseReadIdentityScope() !== scope.key || borrowedHelpPreview()) {
        throw staleSupabaseReadScopeError();
    }
}

/** @param {string} farm Active shipping farm. @returns {Promise<object|null>} Farm-fenced authenticated scope or the non-shipping state. */
async function openTrafficServiceScope(farm = getBloomscapesFarm()) {
    if (!usesScopedProductionSoc() || !farmShippingConfig(farm) || borrowedHelpPreview()) return null;
    const key = getSupabaseReadIdentityScope();
    const {client,owner} = await requireBloomscapesSession();
    const scope = {client,owner,key,farm};
    requireTrafficScope(scope);
    return scope;
}

async function runTrafficRpc(scope,name,params,signal) {
    requireTrafficScope(scope);
    let request = scope.client.rpc(name,{p_farm:scope.farm,...params});
    if (signal) request = request.abortSignal(signal);
    const {data,error} = await request;
    await requireBloomscapesOwner(scope.owner);
    requireTrafficScope(scope);
    if (error) throw error;
    if (data?.farm_code !== scope.farm) throw Error('Traffic response does not match this farm.');
    return data;
}

/** @param {object} scope Active signed scope. @returns {Promise<object>} Account and farm grant. */
function readTrafficAccess(scope) {
    return runTrafficRpc(scope,'get_traffic_access_v1',{});
}

/** @param {object} scope Active signed scope. @param {string} view Traffic or setup panel.
 * @param {object} [options] Cursor and cancellation. @returns {Promise<object>} Current workspace rows. */
async function readTrafficWorkspace(scope,view,{after = '',signal} = {}) {
    const receipt = await runTrafficRpc(scope,'read_traffic_workspace_v1',{p_view:view,p_after:after},signal);
    if (!Array.isArray(receipt.rows)) throw Error('Traffic rows were unavailable.');
    return receipt;
}

/** @param {object} scope Active signed scope. @param {string} trip SOC trip number.
 * @param {object} checkin Driver or trailer check-in. @returns {Promise<object>} Confirmed check-in. */
async function saveTrafficCheckin(scope,trip,checkin) {
    const result = await runTrafficRpc(scope,'upsert_traffic_dock_status_v1',{p_trip:trip,p_input:checkin});
    if (result.trip_number !== trip) throw Error('The check-in did not match this trip.');
    return result;
}

/** @param {object} scope Active signed scope. @param {string} trip SOC trip number. @param {string} dock Dock number.
 * @param {string|null} [drop] Optional exact drop. @returns {Promise<object>} Confirmed assignment. */
async function assignTrafficDock(scope,trip,dock,drop = null) {
    const result = await runTrafficRpc(scope,'assign_dock_from_dock_setup_v1',{p_trip:trip,p_dock:dock,p_drop:drop});
    if (result.trip_number !== trip || result.dock_number !== dock || !(result.rows > 0)) {
        throw Error('The server did not confirm this dock assignment.');
    }
    return result;
}

/** @param {object} scope Active signed scope. @param {string} trip SOC trip number. @param {string} dock Dock number.
 * @returns {Promise<object>} Confirmed release. */
async function releaseTrafficCheckerCopy(scope,trip,dock) {
    const result = await runTrafficRpc(scope,'release_traffic_checker_copy_v1',{p_trip:trip,p_dock:dock});
    if (result.trip_number !== trip || result.dock_number !== dock || result.traffic_status !== 'RELEASED') {
        throw Error('The server did not confirm this Checker Copy release.');
    }
    return result;
}

/** @param {string} type User or role. @param {string} subject Directory key. @param {string} value Y or N.
 * @returns {Promise<string>} Confirmed Traffic grant. */
async function saveTrafficDirectoryGrant(type,subject,value) {
    const identity = getSupabaseReadIdentityScope();
    const {client,owner} = await requireBloomscapesSession();
    if (identity !== getSupabaseReadIdentityScope()) throw staleSupabaseReadScopeError();
    const {data,error} = await client.rpc('set_traffic_access_v1',{
        p_subject_type:type,p_subject_key:subject,p_access:value
    });
    await requireBloomscapesOwner(owner);
    if (identity !== getSupabaseReadIdentityScope()) throw staleSupabaseReadScopeError();
    if (error) throw error;
    if (data?.subject_type !== type || data.subject_key !== subject || data.access_traffic !== value) {
        throw Error('Traffic access receipt did not match the selected subject.');
    }
    return data.access_traffic;
}

const bloomscapesDockRoutes = Object.freeze(['pull-tags','mistake-fix','traffic-office','borrowed-work','time-cards']);
const bloomscapesBorrowedRoutes = {scope:'',routes:[],flight:null};

/** @param {string} view Requested view. @returns {boolean} Whether it is a staff Dock route. */
function isBloomscapesDockRoute(view) {
    return bloomscapesDockRoutes.includes(view);
}

function currentBorrowedRouteScope() {
    if (!nativeAuthSessionActive || !nativeAuthProfile?.id) return '';
    return JSON.stringify([getSupabaseReadIdentityScope(),getBloomscapesFarm()]);
}

/** @param {string} view Staff Dock route. @param {string} userOverride Requested actor. @returns {boolean} Whether the route is accessible. */
function canOpenBloomscapesDocksWorkspace(view,userOverride='') {
    if (!isBloomscapesDockRoute(view) || !nativeAuthSessionActive || !nativeAuthProfile?.id) return false;
    if (isBloomscapesDriveTour()) return false;
    if (userOverride && normalizeNavigationVisibilityUsername(userOverride)!==normalizeNavigationVisibilityUsername(currentUser)) return false;
    const granted=bloomscapesBorrowedRoutes.scope===currentBorrowedRouteScope() && bloomscapesBorrowedRoutes.routes.includes(view);
    if (['borrowed-work','time-cards'].includes(view)) return granted;
    const flag=resolveUserAccessMatrix(currentUser)?.view_permissions?.['view_'+view.replaceAll('-','_')];
    if (flag==='Y' || isFullAppAdministrator()) return true;
    if (flag!=='N' && canAccessView('docks')) return true;
    return granted;
}

/** @returns {boolean} Whether the effective operator can edit dock workflow. */
function canEditDockWorkflow() {
    if (isBloomscapesDriveTour()) return false;
    const access = getRoleAccessState();
    return !!(access.isAdmin || access.isQcSupervisor);
}

/** @param {object|null} item Order evidence. @param {string} stage Dock stage. @returns {boolean} Whether the effective operator can mark this stage. */
function canCurrentUserMarkDockStage(item = null, stage = '') {
    if (!item || isBloomscapesDriveTour()) return false;
    const normalizedStage = stage === 'inspector' ? 'inspector' : 'checker';
    const access = getRoleAccessState();
    if (access.isRepLike) return false;
    const progress = getDockItemProgress(item.UNIQUE_ID);
    const queueStage = getDockRowQueueStage(item);
    if (normalizedStage === 'checker') {
        if (progress.checker) return false;
        if (access.isAdmin || access.isQcSupervisor) return true;
        return queueStage === 'checker' && isDockRowQueuedForCurrentUser(item);
    }
    if (progress.inspector || !progress.checker) return false;
    if (access.isAdmin || access.isQcSupervisor) return true;
    return queueStage === 'inspector' && isDockRowQueuedForCurrentUser(item);
}

/** @returns {Promise<void>|undefined} Refreshes the current account route grants. */
function refreshBloomscapesBorrowedRoutes() {
    const scope=currentBorrowedRouteScope();
    if (!scope) return;
    const state=bloomscapesBorrowedRoutes;
    if (scope!==state.scope) Object.assign(state,{scope,routes:[],flight:null});
    if (state.flight) return state.flight;
    const farm=getBloomscapesFarm();
    const isCurrent=()=>scope===currentBorrowedRouteScope() && state.flight===read;
    const read=readBloomscapesBorrowedWorkRoutes(farm).then(routes=>{
        if (!isCurrent()) return;
        state.routes=routes;
        syncRoleAccessUi(getRoleAccessState());
    }).catch(error=>{
        if (isCurrent()) reportTerminalWatchdogFailure(error,{rpcName:'gnc_borrowed_work_routes'});
    }).finally(()=>{if (state.flight===read) state.flight=null;});
    state.flight=read;
    return read;
}
