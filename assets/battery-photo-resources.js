function localPhotoBlob(entry) {
    const url = entry.localPreviewUrl || entry.url;
    return url?.startsWith('blob:') ? url : '';
}

function releaseUnclaimedPhotoBlobs(urls) {
    if (!urls.size) return;
    for (const entries of pendingPhotoPreviews.values()) {
        for (const entry of entries) urls.delete(localPhotoBlob(entry));
    }
    if (!urls.size) return;
    if (typeof document !== 'undefined') retireRenderedPhotoBlobs(urls);
    else for (const url of urls) URL.revokeObjectURL(url);
}

/** @param {Array<string>} keys Physical row buckets. @param {string} id Capture identity.
 * @param {boolean} discard Also remove uploaded slots. @returns {void} Releases only the last claim on a local preview. */
function removePendingPhotoSlots(keys, id, discard) {
    const removed = new Set();
    for (const key of keys) {
        const remaining = [];
        for (const entry of pendingPhotoPreviews.get(key) || []) {
            if (entry.id !== id || !discard && entry.status === 'Uploaded' && entry.localPreviewUrl) {
                remaining.push(entry);
                continue;
            }
            const local = localPhotoBlob(entry);
            if (local) removed.add(local);
        }
        if (remaining.length) pendingPhotoPreviews.set(key, remaining);
        else pendingPhotoPreviews.delete(key);
    }
    releaseUnclaimedPhotoBlobs(removed);
}

/** @returns {void} Promotes confirmed public images without rebuilding the active editor. */
function releaseSavedDetailPreviewUrls() {
    const inDetail = getCurrentVisibleViewId() === 'detail';
    if (inDetail && typeof document === 'undefined') return;
    const urls = new Set();
    for (const entries of pendingPhotoPreviews.values()) {
        for (const entry of entries) replaceSavedDetailPreview(entry, inDetail, urls);
    }
    releaseUnclaimedPhotoBlobs(urls);
}

function replaceSavedDetailPreview(entry, inDetail, urls) {
    const saved = entry.publicUrl || entry.storageUrl;
    const local = localPhotoBlob(entry);
    if (!local || entry.status !== 'Uploaded' || !/^https:\/\//.test(saved || '')) return;
    if (entry.scope && entry.scope !== getSupabaseReadIdentityScope()) return;
    if (entry.publicPreviewReady !== true && (inDetail || entry.publicPreviewReady === false)) return;
    if (typeof document !== 'undefined' && !advanceSavedDetailPreview(entry.id, local, saved)) return;
    entry.url = saved;
    entry.localPreviewUrl = '';
    urls.add(local);
}
