// AgData source commit: fea4a7724bd124af962575389fc84ff3cf1d4077
const APP_SHELL_BUILD = 'AgData v3.1.321';
const APP_SHELL_RUNTIME_REVISION = 'cloud-relay-cache-r2';
const APP_ASSET_VERSION = '3.1.321';
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.AgDataStorageGuard = api;
    root.navigator?.serviceWorker?.addEventListener?.('message', event => {
        if (event.data?.type === 'AGDATA_STORAGE_FAILURE' && [400, 404].includes(event.data.status)) api.noteFailure(event.data.url, event.data.status);
    });
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const failedStorageUrls = new Set();
    const failures = new Map();
    const inFlight = new Map();
    function isPublicStorage(raw) {
        try { const u = new URL(raw); return /(?:^|\.)supabase\.(?:co|in)$/.test(u.hostname) && /^\/storage\/v1\/(?:object|render\/image)\/public\//.test(u.pathname); } catch { return false; }
    }
    function normalize(raw) {
        if (!isPublicStorage(raw)) return String(raw || '');
        try {
            const u = new URL(raw);
            const parts = u.pathname.replace(/^\/storage\/v1\/(?:object|render\/image)\/public\//, '').split('/');
            if (parts.length < 2 || parts.some(part => !part || /^(?:null|undefined|\[object Object\]|\.{1,2})$/i.test(decodeURIComponent(part)))) return '';
            u.pathname = '/storage/v1/object/public/' + parts.join('/');
            ['width', 'height', 'resize', 'quality', 'format'].forEach(key => u.searchParams.delete(key));
            return u.href;
        } catch { return ''; }
    }
    function key(raw) { const value = normalize(raw); return isPublicStorage(value) ? new URL(value).origin + new URL(value).pathname : ''; }
    function noteFailure(raw, status, now = Date.now()) {
        const id = key(raw);
        if (!id) return;
        if ([400, 404].includes(Number(status))) { failedStorageUrls.add(id); failures.delete(id); return; }
        if ((failures.get(id)?.until || 0) > now) return;
        const count = Math.min(5, (failures.get(id)?.count || 0) + 1);
        failures.set(id, { count, until: now + Math.min(300000, 15000 * 2 ** (count - 1)) });
    }
    function blocked(raw, now = Date.now()) {
        if (!isPublicStorage(raw)) return false;
        const id = key(raw);
        return !id || failedStorageUrls.has(id) || (failures.get(id)?.until || 0) > now;
    }
    function original(raw) {
        if (!isPublicStorage(raw)) return '';
        const value = normalize(raw);
        return value.replace(/\/_thumbs\/v2\/([a-f0-9]{64})-w(?:144|320|640)\.(webp|jpe?g)(?=[?#]|$)/i, '/v2/$1.$2');
    }
    async function fetchOnce(request, fetcher = fetch) {
        const id = key(request.url);
        if (!id) return isPublicStorage(request.url) ? new Response(null, { status: 400 }) : fetcher(request);
        if (blocked(request.url)) return new Response(null, { status: failedStorageUrls.has(id) ? 404 : 503 });
        if (!inFlight.has(id)) {
            const pending = Promise.resolve().then(() => fetcher(request)).then(response => {
                if (!response.ok && response.type !== 'opaque') noteFailure(request.url, response.status);
                else failures.delete(id);
                return response;
            }).catch(error => { noteFailure(request.url, 0); throw error; }).finally(() => inFlight.delete(id));
            inFlight.set(id, pending);
        }
        return (await inFlight.get(id)).clone();
    }
    return { failedStorageUrls, normalize, original, isPublicStorage, noteFailure, blocked, fetchOnce };
});

;
/** @param {Request|string|URL} requestOrUrl Worker request or address. @returns {URL|null} Resolved URL. */
function getRequestUrl(requestOrUrl) {
  try {
    const value = typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl && (requestOrUrl.url || requestOrUrl.href);
    return value ? new URL(value, self.location.href) : null;
  } catch {
    return null;
  }
}

/** @param {Request|string|URL} value Shell address. @returns {boolean} Whether this registration owns the document. */
function isProductionShellUrl(value) {
  const url = getRequestUrl(value);
  const scope = getRequestUrl(self.registration.scope);
  if (!url || !scope || url.origin !== scope.origin) return false;
  return url.pathname === scope.pathname || url.pathname === new URL('index.html', scope).pathname;
}

/** @param {string} clientId Initiating browser client. @returns {Promise<boolean>} Whether its request may use the shell cache. */
async function belongsToProductionShell(clientId) {
  if (!clientId) return true;
  try {
    const client = await self.clients.get(clientId);
    return Boolean(client && isProductionShellUrl(client.url));
  } catch {
    return false;
  }
}

;
importScripts('./assets/bloomscapes-radio-worker.js?v=' + APP_ASSET_VERSION);
importScripts('./src/core/live-shell-worker.js?v=' + APP_ASSET_VERSION);
const { installCurrentShell, fetchWithTimeout, handleShellResourceRequest, releaseDescriptorUrl,
  broadcastShellVersion, retireUnusedShellGenerations, activateBannerCheckpoint, prepareCurrentShellActivation } = self.GncLiveShellWorker;
const APP_SHELL_QUERY_PARAM = 'shellv';
const APP_SHELL_URL = './index.html?shellv=' + encodeURIComponent(APP_SHELL_BUILD);
const INSTALL_ASSET_TIMEOUT_MS = 8500;
const CACHE_VERSION = 'agdata-v3.1.321';
const CACHE_RUNTIME_REVISION = 'fea4a7724bd124af962575389fc84ff3cf1d4077';
const CACHE_NAME = CACHE_VERSION + '-reclass-cleanup-' + CACHE_RUNTIME_REVISION;
const SHELL_FETCH_TIMEOUT_MS = 1200;
const IMAGE_CACHE_NAME = 'agdata-photo-cache-v1';
let runtimeImageCacheQueue = Promise.resolve();
const IMAGE_CACHE_METADATA_NAME = 'ag-data-runtime-image-metadata-v2';
const IMAGE_CACHE_METADATA_URL = './__gnc_image_cache_metadata__';
const IMAGE_CACHE_MAX_ENTRIES = 500;
const IMAGE_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const IMAGE_CACHE_MAX_BYTES = 100 * 1024 * 1024;
const OPAQUE_IMAGE_ESTIMATED_BYTES = 2 * 1024 * 1024;
// BEGIN GENERATED BRANDING ASSETS
// Derived from assets/branding/catalog.json by scripts/branding-assets.mjs.
const BRANDING_LEGACY_ALIASES = Object.freeze({
  "./ag-data-solutions-icon-v20260708023-32.png": "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./ag-data-solutions-icon-v2026080923-32.png": "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./ag-data-solutions-icon-v2026080925-32.png": "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./ag-data-solutions-icon-v20260708023-180.png": "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./ag-data-solutions-icon-v2026080923-180.png": "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./ag-data-solutions-icon-v2026080925-180.png": "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./ag-data-solutions-icon-v20260708023-192.png": "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./ag-data-solutions-icon-v2026080923-192.png": "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./ag-data-solutions-icon-v2026080925-192.png": "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./ag-data-solutions-icon-v20260708023-512.png": "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./ag-data-solutions-icon-v2026080923-512.png": "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./ag-data-solutions-icon-v2026080925-512.png": "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./ag-data-solutions-logo-v2026080923.png": "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./ag-data-solutions-logo-v2026080925.png": "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./ag-data-solutions-logo.png": "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./ag-data-solutions-logo-v2026090503-224.webp": "./assets/branding/ag-data-solutions-logo-v2026090503-224.webp",
  "./ag-data-solutions-logo-v2026090503-448.webp": "./assets/branding/ag-data-solutions-logo-v2026090503-448.webp",
  "./ag-data-solutions-splash-v202607141237.png": "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./ag-data-solutions-splash-v2026080923.png": "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./ag-data-solutions-splash-v2026080925.png": "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./ag-data-solutions-splash-v2026081615.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081701.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081702.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081703.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081704.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081705.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081706.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081707.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081708.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081709.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png"
});
const BRANDING_CANONICAL_ASSETS = Object.freeze([
  "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./assets/branding/ag-data-solutions-logo-v2026090503-224.webp",
  "./assets/branding/ag-data-solutions-logo-v2026090503-448.webp",
  "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./assets/branding/ag-data-solutions-splash-v2026081709.png"
]);
// END GENERATED BRANDING ASSETS
const PRIVATE_NETWORK_PATH_REGEX = /\/(?:auth\/v1|rest\/v1|functions\/v1|storage\/v1\/object\/sign)(?:\/|$)/i;
const optionalShellAssets = new Set();
const SHELL_INSTALL_RECEIPT = './__agdata_shell_install_complete__';
const ASSETS_TO_CACHE = [
  './assets/v2-workspace.js',
  './', './index.html', APP_SHELL_URL, './manifest.json',
  "./assets/agmetric-home-grid.js",
  "./assets/app-styles.css",
  "./assets/assigned-items-table.js",
  "./assets/bloomscapes-lab.js",
  "./assets/bloomscapes-radio-worker.js",
  "./assets/boot.js",
  "./assets/bunch-note-structured.js",
  "./assets/bunch-queue.js",
  "./assets/bundles/shared-A4OA1p7t.js",
  "./assets/drive-custom-reports.js",
  "./assets/eval-reports-engine.js",
  "./assets/field-counting.js",
  "./assets/grower-inspections.css",
  "./assets/grower-workspace.mjs",
  "./assets/historical-requests.js",
  "./assets/image-optimize-worker-v2026090401.js",
  "./assets/live-app-runtime-v2026082010.min.js",
  "./assets/live-app-update.js",
  "./assets/portal-yard-scanning.mjs",
  "./assets/prod-shadow-transport.js",
  "./assets/request-sales-impact.js",
  "./assets/snapshot-cache-worker.js",
  "./assets/vendor/fabric-6.7.1.min.mjs",
  "./assets/vendor/jsqr-1.4.0.min.js",
  "./assets/vendor/ph-qr-encoder-2.0.4.min.mjs",
  "./assets/vendor/phosphor/bold/Phosphor-Bold.woff2",
  "./assets/vendor/phosphor/duotone/Phosphor-Duotone.woff2",
  "./assets/vendor/phosphor/fill/Phosphor-Fill.woff2",
  "./assets/vendor/phosphor/light/Phosphor-Light.woff2",
  "./assets/vendor/phosphor/regular/Phosphor.woff2",
  "./assets/vendor/supabase-browser-2.112.3.min.js",
  "./services/bunch-note-pdf.mjs",
  "./src/core/live-shell-worker.js",
  ...BRANDING_CANONICAL_ASSETS
].map((asset) => {
  if (!/\.(?:css|js|mjs)(?:\?|$)/i.test(asset)) return asset;
  const revision = new URL(asset, 'https://cache.invalid/').searchParams.get('v') || '';
  const version = revision.startsWith(APP_ASSET_VERSION + '.') ? revision : APP_ASSET_VERSION;
  return asset.split('?')[0] + '?v=' + version + '&rev=fea4a7724bd124af962575389fc84ff3cf1d4077';
}).filter(partitionShellAsset).concat('./version.json', './sw.js');
// Only exact, public entries from this release may enter the idle queue.
function partitionShellAsset(asset) {
  const path = asset.split('?')[0];
  if (asset === APP_SHELL_URL || path === './manifest.json') return true;
  if (!/^\.\/(?:assets|src|services)\/[\w./-]+\.(?:css|m?js|png|webp|woff2)$/.test(path)) return false;
  if (asset.includes('?') && !/\.(?:css|m?js)\?v=[\d.]+(?:&rev=[a-f0-9]{40})?$/.test(asset)) return false;
  if (path.includes('..') || shouldBypassServiceWorkerCache(asset)) return false;
  if (/\/(?:app-lifecycle|location-code|av-derived-rows|bounded-snapshot-cache|live-sync-(?:registry|adapters|coordinator))\.js$/.test(path)) return true;
  if (/\/(?:boot|workspace|inventory|prod-shadow-transport|mobile-workspace|app-runtime|live-app-runtime-v\d+\.min|live-app-update|app-update-state|app-update-restore|preboot-recovery|env-config|login-continuity|agmetric-account-enrollment|v2-signin)\.js$/.test(path)) return true;
  if (/\/(?:app-styles|app-shell-prepaint|live-app-styles-base-v\d+|v2-signin)\.css$/.test(path)) return true;
  if (/\/ag-data-solutions-logo-v\d+\.png$/.test(path)) return true;
  optionalShellAssets.add(asset);
  return false;
}

function publicShellResponse(response) {
  const headers = response?.headers;
  return response?.status === 200 && !response.redirected && response.type !== 'opaque'
    && !/private|no-store/i.test(headers.get('cache-control')) && !headers.has('set-cookie')
    && !/cookie|authorization|\*/i.test(headers.get('vary'));
}

async function shellCapacity() {
  const estimate = await self.navigator?.storage?.estimate?.();
  if (!estimate) return;
  if (!(estimate.quota - estimate.usage >= 16 * 1024 * 1024)) throw Error('SHELL_CAPACITY');
}

async function hydrateAsset(cache, asset, signal) {
  if (await cache.match(asset)) return;
  await shellCapacity();
  if (signal.aborted) return;
  const response = await fetch(asset, {
    signal, credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer'
  });
  if (signal.aborted) return;
  if (response.status === 429 || response.status >= 500) throw Error('SHELL_UNAVAILABLE');
  if (!shouldRuntimeCacheRequest(asset, response) || (response.url && response.url !== getAbsoluteAssetUrl(asset))) return;
  if (!/^(?:(?:application|text)\/(?:javascript|ecmascript)|text\/css|image\/(?:png|webp)|font\/woff2)\b/i.test(response.headers.get('content-type'))) return;
  if (Number(response.headers.get('content-length')) > 6 * 1024 * 1024) return;
  await cache.put(asset, response);
}

async function hydrateLane(job, cache, pending) {
  while (!job.signal.aborted && pending.length) {
    try {
      const client = await self.clients.get(job.clientId);
      if (!client || !isProductionShellUrl(client.url) || job.signal.aborted) return;
      const asset = pending.shift();
      if (asset) await hydrateAsset(cache, asset, job.signal);
    } catch (error) {
      job.controller.abort(error);
      return;
    }
  }
}

let hydrationFlight;
let hydrationFailures = 0;
let retryHydrationAt = 0;
async function hydrateShell(job) {
  const timeout = setTimeout(() => job.controller.abort(), 60_000);
  try {
    if (!await hasCompleteShellInstall() || job.signal.aborted) return;
    const cache = await caches.open(CACHE_NAME);
    const pending = [...optionalShellAssets];
    await Promise.all([hydrateLane(job, cache, pending), hydrateLane(job, cache, pending)]);
    if (!job.signal.aborted) hydrationFailures = 0;
  } catch (error) {
    job.controller.abort(error);
  } finally {
    if (job.signal.aborted && !job.cancelled) {
      retryHydrationAt = Date.now() + Math.min(300_000, 5000 * 2 ** hydrationFailures++);
    }
    clearTimeout(timeout);
    hydrationFlight = null;
  }
}

function handleShellIdle(event, data) {
  if (data.build !== APP_SHELL_BUILD || !event.source.id || event.source.type !== 'window') return;
  if (data.authenticated === false || data.idle === false) {
    if (!hydrationFlight || (data.authenticated !== false && hydrationFlight.clientId !== event.source.id)) return;
    hydrationFlight.resume = null;
    hydrationFlight.cancelled = true;
    hydrationFlight.controller.abort();
    return;
  }
  if (data.authenticated !== true || data.idle !== true || Date.now() < retryHydrationAt) return;
  if (hydrationFlight?.cancelled) {
    const resume = hydrationFlight;
    resume.resume = event;
    event.waitUntil(resume.done.then(() => {
      if (resume.resume === event) return startShellHydration(event.source.id);
    }));
    return;
  }
  event.waitUntil(startShellHydration(event.source.id));
}

function startShellHydration(clientId) {
  if (!hydrationFlight) {
    const controller = new AbortController();
    hydrationFlight = {clientId, controller, signal: controller.signal};
    hydrationFlight.done = hydrateShell(hydrationFlight);
  }
  return hydrationFlight.done;
}

const publicAssetUrls = new Set([...ASSETS_TO_CACHE, ...optionalShellAssets].map(getAbsoluteAssetUrl));
const publicAssetPaths = new Set([...publicAssetUrls].map(url => url.split('?')[0]));
const CONTENT_VERSION_REGEX = /(?:[._-](?:v?20\d{6,}|[a-f0-9]{8,})[._-]|\/assets\/vendor\/)/i;
function normalizeShellBuild(value = '') {
  return String(value || '').trim();
}
function buildShellUrl(build = '') {
  const safeBuild = normalizeShellBuild(build) || APP_SHELL_BUILD;
  return './index.html?' + APP_SHELL_QUERY_PARAM + '=' + encodeURIComponent(safeBuild);
}
function isIndependentAppUrl(value) {
  const url = getRequestUrl(value);
  const scope = getRequestUrl(self.registration.scope);
  if (!url || !scope || url.origin !== scope.origin) return false;
  const appPath = new URL('v2/', scope).pathname;
  return url.pathname === appPath.slice(0, -1) || url.pathname.startsWith(appPath);
}
function isIndependentAppRequest(request) {
  return isIndependentAppUrl(request) || Boolean(request && request.referrer && isIndependentAppUrl(request.referrer));
}
function isRetiredRootCacheName(name) {
  // Only shell generations retire; permanent photo caches and user stores survive.
  return name !== CACHE_NAME && !/(?:photo|image)/i.test(name)
    && /^(?:agdata-(?:v\d|shell-)|ag-data-v4\.3-rebuild-)/.test(name);
}
async function matchRootCache(request, options) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const alias = installedBundle(request,self.registration.scope,APP_ASSET_VERSION,APP_SHELL_BUILD,ASSETS_TO_CACHE);
    const current = await cache.match(alias || request, options);
    if (current) return current;
    if (typeof installedBundle === 'function') {
      const alias = installedBundle(request, self.registration.scope, APP_ASSET_VERSION, APP_SHELL_BUILD, [...optionalShellAssets]);
      const hydrated = alias && await cache.match(alias, options);
      if (hydrated) return hydrated;
    }
    for (const name of (await caches.keys()).filter(name => isRetiredRootCacheName(name) && /^(?:agdata-(?:v|shell-)|ag-data-v4\.3-rebuild-)/.test(name)).reverse()) {
      const previous = await caches.open(name);
      const response = await previous.match(request, options);
      if (response) return response;
    }
    return undefined;
  } catch {
    return undefined;
  }
}
function getRequestedShellBuild(request) {
  const requestUrl = getRequestUrl(request);
  if (!requestUrl) return '';
  return normalizeShellBuild(requestUrl.searchParams.get(APP_SHELL_QUERY_PARAM) || '');
}
async function hasCompleteShellInstall() {
  const cache = await caches.open(CACHE_NAME);
  const receipt = await cache.match(SHELL_INSTALL_RECEIPT);
  if (receipt?.status !== 200 || await receipt.text() !== APP_SHELL_BUILD) return false;
  const responses = await Promise.all([...new Set(ASSETS_TO_CACHE)].map(asset => cache.match(asset)));
  return responses.every(response => response && response.status === 200);
}
function getAbsoluteAssetUrl(asset = '') {
  try {
    return new URL(String(asset || ''), self.registration.scope).href;
  } catch (error) {
    return '';
  }
}
function getBrandingCanonicalUrl(requestOrUrl = null) {
  const requestUrl = getRequestUrl(requestOrUrl);
  const scopeUrl = getRequestUrl(self.registration.scope);
  if (!requestUrl || !scopeUrl || requestUrl.origin !== scopeUrl.origin
    || requestUrl.search || requestUrl.hash || !requestUrl.pathname.startsWith(scopeUrl.pathname)) return null;
  const relativePath = './' + requestUrl.pathname.slice(scopeUrl.pathname.length);
  const canonicalPath = BRANDING_LEGACY_ALIASES[relativePath];
  if (typeof canonicalPath !== 'string' || !canonicalPath.startsWith('./assets/branding/')) return null;
  try {
    const canonicalUrl = new URL(canonicalPath, scopeUrl);
    if (canonicalUrl.origin !== scopeUrl.origin
      || !canonicalUrl.pathname.startsWith(new URL('./assets/branding/', scopeUrl).pathname)) return null;
    return canonicalUrl;
  } catch (error) {
    return null;
  }
}

async function handleBrandingAliasRequest(canonicalUrl) {
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  const cached = cache ? await cache.match(canonicalUrl.href).catch(() => null) : null;
  if (cached) return cached;
  try {
    const response = await fetch(canonicalUrl.href, { cache: 'no-store', credentials: 'omit' });
    if (cache && shouldRuntimeCacheRequest(canonicalUrl, response)
      && (!response.url || new URL(response.url).href === canonicalUrl.href)) {
      await cache.put(canonicalUrl.href, response.clone()).catch(() => {});
    }
    return response || Response.error();
  } catch {
    return Response.error();
  }
}

function isPrecachedRuntimeAssetUrl(url = null) {
  if (!url) return false;
  return publicAssetUrls.has(typeof url === 'string' ? url : url.href);
}

function shouldRuntimeCacheRequest(request, response) {
  if (!request || !publicShellResponse(response)) return false;
  if (isIndependentAppRequest(request)) return false;
  const requestUrl = getRequestUrl(request);
  if (!requestUrl) return false;
  if (requestUrl.origin !== self.location.origin || !/\.(?:m?js|css|woff2|png|webp)$/i.test(requestUrl.pathname)) return false;
  if (requestUrl.search) return isPrecachedRuntimeAssetUrl(requestUrl);
  return publicAssetPaths.has(requestUrl.href);
}

function shouldBypassServiceWorkerCache(request) {
  const requestUrl = getRequestUrl(request);
  if (!requestUrl || request.headers?.has('authorization')) return true;
  if (isIndependentAppRequest(request)) return true;
  // AURA is loaded only after a verified authorized session. Never persist its modules
  // in the shared origin's service-worker cache on devices with multiple users.
  if (/\/(?:services\/(?:auraVoiceService|auraConversation|auraGeminiSpeech)|utils\/(?:auraIntentParser|auraLingo)|components\/common\/(?:auraVoiceWidget|auraQueryPanel)|src\/ui\/aura-widget\/[a-z-]+)\.js$/i.test(requestUrl.pathname)) return true;
  if (/\/assets\/aura-voice\.js$/i.test(requestUrl.pathname)) return true;
  if (/\/assets\/alpha-command-center\.(?:js|css)$/i.test(requestUrl.pathname)) return true;
  if ([...requestUrl.searchParams.keys()].some(key => /token|signature|password|secret|session|api[_-]?key/i.test(key))) return true;
  if (PRIVATE_NETWORK_PATH_REGEX.test(requestUrl.pathname)) return true;
  if (/\btoken=|\bsignature=|\bsigned=/i.test(requestUrl.search)) return true;
  return false;
}

async function readImageCacheMetadata() {
  try {
    const cache = await caches.open(IMAGE_CACHE_METADATA_NAME);
    const response = await cache.match(IMAGE_CACHE_METADATA_URL);
    const value = response ? await response.json() : null;
    return value && typeof value === 'object' && value.entries ? value : { entries: {} };
  } catch (error) {
    return { entries: {} };
  }
}

async function writeImageCacheMetadata(metadata) {
  try {
    const cache = await caches.open(IMAGE_CACHE_METADATA_NAME);
    await cache.put(IMAGE_CACHE_METADATA_URL, new Response(JSON.stringify(metadata), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    }));
  } catch (error) {}
}

function isRuntimeImageRequest(request) {
  const requestUrl = getRequestUrl(request);
  if (!requestUrl) return false;
  if (request && request.destination === 'image') return true;
  if (/\.(?:png|jpg|jpeg|webp|gif|avif|svg)(?:$|[?#])/i.test(requestUrl.href)) return true;
  if (/\/storage\/v1\/(?:render\/image|object)\/public\//i.test(requestUrl.pathname)) return true;
  if (/drive\.google\.com$/i.test(requestUrl.hostname) && /\/(?:thumbnail|uc)$/i.test(requestUrl.pathname)) return true;
  if (/googleusercontent\.com$/i.test(requestUrl.hostname)) return true;
  return false;
}

async function pruneRuntimeImageCache(cache, metadata = null) {
  if (!cache) return;
  try {
    const keys = await cache.keys();
    const safeMetadata = metadata || await readImageCacheMetadata();
    const now = Date.now();
    const entries = keys.map((key) => {
      const stored = safeMetadata.entries[key.url] || {};
      return {
        key,
        url: key.url,
        cachedAt: Number(stored.cachedAt || 0),
        size: Math.max(0, Number(stored.size || OPAQUE_IMAGE_ESTIMATED_BYTES))
      };
    }).sort((a, b) => a.cachedAt - b.cachedAt);
    let totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
    let totalEntries = entries.length;
    for (const entry of entries) {
      const expired = !entry.cachedAt || now - entry.cachedAt > IMAGE_CACHE_MAX_AGE_MS;
      const overflowing = totalEntries > IMAGE_CACHE_MAX_ENTRIES || totalBytes > IMAGE_CACHE_MAX_BYTES;
      if (!expired && !overflowing) continue;
      await cache.delete(entry.key).catch(() => false);
      delete safeMetadata.entries[entry.url];
      totalEntries -= 1;
      totalBytes -= entry.size;
    }
    await writeImageCacheMetadata(safeMetadata);
  } catch (error) {}
}

function normalizeStoragePhotoRequest(request) {
  const url = new URL(request.url);
  if (!/\/storage\/v1\/(?:render\/image|object)\/public\//i.test(url.pathname)) return request;
  url.pathname = url.pathname.replace(/\/storage\/v1\/render\/image\/public\//, '/storage/v1/object/public/');
  ['width', 'height', 'resize', 'quality', 'format'].forEach(key => url.searchParams.delete(key));
  return new Request(url.href, { method: 'GET', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
}
async function handleRuntimeImageRequest(event) {
  const request = normalizeStoragePhotoRequest(event.request);
  if (shouldBypassServiceWorkerCache(request)) return fetch(request);
  const imageCache = await caches.open(IMAGE_CACHE_NAME).catch(() => null);
  const cachedResponse = imageCache ? await imageCache.match(request, { ignoreVary: true }).catch(() => null) : null;
  const response = cachedResponse || await AgDataStorageGuard.fetchOnce(request).catch(() => null);
  if (!cachedResponse && response && [400, 404].includes(response.status) && AgDataStorageGuard.isPublicStorage(request.url)) {
    event.waitUntil(self.clients.matchAll().then(clients => {
      for (const client of clients) client.postMessage({ type: 'AGDATA_STORAGE_FAILURE', url: request.url, status: response.status });
    }));
  }
  if (publicShellResponse(response) && !new URL(request.url).search && /^image\//i.test(response.headers.get('content-type'))) {
    const copy = response.clone();
    // Serialize metadata/touches so overlapping photos cannot lose LRU updates or exceed the cap.
    runtimeImageCacheQueue = runtimeImageCacheQueue.catch(() => {}).then(async () => {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      const metadata = await readImageCacheMetadata();
      const contentLength = Number(response.headers.get('content-length') || 0);
      metadata.entries[request.url] = { cachedAt: Date.now(), size: contentLength || OPAQUE_IMAGE_ESTIMATED_BYTES };
      if (!cachedResponse) await cache.put(request, copy);
      await pruneRuntimeImageCache(cache, metadata);
    }).catch(() => {});
    event.waitUntil(runtimeImageCacheQueue);
  }
  return response || matchRootCache(request).then(fallback => fallback || Response.error());
}

async function navigateInactiveClientToCurrentShell(clientId = '', reason = 'inactive-shell-update') {
  const safeClientId = String(clientId || '').trim();
  if (!safeClientId) return false;
  try {
    const client = await self.clients.get(safeClientId);
    if (!client || typeof client.postMessage !== 'function') return false;
    if (client.visibilityState !== 'hidden' && client.focused !== false) return false;
    const clientUrl = getRequestUrl(client.url);
    if (!isProductionShellUrl(clientUrl)) return false;
    if (clientUrl && clientUrl.searchParams.get('shellr') === APP_SHELL_RUNTIME_REVISION) return false;
    if (clientUrl.searchParams.get(APP_SHELL_QUERY_PARAM) === APP_SHELL_BUILD) return false;
    client.postMessage({ type: 'GNC_SHELL_VERSION', build: APP_SHELL_BUILD, reason });
    return true;
  } catch {
    return false;
  }
}

async function navigateClientToForcedUpgrade(client, reportedBuild = '') {
  if (!client || !isProductionShellUrl(client.url)) return false;
  const build = reportedBuild || getRequestedShellBuild(client.url);
  if (build === APP_SHELL_BUILD) return false;
  // Activation follows the complete install receipt. Legacy clients may ignore messages.
  try { client.postMessage({ type: 'GNC_SHELL_VERSION', build: APP_SHELL_BUILD, version: APP_SHELL_BUILD, shellUrl: APP_SHELL_URL }); return true; } catch { return false; }
}

const cameraCaptureClients = new Map();
const cameraCaptureBlocked = clientId => Number(cameraCaptureClients.get(clientId)) > Date.now();
self.addEventListener('install', (event) => {
  event.waitUntil(installCurrentShell());
});
self.addEventListener('activate', (event) => {
  event.waitUntil(prepareCurrentShellActivation().then(complete => {
    if (!complete) return false;
    return self.clients.claim()
      .then(() => broadcastShellVersion('GNC_SHELL_ACTIVATED'))
      .then(() => retireUnusedShellGenerations());
  }));
});
self.addEventListener('message', (event) => {
  const data = event && event.data ? event.data : {};
  if (!data || typeof data !== 'object') return;
  if (!event.source || !isProductionShellUrl(event.source.url)) return;
  if (data.type === 'GNC_TAKE_SUSPEND_ACTION') { consumeSuspendNotificationAction(event); return; }
  if (data.type === 'GNC_SHELL_IDLE') return handleShellIdle(event, data);
  if (data.type === 'GNC_SHELL_READY' && data.build === APP_SHELL_BUILD) {
    event.waitUntil(retireUnusedShellGenerations());
    return;
  }
  if (data.type === 'GNC_GET_SHELL_VERSION' && data.version && data.version !== APP_SHELL_BUILD
      && /^AgData v\d+\.\d+\.\d+$/.test(String(data.version))) {
    event.waitUntil(hasCompleteShellInstall().then(complete => complete && navigateClientToForcedUpgrade(event.source, data.version)));
  }
  if (data.type === 'CAMERA_CAPTURE_STATE' && event.source?.id) {
    cameraCaptureClients.set(event.source.id,data.active === true ? Math.min(Number(data.until)||0,Date.now()+30*60_000) : 0);
    return;
  }
  if (data.type === 'SKIP_WAITING') {
    // Claiming a sibling does not navigate it or disturb its active camera work.
    event.waitUntil(activateBannerCheckpoint(data, () => cameraCaptureBlocked(event.source.id)));
    return;
  }
  if (data.type === 'GNC_GET_SHELL_VERSION') {
    try {
      event.source.postMessage({ type: 'GNC_SHELL_VERSION', build: APP_SHELL_BUILD, version: APP_SHELL_BUILD, shellUrl: APP_SHELL_URL });
    } catch {}
  }
});
/** @param {FetchEvent} event Scoped app resource. @returns {void} Dispatches the existing shell and asset owners. */
function handleProductionFetch(event) {
  if (isIndependentAppRequest(event.request)) return;
  const manifest = new URL('./manifest.json', self.registration.scope).href;
  const descriptor = releaseDescriptorUrl(event.request) || (event.request.url.split('?')[0] === manifest ? manifest : '');
  if (event.request.mode === 'navigate' && !descriptor && !isProductionShellUrl(event.request)) return;
  if (descriptor && event.clientId) event.waitUntil(navigateInactiveClientToCurrentShell(event.clientId, 'inactive-network-activity'));
  if (shouldBypassServiceWorkerCache(event.request)) return;
  if (isProductionShellUrl(event.request) || descriptor) {
    event.respondWith(handleShellResourceRequest(event, descriptor));
    return;
  }
  const brandingCanonicalUrl = getBrandingCanonicalUrl(event.request);
  if (brandingCanonicalUrl) {
    event.respondWith(handleBrandingAliasRequest(brandingCanonicalUrl));
    return;
  }
  if (isRuntimeImageRequest(event.request)) {
    event.respondWith(handleRuntimeImageRequest(event));
    return;
  }
  const worker = self.GncLiveShellWorker;
  event.respondWith(worker.isImmutableAssetRequest(event.request)
    ? worker.fetchImmutableAsset(event.request) : worker.fetchRuntimeResource(event));
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.keepalive) return;
  if (new URL(event.request.url).origin !== self.location.origin || isIndependentAppRequest(event.request)) return;
  if (event.request.mode === 'navigate') {
    handleProductionFetch(event);
    return;
  }
  if (shouldBypassServiceWorkerCache(event.request)) return;
  // Referrer policy can hide /v2 behind an origin-only referrer. Resolve the
  // actual client before starting any root cache reads/writes for its resources.
  event.respondWith((async () => {
    if (!await belongsToProductionShell(event.clientId)) return fetch(event.request);
    let response;
    handleProductionFetch({
      request: event.request,
      clientId: event.clientId,
      preloadResponse: event.preloadResponse,
      waitUntil: promise => event.waitUntil(promise),
      respondWith: promise => { response = promise; }
    });
    return response || fetch(event.request);
  })());
});
// Only a real notificationclick creates an action; consume once through a same-origin client without storing credentials.
function consumeSuspendNotificationAction(event) {
  if (event.data?.type !== 'GNC_TAKE_SUSPEND_ACTION' || !event.ports?.[0]) return;
  event.waitUntil((async () => {
    let decision = '';
    const client = event.source?.id ? await clients.get(event.source.id) : null;
    const id = String(event.data.approvalId || '');
    if (client && isProductionShellUrl(client.url) && /^[0-9a-f-]{36}$/i.test(id)) {
      const cache = await caches.open('gnc-suspend-notification-actions');
      const key = new URL('./__suspend_action/' + id, self.registration.scope).href;
      const response = await cache.match(key);
      if (response) {
        await cache.delete(key);
        const saved = await response.json();
        if (saved.expiresAt > Date.now() && ['approve','deny'].includes(saved.decision)) decision = saved.decision;
      }
    }
    event.ports[0].postMessage({ decision });
  })());
}
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => Promise.all(clientList.map((client) => {
      if (!client || !isProductionShellUrl(client.url)) return Promise.resolve();
      try { return client.postMessage({ type: 'GNC_RESUBSCRIBE_PUSH' }); } catch (error) { return Promise.resolve(); }
    })))
  );
});

function installedBundle(request,scope,version,build,assets) {
    const url = new URL(request.url || request,scope);
    if (url.origin!==new URL(scope).origin || !/\.m?js$/.test(url.pathname)) return '';
    const params = [...url.searchParams];
    if (params.length && (params.length!==1 || params[0][0]!=='v' ||
        ![version,build].includes(params[0][1]))) return '';
    return assets.find(asset=>new URL(asset,scope).pathname===url.pathname) || '';
}
