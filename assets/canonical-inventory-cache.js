// Derived inventory reads are owned by one authenticated snapshot. Row generations
// outlive projection eviction so an exact edit keeps unrelated hydration warm.
let canonicalBrowseRevision = 0;
let canonicalBrowseCache = null;
const stalePreparedDriveRows = new WeakSet();

/** @param {Array} rows Drive source. @returns {boolean} Current preparation. */
function canonicalPreparedDriveIsCurrent(rows) {
    return !stalePreparedDriveRows.has(rows);
}

function canonicalReadSources() {
    if (typeof fullInventory === 'undefined' || typeof getSupabaseReadIdentityScope !== 'function'
        || typeof getManagerAssignedColumnState !== 'function') return null;
    const state = getManagerAssignedColumnState();
    return [getSupabaseReadIdentityScope(), fullInventory, fullInventory.length, state.locationSalesNotes,
        state.noteScope, state.defaultOwnersByCode, state.dataEpoch,
        typeof warehouseAssignedItemsInventory === 'undefined' ? null : warehouseAssignedItemsInventory,
        typeof requestsInventory === 'undefined' ? null : requestsInventory,
        typeof suspendTagInventory === 'undefined' ? null : suspendTagInventory,
        typeof appAccessSnapshotState === 'undefined' ? null : appAccessSnapshotState.snapshot?.dataPermissionVersion,
        typeof socInventory === 'undefined' ? null : socInventory,
        state.photoGeneration];
}

/** @param {object} cache Active snapshot. @returns {void} Drop only revision-bound projections and parked callbacks. */
function advanceCanonicalBrowseRevision(cache) {
    cache.revision = ++canonicalBrowseRevision;
    cache.projections = new WeakMap();
    cache.parkedWindows = new WeakMap();
}

/** @returns {WeakMap|undefined} Hidden card options scoped to the current revision. */
function canonicalParkedWindows() {
    return currentCanonicalBrowseCache()?.parkedWindows;
}

/** @returns {object|null} Current scoped inventory. */
function currentCanonicalBrowseCache() {
    const sources = canonicalReadSources();
    if (!sources) return null;
    if (canonicalBrowseCache && sources.every((source, i) => source === canonicalBrowseCache.sources[i])) return canonicalBrowseCache;
    canonicalBrowseCache = { sources, rows: new WeakMap(),
        groups: new Map(), ownerRows: new WeakMap() };
    advanceCanonicalBrowseRevision(canonicalBrowseCache);
    return canonicalBrowseCache;
}

/** @returns {number} Active generation. */
function getCanonicalInventoryRevision() {
    return currentCanonicalBrowseCache()?.revision || 0;
}

function canonicalReadLocation(row) {
    const code = String(row?.ITEMCODE ?? row?.itemcode ?? '').trim().toUpperCase();
    const location = String(row?.LOCATIONCODE ?? row?.locationcode ?? '').trim().toUpperCase();
    return code && location ? JSON.stringify([code, location]) : '';
}

/** @param {object} cache Snapshot. @param {string} group Physical location.
 * @returns {void} Invalidate derived rows before reusing a generation number. */
function advanceCanonicalLocation(cache,group) {
    if (cache.groups.size >= 4000 && !cache.groups.has(group)) {
        cache.groups.clear();
        cache.rows = new WeakMap();
    }
    cache.groups.set(group,(cache.groups.get(group) || 0)+1);
}

/** @param {Array} rows Edited records. @returns {void} Invalidate projections. */
function dirtyCanonicalInventoryRows(rows) {
    const cache = canonicalBrowseCache;
    if (!cache) return;
    for (const row of rows) {
        if (!row) continue;
        const group = canonicalReadLocation(row);
        if (group) advanceCanonicalLocation(cache,group);
        cache.rows.delete(row);
        cache.ownerRows.delete(row);
        row._reportMaskYear = undefined;
        row._searchKey = undefined;
        if (row._searchProfileValues) row._searchProfileValues = {};
        if (row._searchProfileWordStarts) row._searchProfileWordStarts = {};
    }
    stalePreparedDriveRows.add(cache.sources[1]);
    cache.sources[2] = cache.sources[1].length;
    cache.sources[cache.sources.length - 1] = getManagerAssignedColumnState().photoGeneration;
    advanceCanonicalBrowseRevision(cache);
}

/** @param {Array} collection Source. @param {Array} rows Edited rows. @returns {void} Invalidate affected rows. */
function dirtyCanonicalCollectionRows(collection, rows) {
    if (!canonicalBrowseCache) return;
    if (collection === fullInventory || collection === avOpenInventory || collection === requestsInventory || collection === suspendTagInventory) {
        dirtyCanonicalInventoryRows(rows);
    }
}

/** @param {Array} rows Source. @param {string} key Filter. @param {Function} build Resolver. @returns {*} Scoped result. */
function getCanonicalDriveProjection(rows, key, build) {
    const cache = currentCanonicalBrowseCache();
    if (!cache || !Array.isArray(rows)) return build();
    let entries = cache.projections.get(rows);
    if (!entries) cache.projections.set(rows, entries = new Map());
    if (entries.has(key)) return entries.get(key);
    const value = build();
    if (entries.size >= 24) entries.delete(entries.keys().next().value);
    entries.set(key, value);
    return value;
}

const inventoryDisplayKeys = new Set([
    'commonname','common_name','botanicalname','reversecommon','itemspec','spec',
    'av_note','locationnote','salesnote','sales_note','location_note'
].flatMap(key => [key,key.toUpperCase()]));
const inventoryTextRepairs = new Map([
    ['\x91','\u2019'],['\x92','\u2019'],['\x93','\u201c'],['\x94','\u201d'],
    ['\x96','\u2013'],['\x97','\u2014'],['\x99','\u2122'],['\u00c2\u00ae','\u00ae'],
    ['\u00c2\u00b0','\u00b0'],['\u00e2\u201e\u00a2','\u2122'],['\u00e2\x84\u00a2','\u2122']
]);
const inventoryTextMarker = /\\['"]|[\x91-\x94\x96\x97\x99]|\u00c2[\u00ae\u00b0]|\u00e2[\u201e\x84]\u00a2/;
const inventoryTextPattern = new RegExp(inventoryTextMarker.source,'g');

/** @param {string} field Projected key. @returns {boolean} Display-only field. */
function isInventoryDisplayField(field) {
    return inventoryDisplayKeys.has(field);
}

/** @param {*} value Stored field. @returns {*} Display value without changing URLs or guessing lost characters. */
function normalizeInventoryText(value) {
    if (typeof value !== 'string' || !inventoryTextMarker.test(value) || /^https?:\/\//i.test(value)) return value;
    return value.replace(inventoryTextPattern, token => inventoryTextRepairs.get(token) ?? token[1]);
}

/** @param {object} display Fresh evidence projection before draft overlay. @returns {object} Display row. */
function normalizeInventoryDisplay(display) {
    for (const key of inventoryDisplayKeys) {
        if (Object.hasOwn(display,key)) display[key] = normalizeInventoryText(display[key]);
    }
    return display;
}

function canRetainCanonicalEvidence(notes) {
    return !notes?.some(note => note.PHOTO_LINK || note.photo_link || note.SAVED_PHOTO_LINK || note.saved_photo_link
        || note.PHOTOS?.length || note.photos?.length || note.PHOTO_URL || note.photo_url);
}

/** @param {object} row Source. @param {object} target Master. @param {Array} notes Evidence. @param {Function} build Resolver. @returns {*} Canonical record. */
function readCanonicalInventoryBase(row, target, notes, build) {
    const cache = currentCanonicalBrowseCache();
    if (!cache || row !== target || !canRetainCanonicalEvidence(notes)) return normalizeInventoryDisplay(build());
    const group = canonicalReadLocation(target);
    const generation = cache.groups.get(group);
    const prior = cache.rows.get(row);
    if (prior?.target === target && prior.notes === notes && prior.group === group && prior.generation === generation) return prior.value;
    const value = normalizeInventoryDisplay(build());
    cache.rows.set(row, { target, notes, group, generation, value });
    return value;
}

/** @param {object} row Source. @param {object} index Directory. @param {Function} build Resolver. @returns {*} Owner. */
function readCanonicalAssignedOwner(row, index, build) {
    const cache = currentCanonicalBrowseCache();
    if (!cache) return build();
    const group = canonicalReadLocation(row);
    const block = row.blockalpha ?? row.BLOCKALPHA;
    const prior = cache.ownerRows.get(row);
    if (prior?.index === index && prior.group === group && prior.block === block) return prior.owner;
    const owner = build();
    cache.ownerRows.set(row, { index, group, block, owner });
    return owner;
}

/** @param {object} data Authorized consolidation result. @returns {object} In-memory projection retaining the original rows. */
function inventoryConsolidationProjection(data) {
    return {
        rows: Array.isArray(data.rows) ? data.rows : [],
        currentSalesYear: Number(data.currentSalesYear) || null
    };
}
