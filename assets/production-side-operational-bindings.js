/** @param {Function} array @returns {object} Account directory adapter. */
function buildOperationalDirectorySideBinding(array) {
    return {
    enabled: (context) => typeof usesScopedProductionSoc !== 'function' || !usesScopedProductionSoc()
        || (context.view || getCurrentVisibleViewId()) !== 'home',
    stage: async ({signal} = {}) => {
        const rows = array(await supabaseFetch('ph_app_users', 'GET', null, 'select=*&order=username.asc', {signal}), 'App user directory');
        const sort = (values) => values.sort((a, b) => String(a.display || a.username || a).localeCompare(String(b.display || b.username || b), undefined, { sensitivity: 'base' }));
        const evalLabels = new Map();
        rows.forEach((row) => {
            const username = normalizeEvalAssignableUser(row.username || row.USERNAME || '');
            if (username) evalLabels.set(username, String(row.display_name || row.DISPLAY_NAME || formatAppUserDisplayName(username) || username));
        });
        return {
            rows, chat: rows.map(normalizeChatUser).filter(Boolean),
            generic: sort(rows.map(normalizeAssignableAppUserEntry).filter(Boolean)),
            flyer: sort(rows.map(normalizeFlyerAssignableUserEntry).filter(Boolean)),
            dock: sort(Array.from(new Set(rows.filter((row) => isDockAssignableRoleValue(row.role || row.ROLE)).map((row) => String(row.username || row.USERNAME || '').trim()).filter(Boolean)))),
            evalUsers: sort(Array.from(new Set(rows.filter((row) => isEvalRoleValue(row.role || row.ROLE || '')).map((row) => normalizeEvalAssignableUser(row.username || row.USERNAME || '')).filter((name) => name && !EVAL_TASK_INACTIVE_USERS.has(name))))),
            evalLabels,
            email: rows.map(normalizeAppEmailRecipientUserEntry).filter(Boolean),
            admin: rows.map(normalizeAdminRecipientUserEntry).filter(Boolean)
        };
    },
    commit: (value) => {
        departmentCalendarState.users = value.rows; chatUsers = value.chat;
        dockAssignableUsers = value.dock; assignableAppUsers = value.generic; assignableAppUsersLoaded = true;
        flyerAssignableUsers = value.flyer; evalAssignableUsers = value.evalUsers; evalAssignableUserLabels = value.evalLabels;
        evalAssignableUsersDirectoryResolved = true; evalAssignableUsersLastAttemptAt = Date.now();
        applyAppEmailRecipientUsersToRepGroups(value.email); appEmailRecipientUsersLoaded = true;
        applyAdminRecipientUsersToRepGroups(value.admin); appAdminRecipientUsersLoaded = true;
        applyEvalRecipientUsersToRepGroups(getEvalAssignableUserList());
        // Select values, checkbox state and unsaved text are owned
        // by their dialogs and are never reset by cache refresh.
    }
};
}

/** @param {Function} array @returns {object} Location Work adapter. */
function buildLocationWorkSideBinding(array) {
    return {
    // The protected list/get API restricts non-Dylan users to
    // their assignments. Only job creation is Dylan-only.
    enabled: (ctx) => !!ctx.username,
    scope: (ctx) => ctx.locationWorkJobId || '',
    stage: async (ctx) => {
        const rows = array((await locationWorkApi('list', { status: 'all' }, { timeoutMs: 20000 })).data, 'Location Work');
        const index = rows.findIndex((row) => String(row.id || '') === ctx.locationWorkJobId);
        if (index >= 0) {
            const detail = (await locationWorkApi('get', { jobId: ctx.locationWorkJobId }, { timeoutMs: 20000 })).data;
            if (!detail || String(detail.id || '') !== ctx.locationWorkJobId) throw new Error('Location Work detail returned an invalid response.');
            rows[index] = detail;
        }
        return rows;
    },
    commit: (rows) => { locationWorkRows = rows; locationWorkLoaded = true; locationWorkError = ''; }
};
}

/** @param {AbortSignal} [signal] @returns {Promise<object>} Account-scoped assignments. */
function readVerifiedEvalWorkQueue(signal) {
    const owner = getSupabaseReadIdentityScope();
    return runDedupeSupabaseRead('eval-work:active-assignments', async read => {
        const result = await evalWorkApi('list', {}, { timeoutMs: 20000, signal: read.signal });
        if (!Array.isArray(result.data)) throw Error('Invalid Eval Work assignment list');
        return {owner, rows: result.data, manager: result.manager === true};
    }, {signal, retainOnGenerationChange: !signal, maxAttempts: 1});
}

/** @param {object} value @returns {void} Commits an authenticated assignment list. */
function applyVerifiedEvalWorkQueue(value) {
    if (!value || value.owner !== getSupabaseReadIdentityScope()) return;
    evalWorkRows = value.rows;
    evalWorkManager = value.manager || isEvalWorkManagerUser();
    evalWorkLoaded = true;
    evalWorkError = '';
    if (isViewVisible('request') && activeReqTab === 'eval-work' && !activeEvalWorkDetailId) scheduleRequestRender(0, 0, true);
}

function retainEvalWorkDraftRows(error) {
    evalWorkError = String(error?.message || 'Eval Work could not be loaded.').slice(0, 180);
    if (evalWorkLoaded) return;
    evalWorkRows = readEvalWorkOfflineDraftRows();
    if (!evalWorkRows.length) return;
    evalWorkLoaded = true;
    evalWorkManager = isEvalWorkManagerUser();
    evalWorkError = 'Offline draft recovery is active. Retry before submitting so current inventory can be revalidated.';
}

/** @param {boolean} [force] @returns {Promise<object[]>} Assignments for the current account. */
async function loadEvalWorkAssignments(force = false) {
    const foreground = document.documentElement.hasAttribute('data-agmetric-shadow')
        && isViewVisible('request') && activeReqTab === 'eval-work';
    if (!foreground && typeof shouldUseProductionLiveSyncSideLoad === 'function' && shouldUseProductionLiveSyncSideLoad()) {
        await ensureProductionLiveSyncSideData('evalWork', force);
        return evalWorkRows;
    }
    if (!currentUser || evalWorkLoading || (!force && (evalWorkLoaded || evalWorkError))) return evalWorkRows;
    const owner = getSupabaseReadIdentityScope();
    evalWorkLoading = true;
    evalWorkError = '';
    try {
        applyVerifiedEvalWorkQueue(await readVerifiedEvalWorkQueue());
        if (owner === getSupabaseReadIdentityScope()) subscribeEvalWorkRealtime();
    } catch (error) {
        if (owner === getSupabaseReadIdentityScope()) retainEvalWorkDraftRows(error);
    } finally {
        if (owner === getSupabaseReadIdentityScope()) {
            evalWorkLoading = false;
            syncRequestTabButtons();
            if (isViewVisible('request') && activeReqTab === 'eval-work') scheduleRequestRender(0, 0, true);
        }
    }
    return evalWorkRows;
}

/** @returns {object} Operational adapters for the current signed-in account. */
function createProductionLiveSyncSideAdapters() {
    const api = window.AgMetricLiveSyncAdapters;
    const array = api.rows;
    const read = async (table, query = 'select=*', options = {}) => array(await fetchAllSupabaseRows(table, query, { signal: options.signal, docksVisit:options.docksVisit, count: options.requireComplete === true, requireComplete: options.requireComplete === true }), table);
    const stateReady = (state, values) => Object.assign(state, values, { loaded: true, loading: false, error: '', lastLoadedAt: Date.now() });
    const emitManagerSourceRefresh = (surface, authorized, sources) => {
        const eventContext = getProductionLiveSyncSideContext();
        const rootId = surface === 'company-directory' ? 'manager-company-directory-root'
            : surface === 'hr-command' ? 'manager-hr-command-root' : '';
        const target = rootId ? document.getElementById(rootId) : null;
        if (!target?.isConnected) return false;
        return window.GncManagerSourceLiveEvents?.dispatch(target, {
            authorized: authorized === true,
            visible: !document.hidden && document.body.classList.contains('role-access-ready')
                && eventContext.view === 'managers' && activeHomeTab === surface,
            view: eventContext.view, tab: surface, sources
        }) === true;
    };
    const emitCommunicationSourceRefresh = (surface, sources) => {
        const root = document.getElementById('alpha-communications-root');
        const visible = !document.hidden && document.body.classList.contains('role-access-ready')
            && getCurrentVisibleViewId() === 'communication';
        return window.GncManagerSourceLiveEvents?.dispatch(root, {
            authorized: isAuraWidgetAuthorized() && canAccessView('communication'),
            visible, view: 'communication', tab: surface, sources
        }) === true;
    };
    const bindings = {
        ...buildOperationalSideBindings(api),
        ...buildCustomerMappingRevisionSideBindings(getSupabaseReadIdentityScope, emitManagerSourceRefresh),
        ...buildProductionScheduleRevisionSideBindings(read, getSupabaseReadIdentityScope, emitManagerSourceRefresh),
        ...buildDockWorkflowSideBindings(api, array, read),
        ...buildUsersSideBindings(array),
        ...buildBunchQueueSideBindings(array, read, stateReady),
        ...buildSalesWorkspaceSideBindings(array, read, stateReady),
        ...buildChatSideBindings(array, read, stateReady, emitCommunicationSourceRefresh),
        ...buildHoldRiskSideBindings(array, read, stateReady),
        ...buildItemLowStockTargetsSideBindings(api, array, read, stateReady),
        ...buildTransactionsKeyedSideBindings(array, stateReady),
        ...buildPendingOrdersSideBindings(array)
    };
    return api.create(bindings,window.AgMetricLiveSyncRegistry);
}

function buildCustomerMappingRevisionSideBindings(managerSourceScope, emitManagerSourceRefresh) {
    return {
        'side:customerMappingRevision': {
            enabled: () => canManageCustomerRepMappings(),
            scope: managerSourceScope,
            stage: async (ctx) => {
                const response = await postAppFunctionJson(APP_API_FUNCTION_URL, {
                    action: 'customer-rep-map', operation: 'list', page: 0, pageSize: 1,
                    filters: {}, sort: 'customername', direction: 'asc'
                }, { timeoutMs: 20000, label: 'Customer assignment revision', signal: ctx.signal });
                if (response?.ok !== true || !/^\d+$/.test(String(response.revision ?? ''))) {
                    throw new Error('Customer assignment revision is unavailable.');
                }
                return { revision: String(response.revision) };
            },
            commit: (value) => {
                const root = document.getElementById('manager-customer-rep-map-root');
                window.GncCustomerMappingLiveEvents?.dispatch(root, {
                    authorized: canManageCustomerRepMappings(),
                    visible: !document.hidden && getCurrentVisibleViewId() === 'managers'
                        && activeHomeTab === MANAGER_CUSTOMER_REP_MAP_VIEW,
                    view: 'managers', tab: 'customer-rep-map', revision: value?.revision
                });
            }
        },
        'side:companyDirectoryRevision': {
            enabled: () => getManagersToolAccess().canManageCompanyDirectory === true,
            scope: managerSourceScope,
            // The coordinator has already validated these source revisions;
            // the module event performs the permission-scoped row reload.
            stage: async () => ({ verified: true }),
            commit: () => emitManagerSourceRefresh('company-directory', getManagersToolAccess().canManageCompanyDirectory,
                window.GncManagerSourceLiveEvents?.sourcesFor('company-directory') || [])
        },
        'side:queueInventoryRevision': {
            enabled: () => canAccessView('request') || canAccessView('docks'),
            scope: managerSourceScope,
            // Row hydration stays bounded to visible exact identities.
            // The coordinator verifies the master revision before commit.
            stage: async () => ({ verified: true }),
            commit: () => {}
        }
    };
}

function buildProductionScheduleRevisionSideBindings(read, managerSourceScope, emitManagerSourceRefresh) {
    return {
        'side:productionScheduleRevision': {
            enabled: () => getManagersToolAccess().canViewProductionSchedule === true,
            scope: managerSourceScope,
            // The active-snapshot adapter refreshes metadata only after the
            // coordinator confirms a new publication revision.
            stage: async () => ({ verified: true }),
            commit: () => {
                if (getCurrentVisibleViewId() === 'managers' && activeHomeTab === MANAGER_PRODUCTION_SCHEDULE_VIEW
                    && getManagersToolAccess().canViewProductionSchedule) window.GncProductionSchedule?.refresh?.();
            }
        },
        'side:hrCommandRevision': {
            enabled: () => getManagersToolAccess().canViewHrCommand === true,
            scope: managerSourceScope,
            // HR reads remain in the authorized component and its RLS-aware
            // service; this adapter only wakes that existing refresh path.
            stage: async () => ({ verified: true }),
            commit: () => emitManagerSourceRefresh('hr-command', getManagersToolAccess().canViewHrCommand,
                window.GncManagerSourceLiveEvents?.sourcesFor('hr-command') || [])
        },
        'side:driveReserves': createDriveDemandBinding('reserves', read),
        'side:driveOpenOrders': createDriveDemandBinding('open-orders', read),
        'side:settings': {
            stage: async () => {
                const rows = await read(APP_SEASON_SETTINGS_TABLE, `select=key,value,updated_by,updated_at&key=eq.${encodeURIComponent(APP_SEASON_SETTINGS_KEY)}`);
                const value = parseRemoteAppSeasonSettingsRow(rows[0]);
                if (!value) throw new Error('Current season settings are missing or invalid.');
                return value;
            },
            commit: (value) => { writeLocalAppSeasonSettings(value); appSeasonSettingsRemoteLoaded = true; }
        },
        'side:coverage': {
            enabled: () => canManageItemInquiryCoverage(),
            stage: async () => normalizeItemInquiryCoverage(await supabaseRpc('get_item_inquiry_coverage_v1', {}, { timeoutMs: 15000 })),
            commit: (value) => { itemInquiryCoverageState = value; }
        }
    };
}

function buildUsersSideBindings(array) {
    return {
        'side:users': buildOperationalDirectorySideBinding(array),
        'side:avOptionEval': {
            stage: async (ctx) => {
                const query = `select=${AV_OPTION_EVAL_REQUEST_SELECT_FIELDS}&order=created_at.desc&limit=750`;
                const rows = await runDedupeSupabaseRead(`legacy:${AV_OPTION_EVAL_REQUESTS_TABLE}:${query}`, ({ signal }) => runAppApiSupabaseWrite(AV_OPTION_EVAL_REQUESTS_TABLE, 'GET', null, query, { timeoutMs: 22000, signal }), { signal: ctx?.signal || productionLiveSyncNavigation.signal });
                return array(rows).map(normalizeAvOptionEvalRequestRow).filter(Boolean);
            },
            commit: (rows) => { avOptionEvalRequests = rows; avOptionEvalRequestsLoaded = true; avOptionEvalRequestsError = ''; }
        },
        'side:evalWork': {
            stage: (ctx) => readVerifiedEvalWorkQueue(ctx.signal),
            commit: applyVerifiedEvalWorkQueue
        }
    };
}

function buildBunchQueueSideBindings(array, read, stateReady) {
    return {
        'side:bunchQueue': {
            enabled: (ctx) => !!ctx.username && canUseInvBunchNotes(),
            scope: () => window.BunchQueueShell.scope(),
            stage: (ctx) => window.BunchQueueShell.stage(ctx),
            commit: (value) => window.BunchQueueShell.commit(value)
        },
        'side:bunchNotes': {
            enabled: (ctx) => !!ctx.username,
            scope: (ctx) => ctx.username + ':' + globalThis.BunchNote.scope(),
            stage: (ctx) => globalThis.BunchNote.stage(ctx),
            commit: (value) => { globalThis.BunchNote.commit(value); }
        },
        'side:locationWork': buildLocationWorkSideBinding(array),
        'side:shear': {
            stage: async (ctx) => {
                const [rows, result] = await Promise.all([read(SHEAR_LIST_TABLE, `select=${SHEAR_LIST_SELECT_FIELDS}&status=eq.open&order=created_at.desc`, ctx), shearLocationWorkApi('list', { status: 'active' }, { timeoutMs: 20000, signal: ctx.signal })]);
                const inquiries = array(result.data, 'Shear inquiries');
                // The list is authoritative; only refetch expanded details.
                const detailed = await Promise.all(inquiries.map(async (entry) => {
                    if (!shearListState.openInquiryIds.has(String(entry.id || ''))) return entry;
                    const detail = await shearLocationWorkApi('get', { inquiryId: entry.id }, { timeoutMs: 20000, signal: ctx.signal });
                    if (!detail.data || typeof detail.data !== 'object') throw new Error('Shear inquiry detail was not returned.');
                    return detail.data;
                }));
                return { rows, inquiries: detailed };
            },
            commit: (value) => { stateReady(shearListState, value); }
        }
    };
}
