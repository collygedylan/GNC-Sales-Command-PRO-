
const BLOOMSCAPES_LEGACY_COMMUNICATION=`                    <div class="freeze-panel">
                        <div class="flex items-center justify-between gap-3 mb-3">
                            <div>
                                <div class="text-xs font-bold text-[#007a4d] uppercase tracking-[0.16em]">Communication</div>
                                <div class="text-xl font-black text-slate-900">Communication</div>
                            </div>
                            <div class="rounded-full border border-sky-100 bg-sky-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-sky-700">Hub</div>
                        </div>
                    </div>
                    <div id="communication-hub-grid" class="grid gap-3 md:grid-cols-3">
                        <button type="button" class="communication-hub-card rounded-2xl border border-sky-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('chat')">
                            <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-700"><i class="ph-bold ph-chats-circle text-2xl"></i></div>
                            <div class="text-lg font-black text-slate-900">Chat</div>
                            <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Messages</div>
                        </button>
                        <button type="button" class="communication-hub-card rounded-2xl border border-emerald-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('department-calendar')">
                            <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#007a4d]"><i class="ph-bold ph-calendar-check text-2xl"></i></div>
                            <div class="text-lg font-black text-slate-900">Calendar</div>
                            <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Time off, projects, meetings</div>
                        </button>
                        <button type="button" id="communication-email-placeholder" class="communication-hub-card rounded-2xl border border-indigo-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return openCommunicationPlaceholder('email')">
                            <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700"><i class="ph-bold ph-envelope-simple text-2xl"></i></div>
                            <div class="flex items-center justify-between gap-2">
                                <div class="text-lg font-black text-slate-900">Email</div>
                                <span class="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-slate-500">Placeholder</span>
                            </div>
                            <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Mail</div>
                        </button>
                    </div>
                    <div id="alpha-communications-root" class="hidden"></div>
                `;
const bloomscapesDepartmentViews = new Set(['production','hl-order','po-management','sales','qc','disease-pest','communication']);
const bloomscapesDepartmentTabs = new Map();
const bloomscapesDepartmentFrames = new Map();
const BLOOMSCAPES_DEPARTMENT_DEFAULTS={production:'bloomscapes-studio','hl-order':'bloomscapes-replenishment','po-management':'bloomscapes-replenishment','disease-pest':'bloomscapes-lab',communication:'bloomscapes-radio'};

/** @param {string} view Active view. @returns {void} Detaches inactive receiving panels. */
function detachInactiveBloomscapesReceivingPanels(view) {
    for (const frame of document.querySelectorAll('[data-department-workspace="bloomscapes-replenishment"]')) {
        if (frame.closest('[id^="view-"]')?.id!=='view-'+view) frame.remove();
    }
}

function bloomscapesDepartmentKey(view) {
    return getSupabaseReadIdentityScope()+':'+getBloomscapesFarm()+':'+view;
}

/**
 * @param {string} view Department route.
 * @param {string} tab Selected module.
 * @returns {boolean} Navigation result.
 */
function openBloomscapesDepartmentModule(view,tab) {
    if (!canAccessView(view)) return false;
    if (tab==='bloomscapes-radio' || tab==='radio') bloomscapesCommState.mode='voice';
    if (tab==='smart-moves') return switchView('smart-moves');
    const module = tab.startsWith('bloomscapes-') ? tab : 'bloomscapes-'+tab;
    if (module==='bloomscapes-studio' && !canUseBloomscapesWorkStudio()) return false;
    if (module==='bloomscapes-consolidation' && (view!=='production' || !canViewFieldWorkConsolidation())) return false;
    if (view==='managers') return openBloomscapesHomeModule(module);
    bloomscapesDepartmentTabs.set(bloomscapesDepartmentKey(view),module);
    markViewDirty(view);
    return switchView(view);
}

function syncProductionGrower(view) {
    const root = document.getElementById('view-production');
    const previous = root?.querySelector(':scope > [data-grower-host]');
    const scope = view === 'production' && nativeAuthSessionActive ? bloomscapesDepartmentKey(view) : '';
    if (previous && previous.dataset.growerHost !== scope) {
        previous.remove();
        delete root.dataset.growerOpen;
    }
    if (!root || !scope || !document.documentElement.hasAttribute('data-agmetric-shadow')) return;
    if (previous?.isConnected) { previous.hidden = false; return; }
    const active = () => nativeAuthSessionActive && bloomscapesDepartmentKey('production') === scope;
    const {host, ready} = mountProductionGrowerHost(root, scope, active);
    const display = document.createElement('style');
    display.textContent = '#view-production[data-grower-open] > :not([data-grower-host]){display:none!important}';
    host.append(display);
    void ready.catch(() => { if (host.isConnected && active()) host.remove(); });
}

/** @param {HTMLElement} root @param {string} scope @param {Function} active @returns {object} Shared Grower host and mount promise. */
function mountProductionGrowerHost(root, scope, active) {
    const host = document.createElement('agmetric-grower-tab');
    host.dataset.growerHost = scope;
    root.prepend(host);
    const owner = document.querySelector('script[src*="/prod-shadow-transport.js"]');
    const asset = name => new URL(name + new URL(owner.src).search,owner.src).href;
    const current = () => host.isConnected && active();
    const ready = import(asset('grower-workspace.mjs')).then(() => {
        if (!current()) return;
        return host.mount({client:getSupabaseBrowserClient(),username:currentUser,farm:getBloomscapesFarm(),
            inventory:() => bloomscapesWorkBrowserRows(),active:current,css:asset('grower-inspections.css')});
    });
    return {host, ready};
}

/** @param {string} view Active department. @returns {void} Synchronizes department entry points. */
function mountBloomscapesDepartmentShortcuts(view) {
    syncProductionGrower(view);
    document.getElementById('view-'+view)?.querySelector(':scope > [data-department-shortcuts]')?.remove();
}

/** @param {string} view Department route. @returns {boolean} Whether a department workspace owns the view. */
function renderBloomscapesDepartmentWorkspace(view) {
    if (!bloomscapesDepartmentViews.has(view) || !nativeAuthSessionActive) return view === 'grower-inspections';
    const root = document.getElementById('view-'+view);
    if (!root) return false;
    const key = bloomscapesDepartmentKey(view);
    const tab = bloomscapesDepartmentTabs.get(key) || BLOOMSCAPES_DEPARTMENT_DEFAULTS[view] || '';
    const mounted = root.querySelector(':scope > [data-department-workspace]');
    if (!tab || (tab==='bloomscapes-studio' && !canUseBloomscapesWorkStudio())
        || (tab==='bloomscapes-consolidation' && !canViewFieldWorkConsolidation())) {
        mounted?.remove();restoreBloomscapesDepartmentChildren(root);
        return false;
    }
    const advisor = tab==='bloomscapes-consolidation';
    if (mounted?.dataset.departmentScope===key+':'+tab && !mounted.querySelector('[data-radio-disposed]')
        && (!advisor || isCurrentFieldWorkConsolidationFrame(mounted))) {
        if (tab==='bloomscapes-radio') renderBloomscapesComm();
        if (tab==='bloomscapes-studio') syncBloomscapesStudioFrame(mounted);
        return true;
    }
    if (mounted) unmountFieldWorkConsolidation(mounted);
    mounted?.remove();
    for (const child of root.children) {
        if (child.hidden || child.hasAttribute('data-grower-host')) continue;
        child.dataset.departmentHidden = 'true';child.hidden = true;
    }
    let frame = bloomscapesDepartmentFrames.get(key+':'+tab);
    const fresh = !frame || tab==='bloomscapes-radio' || advisor;
    if (fresh) {
        frame = document.createElement('section');
        frame.dataset.departmentWorkspace = tab;
        frame.dataset.departmentScope = key+':'+tab;
        frame.innerHTML = advisor ? renderFieldWorkConsolidationPanel() : renderBloomscapesWorkflowPanel(tab);
        if (!advisor) bloomscapesDepartmentFrames.set(key+':'+tab,frame);
    }
    root.appendChild(frame);
    if (advisor) mountFieldWorkConsolidation(frame);
    else if (fresh || tab==='bloomscapes-replenishment') mountBloomscapesWorkflowPanel(frame,tab);
    if (tab==='bloomscapes-studio') syncBloomscapesStudioFrame(frame);
    return true;
}

function syncBloomscapesStudioFrame(frame) {
    renderFieldWorkConsolidationEntry(frame);
}

function restoreBloomscapesDepartmentChildren(root) {
    for (const child of root.querySelectorAll(':scope > [data-department-hidden]')) {
        child.hidden = false;delete child.dataset.departmentHidden;
    }
}

/** @param {string} view Active department. @returns {boolean} Whether Back was handled. */
function backBloomscapesDepartmentWorkspace(view) {
    if (view === 'grower-inspections') return backHomeGrowerDialog(view);
    const grower = view === 'production' && document.querySelector('#view-production[data-grower-open] > [data-grower-host]');
    if (grower) { grower.dispatchEvent(new Event('grower-back')); return true; }
    const advisor = view==='production' && document.querySelector('#view-production > [data-department-workspace="bloomscapes-consolidation"]');
    if (advisor) {
        if (!backFieldWorkConsolidation(advisor)) {
            if (!canReturnToFieldWorkStudio()) return false;
            openBloomscapesDepartmentModule('production','studio');
        }
        return true;
    }
    const back=document.getElementById('view-'+view)?.querySelector('[data-module-back]');
    if (back) {back.click();return true;}
    if (BLOOMSCAPES_DEPARTMENT_DEFAULTS[view] || !bloomscapesDepartmentTabs.has(bloomscapesDepartmentKey(view))) return false;
    const studio=bloomscapesDepartmentTabs.get(bloomscapesDepartmentKey(view))==='bloomscapes-studio';
    bloomscapesDepartmentTabs.delete(bloomscapesDepartmentKey(view));
    if (studio) {fastBackHome();return true;}
    markViewDirty(view);renderViewContent(view,false,true);updateGlobalBackButton();
    return true;
}

/** @param {string} view Current route. @returns {string} Display title. */
function bloomscapesDepartmentTitle(view) {
    if (view==='hl-order' || view==='po-management') return 'PO Management';
    if (nativeAuthSessionActive && (view==='sales' || view==='sales-office')) return 'Sales & Marketing Studio';
    if (view==='production' && canUseBloomscapesWorkStudio()) return 'Field Work Studio';
    if (view==='chat') return 'Messages';
    const tab=bloomscapesDepartmentTabs.get(bloomscapesDepartmentKey(view));
    if (tab==='bloomscapes-studio') return 'Field Work Studio';
    if (tab==='bloomscapes-radio') return 'Push to Talk Walkie';
    return '';
}

/**
 * @returns {void} Mounts the current communication workspace.
 */
function renderCommunicationHub() {
    if (nativeAuthSessionActive) {
        if (getCurrentVisibleViewId()==='communication') {
            renderBloomscapesDepartmentWorkspace('communication');
        }
        return;
    }
    renderLegacyCommunicationHub();
}

function renderLegacyCommunicationHub() {
    const host = document.getElementById('view-communication');
    if (host && !host.querySelector('#communication-hub-grid')) host.innerHTML=BLOOMSCAPES_LEGACY_COMMUNICATION;
    if (host && !host.querySelector('[data-suspend-approval-inbox]')) {
        const inbox = document.createElement('section'); inbox.dataset.suspendApprovalInbox = 'true';
        inbox.className = 'p-4'; host.prepend(inbox);
    }
    void refreshSuspendApprovalInbox(true);
    updateFooterChatBadge();
    const root = document.getElementById('alpha-communications-root');
    if (!root) return;
    const enabled = isAuraWidgetAuthorized();
    document.getElementById('communication-hub-grid')?.classList.toggle('hidden', enabled);
    document.querySelector('#view-communication > .freeze-panel')?.classList.toggle('hidden', enabled);
    root.classList.toggle('hidden', !enabled);
    if (enabled) void mountAlphaCommandCenter('communications', root);
    else unmountAlphaCommandCenter('communications');
}

/**
 * @param {object} state Transfer workspace state.
 * @param {Function} dispatch Transfer command dispatcher.
 * @returns {void} Paints transfer carts.
 */
function renderBloomscapesTransferCarts(state,dispatch) {
    if (!bloomscapesTransferVisible(state)) return;
    const host=state.root.querySelector('[data-transfer-carts]');
    host.replaceChildren();
    const {origin,season}=state.filters;
    const submit=host.appendChild(document.createElement('button'));
    submit.type='button';
    submit.dataset.submitOrigin=origin;
    submit.textContent='Submit to Que';
    if (origin==='ALL') {
        submit.disabled=true;
        return;
    }
    const ids=new Set(state.rows.filter(po=>po.origin_farm===origin && matchesBloomscapesPoSeason(po,season)).map(po=>po.po_id));
    const order=summarizeBloomscapesTransferOrder(origin,ids);
    submit.disabled=!order.rows || getBloomscapesTransferState().pending.get(origin)?.busy===true;
    submit.onclick=()=>void dispatch(state,origin,ids);
}
