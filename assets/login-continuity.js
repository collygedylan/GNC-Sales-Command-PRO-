/** @param {string} username Entered account. @param {string} password Exact credential. @returns {Promise<object>} Verified sign-in result. */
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
        (isForcedSetupCredential(code) || code.trim() !== code)) return null;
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
        enrollment: 'Set your password using your single-use enrollment link. Ask the super-admin for a new link if needed.',
        session: 'Sign-in could not start. For a new or reactivated account, use your single-use enrollment link or ask the super-admin for one.',
        profile: 'Your profile could not be verified. Retry sign-in or contact an administrator.',
        offline: 'You are offline. Reconnect and retry sign-in.',
        rate: 'Too many sign-in attempts. Wait a moment before retrying.',
        network: 'Could not reach the sign-in service. Check your connection and try again.'
    };
    return {ok:false, reason, error:new Error(messages[reason])};
}

let auraSessionLoad = null;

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
        const supported = ['inventory', 'history', 'drafts', 'socReserves', 'socOpenOrders'];
        if (!access.configured || !supported.some(key => capabilities[key] === true)) {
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

/** @returns {Promise<unknown>} Settles when the current account widget is synchronized. */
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

/** @param {object} detail Settled access event. @returns {void} Refreshes the matching account widget. */
function syncAuraAfterCanonicalAccess(detail) {
    if (detail?.reason !== 'self-settled') return;
    const self = detail.self;
    if (self?.denied || (self?.verified && self.profile?.id === nativeAuthProfile?.id
        && self.profile?.username === nativeAuthProfile?.username)) void syncAuraWidgetForSession();
}

/** @param {object} result Verified native session and profile. @returns {object} Sign-in result for that subject. */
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

function isPasskeyPromptDismissal(error) {
    const names = ['NotAllowedError','AbortError','TimeoutError'];
    return names.includes(error?.name) || names.includes(error?.cause?.name)
        || error?.code === 'ERROR_CEREMONY_ABORTED';
}

/** @param {object} client Native Auth client. @returns {Promise<object|null>} Verified session or a dismissed prompt. */
async function readPasskeySession(client) {
    const signIn = () => client.auth.signInWithPasskey();
    try {
        const {data, error} = await (window.GncLoginTrace?.measure('native-sign-in', signIn) ?? signIn());
        if (error || !data?.session) throw error || new Error('Passkey sign-in failed.');
        return data.session;
    } catch (error) {
        if (isPasskeyPromptDismissal(error)) return null;
        throw error;
    }
}

/** @param {object} session Native session. @param {boolean} sameAccount Existing verified account match. @returns {void} */
function installPasskeySession(session, sameAccount) {
    const sessionUserId = String(session.user?.id || '').trim();
    nativeAuthReadRequired = true;
    nativeAuthSessionActive = true;
    nativeAuthSessionUserId = sessionUserId;
    nativeAuthAccessToken = String(session.access_token || '').trim();
    if (!sameAccount) {
        inventoryFieldCountingMode = false;
        destroyFieldCountingIsland();
        destroyHistoricalRequestsIsland();
        nativeAuthProfile = null;
        if (window.BunchNote) BunchNote.reset();
        window.BunchQueueShell?.reset();
        if (window.SalesWorkspace) SalesWorkspace.reset();
        if (typeof window.GncNavigationPreferences?.reset === 'function') window.GncNavigationPreferences.reset();
        navigationPreferencesAccount = '';
        if (window.LocationCode) LocationCode.reset();
    }
}

/** @param {object} client Native Auth client. @param {boolean} sameAccount Existing verified account match. @returns {Promise<object>} Active profile. */
async function verifyPasskeyProfile(client, sameAccount) {
    const profile = await loadNativeAuthProfile(true);
    if (!profile) {
        const denied = new Error('This account is not enabled for passkeys.');
        if (sameAccount) {
            await client.auth.signOut({ scope: 'local' }).catch(() => {});
            nativeAuthSessionActive = false;
            nativeAuthReadRequired = false;
            nativeAuthSessionUserId = '';
            nativeAuthAccessToken = '';
            nativeAuthProfile = null;
            clearCachedNativeAuthProfile();
            clearInMemorySessionIdentity({ confirmedBoundary: true });
            resetLoginUiState();
        }
        throw denied;
    }
    return profile;
}

/** @param {object} profile Verified active profile. @returns {Promise<void>} */
async function completePasskeySignIn(profile) {
    await (window.GncLoginTrace?.measure('session-bridge', () => ensureNativeAppSessionBridge(true)) ?? ensureNativeAppSessionBridge(true)).catch(() => null);
    currentUser = String(profile.username || '').trim().toLowerCase();
    if (currentUser) localStorage.setItem(LAST_PASSKEY_USERNAME_STORAGE_KEY, currentUser);
    currentUserDisplay = String(profile.display_name || profile.username || '').trim();
    currentRole = String(profile.role || 'User');
    currentUserDivision = String(profile.division || '10');
    currentUserLanguage = normalizeAppUserLanguage(profile.language || 'English');
    safeRole = String(currentRole).toUpperCase().replace(/\s+/g, '');
    beginInitialAppLoad('Signing in...', true);
    await finalizeLogin(currentUser, '', false, { restoredSession: true, sessionSource: 'native-passkey' });
}

/** @param {Error} error Error from an optional transport. @returns {boolean} Whether connectivity interrupted the attempt. */
function isBackgroundTransportDrop(error) {
    if (!error || Number(error.status || 0) > 0) return false;
    return ['TRANSPORT_TIMEOUT','TIMEOUT','57014'].includes(error.code)
        || ['TimeoutError','NetworkError'].includes(error.name)
        || /(?:failed to fetch|networkerror|network request failed|load failed|timed? ?out|^timeout$)/i.test(error.message || '');
}

/** @param {Error} error Transport failure. @param {object} operation Endpoint metadata. @returns {boolean} Whether to retain existing background state. */
function isBackgroundWatchdogDrop(error, operation) {
    const endpoint = String(operation?.rpcName || operation?.action || '').replace(/^prod_/, '');
    return ['gnc_get_sync_revision_pulse','get_sync_revision_pulse','av_note_options',
        'walkie_push_enrollment','report_app_health_event'].includes(endpoint) && isBackgroundTransportDrop(error);
}

/** @param {object} body Reclass command. @param {object} request Replay options. @param {string} scope Verified owner. @param {Error} initial Edge failure. @returns {Promise<object>} Confirmed receipt. */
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

/** @returns {Promise<object>} A printable private code and its server verifier. */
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

/** @param {HTMLButtonElement} button Original reset control. @param {string} username Employee identity.
 * @param {Function} issue Publishes the verifier and confirms the target.
 * @param {Function} current Checks the original supervisor and view.
 * @returns {Promise<boolean>} Whether the supervisor saw a committed handoff. */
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

/** @returns {boolean} Whether the AgMetric setup-code reset contract applies. */
function individualSetupWorkspace() {
    return typeof getApplicationDisplayName === 'function' && getApplicationDisplayName() === 'AgMetric';
}

/** @param {HTMLElement} container Current editor. @param {object} defaults Current render selection.
 * @returns {object} Selection retained across a background refresh. */
function readAccessEditorSelection(container,defaults) {
    return {selectedRole:container.dataset.selectedRole || defaults.selectedRole,
        selectedUsername:container.dataset.selectedUsername ?? defaults.selectedUsername,
        query:container.dataset.query ?? defaults.query,roleFilter:container.dataset.roleFilter ?? defaults.roleFilter};
}

/** @param {HTMLElement} container Access editor. @param {object} user Selected employee.
 * @param {object} services Authenticated lifecycle command and identity reader.
 * @returns {void} Binds the selected employee once for this render. */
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

/** @param {string} directoryStatus Load state. @param {string} directoryError Last error.
 * @param {object} self Verified profile. @param {boolean} canManage Access grant. @param {object} directory Directory snapshot.
 * @returns {string} Current directory status displayed to the supervisor. */
function accessEditorStatus(directoryStatus,directoryError,self,canManage,directory) {
    if (directoryStatus==='loading') return 'Refreshing active user access…';
    if (directoryError) return directoryStatus==='stale' ? 'Showing cached access directory; refresh failed.' : 'Unable to load the access directory.';
    if (!self.verified) return 'Verify your active session to load permissions.';
    if (!canManage) return 'Your account can view its permissions but cannot manage access.';
    if (directoryStatus!=='ready') return 'Loading the server access directory…';
    const users=directory?.users || [];
    return `${users.length} users · ${users.filter(user=>user.active===true).length} active profiles loaded from the server.`;
}

/** @param {object} context Mounted directory. @param {HTMLButtonElement} control Reset button.
 * @param {object} row Selected employee. @param {Function} refresh Reloads the directory after confirmation.
 * @returns {Promise<void>} Completes the employee handoff or reports a retry. */
async function resetDirectoryEmployee(context,control,row,refresh) {
    const username=row.fields.username;
    if (!individualSetupWorkspace()) {
        if (confirm('Reset @'+username+' to GREENLEAF25 and require a change at sign-in?')) context.editor.queue(row,{},'reset-password');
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
