/** @param {string} safeTab Authorized inventory review tab. @returns {string} Inventory review markup. */
function renderInventoryReviewPanel(safeTab) {
    const loaded = typeof isDatasetLoaded === 'function' ? (isDatasetLoaded('inventoryEditRequests', 'initial') || isDatasetLoaded('inventoryEditRequests', 'full')) : true;
    if (!loaded) {
        ensureInventoryEditRequestsLoadedForShearListCatchup(false).then(() => {
            markViewDirty('managers');
            if (isViewVisible('managers')) scheduleManagersRender(true);
        }).catch((error) => console.warn('Inventory checks approval load failed', error));
    }
    const rows = getInventoryEditManagerApprovalRecords({ excludeShear: true });
    scheduleManagerApprovalLiveRefresh(rows.length ? MANAGER_APPROVAL_LIVE_REFRESH_MS : 900);
    const label = getManagerApprovalTabLabel(safeTab);
    const cardsHtml = rows.length
        ? rows.map((row) => renderInventoryEditMockOfficeCard(row, { compact: true })).join('')
        : `<div class="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-[12px] font-semibold text-slate-400">${loaded ? `No ${esc(label)} rows waiting for Dylan review.` : `Loading ${esc(label)} rows...`}</div>`;
    return `<div class="space-y-3">
        <div class="rounded-xl border border-emerald-100 bg-white px-3 py-2.5 shadow-sm">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <div class="text-[9px] font-black uppercase tracking-[0.16em] text-[#007a4d]">Dylan Review</div>
                    <div class="mt-0.5 text-lg font-black text-slate-900">${esc(label)}</div>
                    <div class="mt-0.5 text-[11px] font-semibold text-slate-500">${rows.length} row${rows.length === 1 ? '' : 's'} waiting for approval to ${isShearApproval ? 'the Shear List' : 'Office'}.</div>
                </div>
                <span class="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-emerald-700">Live</span>
            </div>
        </div>
        <div id="manager-approval-list" class="space-y-3">${cardsHtml}</div>
    </div>`;
}
