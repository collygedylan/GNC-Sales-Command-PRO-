const inventoryLayoutTargets = new WeakMap();
const viewLayoutState = {viewLayout: 'card'};
const viewLayoutStorageKey = 'agmetric.viewLayout';

function viewLayoutApply(mode, persist) {
    const state = viewLayoutState;
    state.viewLayout = mode;
    document.documentElement.dataset.viewLayout = state.viewLayout;
    if (!persist) return;
    try {
        window.localStorage.setItem(viewLayoutStorageKey, mode);
    } catch (error) {
        if (!(error instanceof DOMException)) throw error;
    }
}

function viewLayoutRestore() {
    let mode;
    try {
        mode = window.localStorage.getItem(viewLayoutStorageKey);
    } catch (error) {
        if (!(error instanceof DOMException)) throw error;
    }
    if (!['card','grid'].includes(mode)) mode = window.innerWidth >= 1024 ? 'grid' : 'card';
    viewLayoutApply(mode,false);
}

function viewLayoutReflect() {
    const buttons = document.querySelectorAll('.daily-update-layout button[data-mode]');
    for (const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.mode === viewLayoutState.viewLayout));
}

function viewLayoutSelect(mode) {
    if (!['card','grid'].includes(mode) || mode === viewLayoutState.viewLayout) return;
    viewLayoutApply(mode,true);
    viewLayoutReflect();
    const view = getCurrentVisibleViewId();
    const root = document.getElementById('view-'+view);
    const list = root?.querySelector('#drive-content,#av-content,.review-list');
    requestAnimationFrame(() => {
        if (mode !== viewLayoutState.viewLayout) return;
        if (view === getCurrentVisibleViewId()) inventoryLayoutTargets.get(list)?.();
        window.dispatchEvent(new CustomEvent('agmetric:layout',{detail:mode}));
    });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    viewLayoutRestore();
    window.addEventListener('agmetric:select-layout',event => viewLayoutSelect(event.detail));
}

/** @returns {string} Current layout on every viewport. */
function dailyUpdateLayout() {
    return viewLayoutState.viewLayout;
}

/** @param {Element} host List owner. @param {Function} render Current renderer. @returns {void} */
function bindInventoryLayout(host,render) {
    inventoryLayoutTargets.set(host,render);
}

/** @param {HTMLElement} drawer Mounted application drawer. @returns {void} */
function syncInventoryLayoutDrawer(drawer) {
    const area = drawer.querySelector('#drawer-scroll-area');
    if (!area) return;
    if (!area.querySelector('.daily-update-layout')) {
        const group = document.createElement('div');
        group.className = 'daily-update-layout';
        group.setAttribute('role','group');
        group.setAttribute('aria-label','View Layout');
        group.innerHTML = '<span>View Layout</span><button type="button" data-mode="grid">Grid</button>'+
            '<button type="button" data-mode="card">Card</button>';
        group.addEventListener('click',event => viewLayoutSelect(event.target.closest('button')?.dataset.mode));
        area.prepend(group);
    }
    viewLayoutReflect();
}

/**
 * @param {string} viewId Visible view identifier.
 * @param {number} sequence Navigation transition sequence.
 * @param {Function} render Paint callback.
 * @returns {void} Schedules rendering for the current authorized transition.
 */
function afterNavigationPaint(viewId, sequence, render) {
    const owner = bloomscapesStaticBodyScope();
    requestAnimationFrame(() => {
        setTimeout(() => {
            if (isCurrentNavigationTransition(sequence, viewId) && owner === bloomscapesStaticBodyScope()
                && canAccessView(viewId)) render();
        }, 0);
    });
}

/**
 * @param {object} options Configuration for this operation.
 * @param {string} viewId Visible view identifier.
 * @param {string} renderKey Current render signature.
 * @returns {void} Adds the saved scroll action to the post-render callbacks.
 */
function attachTrackedScrollRestore(options, viewId, renderKey) {
    const {afterRender, restoreScrollTopAfterRender: saved, resetScrollTopAfterRender: reset} = options;
    const key = String(options.scrollResetKey || renderKey || viewId || 'tracked').trim() || viewId || 'tracked';
    const top = saved != null && Number.isFinite(Number(saved)) ? Math.max(0, Number(saved)) : null;
    delete options.resetScrollTopAfterRender;
    delete options.restoreScrollTopAfterRender;
    delete options.scrollResetKey;
    if (typeof afterRender !== 'function' && top === null && !reset) return;
    const callbacks = typeof afterRender === 'function' ? [afterRender] : [];
    if (top !== null) callbacks.push(() => schedulePostRenderMainAreaScrollRestore(viewId,key,top));
    else if (reset) callbacks.push(trackedTopReset(viewId,key));
    options.afterRender = () => callbacks.forEach(runTrackedNavigationCallback);
}

function trackedTopReset(viewId,key) {
    if (viewId !== 'request' || !key.startsWith('request-tab:')) return () => schedulePostRenderMainAreaTopReset(viewId,key);
    const scrollAtNavigation = lastScrollAt;
    return () => {
        if (lastScrollAt === scrollAtNavigation) schedulePostRenderMainAreaScrollRestore(viewId,key,0);
    };
}

function runTrackedNavigationCallback(callback) {
    try { callback(); }
    catch { globalThis.reportHandledRuntimeIssue?.('runDirectTrackedNavigation','HANDLED_OPERATION_FAILURE'); }
}

/**
 * @param {string} tab Requested Drive tab.
 * @param {object} options Configuration for this operation.
 * @returns {unknown} Tracked navigation result for the selected tab.
 */
function setDriveTab(tab, { exitReport = false } = {}) {
    closeDriveQuickFiltersModal();
    lastViewSwitchAt = Date.now();
    cancelDriveSearchRenderWork();
    const requestedTab = String(tab || '').trim();
    const nextTab = isBloomscapesDriveTour() ? normalizeBloomscapesDriveTourTab(requestedTab)
        : ['name', 'loc', 'card', 'hold', 'reports-v2'].includes(requestedTab) ? requestedTab : 'card';
    if (!exitReport) prepareDriveReport2Navigation(nextTab);
    const reportTransition = driveReport2BrowseTab(nextTab) || nextTab === 'reports-v2';
    const useReportFastPath = reportTransition && (exitReport || !!getActiveDriveReport2());
    const preserveNameDrillSelection = !useReportFastPath && shouldPreserveDriveNameDrillSelectionForCard(nextTab);
    return runDirectTrackedNavigation('drive', `drive-tab:${nextTab}`, () => {
        const previousTab = activeDriveTab;
        if (previousTab !== nextTab) {
            driveUniversalSearchRestoreState = null;
            driveUniversalSearchPendingScrollTop = null;
        }
        applyDriveTabColumnFilterScope(previousTab, nextTab);
        activeDriveTab = nextTab;
        const mobileMode = document.getElementById('drive-mobile-mode');
        if (mobileMode) mobileMode.value = nextTab;
        if (nextTab === 'hold' && previousTab !== 'hold') activeDriveHoldStopReport = 'hold-stop';
        closeDriveTabFilters();
        if (!preserveNameDrillSelection) resetDriveDrillSelectionState();
        else {
            selectedDriveBlock = null;
            selectedDriveLoc = null;
        }
        setDriveSearchManualSelectionLock((nextTab === 'name' || nextTab === 'loc') && hasActiveDriveSearchTerm());
        syncDriveTabPills();
    }, {
        afterFirstPaint: !useReportFastPath,
        allowWhileTyping: useReportFastPath,
        preferImmediate: true,
        allowSameFrameRender: true,
        forceRender: true,
        resetScrollTopAfterRender: true,
        scrollResetKey: `drive-tab:${nextTab}`,
        touchDelayMs: 8,
        interactionDelayMs: 8,
        scrollDelayMs: 40
    });
}


function closeDriveTabFilters() {
    driveViewDropdownOpen = false;
    driveSeasonDropdownOpen = false;
    driveGenusFilterOpen = false;
    driveContSizeFilterOpen = false;
    driveLocationFilterOpen = false;
    driveLotFilterOpen = false;
    driveColumnFilterDropdownOpen = false;
    driveQuickHoldStopOnly = false;
}

function mountDriveLocationWindow(container, entries, modeKey, renderEntry, reportSort) {
    const key = modeKey + (reportSort ? ':report:' : ':') + selectedDriveBlock;
    const code = row => row.location;
    if (!window.GncCardWindow) {
        setContainerHtml(container, LocationCode.cards(key,entries,code,renderEntry,reportSort));
        return;
    }
    const signature = buildDriveRenderKey(key,'',entries);
    LocationCode.windowCards(key,entries,code,renderEntry,(rows,renderRow,prefixHtml,selected) => {
        renderInventoryCardWindow(container,rows,renderRow,{
            view:'drive',signature:signature+'|'+selected,estimatedHeight:96,prefixHtml
        });
    },reportSort);
}

/**
 * @param {HTMLElement} container Mounted controls.
 * @param {HTMLElement} crumb Breadcrumb element.
 * @param {string} crumbText Visible breadcrumb.
 * @param {Array} entries Drill groups to display.
 * @param {string} modeKey Drive grouping mode.
 * @param {Function} renderEntry Renders a drill group.
 * @param {object} options Configuration for this operation.
 * @returns {void} Paints Drive groups using the active card or grid presentation.
 */
function renderDriveDrillEntries(container, crumb, crumbText, entries, modeKey, renderEntry, options = {}) {
    const grid = dailyUpdateLayout() === 'grid';
    const safeEntries = Array.isArray(entries) ? entries : [];
    if (container && container.dataset) {
        delete container.dataset.driveDetailedRecords;
        container.dataset.driveDisplay = grid ? 'grid' : 'cards';
    }
    if(modeKey==='drive:loc:blocknumbers' && !grid) {
        syncDriveCrumb(crumb,crumbText);
        mountDriveLocationWindow(container,safeEntries,modeKey,renderEntry,options.reportSort);
        return;
    }
    const emptyMessage = String(options.emptyMessage || 'No matching Drive rows.');
    if (!safeEntries.length) {
        applyDriveRenderMarkup(container, crumb, crumbText, `<div class="p-8 text-center text-gray-400">${emptyMessage}</div>`, `${modeKey}:empty`);
        if (modeKey === 'drive:name:list') { container.dataset.driveCommonnameState = 'complete'; container.dataset.driveCommonnameCount = '0'; }
        return;
    }
    const renderKey = buildDriveRenderKey(modeKey, crumbText, safeEntries);
    if (options.reportCards && safeEntries.length <= 24 && !grid) {
        applyDriveRenderMarkup(container, crumb, crumbText, safeEntries.map(renderEntry).join(''), renderKey + ':report');
        if (modeKey === 'drive:name:list') {
            container.dataset.driveCommonnameState = 'complete';
            container.dataset.driveCommonnameCount = String(safeEntries.length);
        }
        return;
    }
    if (modeKey === 'drive:name:list' && !grid) {
        renderDriveCompleteCommonNames(container, crumb, crumbText, safeEntries, renderEntry, renderKey);
        return;
    }
    if (grid) {
        const sheet = modeKey === 'drive:loc:blocks' || modeKey === 'drive:loc:blocknumbers'
            ? driveBlockSheet : buildDriveGroupSpreadsheetTableHtml;
        window.GncCardWindow?.destroy(container);
        applyDriveRenderMarkup(container, crumb, crumbText, sheet(safeEntries, modeKey), `${renderKey}::spreadsheet-v2`);
        if (modeKey === 'drive:name:list') { container.dataset.driveCommonnameState = 'complete'; container.dataset.driveCommonnameCount = String(safeEntries.length); }
        return;
    }
    if (renderInventoryCardWindow(container,safeEntries,renderEntry,{
        view:'drive',signature:renderKey,estimatedHeight:Number(options.approxCardHeight)||96
    })) { if(getCurrentVisibleViewId()==='drive'){syncDriveCrumb(crumb,crumbText);container.dataset.driveRenderKey=renderKey;}return; }
    renderDriveDrillRemainder(container, crumb, crumbText, safeEntries, modeKey, renderEntry, renderKey, options);
}

function renderDriveDrillRemainder(container, crumb, crumbText, safeEntries, modeKey, renderEntry, renderKey, options) {
    if (shouldUseChunkedCardRender(safeEntries.length, options.threshold || 110, options.chunkThreshold || 190)) {
        syncDriveCrumb(crumb, crumbText);
        if (container.dataset && container.dataset.driveRenderKey === renderKey) return;
        if (container.dataset) container.dataset.driveRenderKey = renderKey;
        renderMarkupChunkedByKey(modeKey, container, crumb, safeEntries, crumbText, renderEntry, {
            approxCardHeight: options.approxCardHeight || 96
        });
        return;
    }
    const html = safeEntries.map((entry) => renderEntry(entry)).join('');
    applyDriveRenderMarkup(container, crumb, crumbText, html, renderKey);
}


/**
 * @param {object} group Grouped common name and row counts.
 * @returns {string} Common-name group card markup.
 */
function renderDriveCommonNameGroupCard(group) {
    return `<div class="drive-card bg-white border border-green-200 rounded-xl shadow-sm mb-3 p-4 flex items-center justify-between gap-3 cursor-pointer active:scale-95 transition-transform" ${buildFastInvokeAttrs('selectDriveName', [group.name], `Open ${normalizeEscapedDisplayText(group.name)}`)}><div class="min-w-0"><div class="text-lg font-black text-[#007a4d] leading-tight truncate">${esc(normalizeEscapedDisplayText(group.name))}</div><div class="mt-1 text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400">${group.rowCount} Rows &bull; ${group.sizeCount} Sizes</div></div><i class="ph-bold ph-caret-right text-lg text-emerald-500"></i></div>`;
}

function driveBlockSheet(entries,modeKey) {
    const blocks = modeKey === 'drive:loc:blocks';
    const headers = blocks ? ['Block','Rows','Block Numbers'] : ['Location','Rows'];
    const head = headers.map(label => '<th scope="col">'+label+'</th>').join('');
    const rows = entries.map(entry => {
        const label = blocks ? getDriveBlockAlphaLabel(entry.block) : getDriveBlockNumberLabel(entry.location);
        const action = blocks ? 'selectDriveBlock' : 'selectDriveLoc';
        const key = blocks ? entry.block : entry.location;
        const attrs = buildFastInvokeAttrs(action,[key],'Open '+label);
        const extra = blocks ? '<td>'+Number(entry.blockNumberCount || 0)+'</td>' : '';
        return '<tr class="drive-grid-row drive-grid-summary-row" '+attrs+'><th scope="row">'+esc(label)+'</th>'+
            '<td>'+Number(entry.rowCount)+'</td>'+extra+'</tr>';
    });
    return '<div class="drive-grid-sheet"><table class="drive-grid-table drive-grid-summary-table"><thead><tr>'+
        head+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}

function openQuickAccessTab(nested) {
    if (nested.parent === 'managers' && nested.tab) return setHomeTab(nested.tab);
    if (nested.parent === 'request' && nested.tab) return setReqTab(nested.tab);
    if (nested.parent === 'sales-office' && nested.tab) return setSalesOfficeTab(nested.tab);
    if (nested.archiveTab) document.querySelector(`[data-archive-tab="${nested.archiveTab}"]`)?.click();
}

/**
 * @param {string} view Selected view identifier.
 * @returns {unknown} Result of opening the permitted destination.
 */
function navigateQuickAccessView(view = '') {
    if (!canAccessQuickAccessView(view)) { showToast('Access unavailable','You do not have permission to open this view.',true); return false; }
    const safeView = String(view || '').trim();
    if (safeView === 'bloom') return toggleCartPanel();
    if (safeView.startsWith('production:')) return openProductionWorkflow(safeView.split(':')[1]);
    const nested = QUICK_ACCESS_NESTED_ROUTES[safeView];
    if (!nested) return switchView(safeView);
    const navigationGeneration = ++quickAccessNavigationGeneration;
    const originView = getCurrentVisibleViewId();
    const identity = getSupabaseReadIdentityScope();
    switchView(nested.parent, { quickAccessRoute: safeView, quickAccessOrigin: originView, quickAccessTab: nested.tab || nested.archiveTab || '' });
    const historicalOwner = nested.archiveTab ? getHistoricalRequestsOwnerKey() : '';
    if (!nested.archiveTab || nested.parent !== 'historical-requests') {
        afterNavigationPaint(nested.parent, navTransitionSeq, () => {
            if (navigationGeneration === quickAccessNavigationGeneration && canAccessQuickAccessView(safeView)) openQuickAccessTab(nested);
        });
        return false;
    }
    void selectQuickAccessArchiveTab(nested, safeView, navigationGeneration, identity, historicalOwner);
    return false;
}

async function selectQuickAccessArchiveTab(nested, safeView, navigationGeneration, identity, historicalOwner) {
    try { await ensureHistoricalRequestsIsland(); } catch { return; }
    const host = document.getElementById('historical-requests-content');
    if (!host) return;
    const isCurrentOwner = () => navigationGeneration === quickAccessNavigationGeneration
        && getCurrentVisibleViewId() === nested.parent && isViewVisible(nested.parent)
        && identity === getSupabaseReadIdentityScope() && historicalOwner === getHistoricalRequestsOwnerKey()
        && canAccessQuickAccessView(safeView);
    const tabSelector = `[data-archive-tab="${nested.archiveTab}"]`;
    let observer = null;
    let timeout = null;
    const cleanup = () => {
        if (observer) observer.disconnect();
        observer = null;
        if (timeout != null) clearTimeout(timeout);
        timeout = null;
    };
    const selectWhenReady = () => {
        if (!isCurrentOwner()) { cleanup(); return true; }
        const button = host.querySelector(tabSelector);
        if (!button) return false;
        cleanup();
        button.click();
        return true;
    };
    if (selectWhenReady()) return;
    if (typeof MutationObserver !== 'function') return;
    observer = new MutationObserver(selectWhenReady);
    observer.observe(host, { childList: true, subtree: true });
    if (selectWhenReady()) return;
    timeout = setTimeout(cleanup, 5000);
}
