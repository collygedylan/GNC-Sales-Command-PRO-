let photoOptimizerWorker = null;
let photoOptimizerWorkerUnavailable = false;
let photoOptimizerRequestId = 0;
const photoOptimizerPending = new Map();

function finishPhotoOptimizerMessage(event) {
    const payload = event?.data || {};
    const id = Number(payload.id);
    const pending = photoOptimizerPending.get(id);
    if (!pending) return;
    photoOptimizerPending.delete(id);
    clearTimeout(pending.timeoutId);
    if (payload.ok) pending.resolve(payload);
    else pending.reject(new Error(String(payload.error || 'Image optimization failed.')));
}

function retirePhotoOptimizerWorker(worker, event) {
    event?.preventDefault();
    if (photoOptimizerWorker !== worker) return;
    photoOptimizerWorker = null;
    photoOptimizerWorkerUnavailable = true;
    worker.terminate();
    const failure = Object.assign(new Error('Image optimization worker unavailable.'), {code:'PHOTO_WORKER_UNAVAILABLE'});
    for (const pending of photoOptimizerPending.values()) {
        clearTimeout(pending.timeoutId);
        pending.reject(failure);
    }
    photoOptimizerPending.clear();
}
function openPhotoResizeWorker(url) {
    if (photoOptimizerWorker || photoOptimizerWorkerUnavailable || typeof Worker !== 'function'
        || typeof OffscreenCanvas === 'undefined') return photoOptimizerWorker;
    try {
        const worker = new Worker(url);
        const retire = event => retirePhotoOptimizerWorker(worker, event);
        worker.onmessage = finishPhotoOptimizerMessage;
        worker.onerror = retire;
        worker.onmessageerror = retire;
        photoOptimizerWorker = worker;
    } catch {
        photoOptimizerWorkerUnavailable = true;
    }
    return photoOptimizerWorker;
}
function requestPhotoOptimizerWorker(worker, blob, fileName, options) {
    return new Promise((resolve, reject) => {
        if (photoOptimizerWorker !== worker) {
            reject(new Error('Image worker retired.'));
            return;
        }
        const id = ++photoOptimizerRequestId;
        const timeoutId = setTimeout(() => retirePhotoOptimizerWorker(worker), 30000);
        photoOptimizerPending.set(id, {resolve, reject, timeoutId});
        try {
            worker.postMessage({id, blob, fileName, detail:options.detail === true, mainOnly:options.mainOnly === true});
        } catch {
            retirePhotoOptimizerWorker(worker);
        }
    });
}

async function encodePhotoFrame(source,width,height,type,quality) {
    const canvas = document.createElement('canvas');
    try {
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Image canvas unavailable.');
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(source, 0, 0, width, height);
        return await canvasToPhotoBlob(canvas, type, quality);
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}


const PHOTO_MAX_WIDTH = 1280;
const PHOTO_JPEG_QUALITY = 0.80;
const PHOTO_DISPLAY_MAX_BYTES = 220 * 1024;
const PHOTO_THUMB_144_MAX_BYTES = 80 * 1024;
const PHOTO_THUMB_320_MAX_BYTES = 160 * 1024;
const PHOTO_OPTIMIZER_WORKER_URL = './assets/image-optimize-worker-v2026090401.js?v=3.1.227';
function getPhotoOptimizerWorker() {
    return openPhotoResizeWorker(PHOTO_OPTIMIZER_WORKER_URL);
}
async function getPhotoBlobEncoding(blob = null) {
    if (!(blob instanceof Blob)) return '';
    return detectImageEncoding(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
}

function getPhotoFitDimensions(width = 0, height = 0, maxEdge = PHOTO_MAX_WIDTH) {
    const sourceWidth = Math.max(1, Number(width) || 1);
    const sourceHeight = Math.max(1, Number(height) || 1);
    const edge = Math.max(sourceWidth, sourceHeight);
    const scale = edge > maxEdge ? maxEdge / edge : 1;
    return {
        width: Math.max(1, Math.round(sourceWidth * scale)),
        height: Math.max(1, Math.round(sourceHeight * scale))
    };
}

function canvasToPhotoBlob(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function encodeMainThreadPhotoBlob(source, target, type, maxBytes,quality) {
    let width = target.width;
    let height = target.height;
    for (let resizeAttempt = 0; resizeAttempt < 4; resizeAttempt += 1) {
        if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve, 0));
        const lastBlob = await encodePhotoFrame(source,width,height,type,quality);
        if (!(lastBlob instanceof Blob) || !lastBlob.size || await getPhotoBlobEncoding(lastBlob) !== type) {
            throw new Error('IMAGE_ENCODER_UNAVAILABLE');
        }
        if (lastBlob.size<=maxBytes) return {blob:lastBlob,width,height};
        const shrink = Math.max(0.62, Math.min(0.88, Math.sqrt(maxBytes / lastBlob.size) * 0.94));
        width = Math.max(1, Math.round(width * shrink));
        height = Math.max(1, Math.round(height * shrink));
    }
    throw new Error('PHOTO_COMPRESSION_LIMIT');
}

async function loadMainThreadPhotoSource(blob,edge) {
    if (typeof createImageBitmap === 'function') {
        try {
            const bitmap = await decodeResizedPhotoBitmap(blob, edge);
            return { source: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
        } catch { globalThis.reportHandledRuntimeIssue?.("loadMainThreadPhotoSource", 'HANDLED_OPERATION_FAILURE'); }
    }
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    image.decoding = 'async';
    try {
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(new Error('Could not decode the selected image.'));
            image.src = objectUrl;
        });
        return {
            source: image,
            width: Number(image.naturalWidth || image.width || 0),
            height: Number(image.naturalHeight || image.height || 0),
            cleanup: () => { image.src = ''; URL.revokeObjectURL(objectUrl); }
        };
    } catch (error) {
        URL.revokeObjectURL(objectUrl);
        throw error;
    }
}
async function optimizePhotoBlobOnMainThread(blob, mainOnly = false,detail=false) {
    const limit = detail ? 1920 : PHOTO_MAX_WIDTH;
    const loaded = await loadMainThreadPhotoSource(blob,limit);
    try {
        const contentType = 'image/jpeg';
        const encode = (edge, bytes,quality=PHOTO_JPEG_QUALITY) => encodeMainThreadPhotoBlob(loaded.source,
            getPhotoFitDimensions(loaded.width, loaded.height, edge), contentType, bytes,quality);
        const display = await encode(limit,detail ? 2097152 : PHOTO_DISPLAY_MAX_BYTES,detail ? 0.90 : PHOTO_JPEG_QUALITY);
        const small = mainOnly ? null : await encode(144, PHOTO_THUMB_144_MAX_BYTES);
        const medium = mainOnly ? null : await encode(320, PHOTO_THUMB_320_MAX_BYTES);
        const digest = await crypto.subtle.digest('SHA-256', await display.blob.arrayBuffer());
        const hash = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
        return {
            blob: display.blob,
            thumbnail144Blob: small?.blob,
            thumbnail320Blob: medium?.blob,
            contentType,
            extension: 'jpg',
            hash,
            width: display.width,
            height: display.height,
            thumbnail144Width: small?.width,
            thumbnail144Height: small?.height,
            thumbnail320Width: medium?.width,
            thumbnail320Height: medium?.height
        };
    } finally {
        loaded.cleanup();
    }
}

function normalizeOptimizedPhotoResult(result = {}) {
    const contentType = String(result.type || result.contentType || (result.blob && result.blob.type) || '').toLowerCase();
    const extension = contentType === 'image/webp' ? 'webp' : 'jpg';
    return {
        blob: result.blob,
        thumbnail144Blob: result.thumbnail144Blob,
        thumbnail320Blob: result.thumbnail320Blob,
        fileName: `${String(result.hash || '').slice(0, 64)}.${extension}`,
        contentType,
        extension,
        hash: String(result.hash || ''),
        width: Number(result.width || 0),
        height: Number(result.height || 0),
        thumbnail144Width: Number(result.thumbnail144Width || 0),
        thumbnail144Height: Number(result.thumbnail144Height || 0),
        thumbnail320Width: Number(result.thumbnail320Width || 0),
        thumbnail320Height: Number(result.thumbnail320Height || 0)
    };
}
async function optimizePhotoBlobForUpload(blob, fileName = 'photo.jpg', options = {}) {
    if (!(blob instanceof Blob) || !String(blob.type || '').toLowerCase().startsWith('image/')) {
        throw new Error('Select a supported plant photo.');
    }
    const maxEdge = options.detail ? 1920 : PHOTO_MAX_WIDTH;
    const maxBytes = options.detail ? 2097152 : PHOTO_DISPLAY_MAX_BYTES;
    const worker = getPhotoOptimizerWorker();
    if (worker) try {
        const result = await requestPhotoOptimizerWorker(worker, blob, fileName, options);
        const normalized = normalizeOptimizedPhotoResult(result);
        if (normalized.contentType === 'image/jpeg' && normalized.blob?.size > 0
            && normalized.blob.size <= maxBytes && /^[a-f0-9]{64}$/.test(normalized.hash)
            && Math.min(normalized.width, normalized.height) > 0
            && Math.max(normalized.width, normalized.height) <= maxEdge
            && (options.mainOnly === true || (normalized.thumbnail144Blob && normalized.thumbnail320Blob
            && normalized.thumbnail144Blob.size <= PHOTO_THUMB_144_MAX_BYTES
            && normalized.thumbnail320Blob.size <= PHOTO_THUMB_320_MAX_BYTES))) return normalized;
        throw new Error('PHOTO_OPTIMIZER_CONTRACT_INVALID');
    } catch (error) {
        if (error?.code !== 'PHOTO_WORKER_UNAVAILABLE') globalThis.reportHandledRuntimeIssue?.('photo_optimizer','WORKER_FALLBACK');
    }
    try {
        return normalizeOptimizedPhotoResult(await optimizePhotoBlobOnMainThread(blob, options.mainOnly === true,options.detail === true));
    } catch {
        throw new Error('Could not safely compress this photo. Try taking it again.');
    }
}
