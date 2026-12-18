function getNurseryTableManagementOptions(identity) {
    const authorized=()=>identity===getSupabaseReadIdentityScope() && canViewNurseryCommandTables();
    return {
        nurseryIdentity:identity, nurseryApprovedBy:String(currentUser || 'Reviewer'), nurseryAuthorized:authorized,
        inventory:()=>fullInventory, inventoryReady:()=>getDatasetState('master').rowCompleteness==='complete',
        inventoryRevision:()=>getDatasetLoadSignature('master')+':'+resolvedViewStateEpoch,
        onBunchNoteSaved:(row,decision)=>{
            const uid=String(row?.unique_id || row?.UNIQUE_ID || '');
            const live=!row?.synthetic && fullInventory.find(item=>String(item.unique_id || item.UNIQUE_ID || '')===uid);
            if (live) live.approved_bunch_note=decision?.notes || '';
            invalidateDriveResolvedCardState();
        },
        onBunchNoteError:message=>showToast('Bunch Note save failed',message,true),
        nurserySendPdf:async (payload,commandId)=>{
            if (!authorized()) throw new Error('NURSERY_ACCESS_DENIED');
            const result=await postAppFunctionJson(APP_API_FUNCTION_URL,
                {action:'bunch_note',operation:'nursery_pdf',payload,commandId},{timeoutMs:45000,idempotencyKey:commandId});
            if (identity!==getSupabaseReadIdentityScope()) throw staleSupabaseReadScopeError();
            if (!result?.ok) throw new Error(result?.message || 'PDF email was not queued.');
            return result.data;
        },
        nurseryRequest:createBloomscapesNurseryTransport(identity)
    };
}

/** @param {HTMLElement} root Workspace host. @returns {void} Mounts the authorized mapping editor. */
function mountCustomerRepMappingView(root) {
    if (!root || !canManageCustomerRepMappings()) { destroyCustomerRepMappingView(); return; }
    const identity = getSupabaseReadIdentityScope();
    if (customerRepMappingView && customerRepMappingView.root === root && customerRepMappingView.identity === identity) return;
    destroyCustomerRepMappingView();
    if (!window.GncDatabase?.mountCustomerRepMapping) { root.textContent = 'Mapping editor is unavailable. Reload the app to update it.'; return; }
    const destroy = window.GncDatabase.mountCustomerRepMapping(root,
        createManagerExcelTransport(root, (payload, signal) => postAppFunctionJson(APP_API_FUNCTION_URL, payload, {signal, timeoutMs:30000, label:'Customer mapping'})),
        () => {
            requestModalCustomerOptionsCacheKey = '';
            requestExistingFolderGroupsCacheKey = '';
            void ensureDatasetLoaded('customerRepMap', 'full', {force:true}).catch(error => showToast('Mapping Saved', 'Refresh Request options before submitting: ' + error.message, true));
        }, identity);
    customerRepMappingView = {root, identity, destroy};
}

/** @param {HTMLElement} root Manager table host. @returns {void} Mounts the authorized selection. */
function mountManagerTableManagementPanel(root) {
    if (!root || !canAccessView('managers') || !canEnterManagerTableDestination(managerTableManagementSelection)) {
        destroyManagerTableManagement();
        return;
    }
    if (managerTableManagementInstance?.root === root) return;
    if (Object.hasOwn(sheetTabs,managerTableManagementSelection)) {
        destroyManagerTableManagement();
        managerTableManagementInstance={root,identity:getSupabaseReadIdentityScope(),selected:managerTableManagementSelection,
            tableKeys:getManagerTableManagementItems().map(item=>item.id).join('|'),...mountSheetDirectory(root,managerTableManagementSelection)};
        return;
    }
    if (currentUser==='dylan_collyge' && ['user-role-access','user-controls','company-directory'].includes(managerTableManagementSelection)) {
        destroyManagerTableManagement();
        managerTableManagementInstance = {root,identity:getSupabaseReadIdentityScope(),selected:managerTableManagementSelection,
            tableKeys:getManagerTableManagementItems().map(item=>item.id).join('|'),
            ...mountBloomscapesFarmWorkspace(root,managerTableManagementSelection)};
        return;
    }
    mountStandardManagerTableManagement(root);
}

function mountStandardManagerTableManagement(root) {
    if (canViewNurseryCommandTables()) void ensureDatasetLoaded('master', 'full', {preserveRequestedMode:true}).catch(() => false);
    destroyManagerTableManagement();
    if (!window.GncManagerTableManagement?.mountManagerTableManagement) {
        root.textContent = 'Table Management is unavailable. Reload the app to retry.';
        return;
    }
    const identity = getSupabaseReadIdentityScope();
    managerTableManagementInstance = {
        root,
        identity,
        selected: managerTableManagementSelection, tableKeys: getManagerTableManagementItems().map(item => item.id).join('|'),
        ...window.GncManagerTableManagement.mountManagerTableManagement(root, {
            selected: managerTableManagementSelection,
            onSelect: key => openManagerTableManagement(key),
            ...getNurseryTableManagementOptions(identity),
            tables: getManagerTableManagementItems().map(item => item.id),
            request: createManagerExcelTransport(root, async payload => {
                const response = await postAppFunctionJson(APP_API_FUNCTION_URL, payload, { timeoutMs:30000, label:'Table Management' });
                if (!response || response.ok === false) throw new Error(response?.message || response?.error || response?.code || 'Table Management request failed.');
                return response;
            }),
            ...managerCoverageOptions(identity),
            canOpenLegacyDirectory: getManagersToolAccess().canManageCompanyDirectory === true,
            openLegacyDirectory: () => {
                if (!getManagersToolAccess().canManageCompanyDirectory) return false;
                managerTableManagementDirectOpen = true;
                try { return setHomeTab(MANAGER_COMPANY_DIRECTORY_VIEW); }
                finally { managerTableManagementDirectOpen = false; }
            },
            openTable: key => openManagerTableManagement(key)
        })
    };
}

async function requestInventoryCoverage(command,signal) {
    const {client,owner} = await requireBloomscapesSession();
    const rpc = command ? 'prod_set_item_inquiry_coverage_v1' : 'prod_get_item_inquiry_coverage_v1';
    const deadline = AbortSignal.timeout(12000);
    const result = await client.rpc(rpc,command || {}).abortSignal(signal ? AbortSignal.any([signal,deadline]) : deadline);
    await requireBloomscapesOwner(owner);
    if (result.error) throw result.error;
    const data = result.data;
    if (!data?.ok || !Number.isSafeInteger(data.revision) || !Array.isArray(data.users) ||
        typeof data.sharonAway!=='boolean' || (data.sharonAway && !data.backupUser)) {
        throw Error('Coverage status could not be verified.');
    }
    return data;
}

function publishInventoryCoverage(data) {
    if (itemInquiryCoverageState.loaded && data.revision<itemInquiryCoverageState.revision) return;
    itemInquiryCoverageState = {...normalizeItemInquiryCoverage(data),backupUser:data.backupUser};
}

async function changeInventoryCoverage(current,away,backup) {
    const state = itemInquiryCoverageState;
    if (!current() || !state.loaded || state.saving) return;
    const command = {p_away:away,p_backup_user:away ? backup : null,
        p_expected_revision:state.revision,p_idempotency_key:crypto.randomUUID()};
    state.saving = true;
    state.error = '';
    try {
        const data = await requestInventoryCoverage(command);
        if (!current()) return;
        if (data.sharonAway!==away || data.backupUser!==command.p_backup_user ||
            data.revision!==command.p_expected_revision+1) throw Error('Coverage was not confirmed.');
        publishInventoryCoverage(data);
    } catch (error) {
        if (!current()) return;
        try {
            const latest = await requestInventoryCoverage();
            if (current()) publishInventoryCoverage(latest);
        } catch (refreshError) {
            if (current()) itemInquiryCoverageState.error = 'Refresh coverage before retrying. '+refreshError.message;
        }
        if (current() && !itemInquiryCoverageState.error) itemInquiryCoverageState.error = error.message;
    } finally {
        if (current()) state.saving = false;
    }
}

function managerCoverageOptions(identity) {
    if (!isAgMetricManagerWorkspace()) return {legacyCoverage:()=>renderItemInquiryCoveragePanel()};
    const current = () => identity===getSupabaseReadIdentityScope() && canManageItemInquiryCoverage();
    return {
        currentCoverage: () => current() ? itemInquiryCoverageState : null,
        readCoverage: async signal => {
            if (!current()) return [];
            const data = await requestInventoryCoverage(null,signal);
            if (!current() || signal.aborted) throw staleSupabaseReadScopeError();
            publishInventoryCoverage(data);
            return data.users;
        },
        changeCoverage: (away,backup) => changeInventoryCoverage(current,away,backup)
    };
}
