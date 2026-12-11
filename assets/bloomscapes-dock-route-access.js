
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
