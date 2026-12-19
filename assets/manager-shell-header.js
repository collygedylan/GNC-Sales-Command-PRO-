/** @returns {boolean} Whether header synchronization consumed navigation. */
function syncManagersHeaderChrome() {
    const tab = String(activeHomeTab || 'dashboard').trim().toLowerCase();
    const driveAroundLayout = tab === MANAGER_EVAL_REPORTS_2_VIEW;
    const blockClearingLayout = tab === MANAGER_BLOCK_CLEARING_VIEW;
    const meta = tab === 'dashboard'
        ? { label: 'Managers', description: 'Managers' }
        : getManagerModuleMeta(tab);
    const managersView = document.getElementById('view-managers');
    const title = document.getElementById('manager-module-title');
    const input = document.getElementById('managers-search');
    const clearBtn = document.getElementById('managers-search-clear');
    const searchContainer = document.getElementById('managers-search-container');
    if (managersView) managersView.classList.toggle('manager-eval2-drive-shell', driveAroundLayout);
    if (managersView) managersView.classList.toggle('manager-block-clearing-shell', blockClearingLayout);
    if (title) title.innerText = meta.label || 'Managers';
    if (searchContainer) searchContainer.classList.toggle('hidden', tab === MANAGER_PRODUCTION_SCHEDULE_VIEW || tab === MANAGER_HR_COMMAND_VIEW || tab === MANAGER_COMPANY_DIRECTORY_VIEW);
    if (input) {
        input.placeholder = activeRosterHeader()?.placeholder ?? getManagersSearchPlaceholder();
        if (document.activeElement !== input && input.value !== managersSearchTerm) input.value = managersSearchTerm;
    }
    if (clearBtn) clearBtn.classList.toggle('hidden', !String(managersSearchTerm || '').trim());
    return false;
}

/** Dispatches the current module search. @returns {boolean} */
function handleManagersSearch() {
    const input = document.getElementById('managers-search');
    const searchHadFocus = !!input && document.activeElement === input;
    const searchSelectionStart = input && Number.isInteger(input.selectionStart) ? input.selectionStart : null;
    const searchSelectionEnd = input && Number.isInteger(input.selectionEnd) ? input.selectionEnd : null;
    managersSearchTerm = input ? input.value : '';
    if (dispatchRosterSearch()) return false;
    if (activeHomeTab === MANAGER_TABLE_MANAGEMENT_VIEW && !managerTableManagementSelection) {
        const query = managersSearchTerm.trim().toLowerCase();
        document.querySelectorAll('[data-manager-table-card]').forEach(card => { card.hidden = !card.textContent.toLowerCase().includes(query); });
        syncManagersHeaderChrome();
        return false;
    }
    if (activeHomeTab === MANAGER_ACCESS_CONTROL_VIEW && document.getElementById('effective-user-access-editor')) renderNavigationPreferencesEditor('access', document.getElementById('effective-user-access-editor'));
    globalThis.GncMobileWorkspace.syncHub('managers');
    syncManagersHeaderChrome();
    const scheduledTerm = managersSearchTerm;
    if (activeHomeTab === MANAGER_TRANSACTIONS_KEYED_VIEW) return scheduleKeyedSearch(scheduledTerm);
    if (activeHomeTab === MANAGER_ACCESS_CONTROL_VIEW) {
        accessControlAdminState.subjectOffset = 0;
        scheduleSearchRender('manager-access-control-search', () => {
            if (scheduledTerm !== managersSearchTerm) return;
            loadAccessControlMatrix(true).catch(() => {});
        }, scheduledTerm, { force:true, debounceDelay:220, typingDelay:30, allowWhileTyping:true, interactiveCritical:true, maxDeferMs:500 });
        return false;
    }
    if (activeHomeTab === MANAGER_CODEX_OPERATIONS_VIEW) {
        scheduleManagersRender(true);
        return false;
    }
    if (activeHomeTab === MANAGER_EVAL_REPORTS_2_VIEW) {
        return scheduleEvalBrowseSearch(scheduledTerm,input,searchHadFocus,searchSelectionStart,searchSelectionEnd);
    }
    return scheduleManagerListSearch(scheduledTerm);
}

/** @param {string} scheduledTerm Current query. @returns {boolean} Cancels default search. */
function scheduleManagerListSearch(scheduledTerm) {
    const assignedItemsSearch = activeHomeTab === MANAGER_ASSIGNED_ITEMS_EXPORT_VIEW;
    scheduleSearchRender('managers-search', () => {
        if (scheduledTerm !== managersSearchTerm) return;
        if (activeHomeTab === 'moves' && renderManagerMovePlannerNow(false)) return;
        scheduleManagersRender(true);
    }, scheduledTerm, {
        force: true,
        debounceDelay: assignedItemsSearch ? (isTouchConstrainedDevice() ? 120 : 80) : (isTouchConstrainedDevice() ? 22 : 8),
        typingDelay: assignedItemsSearch ? 24 : 16,
        allowWhileTyping: true,
        allowDuringLiveGesture: true,
        allowWhileTouching: true,
        allowWhileScrolling: true,
        allowDuringRecentInteraction: true,
        allowDuringExtendedBlock: true,
        interactiveCritical: true,
        maxDeferMs: 260
    });
    return false;
}

/** @param {string} scheduledTerm Current query. @returns {boolean} Cancels default search. */
function scheduleKeyedSearch(scheduledTerm) {
    managerTransactionsKeyedState.search = scheduledTerm;
    scheduleSearchRender('manager-transactions-keyed-search', () => {
        if (scheduledTerm !== managersSearchTerm) return;
        loadTransactionsKeyedDashboard(true).catch(() => {});
    }, scheduledTerm, {
        force: true,
        debounceDelay: 260,
        typingDelay: 40,
        allowWhileTyping: true,
        allowDuringLiveGesture: true,
        allowWhileTouching: true,
        allowWhileScrolling: true,
        allowDuringRecentInteraction: true,
        allowDuringExtendedBlock: true,
        interactiveCritical: true,
        maxDeferMs: 600
    });
    scheduleManagersRender(true);
    return false;
}

/** @param {string} scheduledTerm Query. @param {HTMLInputElement|null} input Search field.
 * @param {boolean} searchHadFocus Focus before refresh. @param {number|null} searchSelectionStart Caret start.
 * @param {number|null} searchSelectionEnd Caret end. @returns {boolean} Cancels default search. */
function scheduleEvalBrowseSearch(scheduledTerm,input,searchHadFocus,searchSelectionStart,searchSelectionEnd) {
    scheduleSearchRender('manager-eval-report-2-search', () => {
        if (scheduledTerm !== managersSearchTerm || activeHomeTab !== MANAGER_EVAL_REPORTS_2_VIEW) return;
        const restoreScrollTop = getMainAreaScrollTop();
        const refreshed = refreshManagerEvalReport2BrowseRegion({ fallbackToFullRender: true });
        if (!refreshed && searchHadFocus && input && input.isConnected) {
            restoreManagerSearchCaret(input,searchSelectionStart,searchSelectionEnd);
        }
        if (restoreScrollTop > 2) schedulePostRenderMainAreaScrollRestore('managers', 'eval-report-2-search', restoreScrollTop);
    }, scheduledTerm, {
        force: true,
        debounceDelay: isTouchConstrainedDevice() ? 90 : 55,
        typingDelay: 20,
        allowWhileTyping: true,
        allowDuringLiveGesture: true,
        allowWhileTouching: true,
        allowWhileScrolling: true,
        allowDuringRecentInteraction: true,
        allowDuringExtendedBlock: true,
        interactiveCritical: true,
        maxDeferMs: 220
    });
    return false;
}

/** Clears the active module search. @returns {boolean} */
function clearManagersSearch() {
    managersSearchTerm = '';
    const input = document.getElementById('managers-search');
    if (input) input.value = '';
    if (dispatchRosterSearch()) return false;
    if (activeHomeTab === MANAGER_TRANSACTIONS_KEYED_VIEW) {
        managerTransactionsKeyedState.search = '';
        loadTransactionsKeyedDashboard(true).catch(() => {});
    }
    if (activeHomeTab === MANAGER_ACCESS_CONTROL_VIEW) {
        accessControlAdminState.subjectOffset = 0;
        loadAccessControlMatrix(true).catch(() => {});
    }
    if (activeHomeTab === MANAGER_CODEX_OPERATIONS_VIEW) {
        scheduleManagersRender(true);
        return false;
    }
    if (activeHomeTab === MANAGER_EVAL_REPORTS_2_VIEW) {
    GncMobileWorkspace.syncHub('managers');
    syncManagersHeaderChrome();
        refreshManagerEvalReport2BrowseRegion({ fallbackToFullRender: true });
        return false;
    }
    if (activeHomeTab === MANAGER_ACCESS_CONTROL_VIEW && document.getElementById('effective-user-access-editor')) renderNavigationPreferencesEditor('access', document.getElementById('effective-user-access-editor'));
    GncMobileWorkspace.syncHub('managers');
    syncManagersHeaderChrome();
    scheduleSearchRender('managers-search', () => {
        if (activeHomeTab === 'moves' && renderManagerMovePlannerNow(false)) return;
        scheduleManagersRender(true);
    }, managersSearchTerm, {
        force: true,
        skipDebounce: true,
        typingDelay: 10,
        allowWhileTyping: true,
        allowDuringLiveGesture: true,
        allowWhileTouching: true,
        allowWhileScrolling: true,
        allowDuringRecentInteraction: true,
        allowDuringExtendedBlock: true,
        interactiveCritical: true,
        maxDeferMs: 180
    });
    return false;
}

/** @param {HTMLInputElement} input Search field. @param {number|null} start Selection start.
 * @param {number|null} end Selection end. @returns {void} Restores a supported caret. */
function restoreManagerSearchCaret(input,start,end) {
    try {
        input.focus({ preventScroll: true });
        if (start !== null && end !== null) input.setSelectionRange(start,end);
    } catch {
        globalThis.safeIgnoreProbeError?.("handleManagersSearch");
    }
}

/** @param {object} view Mounted roster commands. @returns {object} Manager header lifecycle. */
function bindRosterHeader(view) {
    const input=document.getElementById('managers-search');
    const scheduled=input.oninput;
    input.oninput=handleManagersSearch;
    const search={
        get placeholder() {
            return view.controls() ? 'Search AURA, modules, views, fields, actions...' :
                'Search name, @username, phone, ext, email, role, farm...';
        },
        apply:value=>view.search(value)
    };
    const sync=()=>{
        managersSearchTerm=view.query();
        input.value=managersSearchTerm;
        syncManagersHeaderChrome();
    };
    view.onRender(sync);
    queueMicrotask(()=>{ if (activeRosterHeader()===search) sync(); });
    return {search,destroy(){
        if (input.oninput===handleManagersSearch) input.oninput=scheduled;
        view.destroy();
    }};
}

function activeRosterHeader() {
    if (activeHomeTab!=='table-management' || managerTableManagementSelection!=='user-role-access') return null;
    return managerTableManagementInstance?.search;
}


function dispatchRosterSearch() {
    const search=activeRosterHeader();
    if (!search) return false;
    search.apply(managersSearchTerm);
    syncManagersHeaderChrome();
    return true;
}
