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
export function describeHandledWatchdogFailure(error, context) {
    const meta = watchdogOperationMetadata(context.operation, error);
    const operation = meta.rpcName || meta.tableName || meta.action || context.module;
    const errorName = /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(error?.name || '') ? error.name : 'Error';
    const module = Object.hasOwn(structuredWatchdogModules, operation) ? structuredWatchdogModules[operation] : context.module;
    return {module, operation, view:context.view, httpStatus:meta.httpStatus,
        errorName, errorMessage:safeWatchdogMessage(error), userRole:context.userRole, appVersion:context.appVersion};
}

/** @param {object|string} operation Endpoint context. @param {unknown} error Rejection metadata. @returns {object} Sanitized endpoint context. */
export function watchdogOperationMetadata(operation, error) {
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
export function isWatchdogTelemetryEndpoint(operation) {
    const {rpcName,tableName,action} = watchdogOperationMetadata(operation);
    return [rpcName,tableName,action].some(name =>
        /(?:^|_)watchdog(?:_|$)/i.test(name) || /^(?:prod_)?report_app_health_event$/i.test(name));
}

/** @param {Request|string} url Request resource. @param {object} options Transport overrides.
 * @param {Function} describe Endpoint metadata reader. @returns {object} Observed transport options. */
export function normalizeObservedFetchOptions(url, options, describe) {
    const init = options && typeof options === 'object' ? options : {};
    const keepalive = init.keepalive === true && isWatchdogTelemetryEndpoint(describe(url,init));
    return {...init, keepalive, method:init.method ?? url?.method,
        signal:init.signal ?? url?.signal, headers:init.headers ?? url?.headers};
}


/** @param {unknown} error Original rejection. @returns {boolean} Whether the sensor accepted it. */
export function wasWatchdogFailureReported(error) {
    return !!error && typeof error === 'object' && reportedOperationalFailures.has(error);
}

/** @param {unknown} error Terminal rejection. @param {object} operation Bounded endpoint metadata. @returns {boolean} Whether already or newly recorded. */
export function reportTerminalWatchdogFailure(error, operation) {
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
export function createWatchdogReadTimeouts(global,document,state,view,observeError) {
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
export function recordStructuredWatchdogFailure(record,error,context) {
    const detail = describeHandledWatchdogFailure(error,context);
    return !!record('OPERATIONAL_FAILURE', {
        severity:'high', sub_module:'handled-runtime',
        error_message:'HANDLED_OPERATION_FAILURE ' + JSON.stringify(detail), suspected_functions:[detail.operation]
    });
}
