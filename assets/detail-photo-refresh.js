const detachedPhotoBlobs = new Set();
let detailPreviewObserver;

function watchesPhotoBlob(image, url) {
    return [image.src, image.currentSrc, image.dataset.src, image.dataset.photoFallbackSrc,
        image.dataset.localPreviewUrl, image.dataset.photoUrl].includes(url);
}

function watchRetiredPhotoImage(image) {
    image.addEventListener('load',flushDetachedPhotoBlobs,{once:true});
    detailPreviewObserver.observe(image, {
        attributes:true,
        attributeFilter:['src','srcset','data-src','data-local-preview-url','data-photo-url','data-photo-fallback-src']
    });
    for (let parent = image.parentNode; parent; parent = parent.parentNode) {
        detailPreviewObserver.observe(parent,{childList:true});
    }
}

function flushDetachedPhotoBlobs() {
    if (!detachedPhotoBlobs.size) return;
    detailPreviewObserver?.disconnect();
    const releasing = new Set(detachedPhotoBlobs);
    for (const image of document.images) {
        for (const url of detachedPhotoBlobs) {
            if (!watchesPhotoBlob(image,url)) continue;
            releasing.delete(url);
            watchRetiredPhotoImage(image);
        }
    }
    for (const url of releasing) {
        detachedPhotoBlobs.delete(url);
        URL.revokeObjectURL(url);
    }
    if (!detachedPhotoBlobs.size) detailPreviewObserver = undefined;
}

/** @param {Set<string>} urls Object URLs with no remaining model owner. @returns {void} Keeps any mounted consumers alive until detachment. */
function retireRenderedPhotoBlobs(urls) {
    for (const url of urls) detachedPhotoBlobs.add(url);
    detailPreviewObserver ||= new MutationObserver(flushDetachedPhotoBlobs);
    flushDetachedPhotoBlobs();
}

function displayConfirmedPreview(image, local, saved) {
    if (image.complete && image.naturalWidth && (image.currentSrc || image.src) === saved) {
        image.dataset.src = saved;
        image.dataset.photoUrl = saved;
        if (image.dataset.localPreviewUrl === local) delete image.dataset.localPreviewUrl;
        if (image.dataset.photoFallbackSrc === local) delete image.dataset.photoFallbackSrc;
        return true;
    }
    image.addEventListener('load', releaseSavedDetailPreviewUrls, {once:true});
    if (image.dataset.photoHydratedSrc === saved) return false;
    image.dataset.src = saved;
    image.dataset.photoUrl = saved;
    image.dataset.localPreviewUrl = local;
    image.referrerPolicy = 'no-referrer';
    delete image.dataset.photoHydrated;
    delete image.dataset.photoFallbackAttempted;
    hydrateDeferredCardPhoto(image, saved);
    return false;
}

/** @param {string} id Slot identity. @param {string} local Object URL. @param {string} saved Confirmed photo.
 * @returns {boolean} All mounted slots have decoded the confirmed image. */
function advanceSavedDetailPreview(id, local, saved) {
    let ready = true;
    for (const image of document.querySelectorAll('[data-photo-slot] img')) {
        if (!watchesPhotoBlob(image,local)) continue;
        const tile = image.closest('[data-photo-slot]');
        if (tile.dataset.photoSlot !== id && image.dataset.photoUrl !== saved) continue;
        if (!displayConfirmedPreview(image,local,saved)) ready = false;
    }
    return ready;
}

/** @param {object} item Row to paint. @param {string} prefix Workflow. @param {boolean} immediate First preview. @returns {void} Refreshes photo slots only. */
function refreshPendingPhotoUiForItem(item, prefix = '', immediate = false) {
    if (!immediate) releaseSavedDetailPreviewUrls();
    if (prefix === 'eval-') { scheduleRequestRender(0,0,true); return; }
    if (!item) return;
    const uid = String(item.UNIQUE_ID || '').trim();
    const sameActiveItem = activeItem && String(activeItem.UNIQUE_ID || '').trim() === uid;
    if (immediate && sameActiveItem && getCurrentVisibleViewId() === 'detail') {
        renderSavedPhotoSlots(prefix,true);
        return;
    }
    const renderKey = `${sameActiveItem ? 'active-' : ''}photo-preview-${uid}-${getPhotoBucketKey(prefix)}`;
    scheduleUiRender(renderKey, () => {
        if (sameActiveItem) {
            if (!activeItem || String(activeItem.UNIQUE_ID || '').trim() !== uid) return;
            incrementInternalPerfCounter('photoUiOnlyRefreshes');
            renderSavedPhotoSlots(prefix);
            if (activeDetailTab === 'gallery') renderPhotoGallery();
            return;
        }
        const view = getCurrentVisibleViewId();
        if (!view || view === 'detail' || !TRACKED_VIEW_IDS.includes(view)) return;
        incrementInternalPerfCounter('photoUiOnlyRefreshes');
        markViewDirty(view);
        queueInteractiveViewRender(view,false,false,0,140);
    },16);
}

/** @param {Element} container Photo strip host. @param {string} html New tile markup. @returns {void} Preserves stable images. */
function patchDetailPhotoSlots(container, html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const strip = container.querySelector('[data-photo-slots]');
    if (!strip) {
        container.replaceChildren(template.content);
        return;
    }
    const retained = new Map([...strip.children].map(slot=>[slot.dataset.photoSlot,slot]));
    const desired = [...template.content.querySelector('[data-photo-slots]').children];
    const keys = new Set(desired.map(slot=>slot.dataset.photoSlot));
    for (const slot of [...strip.children]) if (!keys.has(slot.dataset.photoSlot)) slot.remove();
    desired.forEach((next,index)=>{
        const current = retained.get(next.dataset.photoSlot);
        const slot = current || next;
        if (current && current.innerHTML !== next.innerHTML) patchSavedDetailPhotoSlot(current,next);
        if (strip.children[index] !== slot) strip.insertBefore(slot,strip.children[index] || null);
    });
}

function copyDetailPhotoAttributes(current, next) {
    for (const attribute of [...current.attributes]) {
        if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
    }
    for (const attribute of next.attributes) current.setAttribute(attribute.name, attribute.value);
}

function patchSavedDetailPhotoSlot(current, next) {
    const button = current.querySelector('[data-photo-open]');
    const nextButton = next.querySelector('[data-photo-open]');
    const img = button?.querySelector('img');
    const desiredImage = nextButton?.querySelector('img');
    const local = img?.dataset.localPreviewUrl || img?.getAttribute('src');
    if (!img || !nextButton || !desiredImage && !local?.startsWith('blob:')) {
        return replaceDetailMediaPreservingImages(current,next.innerHTML);
    }
    copyDetailPhotoAttributes(button, nextButton);
    if (desiredImage) {
        img.dataset.photoUrl = desiredImage.dataset.photoUrl;
        img.dataset.localPreviewUrl ||= desiredImage.dataset.localPreviewUrl;
    }
    const status = current.querySelector('[data-photo-status]');
    const nextStatus = next.querySelector('[data-photo-status]');
    if (status && !nextStatus) status.remove();
    if (status && nextStatus) {
        copyDetailPhotoAttributes(status, nextStatus);
        status.textContent = nextStatus.textContent;
    }
    for (const child of [...current.children]) if (child !== button && child !== status) child.remove();
    for (const child of [...next.children]) {
        if (child === nextButton || child === nextStatus && status) continue;
        const beforeButton = [...next.children].indexOf(child) < [...next.children].indexOf(nextButton);
        if (beforeButton) current.insertBefore(child,button);
        else current.appendChild(child);
    }
}
