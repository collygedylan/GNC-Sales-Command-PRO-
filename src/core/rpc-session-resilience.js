import {normalizeSignedAppUsername} from './user-access-guard.js';

/** @returns {Function} Shares pending work for an exact session owner. */
export function createSessionSingleFlight() {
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

/** @returns {string} Verified session owner or an empty identity. */
export function getNativeSessionBridgeRequestOwner() {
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

/** @param {boolean} force Ignore cached receipt. @param {boolean} waitForReceipt Await background work. @returns {Promise<object|null>} Verified bridge receipt. */
export async function ensureNativeAppSessionBridge(force = false, waitForReceipt = false) {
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

/** @param {string} rejected Rejected authorization. @param {Function} current Scope predicate. @param {Function} readHeaders Refresh owner. @param {Function} readPassive Current headers. @returns {Promise<object|null>} New authorization. */
export async function recoverRejectedNativeAuthorization(rejected, current, readHeaders = getNativeAuthRequestHeaders,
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
