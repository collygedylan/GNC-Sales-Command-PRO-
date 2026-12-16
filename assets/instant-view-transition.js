const dailyUpdateLayoutChoices = new Map();

/** @param {Window} viewport Current viewport. @returns {string} Handset, tablet or desktop tier. */
function dailyUpdateDeviceTier(viewport) {
    const { innerWidth: width, innerHeight: height } = viewport;
    const coarse = viewport.matchMedia('(pointer: coarse)').matches;
    if (width < 740 || (coarse && Math.min(width, height) < 600)) return 'handset';
    return width < 1024 ? 'tablet' : 'desktop';
}

/** @param {string} owner Account. @param {string} tier Device class. @param {string} view Workspace. @returns {string} Layout storage key. */
function dailyUpdateLayoutKey(owner, tier, view) {
    return ['agmetric.inventory.layout', owner, tier, view].map(encodeURIComponent).join(':');
}

/** @param {Window} viewport Current viewport. @param {string} owner Account identity. @param {string} view Inventory view. @param {string} choice Optional choice. @returns {object} Supported layout preference. */
function dailyUpdateLayout(viewport, owner, view, choice) {
    const tier = dailyUpdateDeviceTier(viewport);
    if (tier !== 'desktop') return { tier, mode: 'card' };
    const key = dailyUpdateLayoutKey(owner, tier, view);
    let stored = dailyUpdateLayoutChoices.get(key);
    try {
        if (!stored && owner) stored = viewport.localStorage.getItem(key);
        if (choice && owner) viewport.localStorage.setItem(key, choice);
    } catch (error) {
        if (!(error instanceof DOMException)) throw error;
    }
    if (choice) dailyUpdateLayoutChoices.set(key, choice);
    const requested = choice || stored;
    const mode = ['grid', 'card'].includes(requested) ? requested : 'grid';
    return { tier, mode };
}

const inventoryLayoutTargets = new WeakMap();
let inventoryLayoutTier;

/** @returns {object|undefined} The mounted layout command for the visible inventory or review list. */
function activeInventoryLayout() {
    const view = getCurrentVisibleViewId();
    if (view === 'drive' || view === 'av') return inventoryLayoutTargets.get(document.getElementById(view+'-content'));
    if (view !== 'grower-inspections') return;
    const review = document.querySelector('#view-grower-inspections .review-list');
    if (review?.getClientRects().length) return inventoryLayoutTargets.get(review);
}

/** @param {HTMLElement} drawer Mounted application drawer. @returns {void} Present only the current desktop layout. */
function syncInventoryLayoutDrawer(drawer) {
    const area = drawer.querySelector('#drawer-scroll-area');
    if (!area) return;
    area.querySelector('.daily-update-layout')?.remove();
    if (dailyUpdateDeviceTier(window) !== 'desktop') return;
    const target = activeInventoryLayout();
    if (!target) return;
    const group = document.createElement('div');
    group.className = 'daily-update-layout';
    group.setAttribute('role','group');
    group.setAttribute('aria-label','View Layout');
    group.innerHTML = '<span>View Layout</span><button type="button" data-mode="grid">Grid</button>'+
        '<button type="button" data-mode="card">Card</button>';
    const reflect = () => {
        for (const button of group.querySelectorAll('button')) {
            button.setAttribute('aria-pressed',String(button.dataset.mode === target.mode()));
        }
    };
    group.addEventListener('click',event => {
        const choice = event.target.closest('button')?.dataset.mode;
        if (!choice || choice === target.mode() || dailyUpdateDeviceTier(window) !== 'desktop') return;
        if (target !== activeInventoryLayout()) return;
        target.select(choice);
        reflect();
    });
    reflect();
    area.prepend(group);
}

/** @returns {void} Refresh the visible list only when the desktop breakpoint changes. */
function resizeInventoryLayout() {
    const tier = dailyUpdateDeviceTier(window);
    if (tier === inventoryLayoutTier) return;
    const changed = tier === 'desktop' || inventoryLayoutTier === 'desktop';
    inventoryLayoutTier = tier;
    if (!changed) return;
    activeInventoryLayout()?.resize();
    const drawer = document.querySelector('#side-drawer.open');
    if (drawer) syncInventoryLayoutDrawer(drawer);
}

/** @param {HTMLElement} host Retained list owner. @param {object} target Layout reader and commands.
 * @returns {void} Keep one resize delegate and allow detached workspaces to be collected. */
function bindInventoryLayout(host,target) {
    if (!inventoryLayoutTier) {
        inventoryLayoutTier = dailyUpdateDeviceTier(window);
        window.addEventListener('resize',resizeInventoryLayout,{passive:true});
    }
    inventoryLayoutTargets.set(host,target);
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
    const safeEntries = Array.isArray(entries) ? entries : [];
    if (container && container.dataset) {
        delete container.dataset.driveDetailedRecords;
        container.dataset.driveDisplay = isDriveSpreadsheetGridMode() ? 'grid' : 'cards';
    }
    if(modeKey==='drive:loc:blocknumbers' && !isDriveSpreadsheetGridMode()) {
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
    if (options.reportCards && safeEntries.length <= 24 && !isDriveSpreadsheetGridMode()) {
        applyDriveRenderMarkup(container, crumb, crumbText, safeEntries.map(renderEntry).join(''), renderKey + ':report');
        if (modeKey === 'drive:name:list') {
            container.dataset.driveCommonnameState = 'complete';
            container.dataset.driveCommonnameCount = String(safeEntries.length);
        }
        return;
    }
    if (modeKey === 'drive:name:list' && !isDriveSpreadsheetGridMode()) {
        renderDriveCompleteCommonNames(container, crumb, crumbText, safeEntries, renderEntry, renderKey);
        return;
    }
    if (isDriveSpreadsheetGridMode()) {
        applyDriveRenderMarkup(container, crumb, crumbText, buildDriveGroupSpreadsheetTableHtml(safeEntries, modeKey), `${renderKey}::spreadsheet-v2`);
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
