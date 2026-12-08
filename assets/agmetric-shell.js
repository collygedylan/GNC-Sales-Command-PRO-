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
        seen.add(id);
        return true;
    });
}

function hideAgMetricManagerOption(id) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow')) return false;
    return ['reports','eval-reports','eval-reports-2','communication','comm','bloomscapes-lab'].includes(id);
}

/** @param {string} content Mounted table markup. @param {string} selected Table identity. @returns {string} Manager table workspace. */
function renderManagerDirectoryWorkspace(content, selected) {
    if (!document.documentElement.hasAttribute('data-agmetric-shadow')) return renderManagerTableManagementWorkspace(content,selected);
    const items = managerTableItemsWithConsolidation(getManagerTableManagementItems());
    const available = items.filter(item => item.id === selected || showAgMetricTable(item.id));
    return renderManagerTableWorkspaceMarkup(consolidationWorkspaceContent(content,selected),selected,available,managersSearchTerm,esc);
}

/** @param {string} id Directory entry identity. @returns {boolean} Whether the entry belongs in the current app’s Table Management menu. */
function showAgMetricTable(id) {
    if (!globalThis.document?.documentElement?.hasAttribute('data-agmetric-shadow')) return true;
    return !['user-role-access','action-discrepancy','president-command-center','approved-execution-plan',
        'bunch-notes-simulator','scientific-evidence','water-rating','header-control','prod-schedule'].includes(id);
}
