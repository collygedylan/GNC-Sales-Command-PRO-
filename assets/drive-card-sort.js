const driveCardNaturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const driveCardItemOrder = new Intl.Collator(undefined, { sensitivity: 'base' }).compare;

/** @param {*} value @returns {number|null} */
function driveCardSortNumber(value) {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function driveCardYearPrefix(value) {
    const match = String(value ?? '').trim().match(/^(\d{4}|\d{2})(?=\D|$)/);
    if (!match) return null;
    return Number(match[0]) + (match[0].length === 2 ? 2000 : 0);
}

/** @param {object} row @returns {number} */
function driveCardSalesYear(row) {
    const raw = [row.salesyear, row.SALESYEAR, row.saleyear, row.SALEYEAR];
    const direct = raw.map(driveCardSortNumber).find(value => Number.isInteger(value) && value >= 0 && value <= 9999);
    if (direct !== undefined) return direct < 100 ? 2000 + direct : direct;
    return [row.lotcode, row.LOTCODE, row.season, row.SEASON].map(driveCardYearPrefix).find(year => year !== null) ?? null;
}

/** @param {object} row @returns {number} */
function driveCardPriority(row) {
    return [row.priority, row.PRIORITY, row.pri, row.PRI].map(driveCardSortNumber).find(value => value !== null) ?? null;
}

function driveSeasonSortFacts(row) {
    return {
        row, year: driveCardSalesYear(row) ?? Infinity, priority: driveCardPriority(row) ?? Infinity,
        location: String(row.locationcode ?? row.LOCATIONCODE ?? ''),
        item: String(row.itemcode ?? row.ITEMCODE ?? '')
    };
}

function sortDriveSeasonCards(rows) {
    return rows.map(driveSeasonSortFacts).sort((a, b) => a.year - b.year || a.priority - b.priority
        || driveCardNaturalOrder(a.location, b.location) || driveCardItemOrder(a.item, b.item))
        .map(entry => entry.row);
}

function driveHasSpecificDrill(value) {
    return !!value && String(value).toLowerCase() !== 'all' && !isDriveDrillAllValue(value);
}

/** @param {object} [reportFilters] @returns {boolean} */
function driveHasSeasonCardSort(reportFilters = {}) {
    const { filters } = getInventoryExcelState('drive');
    const size = driveHasSpecificDrill(selectedDriveSize) || driveHasSpecificDrill(driveQuickFilterSize)
        || driveContSizeSelectionMode !== 'all' || !!filters.contsize || !!driveColumnFilters.CONTSIZE || !!reportFilters.CONTSIZE;
    const season = driveHasSpecificDrill(selectedDriveSeason) || !areAllDriveSeasonsSelected()
        || !!filters.season || !!filters.stock || !!driveColumnFilters.SEASON || !!reportFilters.SEASON;
    return size && season;
}

/** @param {Array<object>} rows @param {Function} [fallback] @returns {Array<object>} */
function sortDriveCardsForActiveFilters(rows, fallback = sortDriveCardItems) {
    return driveHasSeasonCardSort() ? sortDriveSeasonCards(rows) : fallback(rows);
}

/** @returns {string} Current Table Management season, with the app's cold-start default. */
function inventoryActiveSeason() {
    const configured = typeof getConfiguredCurrentSeasonCode === 'function' ? getConfiguredCurrentSeasonCode() : '';
    return String(configured ?? '').trim().toUpperCase() === 'S1' ? 'S1' : 'F1';
}

/** @param {unknown} value Raw season or qualified lot. @returns {string} Presentation key only. */
function inventoryBucketCode(value) {
    const raw = String(value ?? '').trim().toUpperCase();
    return raw.replace(/^(?:\d{2}|\d{4})\s*[.\-_]\s*(?=\S)/, '');
}

/** @param {object} row Physical inventory row. @returns {string} Season without changing the lot code. */
function inventoryRowBucket(row) {
    return inventoryBucketCode(row.SEASON || row.season) || inventoryBucketCode(row.LOTCODE || row.lotcode) || 'UNKNOWN';
}

/** @returns {function} Comparator for a single render, including year-qualified lots and custom codes. */
function inventoryBucketComparator() {
    const current = inventoryActiveSeason();
    const order = ['ALL', current, current === 'F1' ? 'S1' : 'F1', 'U1', 'U2', 'U3', 'X', 'Y', 'Z'];
    const rank = new Map(order.map((value, index) => [value, index]));
    const natural = new Intl.Collator('en', {numeric:true, sensitivity:'base'}).compare;
    return (left, right) => {
        const a = inventoryBucketCode(left);
        const b = inventoryBucketCode(right);
        const delta = (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length);
        return delta || natural(a, b) || natural(left, right) || (left < right ? -1 : left > right ? 1 : 0);
    };
}

/** @param {object[]} rows Ordered physical cards. @returns {object[]} Stable season sections retaining each card once. */
function inventorySeasonSections(rows) {
    const groups = groupDriveBrowseRows(rows, inventoryRowBucket, inventoryBucketComparator());
    return groups.length < 2 ? rows : groups.flatMap(([, members]) => members);
}

/** @param {object[]} items Authorized cards. @param {string} term Search query.
 * @param {object|null} projection Current AV result. @param {string} season Active season or empty for reserves.
 * @returns {object} AV presentation using the existing projection cache. */
function orderedAvSeasonContext(items, term, projection, season) {
    if (projection?.items === items && projection.exportContext?.seasonOrder === season) return projection.exportContext;
    const context = buildAVExportContext(items, term);
    const rows = season ? inventorySeasonSections(context.rows) : context.rows;
    const display = {...context, rows, seasonOrder:season};
    if (projection?.items === items) projection.exportContext = display;
    return display;
}
