export async function fetchLoginUser(username, password) {
    startGlobalProgress();
    try {
        const user = normalizeNativeAuthAlias(username).split('@')[0].replace(/^ben_harvison$/, 'ben_harveson');
        const code = String(password || '').trim();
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
    if (await isRetiredSignInValue(code)) return null;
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

/** @param {string} value A proposed quick login. @returns {Promise<boolean>} Whether to require online identity verification. */
export async function isRetiredSignInValue(value) {
    const normalized = String(value).toUpperCase().replace(/\s/g,'');
    if (normalized.length !== 11) return false;
    if (!globalThis.crypto?.subtle) return true;
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized));
    const fingerprint = Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    return fingerprint === 'c967f1bde439acab2dbf2b416baaff44f3fb5d09cfc0943bcc32a5fb81009da5';
}

function normalizePasswordForComparison(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

/** @param {string} username Account. @param {string} displayName Profile label.
 * @param {string} password Candidate. @returns {boolean} Whether the classic shell should request a change. */
export function isDefaultPasswordForUser(username, displayName, password) {
    const normalized = normalizePasswordForComparison(password);
    if (!normalized) return false;
    const candidates = ['1234', '12345', 'welcome', 'password', username, displayName];
    return candidates.some(candidate => normalizePasswordForComparison(candidate) === normalized);
}
