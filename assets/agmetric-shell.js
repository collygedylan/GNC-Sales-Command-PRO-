/** @param {object} profile Active native profile. @param {object} matrix Resolved signed access.
 * @param {string} username Current app account. @returns {object} Strict AgMetric entry permissions. */
function agMetricManagerNavGrants(profile,matrix,username) {
    const name=normalizeSignedAppUsername(username);
    const verified=!!profile?.id && !!name && profile.username===name && matrix?.verified===true
        && (!matrix.profile_id || matrix.profile_id===profile.id)
        && matrix.username===name && matrix.active!==false && !profile.disabled_at && !profile.must_change_password;
    return {
        canViewTableManagement:verified && matrix.manage_tables==='Y',
        canManageAccessControl:verified && matrix.manage_user_access==='Y'
            && ((name==='dylan_collyge' && profile.role==='super-admin')
                || (profile.role==='admin' && matrix.profile_id===profile.id))
    };
}

/** @param {object} access Existing Managers grants. @returns {object} Manager grants for the current shell. */
function applyManagerEntryGrants(access) {
    if (!isAgMetricManagerWorkspace()) return access;
    const profile=nativeAuthSessionActive && !borrowedHelpPreview() ? nativeAuthProfile : null;
    const grants=agMetricManagerNavGrants(profile,resolveUserAccessMatrix(),currentUser);
    return {...access,...grants};
}

/** @param {string} key Table destination. @returns {boolean} Whether the current account can enter it. */
function canEnterManagerTableDestination(key) {
    if (!isAgMetricManagerWorkspace()) return true;
    if (key==='user-controls' && currentUser!=='dylan_collyge') return false;
    if (key==='assigned-items') return canViewAssignedItemsExport();
    if (getManagerTableManagementLegacyTab(key) || managerTableArchiveRoute(key)) return true;
    const access=applyManagerEntryGrants(getManagersToolAccess());
    return ['user-controls','user-role-access'].includes(key)
        ? access.canManageAccessControl : access.canViewTableManagement;
}

/** @param {string} key Table destination. @returns {string} Existing standalone route when applicable. */
function getManagerTableManagementLegacyTab(key='') {
    if (key==='user-role-access' && isAgMetricManagerWorkspace()) return '';
    return {'assigned-items':'assigned-items-export','customer-assignments':'customer-rep-map',
        'user-role-access':'access-control','production-schedule':'production-schedule','av-note-users':'av-blanks-photo-bypass',
        'season':'season-settings','season-priority':'season-priority'}[key] || '';
}

/** @param {object} access Current Managers permissions. @returns {Array} Tool tabs, including the signed roster grant. */
function managerNavigationTabs(access) {
    const tabs = [];
    if (access.canViewMoves) tabs.push({ id: 'moves', label: 'Move' });
    if (access.canManageSeasonSettings) tabs.push({ id: APP_SEASON_SETTINGS_VIEW, label: 'Season' });
    if (access.canViewSeasonPriority) tabs.push({ id: MANAGER_SEASON_PRIORITY_VIEW, label: 'Season Priority' });
    if (access.canViewProductionSchedule) tabs.push({ id: MANAGER_PRODUCTION_SCHEDULE_VIEW, label: 'Production Schedule' });
    if (access.canViewHrCommand) tabs.push({ id: MANAGER_HR_COMMAND_VIEW, label: 'HR & Labor' });
    if (access.canManageCompanyDirectory) tabs.push({ id: MANAGER_COMPANY_DIRECTORY_VIEW, label: 'Company Directory' });
    if (access.canManageAvBlanksPhotoBypass) tabs.push({ id: AV_BLANKS_PHOTO_BYPASS_SETTINGS_VIEW, label: 'AV Note Users' });
    if (access.canManageItemInquiryCoverage) tabs.push({ id: ITEM_INQUIRY_COVERAGE_SETTINGS_VIEW, label: 'Inquiry Coverage' });
    if (access.canViewTransactionsKeyed) tabs.push({ id: MANAGER_TRANSACTIONS_KEYED_VIEW, label: 'Transactions Keyed' });
    if (access.canViewTableManagement) {
        tabs.push({ id: MANAGER_TABLE_MANAGEMENT_VIEW, label: 'Table Management' });
    }
    if (access.canViewAssignedItemsExport) tabs.push({ id: MANAGER_ASSIGNED_ITEMS_EXPORT_VIEW, label: 'Assigned Items' });
    if (access.canManageCustomerRepMappings) tabs.push({ id: MANAGER_CUSTOMER_REP_MAP_VIEW, label: 'Customer Assignments' });
    if (access.canViewEvalReports2) tabs.push({ id: MANAGER_EVAL_REPORTS_2_VIEW, label: 'Eval Reports #2' });
    if (access.canViewHistoricalReport) tabs.push({ id: MANAGER_HISTORICAL_REPORT_VIEW, label: 'Historical Report' });
    if (access.canViewBlockClearing) tabs.push({ id: MANAGER_BLOCK_CLEARING_VIEW, label: 'Block Clearing' });
    if (applyManagerEntryGrants(access).canManageAccessControl) tabs.push({ id: MANAGER_ACCESS_CONTROL_VIEW, label: 'User & Role Access' });
    if (access.canViewCodexOperations) tabs.push({ id: MANAGER_CODEX_OPERATIONS_VIEW, label: 'Codex Operations' });

    if (access.canViewLaborHours) tabs.push({ id: 'hours', label: 'Labor Hours' });
    return tabs;
}

/** @returns {string} Build token associated with the rendered Home badge. */
function getDisplayedShellBuild() {
    const badge = document.getElementById('header-version');
    return String(badge?.dataset?.shellBuild || badge?.textContent || '').trim();
}

/** @returns {void} Updates both shell badges from the release metadata. */
function mountReleaseBadges() {
    const build = window.__APP_RELEASE_VERSION__;
    if (!build) return;
    const label = document.querySelector('meta[name="agmetric-release"]')?.content || build;
    for (const id of ['header-version','app-release-version']) {
        const pill = document.getElementById(id);
        if (!pill) continue;
        if (pill.dataset.shellBuild !== build) pill.dataset.shellBuild = build;
        if (pill.textContent !== label) pill.textContent = label;
    }
}

/** @param {object} access Manager grants. @param {Array|null} approvalTabs Authorized approvals. @param {Array|null} toolTabs Authorized tools. @returns {Array} Visible menu options. */
function getManagerModuleOptions(access = getManagersToolAccess(), approvalTabs = null, toolTabs = null) {
    const entry=applyManagerEntryGrants(access);
    const safeApprovalTabs = Array.isArray(approvalTabs) ? approvalTabs : [];
    const safeToolTabs = Array.isArray(toolTabs) ? toolTabs : getManagerToolTabs(access);
    const options = [];
    if (['dylan_collyge', 'megan_kelly', 'jd_jones'].includes(String(currentUser || '').trim().toLowerCase())) {
        options.push({ id: MANAGER_RUNTIME_WATCHDOG_VIEW, label: 'WATCHDOG MONITOR' });
    }
    safeToolTabs.forEach((tab) => options.push(Object.assign({}, tab)));
    safeApprovalTabs
        .forEach((tab) => options.push(Object.assign({}, tab)));
    if (access.canViewProductivity) options.push({ id: 'productivity', label: 'Productivity' });
    const seen = new Set();
    return options.filter((option) => {
        const id = String(option && option.id || '').trim().toLowerCase();
        if (!id || seen.has(id) || hideAgMetricManagerOption(id)) return false;
        if (id===MANAGER_TABLE_MANAGEMENT_VIEW && !entry.canViewTableManagement) return false;
        if (id===MANAGER_ACCESS_CONTROL_VIEW && !entry.canManageAccessControl) return false;
        seen.add(id);
        return true;
    });
}

/** @param {string} id Candidate menu key. @returns {boolean} Whether a stale shortcut must stay hidden. */
function hideAgMetricManagerOption(id) {
    return ['reports','eval-reports','communication','comm','bloomscapes-lab','bloomscapes-inventory',
        'not-on-inventory','not-on-inventory-approvals','bloomscapes-hl-keying','inventory-transaction-history',
        'action-discrepancy','delivery-recovery'].includes(id);
}

/** @param {string} content Mounted table markup. @param {string} selected Table identity. @returns {string} Manager table workspace. */
function renderManagerDirectoryWorkspace(content, selected) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow')) return renderManagerTableManagementWorkspace(content,selected);
    if (selected==='user-role-access') {
        return `<section id="view-table-management" data-table-directory-mode="table"
            data-selected-table="user-role-access" aria-label="User Roster &amp; Access">
            <div class="table-management-workspace" data-table-workspace>${content}</div>
        </section>`;
    }
    const items = managerTableItemsWithConsolidation(getManagerTableManagementItems());
    const available = items.filter(item => item.id === selected || showAgMetricTable(item.id));
    const visible = globalThis.GncUserRosterAccess?.rosterTableItems(available,selected) ?? available;
    return renderManagerTableWorkspaceMarkup(consolidationWorkspaceContent(content,selected),selected,visible,managersSearchTerm,esc);
}

/** @param {string} id Directory entry identity. @returns {boolean} Whether the entry belongs in the current app’s Table Management menu. */
function showAgMetricTable(id) {
    if (!globalThis.document?.documentElement?.hasAttribute('data-agmetric-shadow')) return true;
    return !['president-command-center','approved-execution-plan',
        'bunch-notes-simulator','scientific-evidence','water-rating','header-control','prod-schedule'].includes(id);
}

/** @param {HTMLElement} detail Current editor. @param {string} value Global query. @returns {void} Filters visible rows. */
function filterRosterInspector(detail,value) {
    const term=value.trim().toLowerCase().replaceAll('_',' ');
    const match=label=>label.toLowerCase().includes(term);
    for (const toggle of detail.querySelectorAll('.roster-switch')) {
        toggle.hidden=!match(toggle.querySelector('input')?.getAttribute('aria-label') || toggle.textContent);
    }
    for (const section of detail.querySelectorAll('details')) {
        const hit=Boolean(section.querySelector('.roster-switch:not([hidden])'));
        section.hidden=!!term && !hit;
        if (term && hit) section.open=true;
    }
    for (const group of detail.querySelectorAll('.roster-module,.roster-farm-toggles,.roster-global-tools')) {
        group.hidden=!!term && !group.querySelector('.roster-switch:not([hidden])');
    }
}
