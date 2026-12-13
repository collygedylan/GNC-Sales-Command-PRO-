/** @param {object} profile Active native profile. @param {object} matrix Resolved signed access.
 * @param {string} username Current app account. @returns {object} Strict AgMetric entry permissions. */
function agMetricManagerNavGrants(profile,matrix,username) {
    const name=normalizeSignedAppUsername(username);
    const verified=!!profile?.id && !!name && profile.username===name && matrix?.verified===true
        && (!matrix.profile_id || matrix.profile_id===profile.id)
        && matrix.username===name && matrix.active!==false && !profile.disabled_at && !profile.must_change_password;
    return {
        canViewTableManagement:verified && matrix.manage_tables==='Y',
        canManageAccessControl:verified && name==='dylan_collyge' && profile.role==='super-admin'
            && matrix.manage_user_access==='Y'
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
    const safeApprovalTabs = Array.isArray(approvalTabs) ? approvalTabs : getManagerApprovalTabs(access);
    const safeToolTabs = Array.isArray(toolTabs) ? toolTabs : getManagerToolTabs(access);
    const options = [];
    if (['dylan_collyge', 'megan_kelly', 'jd_jones'].includes(String(currentUser || '').trim().toLowerCase())) {
        options.push({ id: MANAGER_RUNTIME_WATCHDOG_VIEW, label: 'WATCHDOG MONITOR' });
    }
    safeToolTabs.forEach((tab) => options.push(Object.assign({}, tab)));
    safeApprovalTabs
        .filter((tab) => ![SHEAR_APPROVAL_VIEW, NCR_APPROVAL_NEW_CROP_VIEW].includes(String(tab && tab.id || '').trim().toLowerCase()))
        .forEach((tab) => options.push(Object.assign({}, tab)));
    if (access.canViewProductivity) options.push({ id: 'productivity', label: 'Productivity' });
    const seen = new Set();
    return options.filter((option) => {
        const id = String(option && option.id || '').trim().toLowerCase();
        if (!id || seen.has(id) || (typeof document !== 'undefined' && hideAgMetricManagerOption(id))) return false;
        if (id===MANAGER_TABLE_MANAGEMENT_VIEW && !entry.canViewTableManagement) return false;
        if (id===MANAGER_ACCESS_CONTROL_VIEW && !entry.canManageAccessControl) return false;
        seen.add(id);
        return true;
    });
}

function hideAgMetricManagerOption(id) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow')) return false;
    return ['reports','eval-reports','communication','comm','bloomscapes-lab'].includes(id);
}

/** @param {string} content Mounted table markup. @param {string} selected Table identity. @returns {string} Manager table workspace. */
function renderManagerDirectoryWorkspace(content, selected) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow')) return renderManagerTableManagementWorkspace(content,selected);
    const items = managerTableItemsWithConsolidation(getManagerTableManagementItems());
    const available = items.filter(item => item.id === selected || showAgMetricTable(item.id));
    const visible = globalThis.GncUserRosterAccess?.rosterTableItems(available,selected) ?? available;
    return renderManagerTableWorkspaceMarkup(consolidationWorkspaceContent(content,selected),selected,visible,managersSearchTerm,esc);
}

/** @param {string} id Directory entry identity. @returns {boolean} Whether the entry belongs in the current app’s Table Management menu. */
function showAgMetricTable(id) {
    if (!globalThis.document?.documentElement?.hasAttribute('data-agmetric-shadow')) return true;
    return !['action-discrepancy','president-command-center','approved-execution-plan',
        'bunch-notes-simulator','scientific-evidence','water-rating','header-control','prod-schedule'].includes(id);
}
