function evalReport2DrillAttrs(kind, value, audit = false) {
    return `data-manager-eval2-drill-kind="${escapeHtml(kind)}" data-manager-eval2-drill-value="${escapeHtml(String(value || ''))}"
        ${audit ? 'data-eval2-field-audit' : ''}`;
}

/** @param {object} group @param {object|null} [presentation] @returns {string} */
function renderManagerEvalReport2DrillGroupCard(group, presentation = null) {
    const isBlock = group.kind === 'blockalpha';
    const eyebrow = isBlock ? 'Block Alpha' : 'LocationCode';
    const detail = isBlock
        ? `${group.locationCount} LocationCode${group.locationCount === 1 ? '' : 's'}`
        : `${group.itemCount} ITEMCODE${group.itemCount === 1 ? '' : 's'}`;
    const label = isBlock && /^[A-Z]$/i.test(String(group.value).trim())
        ? String(group.value).trim().toUpperCase() : group.label || group.value || 'Unknown';
    const attrs = evalReport2DrillAttrs(group.kind, group.value, presentation?.audit);
    return `<button type="button" class="manager-eval2-drill-card flex min-h-[92px] w-full items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white p-4 text-left shadow-sm" ${attrs}>
        <span class="min-w-0"><span class="block text-[9px] font-black uppercase tracking-[0.14em] text-emerald-700">${eyebrow}</span>
        <span class="mt-1 block break-words text-xl font-black text-slate-900">${escapeHtml(label)}</span>
        <span class="mt-1 block text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">${escapeHtml(detail)} &bull; ${group.rowCount} row${group.rowCount === 1 ? '' : 's'}</span></span>
        <i class="ph-bold ph-caret-right shrink-0 text-2xl text-[#007a4d]" aria-hidden="true"></i></button>`;
}

/** @param {string} [kind] @param {string} [encodedValue] @returns {boolean} */
function openManagerEvalReport2DrillValue(kind = '', encodedValue = '') {
    if (!['commonname', 'contsize', 'blockalpha', 'locationcode', 'blockrows'].includes(kind)) return false;
    let value = String(encodedValue || '');
    try { value = decodeURIComponent(value); } catch { return false; }
    rememberManagerEvalReport2DrillScroll();
    setEvalReport2DrillValue(kind, value);
    refreshManagerEvalReport2BrowseRegion({ fallbackToFullRender: true });
    queueScrollMainAreaToTop(`manager-eval2:${kind}:${value}`);
    return false;
}

function setEvalReport2DrillValue(kind, value) {
    if (kind === 'commonname') {
        managerEvalReport2SelectedCommonName = value;
        managerEvalReport2SelectedContSize = '';
        managerEvalReport2DrillLevel = 1;
        return;
    }
    if (kind === 'contsize') {
        managerEvalReport2SelectedContSize = value;
        managerEvalReport2DrillLevel = 2;
        return;
    }
    if (kind === 'blockalpha') {
        managerEvalReport2SelectedBlockAlpha = value;
        managerEvalReport2SelectedBlockNumber = '';
        managerEvalReport2SelectedLocationCode = '';
        managerEvalReport2DrillLevel = 1;
        return;
    }
    managerEvalReport2SelectedLocationCode = kind === 'blockrows' ? '' : value;
    managerEvalReport2DrillLevel = 2;
}

/** @param {string} block @param {boolean} [audit] @returns {string} */
function renderEvalReport2BlockRowsButton(block, audit = false) {
    return `<button type="button" class="min-h-[40px] rounded-xl border border-emerald-300 px-4 text-sm font-bold"
        ${evalReport2DrillAttrs('blockrows', block, audit)}>View All Block Rows</button>`;
}
