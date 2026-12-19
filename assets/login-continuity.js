async function fetchLoginUser(username, password) {
    startGlobalProgress();
    try {
        const user = normalizeNativeAuthAlias(username).split('@')[0].replace(/^ben_harvison$/, 'ben_harveson');
        const code = String(password || '');
        const saved = await getMatchingSavedSignIn(user, code);
        if (saved) return saved;
        if (navigator.onLine === false) return loginFailure('offline');
        const remote = () => window.GncAccountEnrollment
            ? signInEnrolledAccount(user, code) : fetchRemoteLoginUser(user, code);
        return await (window.GncLoginTrace?.measure('remote-login', remote) ?? remote());
    } catch (error) {
        return classifySignInFailure(error);
    } finally {
        stopGlobalProgress();
    }
}

async function getMatchingSavedSignIn(user, code) {
    if (typeof getApplicationDisplayName === 'function' && getApplicationDisplayName() === 'AgMetric' &&
        (isForcedSetupCredential(code) || code.trim() !== code || await isRetiredSignInValue(code))) return null;
    const access = window.GncUserAccessControl?.getSelfState?.();
    if (access?.denied === true && normalizeNativeAuthAlias(access.username).split('@')[0] === user) return null;
    const verified = await tryVerifiedLoginRecord(user, code);
    const cached = verified || await tryLocalCachedLoginRecord(user, code);
    if (!cached) return null;
    scheduleLoginCachePrefetch(cached);
    return { ok: true, user: cached, source: verified ? 'verified-cache' : 'local-cache', backgroundValidation: navigator.onLine !== false };
}

async function signInEnrolledAccount(user, code) {
    if (!user) return loginFailure('mismatch');
    const native = await tryNativeAuthPasswordLogin(user, code);
    if (!native) return loginFailure('mismatch');
    if (!nativeAuthSessionActive || !native.profile?.id || native.profile.id !== native.session?.user?.id
        || native.profile.username !== user) return loginFailure('profile');
    return verifiedNativeLoginResult(native);
}

function classifySignInFailure(error) {
    const code = error?.code;
    if (code === 'invalid_credentials') return loginFailure('mismatch');
    if (code === 'user_banned') return loginFailure('disabled');
    if (code === 'email_not_confirmed') return loginFailure('unconfirmed');
    if (code === 'NATIVE_PROFILE_RETRY_REQUIRED' || code === 'NATIVE_AUTH_PROFILE_READ_STALE'
        || /account profile could not be verified/i.test(error?.message)) return loginFailure('profile');
    if (error?.status === 429) return loginFailure('rate');
    if (code === 'account_enrollment_required' || /account enrollment required/i.test(error?.message)) {
        return loginFailure('enrollment');
    }
    if (error?.status === 500 && (code === 'unexpected_failure' || /database error (granting|saving|creating)|new session/i.test(error?.message))) {
        return loginFailure('session');
    }
    return loginFailure(navigator.onLine === false ? 'offline' : 'network');
}

function loginFailure(reason) {
    const messages = {
        mismatch: 'Incorrect Username or Password.',
        disabled: 'This account is inactive. Contact an administrator to reactivate it.',
        unconfirmed: 'Your email is unconfirmed. Contact an administrator to verify it.',
        enrollment: 'Ask your administrator to reset your password, then sign in again.',
        session: 'Sign-in could not start. Try again or ask your administrator to check your account.',
        profile: 'Your profile could not be verified. Retry sign-in or contact an administrator.',
        offline: 'You are offline. Reconnect and retry sign-in.',
        rate: 'Too many sign-in attempts. Wait a moment before retrying.',
        network: 'Could not reach the sign-in service. Check your connection and try again.'
    };
    return {ok:false, reason, error:new Error(messages[reason])};
}

let auraSessionLoad = null;
function hasSignedAuraGrant(username) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow')) {
        return window.GncUserAccessControl?.resolveUserAccessMatrix?.(username,nativeAuthProfile.role)?.use_aura_assistant !== 'N';
    }
    const snapshot=getAppAccessSnapshot();
    return snapshot?.username===username && snapshot.permissionMap?.use_aura_assistant?.allowed===true;
}

function auraSessionOwner() {
    return isAuraRouterProfileCandidate() ? String(nativeAuthProfile.id) + ':' + getSupabaseReadIdentityScope() : '';
}

function auraSessionIsCurrent(owner, ticket) {
    return ticket === auraLoadSequence && owner === auraSessionOwner();
}

function verifyAuraSessionCapabilities(access, profileId) {
    const capabilities = access.capabilities;
    if (!capabilities || String(capabilities.id || '') !== profileId
        || String(capabilities.username || '').trim().toLowerCase() !== String(nativeAuthProfile.username || '').trim().toLowerCase()
        || String(capabilities.role || '').trim().toUpperCase() !== String(nativeAuthProfile.role || '').trim().toUpperCase()) {
        throw Object.assign(new Error('AURA could not verify this account’s access.'), { status: 403, code: 'AURA_ACCESS_MISMATCH' });
    }
    return capabilities;
}

function mountVerifiedAuraWidget(module, access, profileId, owner) {
    if (typeof module?.mountAuraWidgetReact !== 'function') throw new Error('AURA React mount is incomplete.');
    let host = document.getElementById('aura-react-root');
    if (!host) {
        host = document.createElement('div');
        host.id = 'aura-react-root';
        document.body.append(host);
    }
    auraWidgetHandle = module.mountAuraWidgetReact(host, {
        userId: profileId,
        initialVoiceName: access.voiceName || 'Kore',
        voiceEngine: access.voiceEngine || 'browser',
        onVoicePreferenceChange: syncAuraVoiceSettings,
        onHandsFreePreferenceChange: syncAuraVoiceSettings,
        onReady: syncAuraVoiceSettings,
        isAuthorized: isAuraRouterWidgetAuthorized,
        requestAssistant: requestAuraQuery,
        openAssistantAction: openAuraRouterAction,
    });
    auraWidgetOwnerKey = owner;
    syncAuraVoiceSettings();
    updateFooterNavState();
    if (getCurrentVisibleViewId() === 'communication') renderCommunicationHub();
    if (getCurrentVisibleViewId() === 'managers' && activeHomeTab === 'dashboard') scheduleManagersRender(true);
}

async function loadAuraWidgetForActiveSession(owner, ticket) {
    const session = await getNativeAuthSession().catch(() => null);
    if (!auraSessionIsCurrent(owner, ticket)) return false;
    const profileId = String(session?.user?.id || '');
    if (!profileId || profileId !== nativeAuthProfile?.id) {
        disposeAuraWidget();
        return false;
    }
    try {
        const access = await callAuraLlmRouter({ mode: 'capabilities' }, { requestId: crypto.randomUUID() });
        if (!auraSessionIsCurrent(owner, ticket)) return false;
        const capabilities = verifyAuraSessionCapabilities(access, profileId);
        auraRouterCapabilities = { ...capabilities, configured: access.configured === true };
        auraRouterVerifiedProfileId = profileId;
        if (isAuraProfileCandidate()) auraVerifiedProfileId = profileId;
        if (!access.configured || capabilities.auraEnabled !== true) {
            disposeAuraRouterVoiceWidget();
            return false;
        }
        const module = await preloadAuraVoiceWidget();
        if (!auraSessionIsCurrent(owner, ticket) || !isAuraRouterWidgetAuthorized()) return false;
        if (!auraWidgetHandle) mountVerifiedAuraWidget(module, access, profileId, owner);
        return !!auraWidgetHandle;
    } catch (error) {
        if (!auraSessionIsCurrent(owner, ticket)) return false;
        if (error?.status === 403 || error?.code === 'AURA_FORBIDDEN') disposeAuraRouterVoiceWidget();
        else console.warn('AURA capability refresh deferred.', error);
        return false;
    }
}
function syncAuraWidgetForSession() {
    const owner = auraSessionOwner();
    const standby = document.getElementById('aura-standby-control');
    if (standby) {
        standby.hidden = !owner;
        standby.style.display = owner ? '' : 'none';
    }
    if (!owner) {
        if (auraWidgetHandle || auraRouterCapabilities || auraSessionLoad) disposeAuraWidget();
        return Promise.resolve(false);
    }
    if (auraWidgetHandle && auraWidgetOwnerKey === owner && isAuraRouterWidgetAuthorized()) return Promise.resolve(true);
    if (auraSessionLoad?.owner === owner && auraSessionLoad.ticket === auraLoadSequence) return auraSessionLoad.promise;
    if (auraWidgetHandle) disposeAuraWidget();
    const flight = { owner, ticket: ++auraLoadSequence, promise: null };
    flight.promise = loadAuraWidgetForActiveSession(owner, flight.ticket).finally(() => {
        if (auraSessionLoad === flight) auraSessionLoad = null;
    });
    auraSessionLoad = flight;
    return flight.promise;
}
function syncAuraAfterCanonicalAccess(detail) {
    if (detail?.reason !== 'self-settled') return;
    const self = detail.self;
    if (self?.denied || (self?.verified && self.profile?.id === nativeAuthProfile?.id
        && self.profile?.username === nativeAuthProfile?.username)) void syncAuraWidgetForSession();
}
function verifiedNativeLoginResult(result) {
    const bridge = ensureNativeAppSessionBridge(true);
    void bridge.catch(error => reportHandledRuntimeIssue('session-bridge',error?.message || 'Bridge unavailable'));
    const cached = readPersistedAppSessionRecord();
    return {
        ok: true,
        user: result.user,
        source: 'native-auth',
        session: cached?.displayProfileId === result.profile.id ? cached : null,
        nativeSession: result.session,
        homeSyncMetadata: null,
        mustChangePassword: result.mustChangePassword === true
    };
}

function createSessionSingleFlight() {
    let pending;
    return (owner, run) => {
        if (pending?.owner === owner) return pending.promise;
        const entry = {owner, promise:null};
        entry.promise = Promise.resolve().then(run).finally(() => {
            if (pending === entry) pending = undefined;
        });
        pending = entry;
        return entry.promise;
    };
}

const runNativeBridgeFlight = createSessionSingleFlight();
const refreshRejectedAuthorization = createSessionSingleFlight();
function getNativeSessionBridgeRequestOwner() {
    const id = String(nativeAuthSessionUserId || '').trim();
    if (!nativeAuthSessionActive || !id || id !== String(nativeAuthProfile?.id || '').trim()
        || nativeAuthProfile.active === false || nativeAuthProfile.disabled_at) return '';
    const username = normalizeSignedAppUsername(nativeAuthProfile.username);
    return username ? JSON.stringify([id,username,nativeAuthProfile.role,nativeAuthProfile.division]) : '';
}

function persistNativeBridgeReceipt(payload, subject) {
    const session = payload?.session;
    if (payload?.ok !== true || !session?.token) return null;
    const username = normalizeSignedAppUsername(session.username);
    if (!username || username !== normalizeSignedAppUsername(nativeAuthProfile?.username)) return null;
    const saved = persistAppSessionRecord({
        token: session.token,
        displayProfileId: subject,
        expiresAt: Number(session.expiresAt || 0),
        username,
        displayName: String(firstNonEmptyValue(session.displayName, nativeAuthProfile?.display_name, currentUserDisplay, currentUser) || '').trim(),
        role: String(firstNonEmptyValue(session.role, nativeAuthProfile?.role, currentRole) || '').trim(),
        mustChangePassword: session.mustChangePassword === true
    });
    return saved ? {ok:true, token:session.token, source:'native-bridge', homeSyncMetadata:payload.homeSyncMetadata || null} : null;
}
async function ensureNativeAppSessionBridge(force = false, waitForReceipt = false) {
    const owner = getNativeSessionBridgeRequestOwner();
    if (!NATIVE_AUTH_ENABLED || !owner) return null;
    const epoch = nativeAuthRecoveryEpoch;
    const subject = nativeAuthSessionUserId;
    const current = () => epoch === nativeAuthRecoveryEpoch && owner === getNativeSessionBridgeRequestOwner();
    if (!force) {
        const token = getCurrentAppSessionToken();
        const record = readPersistedAppSessionRecord();
        const cached = reuseNativeBridgeReceipt(record, token, subject);
        if (cached) return cached;
    }
    const receipt = runNativeBridgeFlight(JSON.stringify([epoch, owner]), async () => {
        if (!current()) return null;
        const payload = await postAppFunctionJson(APP_API_FUNCTION_URL, {action:'native_session_bridge'},
            {includeSession:false, timeoutMs:15000, label:'Native session bridge'});
        return current() ? persistNativeBridgeReceipt(payload, subject) : null;
    });
    return waitForReceipt ? receipt : (globalThis.withBootDeadline?.(receipt) ?? receipt);
}

function reuseNativeBridgeReceipt(record, token, subject) {
    if (!token || !record || (record.displayProfileId && record.displayProfileId !== subject)) return null;
    const username = normalizeSignedAppUsername(nativeAuthProfile.username);
    if (record.token !== token || normalizeSignedAppUsername(record.username) !== username) return null;
    const saved = persistAppSessionRecord({...record, username, displayProfileId:subject});
    return saved ? {ok:true, token, source:'cached-bridge'} : null;
}
async function recoverRejectedNativeAuthorization(rejected, current, readHeaders = getNativeAuthRequestHeaders,
    readPassive = getPassiveNativeAuthRequestHeaders) {
    if (!current()) return null;
    const replacement = headers => headers?.Authorization && headers.Authorization !== rejected;
    const passive = readPassive();
    if (replacement(passive)) return passive;
    const fresh = await refreshRejectedAuthorization(rejected, () => current() ? readHeaders(true) : null);
    if (!current()) return null;
    if (replacement(fresh)) return fresh;
    const rotated = readPassive();
    return replacement(rotated) ? rotated : null;
}

function isBackgroundTransportDrop(error) {
    if (!error || Number(error.status || 0) > 0) return false;
    return ['TRANSPORT_TIMEOUT','TIMEOUT','57014'].includes(error.code)
        || ['TimeoutError','NetworkError'].includes(error.name)
        || /(?:failed to fetch|networkerror|network request failed|load failed|timed? ?out|^timeout$)/i.test(error.message || '');
}
function isBackgroundWatchdogDrop(error, operation) {
    const endpoint = String(operation?.rpcName || operation?.action || '').replace(/^prod_/, '');
    return ['gnc_get_sync_revision_pulse','get_sync_revision_pulse','av_note_options',
        'walkie_push_enrollment','report_app_health_event'].includes(endpoint) && isBackgroundTransportDrop(error);
}
async function recoverReclassCommand(body, request, scope, initial) {
    let failure = initial;
    if (nativeAuthSessionActive && isOperationalTransientError(initial)) {
        try { return await waitForReclassRecovery(body, request, scope); }
        catch (error) { failure = error; }
    }
    if (request.reclassRecovery && !request.signal?.aborted && scope === getSupabaseReadIdentityScope()) {
        reportAppFunctionFailure(body.action, body, {status:failure.status || 0}, failure.code || '', failure);
    }
    throw failure;
}

const pendingSupervisorResets = new Set();
async function generateSupervisorSetupCode() {
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const entropy = crypto.getRandomValues(new Uint8Array(24));
    const characters = Array.from(entropy,byte=>alphabet[byte & 31]).join('');
    const code = 'AG-'+characters.match(/.{4}/g).join('-');
    const input = new TextEncoder().encode('agmetric-setup-v1:AG'+characters);
    const hash = await crypto.subtle.digest('SHA-256',input);
    const digest = Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
    return {code,digest};
}
async function issueSupervisorSetupCode(button,username,issue,current) {
    if (pendingSupervisorResets.has(username) || !current()) return false;
    if (!window.confirm('Issue a private setup code for @'+username+'? Their current password will stop working.')) return false;
    pendingSupervisorResets.add(username);
    button.disabled = true;
    try {
        const proof = await generateSupervisorSetupCode();
        if (!current()) return false;
        const confirmed = await issue(proof.digest);
        if (!current()) return false;
        if (confirmed !== true) throw Error('The employee reset could not be confirmed.');
        window.alert('Private setup code for @'+username+'\n\n'+proof.code+'\n\nGive this code directly to the employee. It is displayed once.');
        return true;
    } finally {
        pendingSupervisorResets.delete(username);
        button.disabled = false;
    }
}
function individualSetupWorkspace() {
    return typeof getApplicationDisplayName === 'function' && getApplicationDisplayName() === 'AgMetric';
}
function readAccessEditorSelection(container,defaults) {
    return {selectedRole:container.dataset.selectedRole || defaults.selectedRole,
        selectedUsername:container.dataset.selectedUsername ?? defaults.selectedUsername,
        query:container.dataset.query ?? defaults.query,roleFilter:container.dataset.roleFilter ?? defaults.roleFilter};
}
function bindAccessEmployeeReset(container,user,services) {
    const button=container.querySelector('[data-user-reset-code]');
    if (!button || !user) return;
    button.addEventListener('click',()=>submitAccessEmployeeReset(container,user,button,services));
}

async function submitAccessEmployeeReset(container,user,button,services) {
    const actor=services.getIdentity();
    const current=()=>container.isConnected && container.dataset.selectedUsername===user.username &&
        !!actor && actor.id===services.getIdentity()?.id && actor.username===services.getIdentity()?.username;
    try {
        if (individualSetupWorkspace()) {
            await issueSupervisorSetupCode(button,user.username,digest=>services.runLifecycle({
                action:'reset_password',username:user.username,setup_code_digest:digest
            }),current);
            return;
        }
        await resetLegacyEditorPassword(container,user,button,current,services);
    } catch {
        if (current()) window.showToast?.('Reset incomplete','The reset could not be confirmed. Try again.',true);
    }
}

async function resetLegacyEditorPassword(container,user,button,current,services) {
    const input=container.querySelector('[data-reset-access-code]');
    if (!input || input.value.length<8) {
        window.showToast?.('Access code required','Enter a new access code of at least 8 characters.');
        return;
    }
    button.disabled=true;
    try {
        await services.runLifecycle({action:'reset_password',username:user.username,password:input.value});
        if (current()) {
            input.value='';
            window.showToast?.('Access code reset',user.username+' must change the code after signing in.');
        }
    } finally {button.disabled=false;}
}
function accessEditorStatus(directoryStatus,directoryError,self,canManage,directory) {
    if (directoryStatus==='loading') return 'Refreshing active user access…';
    if (directoryError) return directoryStatus==='stale' ? 'Showing cached access directory; refresh failed.' : 'Unable to load the access directory.';
    if (!self.verified) return 'Verify your active session to load permissions.';
    if (!canManage) return 'Your account can view its permissions but cannot manage access.';
    if (directoryStatus!=='ready') return 'Loading the server access directory…';
    const users=directory?.users || [];
    return `${users.length} users · ${users.filter(user=>user.active===true).length} active profiles loaded from the server.`;
}
async function resetDirectoryEmployee(context,control,row,refresh) {
    const username=row.fields.username;
    if (!individualSetupWorkspace()) {
        if (confirm('Reset @'+username+' and require individual setup at sign-in?')) context.editor.queue(row,{},'reset-password');
        return;
    }
    const current=()=>context.current() && context.state.selected===String(row.id);
    const issue=async digest=>{
        const receipt=await context.run('reset-password',{id:row.id,setup_code_digest:digest});
        return String(receipt?.id)===String(row.id) && receipt.fields?.username===username;
    };
    try {
        if (await issueSupervisorSetupCode(control,username,issue,current)) await refresh(context,true);
    } catch {
        if (current()) context.parts.status.textContent='Setup code could not be confirmed. Issue a new code to retry.';
    }
}
