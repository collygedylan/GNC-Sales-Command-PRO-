
let publicPhotoSharePromise = null;
let productionRequestPhotoShare = null;
let productionRequestPhotoShareAttempt = '';

/** @returns {boolean} Whether startup should open the standalone share surface. */
function isPublicPhotoShareRoute() {
    const params = new URLSearchParams(window.location.search);
    if (isProductionRequestPhotoShareApp() && params.has('request_id')) return false;
    return params.has('photo') || params.has('request_id') || params.get('gallery') === '1';
}

function exactRequestPhotoShareId(params) {
    const id = params.get('request_id') || '';
    return /^[A-Za-z0-9][A-Za-z0-9:_-]{7,159}$/.test(id) ? id : '';
}

function productionRequestPhotoShareId(params) {
    if (!params.has('request_id') || params.getAll('request_id').length !== 1
        || (params.has('gallery') && (params.getAll('gallery').length !== 1 || params.get('gallery') !== '1'))
        || Array.from(params.keys()).some(key => !['request_id','gallery','photo','p','title'].includes(key))) return '';
    return exactRequestPhotoShareId(params);
}

function renderPublicShareCard(item) {
    const labels = {commonname:'Common Name',contsize:'Container Size',itemcode:'Item Code',locationcode:'Location Code',lotcode:'Lot / Season',qty:'Qty',spec:'Spec',caliper:'Caliper',loc_photo_match:'Loc Photo Match',available:'Available',av_note:'AV Note',pick_note:'Pick Note',comments:'Comments'};
    const photos = (item.photos || []).map(photo => directInlinePhotoUrl(photo.url || photo)).filter(Boolean);
    const text = Object.entries(labels).filter(([key]) => item[key] !== null && item[key] !== undefined && item[key] !== '').map(([key,label]) => `${label}: ${item[key]}`).join('\n');
    return renderInlineChatMessage('AGDATA_SHARE_V1:' + JSON.stringify({text,photos}));
}

async function readPublicShareItems(params) {
    const requestId = exactRequestPhotoShareId(params);
    if (requestId) return await readExactRequestShareItems(requestId);
    const photos = [params.get('photo'), params.get('p')].filter(Boolean).join(',').split(',')
        .map(directInlinePhotoUrl).filter(Boolean).map(url => ({url}));
    return photos.length ? [{commonname:params.get('title') || 'Shared photos', photos}] : [];
}

async function readExactRequestShareItems(requestId, signal) {
    const { response, result } = await fetchPublicRequestPhotoShare(requestId, signal);
    if (!response.ok || !result?.ok || result.request_id !== requestId || !Array.isArray(result.items)) {
        throw new Error('Shared photos are unavailable.');
    }
    return result.items;
}

async function openPublicPhotoShare() {
    const host = document.createElement('main');
    host.id = 'public-inline-photo-share';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#113221;color:#fff;padding:24px;';
    host.innerHTML = '<div style="max-width:760px;margin:auto;">Loading shared photos…</div>';
    document.body.appendChild(host);
    try {
        const items = await readPublicShareItems(new URLSearchParams(window.location.search));
        const cards = items.map(renderPublicShareCard).join('');
        host.innerHTML = `<div style="max-width:760px;margin:auto;"><h1 style="font-size:24px;font-weight:800;">Shared photos</h1>${cards || '<p>No public photos were found for this share.</p>'}</div>`;
    } catch {
        host.innerHTML = '<p>Shared photos could not be loaded. Please reopen the original share.</p>';
    }
}

/** @returns {Promise<void>} The single standalone share render. */
function renderPublicPhotoShare() {
    publicPhotoSharePromise ||= openPublicPhotoShare();
    return publicPhotoSharePromise;
}

function closeProductionRequestPhotoShare() {
    const share = productionRequestPhotoShare;
    if (!share) return;
    productionRequestPhotoShare = null;
    share.abort.abort();
    share.subscription?.unsubscribe();
    if (share.dialog.open) share.dialog.close();
    share.dialog.remove();
}

function mountProductionRequestPhotoShare(owner) {
    const dialog = document.createElement('dialog');
    dialog.id = 'production-request-photo-share';
    dialog.setAttribute('aria-label', 'Request photos');
    dialog.style.cssText = 'box-sizing:border-box;width:min(760px,95vw);max-height:90dvh;overflow:auto;padding:20px;background:#113221;color:#fff;';
    dialog.innerHTML = '<h2>Request photos</h2><button type="button" data-share-close>Close</button><section role="status">Loading Request photos…</section>';
    const abort = new AbortController();
    const userId = nativeAuthProfile.id;
    const subscription = getSupabaseBrowserClient()?.auth?.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || session?.user?.id !== userId) closeProductionRequestPhotoShare();
    })?.data?.subscription;
    dialog.querySelector('[data-share-close]').addEventListener('click', closeProductionRequestPhotoShare, { signal: abort.signal });
    dialog.addEventListener('close', closeProductionRequestPhotoShare, { signal: abort.signal });
    window.addEventListener('pagehide', closeProductionRequestPhotoShare, { signal: abort.signal });
    window.addEventListener('popstate', closeProductionRequestPhotoShare, { signal: abort.signal });
    const reconcileOwner = () => {
        if (owner !== productionRequestPhotoShareOwner()) closeProductionRequestPhotoShare();
    };
    window.addEventListener('gnc-user-access-change', reconcileOwner, { signal: abort.signal });
    window.addEventListener('bloomscapes-farm-ready', reconcileOwner, { signal: abort.signal });
    document.body.appendChild(dialog);
    dialog.showModal();
    return { dialog, abort, subscription };
}

/** @returns {Promise<boolean>} Opens a legacy Request-ID link inside the signed-in production shell. */
async function resumeProductionRequestPhotoShare() {
    if (!isProductionRequestPhotoShareApp()) return false;
    const requestId = productionRequestPhotoShareId(new URLSearchParams(window.location.search));
    const owner = requestId && productionRequestPhotoShareOwner();
    const attempt = owner && JSON.stringify([owner, requestId]);
    if (!attempt || attempt === productionRequestPhotoShareAttempt) return false;
    productionRequestPhotoShareAttempt = attempt;
    closeProductionRequestPhotoShare();
    const share = mountProductionRequestPhotoShare(owner);
    productionRequestPhotoShare = share;
    const pane = share.dialog.querySelector('[role=status]');
    try {
        const items = await readExactRequestShareItems(requestId, share.abort.signal);
        if (share.abort.signal.aborted) return false;
        if (owner !== productionRequestPhotoShareOwner()) {
            closeProductionRequestPhotoShare();
            return false;
        }
        pane.innerHTML = items.map(renderPublicShareCard).join('') || '<p>This Request is unavailable for your account.</p>';
        return Boolean(items.length);
    } catch {
        if (!share.abort.signal.aborted) pane.textContent = 'Request photos could not be loaded.';
        return false;
    }
}
