export const nurseryFlagColors = Object.freeze({
    Orange:'#ffae62', Green:'#8de5a1', 'Yellow and black':'#f6d543', Blue:'#90c5ff',
    White:'#ffffff', Red:'#ff9999', 'Blue and white polka dots':'#a8d2ff',
    Yellow:'#fff197', Purple:'#dbb3ff',
});

// The nursery crop sequence places the three U crops before the F1 and S1 sales crops.
const seasonOrder = ['U1','U2','U3','F1','S1'];
const upgradeColors = {U1:'Blue and white polka dots', U2:'Yellow', U3:'Purple'};
const shearColors = {UNSHEARED:'Blue', SHEARED_NEW_GROWTH:'White', SHEARED:'Red'};
const legacyStages = {SHEARED_FLUSHING:'SHEARED_NEW_GROWTH',SHEARED:'SHEARED'};
const shearMarkers = {'#?':'UNSHEARED', '#G':'SHEARED_NEW_GROWTH', '#V':'SHEARED'};

function seasonCode(value) {
    const code = String(value ?? '').trim().toUpperCase().replace(/^(?:\d{2}|\d{4})\s*\.\s*/, '');
    return code === 'S' || code === 'F' ? code + '1' : code;
}

function salesYear(value) {
    const code = String(value ?? '').trim().replace(/\.0+$/,'');
    if (/^\d{4}$/.test(code)) return Number(code);
    return /^\d{1,2}$/.test(code) && Number(code) > 0 ? 2000 + Number(code) : NaN;
}

function isShift(row) {
    return [row.shift,row.desigitem ?? row.DESIGITEM,row.desigloc ?? row.DESIGLOC]
        .some(value => value === true || /(?:^|\W)(?:SHIFT|SHFT)(?:\W|$)/i.test(String(value ?? '')));
}

/** @param {object} row Physical inventory row. @param {object} settings Active seasonCode and salesYear.
 * @returns {string} Default flag, or an empty string if a manual color is required. */
export function resolveNurseryFlagColor(row, settings) {
    const season = seasonCode(row.season ?? row.SEASON);
    if (season === 'X') return 'Orange';
    if (season === 'Y') return 'Green';
    if (!(salesYear(row.salesYear ?? row.saleyear ?? row.SALEYEAR ?? row.SALESYEAR) <= salesYear(settings.salesYear))) return '';
    if (isShift(row)) return 'Yellow and black';
    const rank = seasonOrder.indexOf(season);
    if (rank < 0 || rank > seasonOrder.indexOf(seasonCode(settings.seasonCode))) return '';
    const shear = row.shear_status ?? row.SHEAR_STATUS;
    const marker = String(row.desigitem ?? row.DESIGITEM ?? '').trim().toUpperCase();
    const stage = row.shear_stage ?? row.SHEAR_STAGE ?? legacyStages[shear] ?? shearMarkers[marker] ?? 'UNSHEARED';
    return upgradeColors[season] ?? shearColors[stage] ?? '';
}

/** @param {object} row Canonical Drive row. @returns {string} Exact physical inventory UID. */
export function driveFlagRowId(row) {
    return String(row.unique_id ?? row.UNIQUE_ID ?? '').trim();
}

/** @param {object} flags Persisted row metadata. @param {string} selection Drive flag filter.
 * @returns {boolean} Whether this row is in the requested cohort. */
export function matchesNurseryFlag(flags, selection) {
    if (!selection) return true;
    if (selection === 'ta') return flags?.ta_list_queued === true;
    const color = flags?.dead_pulled_flag_color;
    return Object.hasOwn(nurseryFlagColors,color) && (selection === 'flagged' || color === selection);
}
