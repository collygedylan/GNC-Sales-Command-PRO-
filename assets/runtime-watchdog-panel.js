{
'use strict';
const controlClass = 'max-w-full rounded-full border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-black text-emerald-900 dark:border-[var(--border-subtle)] dark:bg-[var(--bg-surface)] dark:text-[var(--text-main)]';

const RESOLVED_SKILL_FOLDERS = Object.freeze([
        ['agdata-sync-and-supabase-architect', 'Sync & Supabase AI'],
        ['agdata-queue-and-reclass-specialist', 'Queue & Reclass AI'],
        ['agdata-drive-and-av-specialist', 'Drive & AV AI'],
        ['agdata-field-ops-and-qc', 'Field Ops & QC AI'],
        ['agdata-app-shell-and-navigation', 'App Shell & Navigation AI'],
        ['agdata-docks-and-orders-specialist', 'Docks & Orders AI'],
        ['agdata-aura-assistant', 'AURA Assistant AI'],
        ['agdata-runtime-watchdog', 'Runtime Watchdog AI'],
    ]);

const centralClock = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Chicago', month: '2-digit', day: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZoneName: 'short'
    });

class RuntimeWatchdogPanel {
    constructor(deps) {
        this.deps = deps;
        this.openEvents = [];
        this.copyPending = null;
        this.briefRows = null;
        this.badgeRefresh = null;
        this.badgeRefreshOwner = '';
        this.badgeCheckedAt = 0;
        this.eventsRefresh = null;
        this.eventsRefreshOwner = '';
        this.panelGeneration = 0;
        this.cachedOwner = '';
        this.activePanelTab = 'open';
        this.resolution = null;
    }

    ownerKey() {
        return JSON.stringify([
            String(this.deps.getUsername?.() || '').trim().toLowerCase(),
            String(this.deps.getProfileId?.() || ''),
            Number(this.deps.getAuthEpoch?.() || 0),
            String(this.deps.getCacheScope?.() || ''),
        ]);
    }

    authorized() {
        return ['dylan_collyge','megan_kelly','jd_jones'].includes(String(this.deps.getUsername?.() || '').trim().toLowerCase());
    }

    recentOpen(rows) {
        return rows.filter(row => row.status === 'open'
        && (this.deps.productionReview || Date.parse(row.last_seen_at) >= Date.now() - 7*86400000));
    }

    bulkAllowed() {
        return this.deps.productionReview && this.deps.canResolveBulk?.() === true;
    }

    groupKey(row) {
        return row.fingerprint || String(row.id);
    }

    updateBadge(count = null) {
        const badge = this.deps.document.getElementById('runtime-watchdog-header-badge');
        if (!badge) return;
        const visible = !!String(this.deps.getUsername?.() || '').trim();
        if(!this.authorized())count=(globalThis.__agdataWatchdogRingBuffer || []).length;
        badge.disabled = !this.authorized();
        badge.hidden = !visible;
        if (badge.style) badge.style.display = visible ? '' : 'none';
        badge.classList.toggle('hidden', !visible);
        badge.classList.toggle('watchdog-attention',visible && count > 0);
        badge.textContent = visible ? (count > 0 ? '⚠️' : '🛡️') + ' WATCHDOG ' + (count ?? 0) : '';
        badge.title = visible ? (count === null ? 'Checking open incidents' : count + ' open Watchdog issue groups') : '';
    }

    ensureOwner(owner = this.ownerKey()) {
        if (owner === this.cachedOwner) return owner;
        this.updateBadge();
        this.cachedOwner = owner;
        this.openEvents = [];
        this.copyPending = null; this.briefRows = null;
        this.badgeCheckedAt = 0;
        this.badgeRefresh = null;
        this.badgeRefreshOwner = '';
        this.eventsRefresh = null;
        this.eventsRefreshOwner = '';
        this.activePanelTab = 'open';
        this.resolution = null;
        this.panelGeneration++;
        return owner;
    }

    createViewScope() {
        return this.deps.lifecycle?.createScope?.({ lifetime: 'view' })
        || { isCurrent: () => true, dispose() {} };
    }

    isPanelCurrent(scope, owner, host) {
        return scope.isCurrent() && owner === this.ownerKey()
        && this.deps.getVisibleView?.() === 'managers' && this.deps.getActiveTab?.() === this.deps.panelViewId
        && this.deps.document.getElementById('runtime-watchdog-events') === host;
    }

    async loadEvents(owner = this.ownerKey(), includeResolved = true) {
        this.ensureOwner();
        if (owner !== this.cachedOwner) return [];
        const readOwner = owner + ':' + includeResolved;
        if (this.eventsRefresh && (this.eventsRefreshOwner === readOwner || !includeResolved && this.eventsRefreshOwner === owner + ':true')) return this.eventsRefresh;
        const task = (async () => {
            const rows = [];
            let offset = 0;
            do {
                const result = await this.deps.postJson(this.deps.apiUrl, { action:'watchdog_list_events', ...(includeResolved || offset ? { includeResolved, offset } : {}) }, { timeoutMs:5000, label:'Runtime Watchdog' });
                if (owner !== this.ownerKey()) return [];
                const page = Array.isArray(result?.data) ? result.data : [];
                rows.push(...page);
                if (!result?.hasMore || !page.length || !this.deps.productionReview && !includeResolved
                    && Date.parse(page[page.length-1].last_seen_at) < Date.now()-7*86400000) break;
                offset += page.length;
            } while (owner === this.ownerKey());
            if (includeResolved && this.eventsRefresh === task) this.briefRows = rows;
            return rows;
        })().finally(() => {
            if (this.eventsRefresh === task) { this.eventsRefresh = null; this.eventsRefreshOwner = ''; }
        });
        this.eventsRefresh = task;
        this.eventsRefreshOwner = readOwner;
        return task;
    }

    isOlderRelease(version) {
        const parts = value => /^(\d{1,3})\.(\d{1,3})\.(\d{1,6})$/.exec(String(value || ''))?.slice(1).map(Number);
        const row = parts(version);
        const current = parts(this.deps.version);
        if (!row || !current) return false;
        const changed = row.findIndex((part, index) => part !== current[index]);
        return changed >= 0 && row[changed] < current[changed];
    }

    renderBulkControls() {
        if (!this.bulkAllowed()) return '';
        return `<button type="button" class="${controlClass}" data-watchdog-bulk="all">✓ Resolve All Open</button>
            <button type="button" class="${controlClass}" data-watchdog-bulk="older">✓ Resolve Older Versions</button>`;
    }

    renderPanel() {
        return `<section class="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm" aria-label="Watchdog Monitor">
            <div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="font-black text-slate-900">WATCHDOG MONITOR</h2><p class="text-xs text-slate-500">Open incidents and reviewed resolved fixes remain separated.</p></div>
            <div class="flex min-w-0 flex-wrap gap-2"><button type="button" class="rounded-xl bg-[#007a4d] px-4 py-3 text-xs font-black text-white" onclick="return copyRuntimeWatchdogFixBrief()">COPY AI FIX BRIEF</button>${this.renderBulkControls()}</div></div>
            <div id="runtime-watchdog-events" class="mt-4 space-y-3" aria-live="polite">Loading incidents…</div></section>`;
    }

    incidentTime(value) {
        const instant = value && new Date(value);
        if (!instant || !Number.isFinite(instant.getTime())) return 'Time unavailable';
        const parts = Object.fromEntries(centralClock.formatToParts(instant).map(part => [part.type, part.value]));
        return `${parts.month}/${parts.day}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second} ${parts.dayPeriod} ${parts.timeZoneName}`;
    }

    incidentTimes(row) {
        const first = row.first_seen_at || row.created_at || row.occurred_at;
        const last = row.last_seen_at || row.updated_at || row.occurred_at || first;
        return { first: this.incidentTime(first || last), last: this.incidentTime(last) };
    }

    renderIncidentCard(row, resolved = false) {
        const time = this.incidentTimes(row);
        const stamp = Number(row.occurrence_count) > 1
            ? 'First seen ' + time.first + '<br>Last seen ' + time.last : time.last;
        return `<li class="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-slate-50 p-2 text-xs"><span class="w-full rounded-lg px-2 py-1 font-bold" style="background:#064e3b;color:#fff">🕒 ${stamp}</span><span class="min-w-0 [overflow-wrap:anywhere]"><b>${this.deps.escape(row.severity)} · ${this.deps.escape(row.username)} · ${this.deps.escape(row.normalized_role || 'unknown')}</b> <strong class="watchdog-version">${this.deps.escape('v' + String(row.app_version || '').replace(/^(?:AgData )?v/i,''))}</strong> · ${this.deps.escape(row.event_type)} · ${Number(row.duration_ms) || 0}ms<br>${this.deps.escape(row.error_message || '')}<br><span class="text-slate-500">${this.deps.escape(row.cluster_id)} / ${this.deps.escape(row.owning_skill)} / ${this.deps.escape((row.suspected_functions || []).join(', '))}</span></span>${resolved ? '<span class="font-bold text-emerald-700">Resolved</span>' : `<button type="button" class="${controlClass}" data-watchdog-resolve="${Number(row.id)}">✓ Mark Resolved</button>`}${this.renderEnterpriseContext(row)}</li>`;
    }

    renderEnterpriseContext(row) {
        const details = row.dataset_revisions_snapshot?.watchdog_enterprise;
        const text = row.enterprise_triage === 'P0_REGRESSION' ? 'P0 · REGRESSION' :
            row.enterprise_triage === 'stale_client_version' ? 'Stale client version' : details?.severity==='P0' ? 'P0' : '';
        const badge = text ? '<strong class="rounded px-2 py-1" style="background:#ffefc4;color:#4c2f00">'+text+'</strong>' : '';
        const rows = Array.isArray(row.enterprise_breadcrumbs) ? row.enterprise_breadcrumbs.slice(-10) : [];
        if (!rows.length) return badge;
        const entries = rows.map(entry=>'<li>'+this.incidentTime(entry.timestamp)+' · '+this.deps.escape(entry.category)+
            ' · '+this.deps.escape(entry.summary)+' · '+(Number(entry.duration_ms)||0)+'ms</li>');
        const repeats = Math.max(0,Number(details?.suppressed_repeat_count)||0);
        return badge+'<details class="w-full"><summary>Breadcrumbs'+(repeats?' · '+repeats+' repeats suppressed':'')+
            '</summary><ol>'+entries.join('')+'</ol></details>';
    }

    syncPanelTab(host) {
        host.querySelectorAll('[data-watchdog-tab]').forEach(button => {
            const selected = button.dataset.watchdogTab === this.activePanelTab;
            button.setAttribute('aria-selected', selected ? 'true' : 'false');
            button.classList.toggle('bg-[#062115]', selected);
            button.classList.toggle('text-white', selected);
        });
        host.querySelectorAll('[data-watchdog-view]').forEach(view => view.classList.toggle('hidden', view.dataset.watchdogView !== this.activePanelTab));
    }

    async refreshBadge(force = false) {
        const owner = this.ensureOwner();
        const badge = this.deps.document.getElementById('runtime-watchdog-header-badge');
        if (!badge || !this.authorized()) { this.updateBadge(); return; }
        if (!force && Date.now() - this.badgeCheckedAt < 30000) return;
        if (this.badgeRefresh && this.badgeRefreshOwner === owner) return this.badgeRefresh;
        const scope = this.createViewScope();
        const task = this.loadEvents(owner,false).then(rows => {
            if (!scope.isCurrent() || owner !== this.ownerKey() || this.deps.document.getElementById('runtime-watchdog-header-badge') !== badge) return null;
            this.badgeCheckedAt = Date.now();
            const count = new Set(this.recentOpen(rows).map(this.groupKey)).size;
            this.updateBadge(count);
            return count;
        }).catch(() => null).finally(() => {
            scope.dispose();
            if (this.badgeRefresh === task) { this.badgeRefresh = null; this.badgeRefreshOwner = ''; }
        });
        this.badgeRefresh = task;
        this.badgeRefreshOwner = owner;
        return task;
    }

    async refreshPanel() {
        const owner = this.ensureOwner();
        const host = this.deps.document.getElementById('runtime-watchdog-events');
        if (!host || !this.authorized()) { this.panelGeneration++; return; }
        const generation = ++this.panelGeneration;
        const scope = this.createViewScope();
        try {
            const rows = await this.loadEvents(owner, true);
            if (generation !== this.panelGeneration || !this.isPanelCurrent(scope, owner, host) || this.resolution) return;
            this.paintRows(rows, host, owner);
        } catch {
            if (generation === this.panelGeneration && this.isPanelCurrent(scope, owner, host) && !this.briefRows) host.innerHTML = '<p class="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Watchdog events could not refresh. Other Manager views remain available.</p>';
        } finally { scope.dispose(); }
    }

    paintRows(rows, host, owner) {
        this.openEvents = this.recentOpen(rows);
        const resolvedEvents = rows.filter(row => row.status === 'resolved');
        this.updateBadge(new Set(this.openEvents.map(this.groupKey)).size);
        this.badgeCheckedAt = Date.now();
        const groups = new Map();
        for (const row of this.openEvents) { const key = this.groupKey(row); groups.set(key, [...(groups.get(key) || []), row]); }
        const parityRows = rows.filter(row => row.event_type === 'DATA_PARITY_MISMATCH');
        const paritySummary = '<div class="rounded-xl border border-emerald-200 p-3 text-sm" aria-label="Role parity summary">Role parity reports: ' + parityRows.filter(row => row.status !== 'resolved').length + ' active / ' + parityRows.filter(row => row.status === 'resolved').length + ' resolved</div>';
        host.innerHTML = paritySummary + [...groups].map(([, groupRows]) => `<section class="rounded-xl border p-3"><h3>${this.deps.escape(groupRows[0].event_type)} (${groupRows.length})</h3><ul>${groupRows.map(row=>this.renderIncidentCard(row)).join('')}</ul></section>`).join('');
        const openHtml = this.openEvents.length
            ? host.innerHTML
            : '<p class="rounded-xl bg-emerald-50 p-4 text-sm font-bold text-emerald-800">No open runtime incidents.</p>';
        const resolvedFolders = new Map(RESOLVED_SKILL_FOLDERS);
        for (const row of resolvedEvents) {
            const skill = String(row.owning_skill || '').trim();
            if (!resolvedFolders.has(skill)) resolvedFolders.set(skill, skill || 'Other incidents');
        }
        const resolvedHtml = [...resolvedFolders].map(([skill, label]) => {
            const folderRows = resolvedEvents.filter(row => String(row.owning_skill || '').trim() === skill);
            return `<details class="rounded-xl border border-slate-200 bg-white p-3"><summary class="cursor-pointer text-xs font-black uppercase text-slate-700">${this.deps.escape(label)} <span class="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">${folderRows.length}</span></summary>${folderRows.length ? `<ul class="mt-3 space-y-2">${folderRows.map(row => this.renderIncidentCard(row, true)).join('')}</ul>` : '<p class="mt-3 text-xs text-slate-500">No resolved fixes in this folder.</p>'}</details>`;
        }).join('');
        host.innerHTML = `<div class="flex gap-2" role="tablist" aria-label="Watchdog incident status"><button type="button" class="rounded-xl border px-3 py-2 text-xs font-black" data-watchdog-tab="open" role="tab">OPEN ISSUES <span class="ml-1">${groups.size}</span></button><button type="button" class="rounded-xl border px-3 py-2 text-xs font-black" data-watchdog-tab="resolved" role="tab">Resolved Fixes <span class="ml-1">${resolvedEvents.length}</span></button></div><div class="space-y-3" data-watchdog-view="open">${openHtml}</div><div class="space-y-3" data-watchdog-view="resolved">${resolvedHtml}</div>`;
        this.bindPanelControls(host, owner);
    }

    bindPanelControls(host, owner) {
        host.querySelectorAll('[data-watchdog-tab]').forEach(button => button.addEventListener('click', () => {
            this.activePanelTab = button.dataset.watchdogTab === 'resolved' ? 'resolved' : 'open';
            this.syncPanelTab(host);
        }));
        this.syncPanelTab(host);
        host.querySelectorAll('[data-watchdog-resolve]').forEach(button => button.addEventListener('click', () => {
            void this.runResolution('individual', [Number(button.dataset.watchdogResolve)], host, owner);
        }));
        host.closest?.('section')?.querySelectorAll('[data-watchdog-bulk]').forEach(button => {
            button.onclick = () => void this.confirmBulkResolution(button.dataset.watchdogBulk, host, owner);
        });
    }

    async confirmBulkResolution(mode, host, owner) {
        if (!this.bulkAllowed() || this.resolution || !['all', 'older'].includes(mode)) return;
        const ids = this.openEvents.filter(row => mode === 'all' || this.isOlderRelease(row.app_version)).map(row => Number(row.id));
        if (!ids.length) return this.deps.showToast('Watchdog Monitor', 'No matching open incidents.');
        const label = mode === 'older' ? 'Resolve Older Versions' : 'Resolve All Open';
        const scope = this.createViewScope();
        try {
            const confirmed = await this.deps.confirm?.('Mark ' + ids.length + ' selected Watchdog events resolved?', {
                title: label, confirmLabel: 'Resolve', cancelLabel: 'Cancel', tone: 'danger'
            });
            if (confirmed && this.bulkAllowed() && this.isPanelCurrent(scope, owner, host)) await this.runResolution(mode, ids, host, owner);
        } finally { scope.dispose(); }
    }

    async runResolution(mode, ids, host, owner) {
        if (this.resolution || !this.briefRows || owner !== this.ownerKey()) return;
        const scope = this.createViewScope();
        const before = this.briefRows;
        const selected = new Set(ids);
        const pending = before.map(row => selected.has(Number(row.id)) ? {...row, status:'resolved'} : row);
        const operation = {};
        let confirmed = false;
        this.resolution = operation;
        this.panelGeneration++;
        this.eventsRefresh = null;
        try {
            this.paintRows(pending, host, owner);
            const receipt = await this.deps.resolveEvents(ids, mode);
            if (!receipt?.ok) throw new Error('WATCHDOG_REVIEW_UNCONFIRMED');
            confirmed = true;
            if (owner === this.ownerKey()) this.briefRows = pending;
        } catch {
            if (this.isPanelCurrent(scope, owner, host)) {
                this.paintRows(before, host, owner);
                host.insertAdjacentHTML?.('afterbegin', '<p role="status" class="text-sm">Resolution could not be confirmed. Retry to check the current ledger.</p>');
            }
        } finally {
            if (this.resolution === operation) this.resolution = null;
            const refresh = confirmed && this.isPanelCurrent(scope, owner, host);
            scope.dispose();
            if (refresh) await this.refreshPanel();
        }
    }

    async copyFixBrief() {
        const {deps} = this;
        if (!this.authorized()) return false;
        const owner = this.ensureOwner();
        if (this.copyPending) return this.copyPending;
        const scope = this.createViewScope();
        const copy = (async () => {
            const [rows, build] = await Promise.all([this.loadEvents(owner), Promise.resolve(deps.getBuild?.()).catch(() => null)]);
            if (!scope.isCurrent() || owner !== this.ownerKey()) return false;
            const open = rows.filter(row => row.status === 'open').sort((a,b) => Date.parse(b.last_seen_at || 0) - Date.parse(a.last_seen_at || 0) || Number(b.id) - Number(a.id));
            const revisions = deps.getRevisions?.() || {};
            const brief = ['# AgData Runtime Watchdog Fix Brief',
                'Active App Version: ' + (build?.release || deps.version || 'unknown'),
                'Commit: ' + (build?.commit || 'unavailable'), 'Open Incidents: ' + open.length,
                'Resolved Historical Incidents: ' + rows.filter(row => row.status === 'resolved').length + ' omitted',
                'revisions=' + JSON.stringify(revisions), ...open.slice(0,25).map(row =>
                    [this.incidentTimes(row).last,row.username,row.normalized_role,row.view_id,row.sub_module,row.error_message,row.cluster_id,row.owning_skill,row.status,(row.suspected_functions || []).join(', ')].join(' | ')
                    + (Number(row.occurrence_count) > 1 ? ' | First seen ' + this.incidentTimes(row).first + ' | Last seen ' + this.incidentTimes(row).last : '')
                    + ' revisions=' + JSON.stringify(row.dataset_revisions_snapshot || {}))].join('\n');
            try { await deps.clipboard.writeText(brief); deps.showToast('Copied', 'AI Fix Brief copied to clipboard.'); }
            catch { deps.prompt('Copy the AI Fix Brief', brief); }
            return false;
        })().finally(() => { scope.dispose(); if (this.copyPending === copy) this.copyPending = null; });
        this.copyPending = copy;
        return copy;
    }
}

function createController(deps) {
    const panel = new RuntimeWatchdogPanel(deps);
    return Object.freeze({
        renderPanel: () => panel.renderPanel(),
        refreshBadge: force => panel.refreshBadge(force),
        refreshPanel: () => panel.refreshPanel(),
        copyFixBrief: () => panel.copyFixBrief()
    });
}

const api = Object.freeze({createController});
if (typeof module === 'object' && module.exports) module.exports = api;
globalThis.AgMetricRuntimeWatchdogPanel = api;
}
