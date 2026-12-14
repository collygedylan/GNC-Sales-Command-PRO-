const BATTERY_IDLE_MS = 45000;
const BATTERY_ACTIVITY_LIMIT = 180000;

function batteryVisible(state) {
    return !state.stopped && !state.document.hidden && state.document.visibilityState !== 'hidden'
        && state.navigator.onLine !== false;
}

function batteryReport(state, error) {
    if (!batteryVisible(state) || error?.name === 'AbortError'
        || ['REQUEST_ABORTED', 'ABORT_ERR', 'FARM_PREPARATION_PAUSED'].includes(error?.code)) return;
    state.report(error);
}

function batteryClearTimer(state) {
    if (state.timer !== null) state.cancel(state.timer);
    state.timer = null;
}

function batteryArm(state) {
    batteryClearTimer(state);
    if (!batteryVisible(state) || !state.jobs.size) return;
    let due = state.governed && !state.idle ? state.pauseAt : Infinity;
    for (const [name,job] of state.jobs) {
        if (state.idle && name!=='erp-progress') continue;
        if (Number.isFinite(job.nextAt)) due = Math.min(due, job.nextAt);
    }
    if (!Number.isFinite(due)) return;
    state.timer = state.later(() => batteryTick(state), Math.max(1, due - state.now()));
}

function batteryRevision(state,signal,run,force) {
    const revision=state.window.GncEnterpriseShellPoll?.revision;
    return state.governed && revision ? revision(signal,run,force) : run(signal);
}

function batteryIdlePause(state) {
    if (!state.governed || state.idle || state.now()<state.pauseAt) return;
    state.idle=true;
    state.reads.abort('superseded_poll');
}

function batteryActivity(state,focus=false) {
    if (!state.governed || !batteryVisible(state)) return;
    const now=state.now();
    const resume=state.idle || now>=state.pauseAt;
    state.pauseAt=now+BATTERY_ACTIVITY_LIMIT;
    if (!resume && !focus) return;
    if (state.reads.signal.aborted) state.reads=new state.AbortController();
    state.idle=false;
    const job=state.jobs.get('active-revision');
    if (job) {
        job.force=true;
        job.resumeAt=now+2000;
        if (!job.running) job.nextAt=job.resumeAt;
    }
    batteryArm(state);
}

async function batteryRunJob(state, name, job) {
    if (job.running || !batteryVisible(state)) return;
    job.running = true;
    job.resumeAt=0;
    const signal = name==='erp-progress' || !state.governed ? state.controller.signal : state.reads.signal;
    try {
        if (name==='active-revision') await batteryRevision(state,signal,job.run,job.force);
        else await job.run(signal);
        if (!job.resumeAt) job.force=false;
        job.failures = 0;
    } catch (error) {
        if (!signal.aborted) job.failures = Math.min(3, job.failures + 1);
        if (!signal.aborted) batteryReport(state, error);
    } finally {
        job.running = false;
        if (state.jobs.get(name) === job) {
            job.nextAt = job.resumeAt || state.now() + Math.min(300000, job.interval * 2 ** job.failures);
        }
        batteryArm(state);
    }
}

function batteryTick(state) {
    state.timer = null;
    if (!batteryVisible(state)) return;
    batteryIdlePause(state);
    for (const [name, job] of state.jobs) {
        if (state.idle && name!=='erp-progress') continue;
        if (job.nextAt > state.now() || job.running) continue;
        job.nextAt = Infinity;
        void batteryRunJob(state, name, job);
    }
    batteryArm(state);
}

function batterySchedule(state, name, run, interval = BATTERY_IDLE_MS) {
    if (typeof name !== 'string' || !name.trim() || typeof run !== 'function') return null;
    const existing = state.jobs.get(name);
    if (existing) return existing.cancel;
    const delay = Number.isFinite(interval) ? Math.min(300000, Math.max(BATTERY_IDLE_MS, interval)) : BATTERY_IDLE_MS;
    const job = { run, interval: delay, nextAt: state.now() + delay, running: false, failures: 0 };
    job.cancel = () => { state.jobs.delete(name); batteryArm(state); };
    state.jobs.set(name, job);
    batteryArm(state);
    return job.cancel;
}

function batteryPause(state) {
    batteryClearTimer(state);
    state.reads.abort('superseded_poll');
    state.controller.abort();
    if (state.paused) return;
    state.paused = true;
    for (const resource of state.resources.values()) resource.pause?.();
}

function batteryWake(state, reason = 'visible') {
    if (!batteryVisible(state)) { batteryPause(state); return Promise.resolve(false); }
    if (state.paused) {
        state.paused = false;
        state.controller = new state.AbortController();
        state.reads=new state.AbortController();
        for (const job of state.jobs.values()) job.nextAt = state.now() + job.interval;
        for (const resource of state.resources.values()) resource.resume?.();
    }
    if (state.governed && !['access','realtime-reconnect'].includes(reason)) {
        batteryActivity(state,true);
        return Promise.resolve(false);
    }
    batteryArm(state);
    if (state.flight && !state.flightSignal.aborted) return state.flight;
    if (!state.wake || state.now() < state.nextWakeAt) return Promise.resolve(false);
    state.nextWakeAt = state.now() + 1000;
    const signal = state.controller.signal;
    const token = {};
    state.flightToken = token;
    state.flightSignal = signal;
    state.flight = Promise.resolve().then(() => {
        if (!batteryVisible(state) || signal.aborted) return false;
        return state.wake({ reason, signal });
    }).catch(error => {
        if (!signal.aborted && state.flightToken === token) {
            state.nextWakeAt = state.now() + BATTERY_IDLE_MS;
            batteryReport(state, error);
        }
        return false;
    }).finally(() => { if (state.flightToken === token) state.flight = null; });
    return state.flight;
}

function batteryBind(state, api) {
    const onVisibility = () => { if (!batteryVisible(state)) state.nextWakeAt = 0; void api.wake('visibility'); };
    const onHide = () => { state.stopped = true; batteryPause(state); };
    const onShow = () => { state.stopped = false; void api.wake('pageshow'); };
    const onFocus = () => api.wake('focus');
    const onOnline = () => api.wake('online');
    const listeners = [[state.document, 'visibilitychange', onVisibility],
        [state.window, 'pagehide', onHide], [state.window, 'pageshow', onShow],
        [state.window, 'focus', onFocus], [state.window, 'online', onOnline],
        [state.window, 'offline', onVisibility]];
    if (state.governed) {
        const input=()=>batteryActivity(state);
        for (const type of ['pointerdown','pointermove','keydown','touchstart','wheel','input']) {
            listeners.push([state.document,type,input]);
        }
    }
    for (const [target, event, handler] of listeners) target.addEventListener(event,handler,{passive:true});
    return () => { for (const [target, event, handler] of listeners) target.removeEventListener(event, handler); };
}

function batteryPrewarmAllowed(state) {
    if (!batteryVisible(state) || state.navigator.connection?.saveData === true) return false;
    return !state.battery || state.battery.charging || state.battery.level > 0.25;
}

function createBatteryLiveSyncGovernor(options = {}) {
    const state = { document: options.document || document, window: options.window || window,
        navigator: options.navigator || navigator, now: options.now || Date.now,
        later: options.setTimeout || globalThis.setTimeout.bind(globalThis),
        cancel: options.clearTimeout || globalThis.clearTimeout.bind(globalThis),
        AbortController: options.AbortController || AbortController,
        report: options.report || (error => globalThis.GncRuntimeWatchdog?.captureHandled?.('battery_governor', error)),
        jobs: new Map(), resources: new Map(), timer: null, paused: false, stopped: false,
        flight: null, wake: null, nextWakeAt: 0, battery: null };
    state.controller = new state.AbortController();
    state.governed=state.document.documentElement?.hasAttribute('data-agmetric-shadow')===true;
    state.reads=new state.AbortController();
    state.pauseAt=state.now()+BATTERY_ACTIVITY_LIMIT;
    const viewController = new state.AbortController();
    const api = {
        schedule: (name, run, interval) => batterySchedule(state, name, run, interval),
        wake: reason => batteryWake(state, reason),
        visible: () => batteryVisible(state),
        signal: () => state.controller.signal,
        viewSignal: () => viewController.signal,
        canPrewarm: () => batteryPrewarmAllowed(state),
        setWakeHandler: handler => { state.wake = handler; },
        register(name, resource) {
            state.resources.set(name, resource);
            if (!batteryVisible(state)) resource.pause?.();
            return () => state.resources.delete(name);
        },
        dispose() { state.stopped = true; batteryPause(state); viewController.abort(); unbind(); state.jobs.clear(); },
        snapshot: () => ({ paused: state.paused, timerActive: state.timer !== null, jobs: state.jobs.size })
    };
    const unbind = batteryBind(state, api);
    if (!batteryVisible(state)) batteryPause(state);
    if (state.navigator.getBattery) {
        void state.navigator.getBattery().then(battery => { state.battery = battery; }).catch(error => batteryReport(state, error));
    }
    return Object.freeze(api);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    window.BloomscapesBatteryGovernor = createBatteryLiveSyncGovernor();
}
