const watchdogOwnedSurfaces = '#runtime-watchdog-events,#runtime-watchdog-header-badge,[aria-label="Watchdog Monitor"],[data-watchdog-owned],[data-watchdog-bulk],[data-watchdog-tab],[data-watchdog-view]';

function isWatchdogOwnedSurface(node) {
    const element = node?.nodeType === 3 ? node.parentElement : node;
    return Boolean(element?.closest?.(watchdogOwnedSurfaces));
}

/**
 * @param {object} env
 * @param {Function} inspect
 * @param {Function} onFailure
 * @returns {Function} Single-flight inspection scheduler.
 */
export function createWatchdogInspectionScheduler(env, inspect, onFailure) {
    let pending = false;
    const run = () => {
        pending = false;
        try { inspect(); }
        catch { onFailure('watchdog-inspect'); }
    };
    return function() {
        if (pending) return;
        pending = true;
        if (env.requestIdleCallback) env.requestIdleCallback(run,{timeout:200});
        else env.setTimeout(run,80);
    };
}

/**
 * @param {HTMLDocument} doc
 * @param {unknown} observer
 * @param {Function} active
 * @returns {void} Binds the observer to active operational surfaces.
 */
export function bindWatchdogSurfaces(doc,observer,active) {
    if (!doc.body || !active) return;
    const full={childList:true,subtree:true,characterData:true,attributes:true,
        attributeFilter:['class','aria-busy','data-kind','data-loading','data-eval-report-counts-ready','data-eval-report-count']};
    const shallow={childList:true,attributes:true,attributeFilter:['data-current-view','class']};
    observer.disconnect();
    observer.observe(active,full);
    let child=active;
    while (child.parentElement && child!==doc.body) {
        const parent=child.parentElement;
        observer.observe(parent,shallow);
        if (parent.id!=='view-wrapper') observeWatchdogSiblings(parent,child,observer,full);
        child=parent;
    }
}

function observeWatchdogSiblings(parent,child,observer,options) {
    for (const sibling of parent.children) {
        if (sibling!==child && !sibling.matches('script,style,link,template')) observer.observe(sibling,options);
    }
}

/**
 * @param {string} selector
 * @param {Function} visible
 * @param {Function} report
 * @param {Function} owner
 * @returns {Function} Inspector for visible operational error banners.
 */
export function createWatchdogBannerInspector(selector,visible,report,owner) {
    const seen=new WeakMap();
    return function(node) {
        if (!node) return;
        if (!visible(node) || !node.matches?.(selector) || ['success','input-guidance','info','loading','empty'].includes(node.dataset?.kind)) {
            seen.delete(node);
            return;
        }
        if (node.hasAttribute?.('data-watchdog-observed') || isWatchdogOwnedSurface(node)) return;
        const contentRoot = node.querySelector?.(watchdogOwnedSurfaces) ? node.cloneNode(true) : node;
        if (contentRoot !== node) contentRoot.querySelectorAll(watchdogOwnedSurfaces).forEach(child => child.remove());
        const value=String(contentRoot.textContent || '').trim().slice(0,1024);
        if (!value || (node.getClientRects && !node.getClientRects().length)) return;
        const content=node.firstChild || node, account=owner(), previous=seen.get(node);
        if (previous?.content===content && previous.value===value && previous.owner===account) return;
        seen.set(node,{content,value,owner:account});
        report('',value,true,'UI_ERROR_BANNER_SHOWN',node.dataset?.driveCommand);
    };
}

/**
 * @param {HTMLDocument} doc
 * @param {object} Observer
 * @param {object} view
 * @param {Function} enabled
 * @param {string} selector
 * @param {Function} inspect
 * @param {Function} schedule
 * @returns {unknown} Installed surface observer and lifecycle result.
 */
export function installWatchdogSurfaceObserver(doc,Observer,view,enabled,selector,inspect,schedule) {
    let active;
    function refresh(rebind=false) {
        const root=doc.getElementById('view-'+view());
        if (!root || (root===active && !rebind)) return;
        bindWatchdogSurfaces(doc,observer,root);
        active=root;
    }
    const observer=new Observer(records=>{
        if (!enabled()) return;
        refresh(records.some(entry=>entry.type==='childList' && entry.target!==active && entry.target.contains?.(active)));
        const operational = records.filter(entry => !isWatchdogOwnedSurface(entry.target));
        for (const entry of operational) inspectWatchdogMutation(entry,selector,inspect);
        if (operational.length) schedule();
    });
    if (doc.body) observer.observe(doc.body,{attributes:true,childList:true,attributeFilter:['data-current-view']});
    doc.addEventListener?.('DOMContentLoaded',refresh,{once:true});
    refresh();
}

function inspectWatchdogMutation(entry,selector,inspect) {
    const target=entry.target?.nodeType===3 ? entry.target.parentElement : entry.target;
    inspect(target?.closest?.(selector));
    for (const node of entry.addedNodes || []) {
        if (node.nodeType===1 && node.matches?.(selector)) inspect(node);
    }
}

/** Build a bounded diagnostic from first-party script positions and known banner language.
 * @param {string} text Visible banner text.
 * @param {string} code Watchdog reason code.
 * @param {string} route Current application view.
 * @param {string} origin Page origin used to validate stack frames.
 * @param {string} stack Stack at the point the banner was reported.
 * @returns {string} Privacy-safe details for the persisted incident.
 */
export function watchdogBannerEvidence(text,code,route,origin,stack) {
    if (!origin) return '';
    const frames=[];
    const observerFrames=[];
    for (const line of String(stack).split('\n').slice(1,20)) {
        const match=line.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)\)?$/);
        if (!match || !match[1].startsWith(origin+'/')) continue;
        const file=match[1].slice(origin.length+1).split(/[?#]/)[0];
        if (!/^(?:assets\/[\w.-]+\.js|index\.html)$/.test(file)) continue;
        const name=line.match(/^\s*at (?:async )?(?:Object\.)?([\w$]+)\s+\(/)?.[1] || '';
        const frame={name,at:file+':'+match[2]+':'+match[3]};
        if (/watchdog|showToast/i.test(name) || file.includes('watchdog')) observerFrames.push(frame);
        else frames.push(frame);
        if (frames.length===4) break;
    }
    const reasons=[[/refresh token|session expired|sign in again/i,'session expired'],
        [/offline|network|failed to fetch/i,'network unavailable'],[/stale|outdated|saved data/i,'cached data'],
        [/not authorized|access denied|permission/i,'access denied'],[/could not load|unavailable/i,'service unavailable']];
    const reason=reasons.find(([pattern])=>pattern.test(text))?.[1] || code.toLowerCase().replaceAll('_',' ');
    const trace=frames.length ? frames : observerFrames.slice(0,4);
    const action=frames.find(frame=>frame.name)?.name || (observerFrames.length ? 'banner-observer' : 'unknown');
    return ' reason='+reason+' route='+route.replace(/[^a-z0-9-]/g,'').slice(0,60)+' action='+action+
        ' stack='+ (trace.map(frame=>frame.at).join(' <- ') || 'unavailable');
}
