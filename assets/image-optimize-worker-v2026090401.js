/** @param {object} bitmap Decoded photo. @param {number} width Target width.
 * @param {number} height Target height. @param {string} type Encoder. @param {number} quality JPEG quality. @returns {Promise<Blob>} Compressed frame. */
async function encodeWorkerFrame(bitmap,width,height,type,quality) {
    const canvas = new OffscreenCanvas(width, height);
    try {
        const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
        if (!context) throw new Error('Image canvas unavailable.');
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap, 0, 0, width, height);
        return await encodePhotoJpeg(canvas, type,quality);
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}

async function decodeResizedPhotoBitmap(blob, maxWidth = 1280) {
    try {
        return await createImageBitmap(blob, { imageOrientation: 'from-image',
            resizeWidth: maxWidth, resizeQuality: 'medium' });
    } catch (error) {
        if (error?.name === 'AbortError') throw error;
        return createImageBitmap(blob, { imageOrientation: 'from-image' });
    }
}

;
function detectImageEncoding(bytes = new Uint8Array()) {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes.length >= 12
        && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
        && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
    return '';
}


;
/* Plant-photo optimizer. Produces one bounded display image and two static thumbnails. */
const DISPLAY_MAX_EDGE = 1280;
const DISPLAY_MAX_BYTES = 225_280;
const THUMBNAIL_LIMITS = Object.freeze({ 144: 81_920, 320: 163_840 });

async function blobHasEncoding(blob, expectedType) {
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  return detectImageEncoding(bytes) === expectedType;
}

function fitDimensions(width, height, maxEdge) {
  const edge = Math.max(width, height);
  const scale = edge > maxEdge ? maxEdge / edge : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function encodePhotoJpeg(canvas, type,quality) {
  const blob = await canvas.convertToBlob({ type, quality });
  if (!(blob instanceof Blob) || !blob.size || !(await blobHasEncoding(blob, type))) {
    throw new Error('IMAGE_ENCODER_UNAVAILABLE');
  }
  return blob;
}

async function encodeBounded(bitmap, target, type, maxBytes,quality=0.80) {
  let width = target.width;
  let height = target.height;
  for (let resizeAttempt = 0; resizeAttempt < 4; resizeAttempt += 1) {
    const blob = await encodeWorkerFrame(bitmap,width,height,type,quality);
    if (blob.size <= maxBytes) return { blob, width, height };
    const shrink = Math.max(0.62, Math.min(0.88, Math.sqrt(maxBytes / blob.size) * 0.94));
    width = Math.max(1, Math.round(width * shrink));
    height = Math.max(1, Math.round(height * shrink));
  }
  throw new Error('PHOTO_COMPRESSION_LIMIT');
}

async function encodePhotoSet(bitmap, type, mainOnly,detail) {
  const displayTarget = fitDimensions(bitmap.width, bitmap.height, detail ? 1920 : DISPLAY_MAX_EDGE);
  const display = await encodeBounded(bitmap, displayTarget, type, detail ? 2097152 : DISPLAY_MAX_BYTES,detail ? 0.90 : 0.80);
  if (mainOnly) return {display,thumbnail144:null,thumbnail320:null};
  const thumbnail144 = await encodeBounded(bitmap, fitDimensions(bitmap.width, bitmap.height, 144), type, THUMBNAIL_LIMITS[144]);
  const thumbnail320 = await encodeBounded(bitmap, fitDimensions(bitmap.width, bitmap.height, 320), type, THUMBNAIL_LIMITS[320]);
  return { display, thumbnail144, thumbnail320 };
}

self.onmessage = async (event) => {
  const id = event.data && event.data.id;
  const input = event.data && event.data.blob;
  let bitmap = null;
  try {
    if (!(input instanceof Blob)) throw new Error('Missing image blob.');
    bitmap = await decodeResizedPhotoBitmap(input, event.data.detail ? 1920 : DISPLAY_MAX_EDGE);
    const type = 'image/jpeg';
    const encoded = await encodePhotoSet(bitmap, type, event.data?.mainOnly === true,event.data.detail);
    const digest = await crypto.subtle.digest('SHA-256', await encoded.display.blob.arrayBuffer());
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    self.postMessage({
      id,
      ok: true,
      blob: encoded.display.blob,
      thumbnail144Blob: encoded.thumbnail144?.blob,
      thumbnail320Blob: encoded.thumbnail320?.blob,
      type,
      extension: 'jpg',
      hash,
      width: encoded.display.width,
      height: encoded.display.height,
      thumbnail144Width: encoded.thumbnail144?.width,
      thumbnail144Height: encoded.thumbnail144?.height,
      thumbnail320Width: encoded.thumbnail320?.width,
      thumbnail320Height: encoded.thumbnail320?.height,
    });
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error && error.message || error || 'Image optimization failed.') });
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
  }
};
