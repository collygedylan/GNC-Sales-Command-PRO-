/** @returns {void} Paints the outstanding confirmation status. */
function renderPendingSuspendPullAllocations() {
    const host = document.querySelector('[data-suspend-pull-preview]');
    if (!host) return;
    const pending = getCurrentVisibleViewId() === 'shipping' && currentPhShippingState()?.manager
        && projectPendingDockFulfillments([],getSupabaseReadIdentityScope()).length>0;
    host.textContent = pending ? 'Confirming Suspend allocation…' : '';
    host.hidden = !pending;
}

/** @param {string} owner Confirmed signed account scope. @returns {void} Refreshes visible Shipping queues. */
function refreshMountedSuspendPullQueue(owner) {
    refreshMountedAgMetricShippingQueue(owner);
    const state = currentPhShippingState();
    if (!state || !phShippingIsCurrent(state)) return;
    const refresh = ()=>{
        if (owner===getSupabaseReadIdentityScope() && phShippingIsCurrent(state)) void runPhShippingCommand(state,'list');
    };
    if (state.pending) void state.pending.then(refresh,refresh);
    else refresh();
}

function getAuthorizedRequestCategories() {
    if (!canAccessView('request')) return [];
    const tabs = Object.keys(REQUEST_TAB_LABELS).filter(tab => (tab !== 'suspend-tag' || isSuspendTabAvailable())
        && (isFullAppAdministrator() || hasExplicitViewPermission(tab === 'suspend-tag' ? 'queue-suspend' : 'queue-pending')));
    return window.AgMetricProductionQueue?.authorizeCategories(tabs, bloomscapesWorkQueueCategories()) || [...tabs, ...bloomscapesWorkQueueCategories(), ...(typeof canOpenProjectQueue === 'function' && canOpenProjectQueue() ? ['projects'] : [])];
}

function normalizeRequestTabValue(tab = activeReqTab) {
    const requested = String(tab || '').trim().toLowerCase();
    if (requested === 'suspend-tag' && typeof isSuspendTabAvailable === 'function' && !isSuspendTabAvailable()) return 'pending';
    if (requested === 'reps' && requestSalesRepsManagerMode && getRequestCapabilities()?.canViewQueue
        && canSeeRegularRequestTabs() && !isRestrictedEvalUser()) return 'reps';
    // Queue entry owns navigation. Each subview retains its own data and command authorization.
    const authorized = typeof canAccessView === 'function' ? canAccessView('request') : getRequestCapabilities()?.canViewQueue;
    if (authorized && (window.AgMetricProductionQueue ? getAuthorizedRequestCategories() : bloomscapesWorkQueueCategories()).includes(requested)) return requested;
    return authorized && ['pending','suspend-tag','projects','moves','recount','shear-list','eval-work','bunch-notes','bunch-count-review'].includes(requested)
        ? requested : 'pending';
}

/** @returns {string} Active category or drill level used by the search control. */
function getRequestHeaderSearchMode() {
    if (activeReqTab === 'suspend-tag') return 'suspend-tag';
    if (activeReqTab !== 'reps') return 'queue';
    if (requestViewLevel === 0) return 'reps';
    if (requestViewLevel === 1) return 'customers';
    if (requestViewLevel === 2) return 'consignees';
    if (requestViewLevel === 3) return 'folders';
    return 'queue';
}

function getRequestHeaderSearchValue(mode) {
    switch (mode) {
        case 'queue': return getQueHeaderSearchTerm();
        case 'suspend-tag': return requestSuspendTagCommonNameSearchTerm;
        case 'folders': return requestFolderSearchTerm;
        case 'folderDate': return requestFolderDateFilter;
        case 'consignees': return requestConsigneeSearchTerm;
        case 'customers': return requestCustomerSearchTerm;
        case 'reps': return requestRepSearchTerm;
        default: return '';
    }
}

/** @param {object} [options] Header refresh options. @returns {void} */
function syncRequestHeaderSearchChrome(options = {}) {
    if (typeof syncPhWaterRefresh === 'function') syncPhWaterRefresh();
    syncQueHeaderLayout();
    const mode = getRequestHeaderSearchMode();
    const previousMode = lastRequestHeaderSearchMode;
    lastRequestHeaderSearchMode = mode;
    const container = document.getElementById('request-search-container');
    const input = document.getElementById('request-search');
    const value = getRequestHeaderSearchValue(mode);
    const placeholder = 'Search Que...';
    if (container) container.classList.toggle('hidden', !mode);
    if (input) {
        input.type = mode === 'folderDate' ? 'date' : 'text';
        if (document.activeElement !== input && input.value !== value) input.value = value;
        input.placeholder = placeholder;
        input.setAttribute('aria-label', placeholder.replace(/\.\.\.$/, ''));
    }
    document.getElementById('request-search-clear')?.classList.toggle('hidden', !String(value || '').trim());
    if (options.forceHeader || previousMode !== mode) syncGlobalHeaderChrome({ reason:'request-search', force:true });
}

function setRequestLegacySearchValue(mode, value) {
    switch (mode) {
        case 'customers': requestCustomerSearchTerm = value; break;
        case 'consignees': requestConsigneeSearchTerm = value; break;
        case 'reps': requestRepSearchTerm = value; break;
        case 'folders': requestFolderSearchTerm = String(value || '').trim(); break;
        case 'folderDate': requestFolderDateFilter = value; break;
        default: return false;
    }
    return true;
}

/** @returns {*} Result from the active search owner. */
function handleRequestHeaderSearch() {
    const mode = getRequestHeaderSearchMode();
    const value = document.getElementById('request-search')?.value || '';
    if (mode === 'queue') return setQueHeaderSearch(value);
    if (mode === 'suspend-tag') return setRequestSuspendTagCommonNameSearch(value);
    if (!setRequestLegacySearchValue(mode, value)) return false;
    document.getElementById('request-search-clear')?.classList.toggle('hidden', !String(value).trim());
    if (mode === 'folders' || mode === 'folderDate') {
        const id = mode === 'folders' ? 'request-folder-search-input' : 'request-folder-date-filter';
        const input = document.getElementById(id);
        if (input) input.value = value;
        return applyRequestFolderFilters();
    }
    return scheduleTrackedSearchViewRender('request', 'request-header-search:'+mode, value, { force:true, debounceDelay:1, typingDelay:18 });
}

/** @returns {*} Result from clearing the current queue search. */
function clearRequestHeaderSearch() {
    const input = document.getElementById('request-search');
    if (input) input.value = '';
    document.getElementById('request-search-clear')?.classList.add('hidden');
    if (getRequestHeaderSearchMode() === 'suspend-tag') return clearRequestSuspendTagCommonNameSearch();
    return handleRequestHeaderSearch();
}

/** @param {string} mode @param {string} crumbText @param {object[]} items @returns {object} Render plan for these rows. */
function buildRequestPagedRenderPlan(mode, crumbText, items) {
    if (typeof rememberOperationalExport === 'function') rememberOperationalExport('request',items);
    const membershipKey = buildRequestBrowseMembershipKey(mode, items);
    const renderKey = buildRequestChunkRenderKey(mode, crumbText, items);
    if (items.length > 80) return windowRequestPlan(crumbText,items,renderKey,membershipKey);
    return {
        empty: !items.length, crumbText, items, rows: items,
        pageIndex: 0, renderKey, renderSignature: renderKey + ':source:' + membershipKey, footerMarkup: ''
    };
}

/** @param {object[]} items @returns {object} Filtered pending-request render plan. */
function buildPendingRequestRenderPlan(items) {
    const crumbText = 'All Request Que';
    const visible = items.filter(isRequestPendingVisible).filter(isRegularRequestQueueItem);
    const eligible = globalThis.AgMetricLineGallery?.requestLines(visible) ?? visible;
    prepareBloomscapesJobFacets(eligible);
    const candidates = eligible.filter(matchesQueHeaderSearch).filter(matchesBloomscapesJobBoardFilters);
    const pendingItems = typeof applyInventoryExcelFilters === 'function' ? applyInventoryExcelFilters('request',candidates) : candidates;
    if (typeof rememberOperationalExport === 'function') rememberOperationalExport('request',pendingItems);
    if (!pendingItems.length) return { empty: true, crumbText, items: [], rows: [], pageIndex: 0, renderKey: '', renderSignature: '', footerMarkup: '' };
    pendingItems.sort((a, b) => compareLocationCodeValues(a.LOCATIONCODE, b.LOCATIONCODE)
        || naturalCompare(a.LOTCODE, b.LOTCODE)
        || naturalCompare(getItemUniqueId(a), getItemUniqueId(b)));
    const plan = buildRequestPagedRenderPlan('request:pending', crumbText, pendingItems);
    refreshVisiblePendingRequestDelivery(plan.rows);
    return plan;
}

const queHeaderSearchTerms = new Map();

function queHeaderSearchKey() {
    return getSupabaseReadIdentityScope() + ':' + activeReqTab;
}

function getQueHeaderSearchTerm() {
    return queHeaderSearchTerms.get(queHeaderSearchKey()) || '';
}

function matchesQueHeaderSearch(row) {
    const query = getQueHeaderSearchTerm().trim().toLowerCase();
    const text = Object.values(row).filter(value => typeof value === 'string' || typeof value === 'number').join(' ').toLowerCase();
    return query.split(/\s+/).every(word => text.includes(word));
}

function setQueHeaderSearch(value) {
    queHeaderSearchTerms.set(queHeaderSearchKey(), String(value || ''));
    const input = document.getElementById('request-search');
    if (input) input.value = value;
    document.getElementById('request-search-clear')?.classList.toggle('hidden', !value);
    if (window.AgMetricProductionQueue?.searchTaList(value)) return false;
    if (activeReqTab === 'projects' && canOpenProjectQueue()) return renderCurrentInventoryProjectQueue();
    const native = document.querySelector('#request-content input[type="search"], #request-content input[placeholder*="Search" i]');
    if (activeReqTab !== 'pending' && native) {
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(native, value);
native.dispatchEvent(new Event('input', { bubbles: true }));
return false;
    }
    return scheduleTrackedSearchViewRender('request', 'queue-header-search', value, { force: true, debounceDelay: 1, typingDelay: 18 });
}

/** @returns {void} Mounts the permitted controls on the visible queue. */
function syncQueHeaderLayout() {
    const row = document.querySelector('#view-request > .freeze-panel');
    const toolbar = document.getElementById('request-filter-toolbar');
    if (getCurrentVisibleViewId() !== 'request' || !row || !toolbar) return;
    if (toolbar.parentElement !== row) row.prepend(toolbar);
    row.dataset.jobBoardHeader = 'true';
    if (!bloomscapesJobBoardCategories().length && !(typeof canOpenProjectQueue === 'function' && canOpenProjectQueue()) && typeof showLoanOnlyQueControl === 'function') showLoanOnlyQueControl(toolbar);
    if (typeof mountBorrowedHelpQueue === 'function') mountBorrowedHelpQueue();
}

function syncQueCategoryControl(toolbar, counts) {
    const group = toolbar.querySelector('.request-category-options');
    if (group && window.AgMetricProductionQueue && getAuthorizedRequestCategories().length) {
        window.AgMetricProductionQueue.mountCategories(group, counts, syncQueCategoryButtons);
        return;
    }
    const permitted = bloomscapesJobBoardCategories().filter(([tab]) => ['pending','suspend-tag','eval-work'].includes(tab));
    const projects = typeof canOpenProjectQueue === 'function' && canOpenProjectQueue();
    if (!permitted.length && !projects && typeof showLoanOnlyQueControl === 'function' && showLoanOnlyQueControl(toolbar)) {
        delete toolbar.dataset.queTabsHydrating;
        return;
    }
    const categories = permitted.filter(([category]) =>
        typeof allowsBloomscapesAreaSubview !== 'function' || allowsBloomscapesAreaSubview(
            category === 'suspend-tag' ? 'suspend' : category === 'pending' ? 'requests' : 'studio')).map(([category,label]) => ({
        key: category,
        label,
        count: bloomscapesWorkKind(category) ? bloomscapesWorkQueueCount(category) : Math.max(0, Number(counts[category]) || 0)
    }));
    if (projects) categories.push({ key:'projects', label:'PROJECTS', count:getQueueInventoryProjectActiveCount() });
    syncQueCategoryButtons(group, categories);
}

/** @returns {void} Mounts the category dropdown when needed. */
function mountQueCategoryControl() {
    const toolbar = document.getElementById('request-filter-toolbar');
    if (!toolbar || toolbar.querySelector('[data-module-subview-trigger]')) return;
    syncQueCategoryControl(toolbar, getRequestTabQueueCounts());
}

/** @param {object|null} [counts] @returns {boolean} Whether the toolbar was mounted. */
function renderRequestCategoryToolbar(counts = null) {
    const toolbar = document.getElementById('request-filter-toolbar');
    if (!toolbar) return false;
    syncQueCategoryControl(toolbar, counts || getRequestTabQueueCounts());
    syncBloomscapesJobBoardToolbar(toolbar);
    toolbar.dataset.toolbarSingleRow = 'true';
    syncQueHeaderLayout();
    if (typeof canOpenProjectQueue === 'function' && canOpenProjectQueue() && isViewVisible('request')) ensureQueueInventoryProjectsData();
    if (nativeAuthSessionActive && bloomscapesJobBoardCategories().length) void ensureBloomscapesFieldQueue().catch(error=>
        globalThis.reportHandledRuntimeIssue?.('field_work_queue',error.code || 'FIELD_WORK_READ_FAILED'));
    return true;
}

/** @param {object} counts @param {object} allCounts @returns {void} */
function syncQueCategoryCounts(counts, allCounts) {
    const scope = getSupabaseReadIdentityScope();
    const snapshot = requestTabQueueCountsSnapshotScope === scope ? requestTabQueueCountsSnapshot : null;
    renderRequestCategoryToolbar({ ...snapshot, ...allCounts, ...counts });
}

function syncQueCategoryButtons(group, categories) {
    if (!group) return;
    const choices = categories.map(({key,label,count}) => [key, label + ' (' + formatRequestTabCount(count) + ')']);
    const trigger = mountModuleSubviewDropdown(group, { choices, value:activeReqTab, select:setReqTab });
    trigger.classList.add('request-category-chip');
    paintQueCategoryLoading(group,trigger,choices.length === 0);
}

function paintQueCategoryLoading(group,trigger,loading) {
    const toolbar = group.closest('#request-filter-toolbar');
    if (toolbar) toolbar.dataset.queTabsHydrating = String(loading);
    const status = group.querySelector('[data-que-category-loading]');
    if (loading && !status) group.insertAdjacentHTML('beforeend','<span data-que-category-loading role="status">Loading Que…</span>');
    if (!loading) status?.remove();
    trigger.hidden = loading;
    group.hidden = false;
}

/** @param {HTMLElement} [toolbar] @returns {void} */
function syncQueActiveCategory(toolbar = document.getElementById('request-filter-toolbar')) {
    if (toolbar) syncQueCategoryControl(toolbar, getRequestTabQueueCounts());
}
