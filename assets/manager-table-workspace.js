
const tableDirectoryDetails = {
    'assigned-items':['Assigned Items','Set default owners for inventory items.'],
    'user-controls':['User Controls','Manage user profiles, farm access and permissions.'],
    'ph-job-codes':['10-PH Job Codes','Park Hill job codes and departments.'],
    'tx-job-codes':['20-TX Job Codes','El Campo job codes and descriptions.'],
    'user-role-access':['User & Role Access','Review individual permissions and role defaults.'],
    'company-directory':['Company Directory','Find people and manage their farm access.'],
    'customer-assignments':['Customer Assignments','Manage customer and consignee rep assignments.'],
    'inquiry-coverage':['Inquiry Coverage','Manage primary and backup inquiry recipients.'],
    'av-note-users':['AV Note Users','Manage access to availability notes.'],
    season:['Season','Manage season settings.'],
    'season-priority':['Season Priority','Review priorities by season.'],
    'production-schedule':['Production Schedule','Review the production plan.'],
    'prod-schedule':['Production Schedule','Review the production plan.'],
    'president-command-center':['President Command Center','Review nursery planning decisions.'],
    'approved-execution-plan':['Approved Execution Plan','View approved work and planting plans.'],
    'bunch-notes-simulator':['Bunch Notes Simulator','Review proposed bunch notes and issues.'],
    'header-control':['Header Control','Map imported column headings to standard fields.'],
    'water-rating':['Water Rating','Review nursery water requirements.'],
    'nursery-items':['Items','Review nursery item references.'],
    'nursery-locations':['Locations','Review nursery blocks and locations.'],
    'scientific-evidence':['Scientific Evidence Log','Review evidence for nursery water ratings.']
};

/** @param {object} access Tool permissions. @returns {Array} Visible table destinations. */
function getManagerTableManagementItems(access = getManagersToolAccess()) {
    const rosterAccess=typeof applyManagerEntryGrants==='function'
        ? applyManagerEntryGrants(access).canManageAccessControl : access.canManageAccessControl;
    return [
        ...(globalThis.GncNurseryModel?.TABLES || []).map(item => ({...item,visible:canViewNurseryCommandTables()})),
        {id:'user-controls',label:'User_Controls',section:'editable',visible:access.canManageAccessControl && currentUser==='dylan_collyge'},
        {id:'ph-job-codes',label:'10-PH_job_codes',section:'editable',visible:isFullAppAdministrator() && getBloomscapesFarm()==='10-PH'},
        {id:'tx-job-codes',label:'20-TX_job_codes',section:'editable',visible:isFullAppAdministrator() && getBloomscapesFarm()==='20-TX'},
        { id:'assigned-items', label:'Assigned Items', section:'editable', visible:access.canViewAssignedItemsExport },
        { id:'company-directory', label:'Company Directory', section:'editable', visible:typeof canonicalFeaturePermission !== 'function' || canonicalFeaturePermission('can_access_manager_tab') !== false },
        { id:'inquiry-coverage', label:'Inquiry Coverage', section:'editable', visible:typeof canonicalFeaturePermission !== 'function' || canonicalFeaturePermission('can_access_manager_tab') !== false },
        { id:'customer-assignments', label:'Customer Assignments', section:'editable', visible:access.canManageCustomerRepMappings },
        { id:'user-role-access', label:'User & Role Access', section:'editable', visible:rosterAccess },
        { id:'av-note-users', label:'AV Note Users', section:'editable', visible:access.canManageAvBlanksPhotoBypass },
        { id:'season', label:'Season', section:'editable', visible:access.canManageSeasonSettings },
        { id:'season-priority', label:'Season Priority', section:'editable', visible:access.canViewSeasonPriority },
        { id:'production-schedule', label:'PROD SCHEDULE 102726 (2026-10-29_1232)', section:'schedule', visible:access.canViewProductionSchedule },
        { id:'historical-drive-mode', label:'Historical Drive Mode', section:'archive', visible:canUseHistoricalRequests() },
        { id:'historical-soc-open-orders', label:'Historical SOC Open Orders', section:'archive', visible:canUseHistoricalRequests() },
        { id:'historical-soc-reserves', label:'Historical SOC Reserves', section:'archive', visible:canUseHistoricalRequests() },
        { id:'historical-requests', label:'Historical Requests', section:'archive', visible:canUseHistoricalRequests() },
        { id:'photo-history', label:'Photo History', section:'archive', visible:canOpenPhotoHistory() }
    ].filter(item => item.visible).map(item => ({...item,label:tableDirectoryDetails[item.id]?.[0] || item.label}));
}

/** @param {Array} items Visible tables. @returns {Array} Ordered directory. */
function managerTableDirectoryItems(items) {
    const order = ['assigned-items','user-controls','ph-job-codes','tx-job-codes','user-role-access','company-directory',
        'customer-assignments','inquiry-coverage','av-note-users','season','season-priority'];
    const schedules = items.filter(item => item.nursery
        || item.section === 'schedule' && !items.some(row => row.id === 'prod-schedule'));
    return [...order.map(key => items.find(item => item.id === key)).filter(Boolean), ...schedules];
}

/** @param {string} content Panel. @param {string} selected Key. @param {Array} items Choices. @param {string} query Filter. @param {Function} escape Text encoder. @returns {string} Workspace markup. */
function renderManagerTableWorkspaceMarkup(content, selected, items, query, escape) {
    const directory = managerTableDirectoryItems(items);
    if (!selected) return renderManagerTableDirectoryMarkup(directory, query, escape);
    const active = items.find(item => item.id === selected);
    const choices = [...directory, ...items.filter(item => item.section === 'archive')];
    const options = choices.map(item => renderManagerTableOption(item,selected,escape)).join('');
    const title = escape(active?.label || selected);
    return `<section id="view-table-management" data-table-directory-mode="table"
        data-selected-table="${escape(selected)}" aria-label="Table Management workspace">
        <nav class="table-management-selector" data-table-selector aria-label="Table navigation">
            <button type="button" data-table-all onclick="return openManagerTableManagement()">← All Tables</button>
            <strong class="table-management-title" title="${title}">${title}</strong>
            <select data-table-switch aria-label="Switch Table" onchange="return openManagerTableManagement(this.value)">
                <option value="" selected disabled>Switch Table ▾</option>${options}
            </select>
        </nav>
        <div class="table-management-workspace" data-table-workspace>${content}</div>
    </section>`;
}

/** @param {object} item Table. @param {string} selected Key. @param {Function} escape Text encoder. @returns {string} Table option. */
function renderManagerTableOption(item,selected,escape) {
    return `<option value="${escape(item.id)}" data-manager-table-pill="${escape(item.id)}" aria-pressed="${item.id === selected}">${escape(item.label)}</option>`;
}

/** @param {Array} directory Tables. @param {string} query Filter. @param {Function} escape Text encoder. @returns {string} Directory markup. */
function renderManagerTableDirectoryMarkup(directory, query, escape) {
    const search = String(query || '').trim().toLowerCase();
    const cards = directory.map(item => renderManagerTableChoice(item,search,escape)).join('');
    return `<section id="view-table-management" data-table-directory-mode="index"
        data-selected-table="" aria-label="Table Management directory">
        <div class="table-management-directory" data-table-directory>${cards}</div>
    </section>`;
}

/** @param {object} item Table. @param {string} search Filter. @param {Function} escape Text encoder. @returns {string} Directory button. */
function renderManagerTableChoice(item,search,escape) {
    const description = tableDirectoryDetails[item.id]?.[1] || item.description || '';
    const hidden = search && !(item.label+' '+description).toLowerCase().includes(search) ? 'hidden' : '';
    return `<button type="button" class="admin-directory-card" data-manager-table-card="${escape(item.id)}" ${hidden}
        onclick="return openManagerTableManagement(this.dataset.managerTableCard)">
        <span class="admin-directory-copy"><strong>${escape(item.label)}</strong><small>${escape(description)}</small></span>
        <span class="admin-directory-chevron" aria-hidden="true">›</span>
    </button>`;
}
/** @param {Array} sources Group sources. @param {Map} index Target. @param {Function} indexRow Row indexer. @returns {void} Updates the index. */
function indexAssignedPlantGroupSources(sources, index, indexRow) {
    for (const source of new Set(sources)) indexAssignedPlantGroupEntries(source, index, indexRow);
}

function indexAssignedPlantGroupEntries(source, index, indexRow) {
    for (const entry of source?.values?.() || []) {
        if (Array.isArray(entry)) entry.forEach(row => indexRow(index, row));
        else indexRow(index, entry);
    }
}

/** @param {object} access Current permissions. @returns {Array} Visible tools. */
function getManagerToolTabs(access = getManagersToolAccess()) {
    return managerNavigationTabs(access);
}


/** @returns {string} Transactions panel. */
function renderTransactionsKeyedPanel() {
    if (!canViewTransactionsKeyed()) return '<div class="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm font-bold text-slate-400">Transactions Keyed is available only to Dylan, Megan, and JD.</div>';
    const state = managerTransactionsKeyedState;
    if (!state.loaded && !state.loading) setTimeout(() => loadTransactionsKeyedDashboard(false), 0);
    const summary = state.summary || {};
    const summaryCards = [
        ['Canonical Files', summary.canonicalFiles, 'ph-files'],
        ['Rows', summary.totalRows, 'ph-list-numbers'],
        ['Creators', summary.distinctCreators, 'ph-users-three'],
        ['Duplicates', summary.duplicateFiles, 'ph-copy'],
        ['Excluded', summary.excludedRows, 'ph-warning-circle']
    ].map(([label, value, icon]) => `<div class="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm"><div class="flex items-center justify-between gap-2"><div class="text-[9px] font-black uppercase tracking-[0.13em] text-slate-400">${escapeHtml(label)}</div><i class="ph-bold ${icon} text-emerald-500"></i></div><div class="mt-2 text-2xl font-black text-slate-900">${escapeHtml(formatTransactionsKeyedCount(value))}</div></div>`).join('');
    const dateOptions = state.availableDates.map((entry) => `<option value="${escapeHtml(String(entry.transaction_date || '').slice(0, 10))}" ${String(entry.transaction_date || '').slice(0, 10) === state.selectedDate ? 'selected' : ''}>${escapeHtml(formatTransactionsKeyedDate(entry.transaction_date))} — ${escapeHtml(formatTransactionsKeyedCount(entry.row_count))} rows</option>`).join('');
    const errorHtml = state.error ? `<div class="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700"><div>${escapeHtml(state.error)}</div><button type="button" class="mt-3 rounded-xl border border-red-200 bg-white px-4 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-red-700" onclick="return loadTransactionsKeyedDashboard(true)">Retry</button></div>` : '';
    const loadingHtml = state.loading && !state.loaded ? '<div class="rounded-2xl border border-emerald-100 bg-white p-8 text-center text-sm font-black text-emerald-700">Loading Transactions Keyed...</div>' : '';
    return `<div class="space-y-5">
        <div class="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm"><div class="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between"><div><div class="text-[10px] font-black uppercase tracking-[0.16em] text-[#007a4d]">Manager Reporting</div><div class="mt-1 text-xl font-black text-slate-900">Transactions Keyed</div><div class="mt-1 max-w-3xl text-[12px] font-semibold text-slate-500">Each imported row is one keyed occurrence. Daily shares use Transaction Date in America/Chicago; exact duplicate workbooks are archived without double-counting.</div></div><button type="button" class="min-h-[44px] rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.13em] text-emerald-800 ${state.loading ? 'pointer-events-none opacity-60' : ''}" onclick="return loadTransactionsKeyedDashboard(true)"><i class="ph-bold ph-arrows-clockwise mr-1"></i>${state.loading ? 'Refreshing' : 'Refresh'}</button></div><div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2"><label class="text-[10px] font-black uppercase tracking-[0.13em] text-slate-500">Date<select class="mt-1 min-h-[48px] w-full rounded-xl border border-emerald-100 bg-white px-3 text-sm font-black text-slate-900" onchange="return setTransactionsKeyedDate(this.value)">${dateOptions || '<option value="">No dates imported</option>'}</select></label><label class="text-[10px] font-black uppercase tracking-[0.13em] text-slate-500">Created By Search<div class="mt-1 flex gap-2"><input id="transactions-keyed-search" type="search" class="min-h-[48px] min-w-0 flex-1 rounded-xl border border-emerald-100 bg-white px-3 text-sm font-bold text-slate-900" value="${escapeHtml(state.search || '')}" placeholder="Search a name" oninput="return setTransactionsKeyedSearch(this.value)"><button type="button" class="min-h-[48px] rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-black uppercase text-slate-600" onclick="return clearTransactionsKeyedSearch()">Clear</button></div></label></div></div>
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">${summaryCards}</div>
        <div class="rounded-2xl border border-blue-100 bg-blue-50/50 p-4"><div class="text-[10px] font-black uppercase tracking-[0.15em] text-blue-700">Imported Range</div><div class="mt-1 text-sm font-black text-slate-800">${escapeHtml(formatTransactionsKeyedDate(summary.firstTransactionDate))} – ${escapeHtml(formatTransactionsKeyedDate(summary.lastTransactionDate))}</div></div>
        ${errorHtml}${loadingHtml}
        <section class="space-y-3"><div class="flex flex-wrap items-end justify-between gap-2"><div><div class="text-[10px] font-black uppercase tracking-[0.15em] text-[#007a4d]">Date View</div><h3 class="mt-1 text-lg font-black text-slate-900">${escapeHtml(formatTransactionsKeyedDate(state.selectedDate || summary.selectedDate))}</h3></div><div class="text-[10px] font-black uppercase tracking-[0.12em] text-slate-400">${escapeHtml(formatTransactionsKeyedCount(state.dateMetrics.length))} names</div></div>${renderTransactionsKeyedMetricTable(state.dateMetrics, false)}</section>
        <section class="space-y-3"><div class="flex flex-wrap items-end justify-between gap-2"><div><div class="text-[10px] font-black uppercase tracking-[0.15em] text-[#007a4d]">All Dates</div><h3 class="mt-1 text-lg font-black text-slate-900">Daily and Historical Shares</h3></div><div class="text-[10px] font-black uppercase tracking-[0.12em] text-slate-400">${escapeHtml(formatTransactionsKeyedCount(state.allDates.length))} of ${escapeHtml(formatTransactionsKeyedCount(state.allDatesTotal))}</div></div>${renderTransactionsKeyedMetricTable(state.allDates, true)}${state.allDatesHasMore && !state.loadingMoreDates && !state.error ? `<bloomscapes-page-edge data-page="share-dates"></bloomscapes-page-edge>` : ''}</section>
        <section class="space-y-3"><div class="flex flex-wrap items-end justify-between gap-2"><div><div class="text-[10px] font-black uppercase tracking-[0.15em] text-[#007a4d]">Processed Files</div><h3 class="mt-1 text-lg font-black text-slate-900">Import Ledger</h3></div><div class="text-[10px] font-black uppercase tracking-[0.12em] text-slate-400">${escapeHtml(formatTransactionsKeyedCount(state.files.length))} of ${escapeHtml(formatTransactionsKeyedCount(state.filesTotal))}</div></div>${renderTransactionsKeyedFiles(state.files)}${state.filesHasMore && !state.loadingMoreFiles && !state.error ? `<bloomscapes-page-edge data-page="share-files"></bloomscapes-page-edge>` : ''}</section>
    </div>`;
}

/** @returns {string} Historical report panel. */
function renderManagerHistoricalReportPanel() {
    if (!canViewManagerHistoricalReport()) {
        return '<div class="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm font-bold text-slate-400">Historical Reports are available only to Dylan and Megan.</div>';
    }
    return renderManagerImportedFilesPanel();
}

let managerSeasonFlight = null;

/** @param {boolean} force Ignore a previously confirmed result.
 * @returns {Promise<object>} Shared authenticated read for this account. */
function readManagerSeasonOnce(force = false) {
    const identity = getSupabaseReadIdentityScope();
    if (managerSeasonFlight?.identity === identity) return managerSeasonFlight.promise;
    if (appSeasonSettingsRemoteLoaded && !force) return Promise.resolve(getCurrentAppSeasonSettings());
    appSeasonSettingsRemoteLoading = true;
    const flight = {identity};
    managerSeasonFlight = flight;
    flight.promise = confirmManagerSeasonRead(flight);
    return flight.promise;
}

/** @param {object} flight Owner of the active read.
 * @returns {Promise<object>} Current settings after checking for a newer save. */
async function confirmManagerSeasonRead(flight) {
    try {
        const settings = await callManagerSeasonSettings({operation:'read'});
        if (managerSeasonFlight !== flight) return getCurrentAppSeasonSettings();
        writeLocalAppSeasonSettings(settings);
        appSeasonSettingsRemoteLoaded = true;
        return getCurrentAppSeasonSettings();
    } finally {
        if (managerSeasonFlight === flight) {
            managerSeasonFlight = null;
            appSeasonSettingsRemoteLoading = false;
            if (!appSeasonSettingsRemoteLoaded) scheduleHomeOrManagersRender(true);
        }
    }
}
