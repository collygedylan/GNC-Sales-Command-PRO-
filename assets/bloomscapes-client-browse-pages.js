const CLIENT_BROWSE_PAGE_SIZE = BLOOMSCAPES_LIST_PAGE_SIZE;
const clientBrowsePageCounts = new Map();
const CLIENT_BROWSE_PAGE_KEY_CACHE_LIMIT = 12;
const clientBrowsePageKeyCache = new Map();
const clientBrowsePageKeyCacheOrder = [];
let clientBrowsePageKeyCacheEntryCount = 0;
let clientBrowsePageKeyCacheIdentityKey = null;
function clearClientBrowsePageKeyCache(identityKey = '') {
    clientBrowsePageKeyCache.clear();
    clientBrowsePageKeyCacheOrder.length = 0;
    clientBrowsePageKeyCacheEntryCount = 0;
    clientBrowsePageKeyCacheIdentityKey = String(identityKey);
}
function getClientBrowsePageKey(view = '', key = '') {
    const safeView = String(view || '').trim();
    const identityKey = String(typeof getSupabaseReadIdentityScope === 'function' ? getSupabaseReadIdentityScope() : '');
    if (clientBrowsePageKeyCacheIdentityKey !== identityKey) clearClientBrowsePageKeyCache(identityKey);
    const sourceKey = String(key || '').trim();
    let viewCache = clientBrowsePageKeyCache.get(safeView);
    if (viewCache?.has(sourceKey)) return viewCache.get(sourceKey);
    const pageKey = `${safeView}:${buildRowsRenderSignature(`browse:${safeView}`, [{ UNIQUE_ID: `${identityKey}:${sourceKey}` }])}`;
    while (clientBrowsePageKeyCacheEntryCount >= CLIENT_BROWSE_PAGE_KEY_CACHE_LIMIT) {
        const oldest = clientBrowsePageKeyCacheOrder.shift();
        if (!oldest) break;
        const oldestViewCache = clientBrowsePageKeyCache.get(oldest.view);
        if (oldestViewCache?.delete(oldest.sourceKey)) clientBrowsePageKeyCacheEntryCount--;
        if (oldestViewCache && !oldestViewCache.size) clientBrowsePageKeyCache.delete(oldest.view);
    }
    viewCache = clientBrowsePageKeyCache.get(safeView);
    if (!viewCache) {
        viewCache = new Map();
        clientBrowsePageKeyCache.set(safeView, viewCache);
    }
    viewCache.set(sourceKey, pageKey);
    clientBrowsePageKeyCacheOrder.push({ view: safeView, sourceKey });
    clientBrowsePageKeyCacheEntryCount++;
    return pageKey;
}
/**
 * @param {string} view Selected view identifier.
 * @param {string} key View or filter key.
 * @param {Array|null} rows Rows supplied for projection.
 * @param {number} limit Maximum rows per page.
 * @returns {object} Page bounds and visible rows for this view.
 */
function getClientBrowsePage(view = '', key = '', rows = [], limit = CLIENT_BROWSE_PAGE_SIZE) {
    const safeView = String(view || '').trim();
    const safeKey = getClientBrowsePageKey(safeView, key);
    const safeRows = Array.isArray(rows) ? rows : [];
    const page = bloomscapesListWindow(safeRows,clientBrowsePageCounts.get(safeKey),limit);
    const end = page.start + page.rows.length;
    return {key:safeKey,pageIndex:page.index,pageCount:page.pages,start:page.start,end,
        visibleCount:end,rows:safeRows.slice(0,end),pageSize:page.limit};
}
/**
 * @param {string} view Selected view identifier.
 * @param {string} key View or filter key.
 * @param {number} total Total matching rows.
 * @param {object} page Current page bounds.
 * @returns {string} Continuation edge markup for the current page.
 */
function renderClientBrowsePageFooter(view = '', key = '', total = 0, page = {}) {
    if (page.end >= total) return '';
    const identity = encodeURIComponent(JSON.stringify([view,key]));
    return '<bloomscapes-page-edge data-page="client-browse" data-key="'+identity+'"></bloomscapes-page-edge>';
}

/**
 * @param {string} identity Mounted continuation edge key.
 * @returns {void} Advances the visible page for its matching edge.
 */
function advanceClientBrowseEdge(identity) {
    const [view,key] = JSON.parse(decodeURIComponent(identity));
    loadMoreClientBrowseRows(view,key);
}

function loadMoreClientBrowseRows(view = '', key = '', direction = 1) {
    const safeView = String(view || '').trim();
    const safeKey = String(key || '').trim();
    const pageIndex = Math.floor(Number(clientBrowsePageCounts.get(safeKey)) || 0);
    clientBrowsePageCounts.set(safeKey, Math.max(0, pageIndex + (Number(direction) < 0 ? -1 : 1)));
    while (clientBrowsePageCounts.size > 24) clientBrowsePageCounts.delete(clientBrowsePageCounts.keys().next().value);
    const render = {av:()=>scheduleAVRender(0),drive:()=>scheduleDriveFilterRender(0,32,true),
        request:()=>scheduleRequestRender(0,44,true),docks:()=>scheduleDocksRender(0)};
    if (Object.hasOwn(render,safeView)) render[safeView]();
    return false;
}

/** @param {string} crumbText Queue title. @param {Array} items Complete ordered selection.
 * @param {string} renderKey Render context. @param {string} membershipKey Source generation.
 * @returns {object} Shared Pending and Suspend display plan. */
function windowRequestPlan(crumbText,items,renderKey,membershipKey) {
    const signature = renderKey + ':source:' + membershipKey;
    const key = getClientBrowsePageKey('request',signature);
    const pageIndex = Math.min(Math.floor((items.length-1)/80),clientBrowsePageCounts.get(key) || 0);
    const end = Math.min(items.length,(pageIndex+1)*80);
    const edge = renderClientBrowsePageFooter('request',key,items.length,{end});
    return {
        empty:false,crumbText,items,rows:items.slice(0,end),pageIndex,renderKey,
        renderSignature:signature+':visible:'+end,
        footerMarkup:edge ? '<div class="browse-page-footer">'+edge+'</div>' : ''
    };
}
