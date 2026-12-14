const batteryRealtime = { channel: null, client: null, owner: '', listeners: new Map(), pending: [], timer: null };

function stopBatteryRealtime() {
    const state = batteryRealtime;
    clearTimeout(state.timer);
    state.timer = null;
    state.pending = [];
    const channel = state.channel;
    state.channel = null;
    if (channel) void state.client.removeChannel(channel).catch(batteryRuntimeError);
    state.client?.realtime?.disconnect();
}

function flushBatteryRealtime() {
    const state = batteryRealtime;
    state.timer = null;
    const events = state.pending.splice(0);
    if (!window.BloomscapesBatteryGovernor.visible() || state.owner !== getSupabaseReadIdentityScope()) return;
    for (const entry of state.listeners.values()) entry.listener(events);
}

function queueBatteryRealtime(kind, payload) {
    if (!window.BloomscapesBatteryGovernor.visible()) return;
    batteryRealtime.pending.push({ kind, payload });
    if (batteryRealtime.timer !== null) return;
    batteryRealtime.timer = setTimeout(flushBatteryRealtime, 300);
}

function connectBatteryRealtime() {
    const state = batteryRealtime;
    if (!window.BloomscapesBatteryGovernor.visible() || !currentUser || !state.listeners.size) return;
    const owner = getSupabaseReadIdentityScope();
    const dockAccess = typeof canBuildPhOrderPullWork === 'function' && canBuildPhOrderPullWork();
    if (state.channel && state.owner === owner && state.dockAccess === dockAccess) return;
    stopBatteryRealtime();
    state.owner = owner;
    state.dockAccess = dockAccess;
    state.client = getSupabaseBrowserClient();
    if (!state.client) return;
    state.channel = state.client.channel('bloomscapes-live');
    const channel = state.channel;
    const forward = (kind,event) => { if (state.channel === channel && state.owner === owner) queueBatteryRealtime(kind,event); };
    const shadow = document.documentElement.hasAttribute('data-agmetric-shadow');
    const physical = name => shadow ? 'prod_' + name : name;
    for (const table of ['gnc_radio_inbox', 'gnc_messages', ...(shadow ? ['aura_dispatch_calls'] : ['gnc_radio_queue']),
        'gnc_00_core_erp_sync_status', 'gnc_live_overrides_ledger', ...(shadow ? [] : ['gnc_inventory_master']),
        'gnc_soc_orders_reserves', 'gnc_fulfillment_work', 'gnc_field_work', 'gnc_field_jobs_y_grading']) {
        state.channel.on('postgres_changes', { event: '*', schema: 'public', table:physical(table) }, event => forward(table, event));
    }
    if (shadow) channel.on('postgres_changes',{event:'*',schema:'public',table:'prod_app_dataset_revisions',filter:'key=eq.phase3_inventory'},
        event => forward('gnc_inventory_master',event));
    if (dockAccess) {
        channel.on('postgres_changes',{event:'*',schema:'public',table:physical('gnc_10_ph_pull_dock_revision'),filter:'warehouse=eq.10-PH'},
            event => deliverPhDockRevision(channel,owner,event.new));
    }
    if (getBloomscapesFarm() === '10-PH') {
        channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:physical('gnc_10_ph_block_water_revision'),filter:'warehouse=eq.10-PH'},
            event => forward('ph-water',event.new));
    }
    state.channel.subscribe(status => {
        if (status !== 'SUBSCRIBED') return;
        forward('connected',null);
        if (dockAccess) deliverPhDockRevision(channel,owner,null);
    });
}

function deliverPhDockRevision(channel,owner,row) {
    if (batteryRealtime.channel !== channel || owner !== getSupabaseReadIdentityScope()
        || !window.BloomscapesBatteryGovernor.visible() || !canBuildPhOrderPullWork()) return;
    if (!row) return publishPhPullDockStatus('10-PH',owner);
    if (row.warehouse === '10-PH' && typeof row.order_pull_status === 'string') {
        publishPhPullDockStatus('10-PH',owner,{dock:row.dock,trip:row.trip,effective:row.order_pull_status,revision:row.revision});
    }
}

/** @param {string} name Subscription owner. @param {Function} listener Visible-view callback. @returns {Function} Cleanup. */
function subscribeBatteryRealtime(name, listener) {
    const entry = { listener };
    batteryRealtime.listeners.set(name, entry);
    connectBatteryRealtime();
    return () => {
        if (batteryRealtime.listeners.get(name) !== entry) return;
        batteryRealtime.listeners.delete(name);
        if (!batteryRealtime.listeners.size) stopBatteryRealtime();
    };
}

/** @returns {void} Releases communication channels for the inactive session. */
function pauseBloomscapesCommunicationChannels() {
    stopBatteryRealtime();
    getSupabaseBrowserClient()?.auth?.stopAutoRefresh();
}

/** @param {Function} onReconnect Refreshes the active inventory owner. @returns {Function} Cleanup. */
function subscribeBatteryLiveRevisions(onReconnect) {
    const owner = getSupabaseReadIdentityScope();
    let connected = false;
    return subscribeBatteryRealtime('inventory', events => {
        if (owner !== getSupabaseReadIdentityScope()) return;
        if (events.some(event => event.kind === 'connected')) {
            if (connected) void window.BloomscapesBatteryGovernor.wake('realtime-reconnect');
            connected = true;
        }
        if (events.some(event => ['gnc_soc_orders_reserves', 'gnc_fulfillment_work', 'gnc_field_work', 'gnc_field_jobs_y_grading'].includes(event.kind))) onReconnect();
    });
}
