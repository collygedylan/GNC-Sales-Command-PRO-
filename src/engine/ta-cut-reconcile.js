function quantity(value) {
    const parsed=Number(String(value ?? '').replaceAll(',',''));
    if (value===null || value===undefined || String(value).trim()==='' || !Number.isFinite(parsed)) return null;
    return Math.max(0,parsed);
}

/** @param {object} baseline Durable cut receipt. @param {object} current Fresh ERP quantities.
 * @returns {object|null} Unabsorbed cut and the effective availability, or absent numerical evidence. */
export function reconcileTaCut(baseline,current) {
    const cut=quantity(baseline.cut);
    const initial=quantity(baseline.base_ptravailable);
    const review=quantity(baseline.base_ptrreviewed);
    const available=quantity(current.ptravailable);
    const reviewed=quantity(current.ptrreviewed);
    if ([cut,initial,review,available,reviewed].includes(null)) return null;
    const reviewDelta=Math.max(0,reviewed-review);
    const absorbed=Math.max(0,initial-available-reviewDelta);
    const remaining=Math.max(0,cut-absorbed);
    return {remaining,effective:Math.max(0,available-remaining),badge:remaining ? 'C - '+remaining : ''};
}
