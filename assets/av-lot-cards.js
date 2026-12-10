let avValidPhotosOnly = false;

/** @returns {boolean} Suppresses the default action after toggling current valid-photo membership. */
function toggleAvValidPhotos() {
    avValidPhotosOnly = !avValidPhotosOnly;
    invalidateResolvedViewStateCaches();
    invalidateAvFilterSelectionCaches();
    scheduleAVRender(0, 16, true);
    return false;
}

/** @param {Element} container Mounted AV filter surface. @returns {void} Synchronizes the valid-photo control with the active filter. */
function syncAvValidPhotosButton(container) {
    const button = container.querySelector('#av-valid-photos');
    if (!button) return;
    button.setAttribute('aria-pressed', String(avValidPhotosOnly));
}

function getAvLotGroupSources(row) {
    return row.__canonicalAvLotRows || row.__physicalInventoryRows || [row];
}

function groupAvLotCard(rows, resolve) {
    const display = rows[0];
    const sources = rows.flatMap(getAvLotGroupSources);
    if (sources.length === 1 || !getCanonicalAvLotKey(display)) return display;
    const card = resolve({...display, __canonicalAvLotRows:sources});
    const owner = rows.find(row => canonicalInventoryRowUid(row) === canonicalInventoryRowUid(card));
    return {...card, DOM_ID:owner?.DOM_ID || card.DOM_ID || display.DOM_ID};
}

function getAvDisplayLotGroupKey(row) {
    const table = String(row.SOURCE_TABLE || row.source_table || 'ph_master_inventory').toLowerCase();
    if (table !== 'ph_master_inventory') return row;
    const uid = canonicalInventoryRowUid(row);
    return getCanonicalAvLotKey(row) || (uid ? 'uid:' + uid : row);
}

function indexCanonicalAvLotRows(rows) {
    const groups = new Map();
    for (const row of rows) {
        if (!row) continue;
        const key = getAvDisplayLotGroupKey(row);
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
    }
    return Array.from(groups.values());
}

/** @param {Array<object>} rows Authorized physical inventory rows. @param {Function} [resolve] Exact canonical row resolver. @returns {Array<object>} Display cards keyed by canonical physical lot. */
function collapseCanonicalAvLotRows(rows, resolve = resolveCanonicalInventoryRow) {
    const collapse=()=>indexCanonicalAvLotRows(rows).map(group=>groupAvLotCard(group,resolve));
    const canonical=typeof resolveCanonicalInventoryRow==='function' && resolve===resolveCanonicalInventoryRow;
    return canonical ? getCanonicalDriveProjection(rows,'av-physical-lots',collapse) : collapse();
}


function getAvResolvedCardCacheKey({safeTab,liveCatalogIncomplete,usePreparedSalesRows,preparedIdentity}) {
    return [
        resolvedViewStateEpoch, getCanonicalInventoryRevision(),
        usePreparedSalesRows ? 'prepared-sales-rows' : 'synchronous-sales-rows',
        liveCatalogIncomplete ? 'live-catalog-pending' : 'live-catalog-complete',
        preparedIdentity ? preparedIdentity.signature : '',
        safeTab,
        activeAvOpenTab,
        activeAvHotPriceTab,
        activeAvReserveMode,
        activeAvSalesBucket,
        activeAvPhotoMode,
        avValidPhotosOnly,
        getConfiguredCurrentSeasonCode(),
        String(getConfiguredCurrentSalesYearCode()),
        selectedAvResRep || '',
        selectedAvSalesRepName || '',
        selectedAvRepCustomerKey || '',
        [...selectedAvSeasons].sort().join('|'),
        avHoldFilterMode,
        avGenusSelectionMode,
        [...selectedAvGenusNames].sort().join('|'),
        avContSizeSelectionMode,
        [...selectedAvContSizes].sort().join('|'),
        buildAvColumnFilterStateKey(),
        getRepU3VisibilityScopeKey(),
        getDatasetLoadSignature('master'),
        getDatasetLoadSignature('avOpen'),
        getDatasetLoadSignature('reserves'),
        getDatasetLoadSignature('avHotPriceKeys')
    ].join('::');
}

function applyAvShiftedReportFilter(report) {
    const validPhotosOnly = avValidPhotosOnly || getAvPhotoMode() === 'valid_photos';
    const rows = validPhotosOnly ? report.items.filter(hasValidRowPhoto) : report.items;
    const items = globalThis.GncCustomDriveReports?.booked?.apply(rows) || rows;
    return items===report.items ? report : {...report,items};
}

/** @param {object} [options] AV projection options including prepared sales rows. @returns {object} Current scoped AV rows, filter metadata and completeness. */
function buildResolvedAVBaseState(options = {}) {
    const report = globalThis.GncCustomDriveReports?.av?.projection();
    if (report) return applyAvShiftedReportFilter(report);
    const term = getAvSearchTerm();
    const safeTab = String(activeAVTab || 'open').trim();
    const photoMode = getAvPhotoMode();
    const liveCatalogIncomplete = isAvLiveCatalogIncomplete();
    const exactSearchRows = safeTab === 'open' && liveCatalogIncomplete
        ? getCurrentExactAvSearchHydrationRows() : [];
    const usePreparedSalesRows = !avValidPhotosOnly && photoMode !== 'valid_photos' && safeTab === 'open' && !exactSearchRows.length
        && !!(options && options.usePreparedSalesRows);
    const preparedIdentity = usePreparedSalesRows ? getAvSalesDerivationIdentity(activeAvSalesBucket) : null;
    const projectionKey = getAvResolvedCardCacheKey({safeTab,liveCatalogIncomplete,usePreparedSalesRows,preparedIdentity});
    const cacheKey = JSON.stringify([projectionKey,term,globalThis.GncCustomDriveReports?.booked?.version()]);
    if (avResolvedBaseStateKey === cacheKey && avResolvedBaseStateCache) {
        incrementInternalPerfCounter('viewStateCacheHits');
        return avResolvedBaseStateCache;
    }
    const reusable = avResolvedBaseStateKey && !liveCatalogIncomplete && !avValidPhotosOnly && photoMode==='all'
        && avResolvedBaseStateCache?.projectionKey===projectionKey && !avResolvedBaseStateCache.isPartial;
    const preparedSalesRows = !reusable && usePreparedSalesRows ? getAvSalesRowsForRendering(activeAvSalesBucket, preparedIdentity) : null;
    const exactSalesRows = exactSearchRows.length ? getAvSalesRowsForBucket(activeAvSalesBucket, exactSearchRows) : null;
    const filterBaseItems = reusable ? avResolvedBaseStateCache.filterBaseItems
        : buildAvRawFilterMembership(safeTab,preparedSalesRows || (exactSalesRows ? {rows:exactSalesRows} : null));
    const avFilterState = reusable ? avResolvedBaseStateCache.avFilterState : buildAvSharedFilterState(filterBaseItems);
    let items = avValidPhotosOnly ? avFilterState.filteredItems.filter(hasValidRowPhoto) : avFilterState.filteredItems;
    let needsLotCollapse = avValidPhotosOnly || photoMode === 'valid_photos';
    const searchProfile = isAvCustomerSalesBucket(activeAvSalesBucket) ? 'av_reserves' : 'av_open';
    if (term) items = filterBySearch(items, term, searchProfile);
    if (typeof applyInventoryExcelFilters === 'function') items = applyInventoryExcelFilters('av',items);
    if (!avValidPhotosOnly && term && (!items.length || liveCatalogIncomplete) && safeTab === 'open' && photoMode === 'photos') {
        const matching = findAvPhotoSearchMatches(term, searchProfile);
        if (matching.length) {
            items = items.concat(matching);
            needsLotCollapse = true;
        }
    }
    // The ordinary raw open tab already resolves each lot before filtering.
    if (safeTab === 'open' && needsLotCollapse) items = collapseCanonicalAvLotRows(items);
    items = globalThis.GncCustomDriveReports?.booked?.apply(items) || items;
    avResolvedBaseStateKey = cacheKey;
    avResolvedBaseStateCache = { items, term, filterBaseItems, avFilterState, projectionKey,
        isPartial: liveCatalogIncomplete || !!preparedSalesRows?.partial };
    return avResolvedBaseStateCache;
}

function buildAvRawFilterMembership(tab, prepared) {
    if (avValidPhotosOnly) {
        const rows = getCanonicalValidPhotoRows();
        return isBloomscapesDriveTour() ? scopeSalesRepValidPhotos(rows) : getAvSalesRowsForBucket(activeAvSalesBucket,rows);
    }
    return getAvRawTabItems(tab,prepared ? {salesRows:prepared.rows} : {});
}


function findAvPhotoSearchMatches(term, searchProfile) {
    const extra = getAvNamePhotoSearchRows(term);
    if (!extra.length) return [];
    const eligible = getAvSalesRowsForBucket(activeAvSalesBucket, extra);
    const photos = getAvRawTabItems('open', {salesRows: eligible});
    const filtered = applyAvColumnFiltersToItems(photos).filter(createAvTopFilterPredicate());
    return filterBySearch(filtered, term, searchProfile);
}

function getAvDisplayExportContext(items,term) {
    const projection=avResolvedBaseStateCache;
    if (projection?.items!==items) return buildAVExportContext(items,term);
    return projection.exportContext ||= buildAVExportContext(items,term);
}
function queueAvViewReads() {
    if (activeAVTab === 'open') {
        const openStockDatasetKey = shouldUseRepAvOpenDataset() ? 'avOpen' : 'master';
        if (!isDatasetLoaded(openStockDatasetKey, 'initial')) {
            queueDatasetLoad(openStockDatasetKey, 'initial', isTouchConstrainedDevice() ? 2200 : 900);
        }
    }
    if (activeAVTab === 'reserves' && !isDatasetLoaded('reserves', 'full')) queueDatasetLoad('reserves', 'full', isTouchConstrainedDevice() ? 2200 : 900);
    if (shouldPrepareAvRepCustomerFilterData()) {
        if (!isDatasetLoaded('reserves', 'full')) queueDatasetLoad('reserves', 'full', isTouchConstrainedDevice() ? 2200 : 900);
        if (!isDatasetLoaded('customerRepMap', 'full')) queueDatasetLoad('customerRepMap', 'full', isTouchConstrainedDevice() ? 2200 : 900);
    }
}

function renderEmptyAvInventory(container, crumb, avState, warm) {
    const { term } = avState;
    if (avState.isPartial && !warm) {
        updateAVExportButton(0);
        renderAvPhotoOutreachPanel([]);
        setContainerHtmlWithSignature(container,
            '<div class="p-8 text-center text-gray-400" role="status">Loading latest AV rows…</div>',
            `av-preparing|${activeAvSalesBucket}|${activeAvPhotoMode}|${term}`);
        crumb.innerText = 'Loading AV inventory';
        return;
    }
    const bucketOption = getAvSalesBucketOption();
    const bucketLabel = bucketOption.emptyLabel || String(bucketOption.label || 'AV rows').toLowerCase();
    const emptyLabel = avState.reportLabel || (getAvPhotoMode() === 'photos' ? `${bucketLabel} with photos` : bucketLabel);
    updateAVExportButton(0);
    renderAvPhotoOutreachPanel([]);
    const emptySignature = buildRowsRenderSignature(`av-empty|${activeAvSalesBucket}|${activeAvPhotoMode}|${term}|${emptyLabel}`, []);
    setContainerHtmlWithSignature(container, `<div class="p-8 text-center text-gray-400">${['valid_photos','photos'].includes(getAvPhotoMode()) ? 'No rows with valid photos match your search.' : `No ${esc(emptyLabel)} found.`}</div>`, emptySignature);
    crumb.innerText = term.length > 0 ? 'Search Results (0)' : `No ${avState.reportLabel || getAvSalesBucketLabel()} rows`;
}

function renderOpenAvInventory(container, crumb, items, term, avState) {
    const sourceView = getAvPhotoMode() === 'photos' ? 'av-photo' : 'av';
    const openExportContext = getAvDisplayExportContext(items,term);
    const openRows = openExportContext.rows;
    const bucketLabel = avState.reportLabel || getAvSalesBucketLabel();
    const crumbText = formatAvReadySummary(bucketLabel, openRows.length);
    renderAvPhotoOutreachPanel(avState.isPartial ? [] : openRows);
    const pageKey = buildAVBrowsePageKey(`av-open|${sourceView}|${activeAvSalesBucket}|${activeAvPhotoMode}|${term}|${crumbText}`, openRows);
    const browsePage = getClientBrowsePage('av', pageKey, openRows);
    const pageFooter = renderClientBrowsePageFooter('av', browsePage.key, openRows.length, browsePage);
    if (getAvPhotoMode() !== 'valid_photos' && shouldUseChunkedAVOpenRender(browsePage.rows)) {
        renderAVOpenCardsChunked(container, crumb, browsePage.rows, sourceView, crumbText, pageFooter, {
            firstPreviewCardSync: avState.isPartial === true
        });
        return;
    }
    crumb.innerText = crumbText;
    const renderSignature = buildRowsRenderSignature(pageKey, browsePage.rows, ['CAV_HOT_PRICE','CAV_ITEMCODE','CAV_HOT_PRICE_MATCH_KEY','AV_RESERVE_CUSTOMER_PREVIEW','AV_RESERVE_QTY_TOTAL']);
    setContainerHtmlWithSignature(container, `${browsePage.rows.map((i, rowIndex) => generateCard(i, sourceView, 'status-teal', { rowIndex })).join('')}${pageFooter}`, `${renderSignature}:page:${browsePage.pageIndex}`);
    scheduleDeferredCardPhotoHydration(container);
}

function renderReserveAvInventory(container, crumb, items, term) {
    const reserveRows = getAvDisplayExportContext(items,term).rows;
    const crumbText = activeAvReserveMode === 'photos'
        ? (term.length > 0 ? `Search Results (${reserveRows.length})` : `Reserve Location Photos (${reserveRows.length} items)`)
        : (term.length > 0 ? `Search Results (${reserveRows.length})` : `All Reserve Locations (${reserveRows.length} items)`);
    const reserveSourceView = 'av';
    const pageKey = buildAVBrowsePageKey(`av-reserves|${reserveSourceView}|${activeAvReserveMode}|${term}|${crumbText}`, reserveRows);
    const reserveBrowsePage = getClientBrowsePage('av', pageKey, reserveRows);
    const reservePageFooter = renderClientBrowsePageFooter('av', reserveBrowsePage.key, reserveRows.length, reserveBrowsePage);
    renderAvPhotoOutreachPanel([]);
    if (shouldUseChunkedAVOpenRender(reserveBrowsePage.rows)) {
        renderAVOpenCardsChunked(container, crumb, reserveBrowsePage.rows, reserveSourceView, crumbText, reservePageFooter);
        return;
    }
    crumb.innerText = crumbText;
    const renderSignature = buildRowsRenderSignature(pageKey, reserveBrowsePage.rows, ['ITEMCODE','LOTCODE','LOCATIONCODE','AV_RESERVE_CUSTOMER_PREVIEW','AV_RESERVE_SALESREP_PREVIEW','AV_RESERVE_ROW_COUNT','AV_RESERVE_CUSTOMER_COUNT']);
    setContainerHtmlWithSignature(container, `${reserveBrowsePage.rows.map((item, rowIndex) => generateCard(item, reserveSourceView, 'status-teal', { rowIndex })).join('')}${reservePageFooter}`, `${renderSignature}:page:${reserveBrowsePage.pageIndex}`);
    scheduleDeferredCardPhotoHydration(container);
}

/** @param {string} farm Warm authorized farm code. @returns {void} Schedules the existing AV derivation for that farm. */
function prepareBloomscapesFarmAvBrowse(farm) {
    if (usesScopedProductionSoc() || !window.AgMetricAvDerivedRows || !window.BloomscapesBatteryGovernor?.canPrewarm()) return;
    const owner=getSupabaseReadIdentityScope();
    const prepare=()=>{
        if (document.hidden || getCurrentVisibleViewId()==='av' || farm!==getBloomscapesFarm()
            || owner!==getSupabaseReadIdentityScope() || !canRenderWarmAvInventory()) return;
        getAvSalesRowsForRendering(activeAvSalesBucket);
    };
    if (typeof requestIdleCallback==='function') requestIdleCallback(prepare,{timeout:3000});
    else setTimeout(prepare,250);
}
function hasPreparedWarmAvRows() {
    const service=window.AgMetricAvDerivedRows;
    if (!service) return false;
    const identity=getAvSalesDerivationIdentity(activeAvSalesBucket);
    return service.peek(identity.key,identity.scope)?.sourceKey===identity.sourceKey;
}

/** @returns {void} Paints the currently authorized AV view and its active filters. */
function renderAV() {
    const container = document.getElementById('av-content');
    const crumb = document.getElementById('av-crumb');
    const prior = container?.__avPendingChunk;
    if (prior) prior.retained = false;
    else cancelChunkRenderWorkForView('av');
    try {
        const warm = canRenderWarmAvInventory();
        if (ensureViewDataForRender('av')) return;
        applyRepScopedAvState();
        syncAvSecondaryTabs();
        ensureAvDefaultSeasonSelection();
        queueAvViewReads();
        const avState = getCurrentAVBaseItems({usePreparedSalesRows: activeAVTab === 'open'
            && (!warm || usesScopedProductionSoc() || hasPreparedWarmAvRows())});
        const { items, term, filterBaseItems, avFilterState } = avState;
        renderAvTopControls(filterBaseItems ?? [], avFilterState);
        if (!items.length) {
            return renderEmptyAvInventory(container, crumb, avState, warm);
        }
        updateAVExportButton(avState.isPartial ? 0 : getAVVisibleExportCount(items));
        if (activeAVTab === 'open') return renderOpenAvInventory(container, crumb, items, term, avState);
        renderReserveAvInventory(container, crumb, items, term);
    } finally {
        if (prior && container.__avPendingChunk === prior && !prior.retained) {
            if (prior.token === avRenderChunkToken) cancelChunkRenderWorkForView('av');
            delete container.__avPendingChunk;
        }
    }
}

/** @param {object} context Authorized AV result window and continuation marker. @returns {IntersectionObserver} Observer owned by that window. */
function mountAvScrollPage(context) {
    const {container,marker}=context;
    const edge=document.createElement('div');
    edge.dataset.avPageEdge='';
    edge.setAttribute('aria-hidden','true');
    marker.replaceWith(edge);
    return newAvScrollObserver(edge,{...context,container,edge});
}

function newAvScrollObserver(edge,context) {
    const observer=new IntersectionObserver(entries=>{
        if (entries.some(entry=>entry.isIntersecting)) queueAvScrollBatch(context);
    },{root:getMainAreaScrollTarget(),rootMargin:'900px'});
    observer.observe(edge);
    return observer;
}

function queueAvScrollBatch(context) {
    const {rows,state}=context;
    if (state.loading || !isAvScrollBatchCurrent(context)) return;
    state.loading=true;
    const end=getAvCardWindowEnd(rows.length,state.index);
    requestAnimationFrame(()=>paintAvScrollBatch(context,end,''));
}

function isAvScrollBatchCurrent({container,edge,state}) {
    return container._avCardWindow===state && edge.isConnected && getCurrentVisibleViewId()==='av';
}
function paintAvScrollBatch(context,end,markup) {
    const {container,edge,rows,sourceView,state}=context;
    if (!isAvScrollBatchCurrent(context)) {
        state.loading=false;
        return;
    }
    const sliceEnd=Math.min(end,state.index+4);
    for (;state.index<sliceEnd;state.index++) {
        markup+=generateCard(rows[state.index],sourceView,'status-teal',{rowIndex:state.index});
    }
    if (state.index<end) {
        requestAnimationFrame(()=>paintAvScrollBatch(context,end,markup));
        return;
    }
    edge.insertAdjacentHTML('beforebegin',markup);
    container.dataset.avWindowCount=String(state.index);
    state.loading=false;
    refreshCartButtons(rows.slice(0,state.index).map(row=>row.DOM_ID));
    scheduleDeferredCardPhotoHydration(container);
    state.observer.disconnect();
    if (state.index>=rows.length) edge.remove();
    else state.observer.observe(edge);
}
