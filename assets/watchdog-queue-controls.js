const reportedOperationalFailures = new WeakSet();

function safeWatchdogMessage(error) {
    return String(error?.message || error?.code || 'Operation failed')
        .replace(/https?:\/\/[^\s]+|Bearer\s+\S+|[\w-]{20,}\.[\w-]{20,}\.[\w-]+/gi, '[redacted]')
        .replace(/[\r\n\t]/g, ' ').slice(0, 240);
}

const structuredWatchdogModules = {
    gnc_farm_access_rows:'user-directory',
    userDirectoryRoster:'user-directory',
    prod_list_aura_dispatch_calls_v1:'dispatch'
};

/** @param {unknown} error Original exception. @param {object} context Endpoint and active session labels. @returns {object} Bounded diagnostic fields. */
function describeHandledWatchdogFailure(error, context) {
    const meta = watchdogOperationMetadata(context.operation, error);
    const operation = meta.rpcName || meta.tableName || meta.action || context.module;
    const errorName = /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(error?.name || '') ? error.name : 'Error';
    const module = Object.hasOwn(structuredWatchdogModules, operation) ? structuredWatchdogModules[operation] : context.module;
    return {module, operation, view:context.view, httpStatus:meta.httpStatus,
        errorName, errorMessage:safeWatchdogMessage(error), userRole:context.userRole, appVersion:context.appVersion};
}

/** @param {object|string} operation Endpoint context. @param {unknown} error Rejection metadata. @returns {object} Sanitized endpoint context. */
function watchdogOperationMetadata(operation, error) {
    const safe = value => /^[a-z][a-z0-9_.:-]{0,159}$/i.test(String(value || '')) ? String(value) : '';
    const detail = operation && typeof operation === 'object' ? operation : {};
    const rpcName = safe(detail.rpcName || error?.rpcName);
    const tableName = safe(detail.tableName || error?.tableName);
    const action = safe(detail.action || error?.action || operation);
    const parsedStatus = String(error?.message || error || '').match(/\bHTTP[\s=]+(\d{3})\b/i)?.[1];
    const status = Number(detail.httpStatus || error?.status || parsedStatus || 0);
    const errorCode = String(detail.errorCode || error?.code || '');
    return { rpcName, tableName, action, errorCode: /^[A-Z0-9_]{1,64}$/.test(errorCode) ? errorCode : '',
        httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0 };
}

/** @param {object|string} operation Endpoint metadata. @returns {boolean} Whether this is Watchdog's own telemetry or review traffic. */
function isWatchdogTelemetryEndpoint(operation) {
    const {rpcName,tableName,action} = watchdogOperationMetadata(operation);
    return [rpcName,tableName,action].some(name =>
        /(?:^|_)watchdog(?:_|$)/i.test(name) || /^(?:prod_)?report_app_health_event$/i.test(name));
}

/** @param {Request|string} url Request resource. @param {object} options Transport overrides.
 * @param {Function} describe Endpoint metadata reader. @returns {object} Observed transport options. */
function normalizeObservedFetchOptions(url, options, describe) {
    const init = options && typeof options === 'object' ? options : {};
    const keepalive = init.keepalive === true && isWatchdogTelemetryEndpoint(describe(url,init));
    return {...init, keepalive, method:init.method ?? url?.method,
        signal:init.signal ?? url?.signal, headers:init.headers ?? url?.headers};
}


/** @param {unknown} error Original rejection. @returns {boolean} Whether the sensor accepted it. */
function wasWatchdogFailureReported(error) {
    return !!error && typeof error === 'object' && reportedOperationalFailures.has(error);
}

/** @param {unknown} error Terminal rejection. @param {object} operation Bounded endpoint metadata. @returns {boolean} Whether already or newly recorded. */
function reportTerminalWatchdogFailure(error, operation) {
    if (isWatchdogTelemetryEndpoint(operation)) return false;
    if (wasWatchdogFailureReported(error)) return true;
    if (typeof isBackgroundWatchdogDrop === 'function' && isBackgroundWatchdogDrop(error, operation)) return false;
    const watchdog = globalThis.window?.GncRuntimeWatchdog;
    const endpoint = operation?.rpcName;
    const handled = ['gnc_farm_access_rows','prod_list_aura_dispatch_calls_v1'].includes(endpoint)
        && globalThis.window?.reportHandledRuntimeIssue?.(endpoint, 'HANDLED_OPERATION_FAILURE', {error});
    if (!handled && !watchdog?.capture?.(error, operation)) return false;
    if (error && typeof error === 'object') reportedOperationalFailures.add(error);
    return true;
}


/** @param {object} global Timer owner. @param {Document} document Visibility. @param {object} state Session. @param {Function} view Current view. @param {Function} observeError Failure reporter. @returns {object} Bounded read timeout hooks. */
function createWatchdogReadTimeouts(global,document,state,view,observeError) {
    const readTimeouts = new Map();
    function recoverReadTimeout(key) {
      for (const [id, entry] of readTimeouts) {
        if (id === key || (key === undefined && entry.owner === state.username && entry.view === view())) {
          global.clearTimeout(entry.timer); readTimeouts.delete(id);
        }
      }
    }
    function deferReadTimeout(key) {
      recoverReadTimeout(key);
      const entry = {owner:state.username, view:view()};
      if (state.username && !document.hidden && !readTimeouts.size) state.recoverRead?.();
      entry.timer = global.setTimeout(() => {
        readTimeouts.delete(key);
        if (entry.owner === state.username && entry.view === view()) observeError('Read','TIMEOUT',false,'RPC_FAILURE');
      }, 15000);
      readTimeouts.set(key,entry);
    }
    return {deferReadTimeout,recoverReadTimeout};
}

/** @param {Function} record Watchdog event sink. @param {unknown} error Original exception. @param {object} context Verified view and session. @returns {boolean} Whether the event was recorded. */
function recordStructuredWatchdogFailure(record,error,context) {
    const detail = describeHandledWatchdogFailure(error,context);
    return !!record('OPERATIONAL_FAILURE', {
        severity:'high', sub_module:'handled-runtime',
        error_message:'HANDLED_OPERATION_FAILURE ' + JSON.stringify(detail), suspected_functions:[detail.operation]
    });
}

/**
 * @param {object} view
 * @param {HTMLDocument} doc
 * @param {Function} report
 * @returns {void} Inspects accessible footer items and reports measured layout faults.
 */
function inspectWatchdogFooter(view, doc, report) {
    const nav = doc.getElementById('bottom-nav');
    if (!nav) return report('UI_GEOMETRY_ANOMALY','navigation','FOOTER_MISSING');
    const viewport = view.visualViewport;
    const bottom = viewport?.height ? viewport.offsetTop + viewport.height : Math.max(view.innerHeight || 0,doc.documentElement?.clientHeight || 0);
    const editing = ['detail-measurement-keyboard-open','keyboard-open','measurement-keyboard-open'].some(key => doc.body?.classList?.contains(key))
        || (doc.activeElement?.matches?.('input,textarea,[contenteditable=true]') && viewport && viewport.height < view.innerHeight - 80);
    const style = view.getComputedStyle?.(nav);
    if (editing || style?.position === 'fixed' && parseFloat(style.bottom) === 0 || !(nav.getBoundingClientRect?.().bottom > bottom + 8)) return;
    nav.style.setProperty('position','fixed','important');
    nav.style.setProperty('bottom','0','important');
    if (nav.getBoundingClientRect().bottom > Math.max(bottom,view.innerHeight) + 8) report('UI_GEOMETRY_ANOMALY','navigation','FOOTER_OFFSCREEN');
}

/**
 * @param {object} toolbar
 * @param {Function} visible
 * @returns {string} Queue control issue code or an empty string.
 */
function inspectWatchdogQueueControls(toolbar, visible) {
    if (toolbar?.dataset?.queTabsHydrating === 'true') return '';
    const select = toolbar?.querySelector?.('#que-view-select');
    if (select?.offsetWidth > 0 && visible(select)) {
        const selectable = Array.from(select.options || []).some(option =>
            String(option.value || '').trim() && !option.disabled && !option.hidden);
        return selectable ? '' : 'EMPTY_TABS';
    }
    const tabs = Array.from(toolbar?.querySelectorAll?.('.request-category-chip, [role="tab"]') || [])
        .filter(tab => tab.offsetWidth > 0 && visible(tab));
    if (!tabs.length) return 'EMPTY_TABS';
    return toolbar.clientWidth > 0 && tabs.some(tab => tab.offsetWidth >= toolbar.clientWidth * 0.90) ? 'WIDE_TAB' : '';
}

/**
 * @param {object} deps
 * @param {string} type
 * @param {string} scope
 * @param {string} code
 * @param {string} driveCommand
 * @param {object} operation
 * @returns {boolean} Whether the field incident was recorded or its banner was already handled.
 */
function reportWatchdogField(deps, type, scope, code, driveCommand, operation) {
    const { state, FIELD_TYPES, FIELD_SCOPES, FIELD_CODES, view, fieldSeen, MAX_QUEUED_REPORTS, record } = deps;
    if (!state.configured || !state.username || !FIELD_TYPES.has(type) || !FIELD_SCOPES.has(scope) || !FIELD_CODES.has(code)) return false;
    const current = view().replace(/[^a-z0-9-]/g, '').slice(0, 60) || 'unknown';
    const command = /^drive-[a-z0-9_-]{8,175}$/i.test(driveCommand) ? driveCommand : '';
    const context = watchdogOperationMetadata(operation);
    const identifiers = [context.rpcName, context.tableName, context.action].filter(Boolean);
    const endpoint = identifiers.length ? ' rpcName=' + context.rpcName + ' tableName=' + context.tableName
        + ' action=' + context.action + ' HTTP=' + context.httpStatus : '';
    const banner = type === 'UI_ERROR_BANNER_SHOWN' ? operation?.bannerEvidence || '' : '';
    const diagnostic = context.errorCode ? ' errorCode=' + context.errorCode : '';
    const key = [state.username, current, scope, type, code, command, endpoint, diagnostic].join('|'), now = Date.now();
    if (fieldSeen.has(key) && now - fieldSeen.get(key) < 60000) {
        return type==='UI_ERROR_BANNER_SHOWN' && Boolean(endpoint);
    }
    fieldSeen.delete(key);
    fieldSeen.set(key, now);
    if (fieldSeen.size > MAX_QUEUED_REPORTS) fieldSeen.delete(fieldSeen.keys().next().value);
    record(type, { view_id: current, sub_module: scope, error_message: [type, scope, code].join(':') + endpoint + diagnostic + banner,
        driveCommand: command, suspected_functions: identifiers.length ? identifiers : [scope] });
    return true;
}

/**
 * @param {object} deps
 * @param {unknown} error
 * @param {object} operation
 * @returns {boolean} Whether this operation produced a reportable failure.
 */
function captureWatchdogOperation(deps, error, operation) {
    const { document, state, isIgnorableRuntimeNoise, FIELD_CODES, reportField, record } = deps;
    const metadata = watchdogOperationMetadata(operation, error);
    if (isWatchdogTelemetryEndpoint(metadata)) return false;
    if (wasWatchdogFailureReported(error)) return true;
    if (error?.name === 'AbortError' || ['ABORT_ERR', 'REQUEST_ABORTED', 'FARM_PREPARATION_PAUSED'].includes(error?.code)) return false;
    if ((document.hidden || document.visibilityState === 'hidden') && !metadata.httpStatus) return false;
    if (isIgnorableRuntimeNoise(error?.code || error?.message)) return false;
    const owner = metadata.rpcName || metadata.tableName || metadata.action || 'unknown';
    const code = String(error?.code || error?.name || 'Error').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 64);
    if (state.memoryOnly && state.configured) {
        if (metadata.action === 'docks_suspend_sync_guard' || /^gnc_pull_(board|command)$/.test(metadata.rpcName)) metadata.errorCode = code;
        return reportField('RPC_FAILURE', 'rpc', FIELD_CODES.has(code) ? code : 'ERROR', '', metadata);
    }
    const endpoint = typeof operation === 'object' && (metadata.rpcName || metadata.tableName || metadata.action)
        ? ' rpcName=' + metadata.rpcName + ' tableName=' + metadata.tableName + ' action=' + metadata.action : '';
    return !!record('OPERATIONAL_FAILURE', { severity: 'high', error_message: owner + ' failed (' + code + ') HTTP=' + metadata.httpStatus + endpoint,
        suspected_functions: [owner] });
}

/**
 * @param {unknown} input
 * @param {object} [init]
 * @returns {object} Sanitized endpoint metadata for an observed request.
 */
function describeWatchdogRequest(input, init = {}) {
    const url = new URL(String(input?.url || input), globalThis.location?.href || 'https://agmetricapp.com/');
    const rpcName = url.pathname.match(/\/rest\/v1\/rpc\/([a-z0-9_]+)$/i)?.[1] || '';
    const tableName = rpcName ? '' : url.pathname.match(/\/rest\/v1\/([a-z0-9_]+)$/i)?.[1] || '';
    let action = url.pathname === '/auth/v1/token'
        ? (url.searchParams.get('grant_type') === 'refresh_token' ? 'auth_token_refresh' : 'auth_token') : '';
    if (typeof init.body === 'string' && url.pathname.endsWith('/functions/v1/prod-app-api')) {
        try { action = JSON.parse(init.body)?.action || ''; }
        catch { action = 'invalid_json'; }
    }
    return watchdogOperationMetadata({ rpcName, tableName, action });
}

/** @param {Response} response HTTP response. @returns {boolean} Whether the server denied access. */
function isSupabaseAccessFailure(response) {
    return response.status === 401 || response.status === 403;
}

/** @param {Request|string} url Endpoint. @param {RequestInit} options Request metadata. @param {Response} response HTTP response. @param {boolean} operational Whether the endpoint belongs to the app. @returns {Response} Original response. */
function reportSupabaseAccessFailure(url, options, response, operational) {
    if (!operational || options?.recoverableRpcAttempt || !isSupabaseAccessFailure(response)) return response;
    const operation = describeWatchdogRequest(url, options);
    const endpoint = operation.rpcName || operation.tableName || operation.action;
    if (!endpoint || isWatchdogTelemetryEndpoint(operation)) return response;
    window.GncRuntimeWatchdog?.capture?.(Object.assign(new Error('Endpoint failed'),
        {status:response.status, code:'HTTP_' + response.status}), operation);
    return response;
}
function watchdogFailureCode(value, shown) {
    const sql = value.match(/(?:^|[^a-z0-9])(55P03|42501|P0001)(?![a-z0-9])/i);
    const http = value.match(/\b(?:http|status|returned|rpc)[\s:_(]*([45]\d{2})\b/i);
    if (/lock.*timed? ?out|lock timeout/i.test(value)) return 'LOCK_TIMEOUT';
    if (sql) return sql[1].toUpperCase();
    if (http) return ['400','401','403','409','500','504'].includes(http[1]) ? 'HTTP_' + http[1] : 'ERROR';
    if (/timed?\s*out|timeout/i.test(value)) return 'TIMEOUT';
    if (/remains? locked|unlock not confirmed/i.test(value)) return 'ROW_LOCKED';
    if (/move not saved/i.test(value)) return 'MOVE_NOT_SAVED';
    if (/restricted|forbidden|denied|do not have access|only update rows assigned/i.test(value)) return 'RESTRICTED';
    if (/failed to fetch|networkerror|connection lost/i.test(value)) return 'NETWORK';
    if (!shown && !/could not|failed|\berror\b|DATABASE_/i.test(value)) return '';
    if (/save|write/i.test(value)) return 'SAVE_FAILED';
    if (/load|refresh/i.test(value)) return 'LOAD_FAILED';
    if (/required|invalid/i.test(value)) return '';
    return 'OPERATION_FAILED';
}

function watchdogFailureScope(value, kind, view, scopes) {
    if (/suspend|complete tag/i.test(value)) return 'suspend-tag';
    if (/unlock|row remains locked/i.test(value)) return 'unlock';
    if (/reclass|move not saved/i.test(value)) return 'reclass';
    if (/request/i.test(value)) return 'request';
    if (kind === 'RPC_FAILURE') return 'rpc';
    return scopes.has(view()) ? view() : 'ui';
}

/**
 * @param {object} deps
 * @param {string} title
 * @param {string} message
 * @param {unknown} shown
 * @param {unknown} kind
 * @param {string} driveCommand
 * @returns {boolean} Whether a visible operational error was recorded.
 */
function observeWatchdogError(deps, title, message, shown, kind, driveCommand) {
    const { document, isIgnorableRuntimeNoise, FIELD_SCOPES, view, reportField } = deps;
    const metadata = watchdogOperationMetadata(title, message);
    if (isWatchdogTelemetryEndpoint(metadata)) return false;
    if (wasWatchdogFailureReported(message)) return true;
    const label = metadata.rpcName || metadata.tableName || metadata.action || String(title || '');
    const value = (label.slice(0,160) + ' ' + String(message?.message || message || '').slice(0,900)).trim();
    if ((document.hidden || document.visibilityState === 'hidden') && !metadata.httpStatus) return false;
    if (message?.name === 'AbortError' || ['REQUEST_ABORTED','ABORT_ERR','FARM_PREPARATION_PAUSED'].includes(message?.code)) return false;
    if (kind === 'UI_ERROR_BANNER_SHOWN' && !shown) return false;
    if (!value || isIgnorableRuntimeNoise(value)
        || /REQUEST_ABORTED|AbortError|watchdog_(log|list|resolve)_event|resolve_runtime_watchdog_events_v23158/i.test(value)) return false;
    const code = watchdogFailureCode(value, shown);
    if (!code) return false;
    if (kind === 'UI_ERROR_BANNER_SHOWN' && view() === 'docks' && ['OPERATION_FAILED','SAVE_FAILED','LOAD_FAILED'].includes(code)
        && !/could not|cannot|unable|fail|\berror\b|not (?:saved|confirmed|available)/i.test(value)) return false;
    const scope = watchdogFailureScope(value, kind, view, FIELD_SCOPES);
    if (kind === 'UI_ERROR_BANNER_SHOWN') {
        metadata.bannerEvidence=watchdogBannerEvidence(value,code,view(),document.location?.origin,new Error().stack);
    }
    return reportField(kind, scope, code, driveCommand, metadata);
}

/**
 * @param {Function} schedule
 * @param {Function} cancel
 * @returns {Function} Schedules or cancels bounded confirmation of an empty queue.
 */
function createWatchdogQueueEmptyConfirmation(schedule, cancel) {
    let pending = null;
    return (scope,issue,inspect,report) => {
        if (pending && (pending.scope !== scope || issue !== 'EMPTY_TABS')) {
            cancel(pending.timer);
            pending = null;
        }
        if (issue !== 'EMPTY_TABS') {
            if (issue) report(issue);
            return;
        }
        if (pending) return;
        const record = {scope};
        pending = record;
        record.timer = schedule(()=>{
            if (pending !== record) return;
            pending = null;
            if (inspect() === 'EMPTY_TABS') report('EMPTY_TABS');
        },160);
    };
}

function inspectQueueControlIssue(deps,root,current,generation) {
    const {state,document,view,visible} = deps;
    if (view()!==current || document.hidden || state.reportGeneration!==generation
        || state.queueAtRoot && !state.queueAtRoot()) return '';
    const bar = document.getElementById('request-filter-toolbar') || root.querySelector?.('[data-que-tabs]');
    return inspectWatchdogQueueControls(bar,visible);
}

/**
 * @param {object} deps
 * @param {object} root
 * @param {object} current
 * @returns {void} Inspects queue and navigation state for the current view.
 */
function inspectWatchdogOperationalIntegrity(deps,root,current) {
    const {state,global,document,reportField,confirm,inspectQueueBadge} = deps;
    if (!state.username || document.hidden || !global.innerHeight || current === 'login' || current === 'unknown') return;
    inspectWatchdogFooter(global,document,reportField);
    const generation = state.reportGeneration;
    const queue = ['request','que'].includes(current);
    const inspect = ()=>queue ? inspectQueueControlIssue(deps,root,current,generation) : '';
    confirm(current+':'+generation,inspect(),inspect,issue=>
        reportField(issue === 'EMPTY_TABS' ? 'UI_CONTROL_BAR_EMPTY' : 'UI_GEOMETRY_ANOMALY','queue',issue));
    if (!queue) return;
    const audit = state.getQueueAudit?.(root);
    inspectQueueBadge(audit);
    if (audit?.foreign) reportField('QUEUE_BADGE_MISMATCH','queue','FOREIGN_OWNER');
}
