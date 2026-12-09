/** @param {string} username Entered account. @param {string} password Exact credential. @returns {Promise<object>} Verified sign-in result. */
async function fetchLoginUser(username, password) {
    startGlobalProgress();
    try {
        const user = normalizeNativeAuthAlias(username).split('@')[0].replace(/^ben_harvison$/, 'ben_harveson');
        const code = String(password || '');
        const saved = await getMatchingSavedSignIn(user, code);
        if (saved) return saved;
        if (navigator.onLine === false) return unavailableSignIn();
        return await (window.GncLoginTrace?.measure('remote-login', () => fetchRemoteLoginUser(user, code)) ?? fetchRemoteLoginUser(user, code));
    } catch {
        return unavailableSignIn();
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

function unavailableSignIn() {
    return { ok: false, reason: 'network', error: new Error('Sign-in service is slow. Try again shortly.') };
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
