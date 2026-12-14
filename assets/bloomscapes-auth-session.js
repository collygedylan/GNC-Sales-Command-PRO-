function nativeTokenHasLifetime(session) {
    const encoded=session?.access_token?.split('.')[1];
    let expiry=Number(session?.expires_at);
    if (encoded) {
        try {
            const jwt=JSON.parse(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')));
            expiry=Math.min(expiry || Infinity,Number(jwt.exp));
        } catch {
            return false;
        }
    }
    return Number.isFinite(expiry) && expiry*1000>Date.now()+90000;
}

async function readLocalNativeSession(client,epoch) {
    const result=await client.auth.getSession();
    const session=result?.data?.session;
    if (epoch!==nativeAuthRecoveryEpoch || result?.error || !session?.access_token || nativeTokenHasLifetime(session)) return result;
    if (!session.refresh_token || (nativeAuthProfile?.id && session.user?.id!==nativeAuthProfile.id)) return result;
    return client.auth.refreshSession();
}
function readCachedNativeAuthSession(allowExpired = false) {
    const session = nativeAuthSessionSnapshot;
    if (!nativeAuthSessionActive || !nativeAuthAccessToken || session?.access_token !== nativeAuthAccessToken
        || session.user?.id !== nativeAuthSessionUserId || nativeAuthProfile?.disabled_at || nativeAuthProfile?.active === false
        || (nativeAuthProfile && nativeAuthProfile.id !== nativeAuthSessionUserId)) return null;
    if (!allowExpired && !nativeTokenHasLifetime(session)) return null;
    return session;
}
async function getNativeAuthSession() {
    if (!NATIVE_AUTH_ENABLED) return null;
    const saved = readCachedNativeAuthSession(globalThis.navigator?.onLine === false);
    if (saved) return saved;
    if (nativeAuthSessionRead) return nativeAuthSessionRead;
    const epoch = nativeAuthRecoveryEpoch;
    const task = (async () => {
        const client = getSupabaseBrowserClient();
        if (!client || !client.auth) return null;
        let result;
        try {
            const read=()=>readLocalNativeSession(client,epoch);
            result = await (window.GncLoginTrace?.measure('session-read', read) ?? read());
        } catch (error) {
            if (isTransientNativeAuthReadFailure(error)) throw nativeAuthReadRetryError(error);
            throw error;
        }
        const { data, error } = result || {};
        if (epoch !== nativeAuthRecoveryEpoch) return null;
        if (error) {
            if (isTransientNativeAuthReadFailure(error)) throw nativeAuthReadRetryError(error);
            if (isNativeAuthSessionRevoked(error)) throw error;
            return null;
        }
        if (!data?.session?.access_token || !data.session.user?.id) return null;
        if (!nativeTokenHasLifetime(data.session)) throw nativeAuthReadRetryError();
        if (nativeAuthProfile?.id && data.session.user?.id !== nativeAuthProfile.id) return null;
        nativeAuthReadRequired = true;
        nativeAuthSessionActive = true;
        nativeAuthAccessToken = String(data.session.access_token || '').trim();
        nativeAuthSessionUserId = String(data.session.user && data.session.user.id || '').trim();
        nativeAuthSessionSnapshot = data.session;
        return data.session;
    })();
    nativeAuthSessionRead = task;
    try { return await task; }
    finally { if (nativeAuthSessionRead === task) nativeAuthSessionRead = null; }
}
async function readNativeSdkAccessToken() {
    const current = readCachedNativeAuthSession();
    if (current) return current.access_token;
    const previous = readCachedNativeAuthSession(true);
    if (!previous || globalThis.navigator?.onLine === false) return null;
    const epoch = nativeAuthRecoveryEpoch;
    const fresh = await getNativeAuthSession();
    if (epoch !== nativeAuthRecoveryEpoch || fresh?.user?.id !== previous.user.id) throw nativeAuthReadRetryError();
    return readCachedNativeAuthSession()?.access_token || null;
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

let pendingEmployeeSetup = null;
function beginEmployeeSetup(username, password) {
    if (document.documentElement?.hasAttribute?.('data-agmetric-shadow')
        || typeof getApplicationDisplayName !== 'function' || getApplicationDisplayName() !== 'AgMetric') return false;
    const code = password.toUpperCase().replace(/[\s-]/g,'');
    if (!/^AG[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{24}$/.test(code)) return false;
    pendingEmployeeSetup = {username,code};
    document.getElementById('pin-code').value = '';
    document.getElementById('new-password').value = '';
    document.getElementById('confirm-password').value = '';
    document.getElementById('view-login').style.display = 'none';
    document.getElementById('view-change-password').style.display = 'flex';
    document.getElementById('new-password').focus();
    return true;
}

function leaveEmployeeSetup(message) {
    pendingEmployeeSetup = null;
    document.getElementById('new-password').value = '';
    document.getElementById('confirm-password').value = '';
    resetLoginUiState(true);
    showToast('Setup code',message,true);
}
async function submitEmployeeSetup(setup) {
    const password = document.getElementById('new-password').value;
    const confirm = document.getElementById('confirm-password').value;
    if (password !== confirm || password.length < 6 || new TextEncoder().encode(password).length > 72 ||
        !password.trim() || isForcedSetupCredential(password)) {
        await showAppAlert('Enter the same personal password in both fields. Use at least 6 characters and avoid starter passwords.',{title:'Choose a password'});
        return;
    }
    try {
        const result = await postAppFunctionJson(APP_API_FUNCTION_URL,{
            action:'password_change',username:setup.username,setupCode:setup.code,newPassword:password,confirmPassword:confirm
        },{includeSession:false,timeoutMs:LOGIN_READ_TIMEOUT_MS,label:'Employee setup'});
        if (setup !== pendingEmployeeSetup || currentUser) return;
        if (result?.ok !== true || !result.session?.token || result.session.username !== setup.username || result.session.mustChangePassword !== false) {
            leaveEmployeeSetup('Check your username and the private code from your supervisor.');
            return;
        }
        const native = await tryNativeAuthPasswordLogin(setup.username,password);
        if (setup !== pendingEmployeeSetup || (currentUser && currentUser !== setup.username)) return;
        if (!native?.profile?.id || native.profile.username !== setup.username || native.mustChangePassword !== false) {
            throw new Error('Native sign-in was not confirmed.');
        }
        pendingEmployeeSetup = null;
        document.getElementById('new-password').value = '';
        document.getElementById('confirm-password').value = '';
        document.getElementById('view-change-password').style.display = 'none';
        finishCredentialLogin(verifiedNativeLoginResult(native),{rawUser:setup.username,inputUser:setup.username,
            inputPass:password,isBiometricLogin:false,loginPushPermissionPromise:Promise.resolve(false)});
    } catch {
        if (pendingEmployeeSetup === setup) showToast('Setup incomplete','Retry with the same password, or sign in with it if setup already finished.',true);
    }
}
function isForcedSetupCredential(value) {
    const normalized = value.toUpperCase().replace(/\s/g,'');
    return /^(?:GREENLEAF25|1234|12345|WELCOME|PASSWORD)$/.test(normalized) ||
        /^AG[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{24}$/.test(normalized.replace(/-/g,''));
}

let passwordSaveInFlight = false;

function clearForeignLoginCredentials(user) {
    const owner = normalizeNativeAuthAlias(user);
    const nativeKey = window.GncBloomscapesEnvironment.authStorageKey;
    const profile = nativeAuthProfile || readCachedNativeAuthProfile();
    const isForeign = credential => normalizeNativeAuthAlias(credential) !== owner;
    const storedNative = [localStorage, sessionStorage].map(storage => {
        const value = storage.getItem(nativeKey);
        if (!value) return null;
        try { return JSON.parse(value); } catch { return {}; }
    });
    const foreignNative = (nativeAuthAccessToken && !nativeAuthSessionSnapshot && !profile)
        || storedNative.some(record => record && isForeign(record.user?.email))
        || (nativeAuthSessionSnapshot && isForeign(nativeAuthSessionSnapshot.user?.email))
        || (profile && isForeign(profile.username));
    if (foreignNative) {
        invalidateNativeAuthRecovery();
        localStorage.removeItem(nativeKey);
        sessionStorage.removeItem(nativeKey);
        nativeAuthProfile = null;
        nativeAuthAccessToken = nativeAuthSessionUserId = '';
        nativeAuthSessionActive = nativeAuthReadRequired = nativeAuthProfileRestorePending = false;
        clearCachedNativeAuthProfile();
    }
    const app = readPersistedAppSessionRecord();
    if (!app || isForeign(app.username)) persistAppSessionRecord(null);
    const prior = localStorage.getItem('gnc_user_v3');
    if (prior && isForeign(prior)) clearPersistedLoginSession();
}
function triggerPasswordChangeFromUI(event) {
    event?.preventDefault();
    event?.stopPropagation();
    if (passwordSaveInFlight) return false;
    void submitNewPassword();
    return false;
}

function setFirstLoginSavePending(pending) {
    passwordSaveInFlight = pending;
    const button = document.getElementById('save-password-button');
    button.disabled = pending;
    button.setAttribute('aria-busy', String(pending));
}
function triggerLoginFromUI(event) {
    if (!event?.isTrusted || !event.target?.closest?.('#login-button') || currentUser) return false;
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    hardenLoginCredentialInputs();
    blurActiveField();
    return runUiActionOnce(() => handleLogin(false));
}
async function handleLogin(isBiometricLogin=false) {
    if (currentUser || window.GncAccountEnrollment?.pending()) return false;
    const rawUser=document.getElementById('username-input').value.trim();
    const inputUser=normalizeNativeAuthAlias(rawUser).split('@')[0].replace(/^ben_harvison$/, 'ben_harveson');
    const inputPass=document.getElementById('pin-code').value;
    if(!rawUser||!inputPass){ showToast("Error","Please enter username and password",true); return; }
    clearForeignLoginCredentials(inputUser);
    if (window.hasAgDataRememberedSession?.()) return false;
    pendingEmployeeSetup = null;
    if (beginEmployeeSetup(inputUser,inputPass)) return;
    const loginPushPermissionPromise = primePushPermissionFromLoginGesture({ allowBeforeUserScope: true });
    if(fullInventory.length===0){
        let skeletonHtml=`<div class="p-4 space-y-4 w-full max-w-md mx-auto"><div class="skeleton h-8 w-1/3 mb-6"></div>`;
        for(let i=0;i<5;i++){ skeletonHtml+=`<div class="skeleton h-24 w-full rounded-xl mb-3"></div>`; }
        skeletonHtml+=`</div>`;
        document.getElementById('drive-content').innerHTML=skeletonHtml;
    }
    document.getElementById('login-inputs').classList.add('hidden');
    document.getElementById('loading-spinner').classList.remove('hidden');
    beginInitialAppLoad('Signing in...');
    scheduleLoginStartupWatchdog('manual-login');
    try {
        const result = await fetchLoginUser(rawUser, inputPass);
        if (result?.ok && result.user) {
            finishCredentialLogin(result, {rawUser,inputUser,inputPass,isBiometricLogin,loginPushPermissionPromise});
            return;
        }
        finishInitialAppLoad();
        setBootingSession(false);
        presentSignInFailure(result);
        resetLoginUiState();
    } catch (error) {
        if (recoverShellAfterLoginRuntimeFailure(error, 'login-request-runtime-failure')) return;
        finishInitialAppLoad();
        setBootingSession(false);
        showToast('Error', getLoginFailureMessage(error), true);
        resetLoginUiState();
    }
}

function presentSignInFailure(result) {
    clearLoginStartupWatchdog();
    if (!['mismatch','session','enrollment','disabled','unconfirmed'].includes(result?.reason)) {
        showToast('Error', getLoginFailureMessage(result?.error), true);
        return;
    }
    const hint = result.reason === 'mismatch' && window.GncAccountEnrollment
        ? ' If you have not set a password, open your single-use enrollment link.' : '';
    const message = result.reason === 'mismatch' ? 'Incorrect Username or Password.' : result.error.message;
    document.getElementById('pin-code').value = '';
    showAppAlert(message + hint, {title:'Sign-in unsuccessful',confirmLabel:'OK',tone:'danger'});
}

function finishCredentialLogin(result, {rawUser,inputUser,inputPass,isBiometricLogin,loginPushPermissionPromise}) {
    const userRecord=result.user;
    currentUser=normalizeSignedAppUsername(userRecord.username || userRecord.USERNAME || inputUser);
    currentUserDisplay=String(firstNonEmptyValue(userRecord.displayName, userRecord.username, userRecord.USERNAME, rawUser, currentUser)).trim();
    currentRole=userRecord.role||userRecord.ROLE||'User';
    currentUserDivision=String(firstNonEmptyValue(userRecord.division, userRecord.DIVISION, localStorage.getItem('gnc_division_v1'), '10') || '10').trim() || '10';
    currentUserLanguage=normalizeAppUserLanguage(firstNonEmptyValue(userRecord.language, userRecord.LANGUAGE, localStorage.getItem('gnc_language_v1'), 'English'));
    if (result.homeSyncMetadata) applyDashboardPublishedRevisionMetadata(result.homeSyncMetadata, getSupabaseReadIdentityScope());
    applyCurrentUserLanguagePreference();
    if (result.source === 'verified-cache') {
        showToast('Success', 'Signed in with saved verified login.');
    }
    safeRole=String(currentRole).toUpperCase().replace(/\s+/g,'');
    if(result.mustChangePassword || shouldRequirePasswordChangeForUser(currentUser,inputPass,isBiometricLogin,currentUserDisplay)){
        showForcedPasswordChangeGate(currentUser, inputPass, currentRole, currentUserDisplay);
    }
    else{
        finalizeLogin(currentUser,inputPass,isBiometricLogin).catch(err => {
            if (recoverShellAfterLoginRuntimeFailure(err, 'login-finalization-failure')) return;
            finishInitialAppLoad();
            setBootingSession(false);
            showToast('Error', getLoginFailureMessage(err), true);
            resetLoginUiState();
        });
        loginPushPermissionPromise.catch(() => false);
    }
}
async function submitNewPassword() {
    if (passwordSaveInFlight || (!currentUser && !pendingEmployeeSetup && !window.GncAccountEnrollment?.ready())) return;
    setFirstLoginSavePending(true);
    try {
        hardenLoginCredentialInputs();
        blurActiveField();
        if (window.GncAccountEnrollment?.ready()) await window.GncAccountEnrollment.submit();
        else if (pendingEmployeeSetup) await submitEmployeeSetup(pendingEmployeeSetup);
        else await saveFirstLoginPassword(currentUser);
    } finally {
        setFirstLoginSavePending(false);
    }
}

async function saveFirstLoginPassword(owner) {
    const newPass=document.getElementById('new-password').value;
    const confirmPass=document.getElementById('confirm-password').value;
    if(!newPass||newPass.length<6){ await showAppAlert('Password must be at least 6 characters.', { title: 'Password Required' }); return; }
    if(newPass!==confirmPass){ await showAppAlert('Passwords do not match.', { title: 'Password Mismatch' }); return; }
    document.getElementById('view-change-password').style.display='none';
    document.getElementById('view-login').style.display='flex';
    document.getElementById('login-inputs').classList.add('hidden');
    document.getElementById('loading-spinner').classList.remove('hidden');
    beginInitialAppLoad('Saving password...');
    scheduleLoginStartupWatchdog('password-change');
    try {
        clearForeignLoginCredentials(owner);
        const payload = await requestBloomscapesPasswordChange(newPass, confirmPass);
        if (!payload || payload.ok !== true || !payload.session || !payload.session.token || owner !== currentUser
            || normalizeNativeAuthAlias(payload.session.username) !== normalizeNativeAuthAlias(owner) || payload.session.mustChangePassword !== false) {
            throw new Error(String(payload && (payload.error || payload.message) || 'Password update failed.'));
        }
        await confirmFirstLoginSession(owner,newPass,payload.session);
        localStorage.setItem('gnc_pw_changed_'+currentUser,'true');
        document.getElementById('new-password').value="";
        document.getElementById('confirm-password').value="";
        await finalizeLogin(currentUser,newPass,false);
    } catch (error) {
        if (owner !== currentUser) return;
        finishInitialAppLoad();
        setBootingSession(false);
        clearLoginStartupWatchdog();
        document.getElementById('view-login').style.display='none';
        document.getElementById('view-change-password').style.display='flex';
        document.getElementById('login-inputs').classList.remove('hidden');
        document.getElementById('loading-spinner').classList.add('hidden');
        const retryRequired = error && error.payload && error.payload.code === 'PASSWORD_CHANGE_RETRY_REQUIRED';
        // Preserve both fields and the forced-change screen until the
        // server confirms Auth and the linked account are synchronized.
        showToast('Password Save Failed', retryRequired
            ? 'Your password change has not been fully confirmed. Retry with the same new password.'
            : (error && error.message ? error.message : 'Could not update password.'), true);
    }
}

async function confirmFirstLoginSession(owner, newPass, session) {
    const native = await tryNativeAuthPasswordLogin(owner, newPass);
    if (!native || native.mustChangePassword || owner !== currentUser
        || normalizeNativeAuthAlias(native.profile?.username) !== normalizeNativeAuthAlias(owner)) {
        throw new Error('Sign in with your new password to confirm this account.');
    }
    if (!persistAppSessionRecord({
        token: session.token,
        expiresAt: Number(session.expiresAt || 0),
        username: owner,
        displayName: String(firstNonEmptyValue(session.displayName, currentUserDisplay, currentUser) || '').trim(),
        role: String(firstNonEmptyValue(session.role, currentRole) || '').trim(),
        mustChangePassword: false
    })) throw new Error('The signed-in session could not be saved.');
}
