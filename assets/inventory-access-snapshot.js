function normalizeAppAccessSnapshot(value = null, expectedUsername = currentUser) {
    const source = Array.isArray(value) ? value.find((entry) => entry && typeof entry === 'object') : value;
    if (!source || typeof source !== 'object') return null;
    const username = getRequestCapabilityUsernameKey(firstNonEmptyValue(source.username, expectedUsername, ''));
    const expectedKey = getRequestCapabilityUsernameKey(expectedUsername);
    const contractVersion = String(firstNonEmptyValue(source.contractVersion, source.contract_version, '') || '').trim();
    const enforcementMode = String(firstNonEmptyValue(source.enforcementMode, source.enforcement_mode, '') || '').trim().toLowerCase();
    if (contractVersion !== APP_ACCESS_CONTRACT_VERSION || !username || (expectedKey && username !== expectedKey)) return null;
    if (!['audit', 'enforced'].includes(enforcementMode)) return null;
    const permissions = (Array.isArray(source.permissions) ? source.permissions : []).map((entry) => ({
        permissionKey: String(firstNonEmptyValue(entry && entry.permissionKey, entry && entry.permission_key, '') || '').trim().toLowerCase(),
        kind: String(firstNonEmptyValue(entry && entry.kind, entry && entry.permission_kind, '') || '').trim().toLowerCase(),
        moduleKey: String(firstNonEmptyValue(entry && entry.moduleKey, entry && entry.module_key, '') || '').trim().toLowerCase(),
        label: String(entry && entry.label || '').trim(),
        allowed: entry && entry.allowed === true,
        scope: String(entry && entry.scope || '').trim().toLowerCase(),
        source: String(entry && entry.source || 'default-deny').trim().toLowerCase()
    })).filter((entry) => entry.permissionKey);
    const permissionMap = Object.freeze(Object.fromEntries(permissions.map((entry) => [entry.permissionKey, Object.freeze(entry)])));
    return Object.freeze({
        contractVersion,
        enforcementMode,
        policyVersion: Number(firstNonEmptyValue(source.policyVersion, source.policy_version, 0)) || 0,
        policyRevision: Number(firstNonEmptyValue(source.policyRevision, source.policy_revision, 0)) || 0,
        dataPermissionVersion: String(firstNonEmptyValue(source.dataPermissionVersion, source.data_permission_version, '') || '').trim(),
        username,
        role: String(source.role || '').trim(),
        viewAsRoster: username === 'dylan_collyge' && source.role === 'super-admin'
            ? normalizeViewAsBootRoster(source.view_as_roster) : null,
        permissions: Object.freeze(permissions),
        permissionMap
    });
}

function appAccessIndexedKey(username,profileId) {
    return 'bloomscapes-access-v1:'+profileId+':'+username;
}
function persistAppAccessSnapshot(snapshot = null, loadedAt = Date.now()) {
    const profileId = nativeAuthProfile?.id || '';
    if (!snapshot?.username) return;
    const cached = {snapshot,loadedAt,profileId};
    if (typeof syncAuraWidgetForSession==='function') void syncAuraWidgetForSession();
    try {
        localStorage.setItem(getAppAccessCacheKey(snapshot.username),JSON.stringify(cached));
    } catch { globalThis.safeIgnoreProbeError?.('persistAppAccessSnapshot'); }
    if (snapshot.viewAsRoster && typeof mountSuperAdminViewAs === 'function') mountSuperAdminViewAs();
    if (profileId) void saveCacheValue(appAccessIndexedKey(snapshot.username,profileId),cached);
    if (typeof usesScopedProductionSoc !== 'function' || !usesScopedProductionSoc() || getCurrentVisibleViewId() !== 'home') return;
    scheduleUiRender('home-verified-access', () => {
        if (profileId === nativeAuthProfile?.id && getAppAccessSnapshot() === snapshot
            && getCurrentVisibleViewId() === 'home') syncRoleAccessUi();
    });
}
async function hydrateIndexedAppAccess(username,profileId,isCurrentAccount) {
    if (!profileId || appAccessSnapshotState.snapshot) return;
    const cached = await loadCacheValue(appAccessIndexedKey(username,profileId));
    if (!isCurrentAccount() || !nativeAuthSessionActive || hasConfirmedCurrentAccountRevocation()
        || appAccessSnapshotState.snapshot || cached?.profileId !== profileId) return;
    const snapshot = normalizeAppAccessSnapshot(cached.snapshot,username);
    if (!snapshot || normalizeRoleAccessToken(snapshot.role) !== normalizeRoleAccessToken(currentRole)) return;
    Object.assign(appAccessSnapshotState,{snapshot,stale:true,loadedAt:Number(cached.loadedAt)||0});
    if (appAccessSnapshotState.status === 'error') appAccessSnapshotState.status = 'ready';
    if (snapshot.viewAsRoster && typeof mountSuperAdminViewAs === 'function') mountSuperAdminViewAs();
    if (typeof promoteNavigationDisplayAfterAccess === 'function') promoteNavigationDisplayAfterAccess();
}
function retainCachedAppAccessAfterFailure(cached) {
    if (hasConfirmedCurrentAccountRevocation()) return null;
    return cached || (appAccessSnapshotState.snapshot ? appAccessSnapshotState : null);
}

function normalizeViewAsBootRoster(value) {
    if (!Array.isArray(value?.users) || value.users.length>150 || !value.roles) return null;
    const users = value.users.filter(profile=>/^user:[1-9][0-9]*$/.test(profile?.id)
        && typeof profile.username === 'string' && typeof profile.label === 'string');
    return Object.freeze({users:Object.freeze(users),roles:value.roles});
}
function readCachedAppAccessSnapshot(username = currentUser) {
    const usernameKey = getRequestCapabilityUsernameKey(username);
    if (!usernameKey) return null;
    try {
        const cacheKey = getAppAccessCacheKey(usernameKey);
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        const snapshot = normalizeAppAccessSnapshot(cached?.snapshot, usernameKey);
        if (!snapshot) return null;
        const binding = resolveCachedAccessProfile(cached,snapshot,usernameKey);
        if (!binding) return null;
        if (binding.adoptedLegacyProfileBinding && !cached.profileId) retainAdoptedAccessBinding(cacheKey,cached,binding);
        return {...binding,snapshot,loadedAt:Number(cached.loadedAt || 0)||0,
            stale:cached.stale === true || binding.adoptedLegacyProfileBinding};
    } catch {
        return null;
    }
}

function resolveCachedAccessProfile(cached,snapshot,usernameKey) {
    const profileId = String(cached?.profileId || '').trim();
    const adoptedLegacyProfileBinding = cached?.adoptedLegacyProfileBinding === true;
    if (!nativeAuthSessionActive) return {profileId,adoptedLegacyProfileBinding};
    const profile = nativeAuthProfile;
    const activeProfileId = String(profile?.id || '').trim();
    const lockedUntil = profile?.locked_until ? Date.parse(profile.locked_until) : 0;
    if (!activeProfileId || String(nativeAuthSessionUserId || '').trim() !== activeProfileId
        || profile.disabled_at != null || profile.must_change_password === true
        || (profile.locked_until && (!Number.isFinite(lockedUntil) || lockedUntil > Date.now()))) return null;
    if (profileId && profileId !== activeProfileId) return null;
    if ((!profileId || adoptedLegacyProfileBinding) && !matchesLegacyAccessOwner(cached,snapshot,profile,usernameKey)) return null;
    return {profileId:activeProfileId,adoptedLegacyProfileBinding:!profileId || adoptedLegacyProfileBinding};
}

function matchesLegacyAccessOwner(cached,snapshot,profile,usernameKey) {
    const rawSnapshot = Array.isArray(cached?.snapshot)
        ? cached.snapshot.find(entry=>entry && typeof entry === 'object') : cached?.snapshot;
    const cachedUsername = getRequestCapabilityUsernameKey(rawSnapshot?.username || '');
    const profileUsername = getRequestCapabilityUsernameKey(profile.username || '');
    const currentUsername = getRequestCapabilityUsernameKey(currentUser || '');
    const snapshotRole = normalizeRoleAccessToken(snapshot?.role || '');
    return cachedUsername && cachedUsername === profileUsername && cachedUsername === usernameKey
        && cachedUsername === currentUsername && snapshotRole && snapshotRole === normalizeRoleAccessToken(profile.role || '')
        && snapshotRole === normalizeRoleAccessToken(currentRole || '');
}

function retainAdoptedAccessBinding(cacheKey,cached,binding) {
    try {
        localStorage.setItem(cacheKey,JSON.stringify({...cached,...binding,stale:true}));
    } catch (error) {
        window.GncRuntimeWatchdog?.capture?.(error,'readCachedAppAccessSnapshot');
    }
}

function isPasskeyPromptDismissal(error) {
    const names = ['NotAllowedError','AbortError','TimeoutError'];
    return names.includes(error?.name) || names.includes(error?.cause?.name)
        || error?.code === 'ERROR_CEREMONY_ABORTED';
}
async function readPasskeySession(client) {
    const signIn = () => client.auth.signInWithPasskey();
    try {
        const {data, error} = await (window.GncLoginTrace?.measure('native-sign-in', signIn) ?? signIn());
        if (error || !data?.session?.user?.id) throw error || new Error('Passkey sign-in failed.');
        return data.session;
    } catch (error) {
        if (isPasskeyPromptDismissal(error)) return null;
        throw error;
    } finally {
        passkeyIntent = '';
    }
}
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
async function verifyPasskeyProfile(client, sameAccount) {
    const profile = await loadNativeAuthProfile(true);
    if (!profile || profile.id !== nativeAuthSessionUserId || profile.passkey_pilot !== true) {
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

let passkeyIntent = '';
let passkeyDevice;
const passkeyHintPrefix = 'agmetric.webauthn.';

function platformAvailable() {
    const probe = globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable;
    if (!probe || !navigator.credentials || !globalThis.isSecureContext) return Promise.resolve(false);
    passkeyDevice ??= probe.call(PublicKeyCredential).catch(() => false);
    return passkeyDevice;
}

function capturePasskeyIntent(event) {
    const value = document.getElementById('username-input')?.value.trim() || '';
    passkeyIntent = normalizeNativeAuthAlias(value).split('@')[0].replace(/^ben_harvison$/, 'ben_harveson');
    return event;
}

function localCredential(username, id) {
    if (!username) return '';
    try {
        const key = passkeyHintPrefix + username;
        if (id) localStorage.setItem(key, id);
        return localStorage.getItem(key) || '';
    } catch (error) {
        globalThis.safeIgnoreProbeError?.('passkey-device-hint', error.name);
        return '';
    }
}

function platformOptions(action, options) {
    const register = action === 'passkey_register_options';
    const domain = register ? options.rp?.id : options.rpId;
    if (!globalThis.isSecureContext || !domain || domain !== location.hostname) {
        throw Error('This passkey belongs to a different site.');
    }
    if (!register) {
        const id = localCredential(passkeyIntent);
        return {...options, userVerification:'required', allowCredentials:id ? [{type:'public-key', id}] : []};
    }
    const pubKeyCredParams = options.pubKeyCredParams.filter(item => [-7,-257].includes(item.alg));
    if (!pubKeyCredParams.length) throw Error('No supported passkey algorithm.');
    return {...options, pubKeyCredParams, excludeCredentials:options.excludeCredentials || [],
        authenticatorSelection:{authenticatorAttachment:'platform', userVerification:'required',
            residentKey:'preferred', requireResidentKey:false}};
}

function verifyPasskeyAccount(action, data, credential) {
    if (action === 'passkey_register_verify') {
        if (data.id && nativeAuthProfile?.id === nativeAuthSessionUserId) {
            localCredential(nativeAuthProfile.username, credential.id);
        }
        return;
    }
    const username = data.user?.email?.toLowerCase().split('@')[0];
    if (!data.user?.id || !data.access_token || !username || passkeyIntent && passkeyIntent !== username) {
        throw Error('Select a passkey for the entered username or clear the username to choose an account.');
    }
    localCredential(username, credential.id);
}

async function applyPlatformCeremony(action, body, response) {
    if (!response.ok) return response;
    const data = await response.json();
    if (data.options) data.options = platformOptions(action, data.options);
    else verifyPasskeyAccount(action, data, body.credential);
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.set('cache-control','no-store');
    return Response.json(data, {status:response.status, headers});
}

async function offerPlatformPasskey(username) {
    if (!await platformAvailable() || username !== currentUser || nativeAuthProfile?.username !== username
        || !nativeAuthProfile.passkey_pilot || nativeAuthProfile.id !== nativeAuthSessionUserId) return;
    const owner = nativeAuthSessionUserId;
    const client = getSupabaseBrowserClient();
    const {data,error} = await client.auth.passkey.list();
    if (error || owner !== nativeAuthSessionUserId || username !== currentUser) return;
    const keys = Array.isArray(data) ? data : data?.passkeys;
    if (!Array.isArray(keys) || keys.length && localCredential(username)) return;
    window.dispatchEvent(new CustomEvent('agmetric-offer-passkey',{detail:{owner, username}}));
}

function offerAfterPasswordLogin(username) {
    void offerPlatformPasskey(username).catch(error =>
        globalThis.reportHandledRuntimeIssue?.('passkey-offer', error.name));
}

if (typeof window !== 'undefined') {
    window.GncPlatformPasskey = Object.freeze({intent:capturePasskeyIntent, offer:offerAfterPasswordLogin,
        available:platformAvailable, ceremony:applyPlatformCeremony});
}
