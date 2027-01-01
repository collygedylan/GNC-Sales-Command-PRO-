'use strict';
if (!(typeof window !== 'undefined' ? window : globalThis).GncLiveAppUpdate) {
    const root = typeof window !== 'undefined' ? window : globalThis;
    const doc = root.document, serviceWorker = root.navigator?.serviceWorker;
    const reportedErrors = new Set();
    const reportUnexpected = (error,code) => {
        if(root.navigator?.onLine===false || ['AbortError','QuotaExceededError','SecurityError'].includes(error?.name) || /ABORT|SCOPE_CHANGED|NETWORK|TIMEOUT/.test(String(error?.code || '')) || error?.name==='TypeError' && /fetch|network|load failed/i.test(String(error?.message || '')))return;
        if(reportedErrors.has(code))return;reportedErrors.add(code);root.reportHandledRuntimeIssue?.('live_app_update',code);
    };
    const workerVersions = new WeakMap(), workerWaiters = new Map(), watchedRegistrations = new WeakSet(), watchedInstallations = new WeakSet();
    const normalize = value => typeof value === 'string' ? value.trim().match(/^(?:AgData\s+v|v)?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/i)?.[1] || '' : '';
    const currentVersion = () => normalize(root.__APP_RELEASE_VERSION__ || root.__APP_SHELL_VERSION__);
    const newer = (a,b) => { const x=normalize(a).split('.').map(Number),y=normalize(b).split('.').map(Number); if(x.length!==3||y.length!==3)return false;for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i];}return false; };
    let targetVersion = '', inFlightCheck = null, applyFlight = null, registrationFlight = null, registration = null;
    let registeredVersion = '', activation = null, activationTimer = null;
    let restoreReady = false, started = false, reloading = false, lastCheckAt = 0, lastShellProof = null;
    let retryNotBefore = 0, manifestBackoff = 45000;
    let retiredWorkerCleanupStarted = false;
    let handoffFlight = null, handoffPostedWorker = null;
    let automaticRelease = '';
    const visible = () => !doc.hidden && root.navigator?.onLine !== false;
    const deadline = work => typeof root.withBootDeadline === 'function' ? root.withBootDeadline(work,null) : Promise.resolve(null);
    const runtimeReady = () => typeof root.saveWorkStateBeforeAppUpdate === 'function' && typeof root.getAppUpdateBusyState === 'function' && typeof root.isAppUpdateSnapshotCurrent === 'function' && typeof root.commitAppUpdateSnapshotForReload === 'function';
    const busy = () => {
        if (!restoreReady || !runtimeReady() || root.AgMetricUpdateControls?.busy() || doc.activeElement?.matches?.('input,textarea,select,[contenteditable=true]') || Array.from(doc.querySelectorAll?.('dialog[open],[aria-modal=true],.modal-overlay.open') || []).some(node => node.getClientRects().length)) return true;
        try { return root.isAgDataAuthTransitionActive?.() === true || root.isAgDataEditorActive?.() === true || root.GncCameraState?.cameraCaptureInFlight === true || root.isCameraCaptureProtected?.() === true || Number(root.GncLiveUpdateNetwork?.pendingWrites || 0)>0 || root.getAppUpdateBusyState()?.busy !== false; }
        catch (error) { reportUnexpected(error,'UPDATE_BUSY_CHECK_FAILED'); return true; }
    };
    function rememberTarget(value) {
        const candidate=normalize(value);
        if (!candidate || !newer(candidate,currentVersion())) return false;
        if (!targetVersion || newer(candidate,targetVersion)) { targetVersion=candidate;lastShellProof=null; }
        root.__gncShellUpdateReady=true;return true;
    }
    function watchInstallation(reg) {
        const installing = reg.installing;
        if (!installing || watchedInstallations.has(installing)) return;
        watchedInstallations.add(installing);
        installing?.addEventListener?.('statechange', () => {
            if (installing.state !== 'installed') return;
            void askWorkerVersion(reg.waiting || installing);
            offerInstalledWorker(reg);
            void resumeReloadHandoff(reg);
            void applyAutomaticUpdate();
        });
    }
    function watchRegistration(reg) {
        if (!reg) return null;registration=reg;root.__swReg=reg;
        if (!watchedRegistrations.has(reg)) {
            watchedRegistrations.add(reg);
            reg.addEventListener?.('updatefound', () => watchInstallation(reg));
        }
        watchInstallation(reg);
        if (reg.waiting) void askWorkerVersion(reg.waiting);
        void resumeReloadHandoff(reg);
        return reg;
    }
    function ensureRegistration(update=false) {
        if (!serviceWorker?.register) return Promise.resolve(null);
        if (registrationFlight) return registrationFlight;
        registrationFlight=(async()=>{
            const version = update && targetVersion ? targetVersion : currentVersion();
            if (!version) return null;
            const reuse = registeredVersion === version;
            const pending = reuse ? Promise.resolve(registration) : Promise.resolve(serviceWorker.register('./sw.js?v='+encodeURIComponent(version),{scope:'./',updateViaCache:'none'}));
            void pending.then(watchRegistration).catch(error=>reportUnexpected(error,'UPDATE_REGISTRATION_FAILED'));
            const reg = await deadline(pending);
            if (!reg) return null;
            registeredVersion = version;
            watchRegistration(reg);
            if (update && !reg.waiting && !reg.installing) await deadline(Promise.resolve().then(()=>reg.update?.()));
            watchInstallation(reg);
            return reg;
        })().catch(error=>{reportUnexpected(error,'UPDATE_REGISTRATION_FAILED');return null;}).finally(()=>{registrationFlight=null;});return registrationFlight;
    }
    function askWorkerVersion(worker) {
        if (!worker) return Promise.resolve('');
        if (workerVersions.has(worker)) return Promise.resolve(workerVersions.get(worker));
        if (workerWaiters.has(worker)) return workerWaiters.get(worker).promise;
        let resolve;const promise=new Promise(done=>{resolve=done;});
        const timer=root.setTimeout(()=>{workerWaiters.delete(worker);resolve('');},1200);
        workerWaiters.set(worker,{promise,resolve,timer});
        try { worker.postMessage({type:'GNC_GET_SHELL_VERSION'}); } catch { root.clearTimeout(timer);workerWaiters.delete(worker);resolve(''); }
        return promise;
    }
    async function verifyShell(target, revision='') {
        const controller=new root.AbortController();
        try {
            const proof=await deadline((async()=>{
                const response=await root.fetch('./index.html?verify='+encodeURIComponent(target)+'&t='+Date.now(),{cache:'no-store',referrerPolicy:'no-referrer',credentials:'same-origin',signal:controller.signal});
                if(response?.status!==200)return null;
                const text=await response.text();
                const shell = typeof root.DOMParser==='function' && new root.DOMParser().parseFromString(text,'text/html');
                if (revision && shellRevision(shell) !== revision) return null;
                const metadata = shell ? shell.querySelectorAll('meta[name="agdata-release"]') : [];
                return metadata.length===1 && normalize(metadata[0].getAttribute('content'))===target ? {target,at:Date.now()} : null;
            })());
            if(proof)lastShellProof=proof;return !!proof;
        } catch (error) { reportUnexpected(error,'UPDATE_SHELL_RESPONSE_FAILED'); return false; } finally {controller.abort();}
    }
    function snapshotIsCurrent(receipt,target,sameRelease=false) {
        const validTarget = sameRelease ? target===currentVersion() : target===targetVersion && newer(target,currentVersion());
        if (receipt?.forceImmediate) return !reloading && validTarget;
        if (root.AgMetricUpdateControls?.retrying(target)) return false;
        return visible() && !reloading && validTarget && !busy()
            && (receipt?.idleTimeout ? receipt.idleTimeout() : receipt?.ok===true && root.isAppUpdateSnapshotCurrent(receipt)===true);
    }
    async function checkpoint(target,sameRelease=false) {
        if (!visible() || busy()) return null;
        try {
            const work = root.saveWorkStateBeforeAppUpdate({targetVersion:target,deadlineMs:900});
            const receipt = await (root.AgMetricUpdateControls?.snapshot(work) ?? work);
            return snapshotIsCurrent(receipt,target,sameRelease) ? receipt : null;
        } catch (error) {
            reportUnexpected(error,'UPDATE_CHECKPOINT_FAILED');
            return null;
        }
    }
    const reloadMarkerKey='agdata_live_update_reload_v1';
    function commitNavigation(target,receipt,href,previousMarker) {
        if (!snapshotIsCurrent(receipt,target)) return false;
        let marked = false;
        try {
            if (!receipt.forceImmediate && !receipt.idleTimeout && (root.commitAppUpdateSnapshotForReload(receipt)!==true || !snapshotIsCurrent(receipt,target))) {
                root.cancelAppUpdateSnapshotReload?.(receipt);return false;
            }
            if (!receipt.forceImmediate || receipt.tabNonce && previousMarker !== undefined) root.sessionStorage.setItem(reloadMarkerKey,JSON.stringify({target,from:currentVersion(),at:Date.now(),snapshotId:receipt.snapshotId,owner:receipt.owner,tabNonce:receipt.tabNonce}));
            marked=true;reloading=true;root.__agdataVersionReloadPending=true;root.__agdataMarkBootComplete?.();
            root.suspendShellMaintenanceForNavigation?.();root.location.replace(href);return true;
        } catch(error) {
            reloading=false;root.__agdataVersionReloadPending=false;root.cancelAppUpdateSnapshotReload?.(receipt);
            if (marked) restorePreviousReloadMarker(previousMarker);
            reportUnexpected(error,'UPDATE_NAVIGATION_FAILED');return false;
        }
    }
    function restorePreviousReloadMarker(previous) {
        try {
            if (previous===null) root.sessionStorage.removeItem(reloadMarkerKey);
            else root.sessionStorage.setItem(reloadMarkerKey,previous);
        } catch {}
    }
    function navigate(target,receipt,fallback=false) {
        if (!snapshotIsCurrent(receipt,target)) return false;
        const retry = root.AgMetricUpdateControls?.retrying(target);
        let previousMarker;
        try {
            previousMarker=root.sessionStorage.getItem(reloadMarkerKey);
            const prior=JSON.parse(previousMarker || 'null');
            if (!retry && prior?.target===target && prior?.from===currentVersion()) return false;
        } catch (error) { reportUnexpected(error,'UPDATE_RELOAD_MARKER_FAILED'); if (!retry) return false; }
        const next=new URL(root.location.href);next.search='';next.hash='';
        if (fallback || retry) next.search = new URLSearchParams({shellv:'AgData v'+target,_reload:String(Date.now())});
        let tried = false;
        const claimed = root.claimShellReloadOnce?.(target,()=>{
            tried = true;
            return commitNavigation(target,receipt,next.href,previousMarker);
        });
        return claimed === true || !!retry && !tried && commitNavigation(target,receipt,next.href,previousMarker);
    }
    function readReloadHandoff() {
        try {
            if (root.sessionStorage.getItem('agdata_update_restore_commit_v1')) return null;
            const marker=JSON.parse(root.sessionStorage.getItem(reloadMarkerKey) || 'null');
            const age=Date.now()-Number(marker?.at);
            return marker?.target===currentVersion() && newer(currentVersion(),marker.from) && age>=0 && age<120000
                && typeof marker.snapshotId==='string' && marker.snapshotId && typeof marker.tabNonce==='string' && marker.tabNonce
                && typeof marker.owner?.username==='string' && typeof marker.owner?.subject==='string' ? marker : null;
        } catch (error) { reportUnexpected(error,'UPDATE_HANDOFF_MARKER_FAILED');return null; }
    }
    function handoffReceiptMatches(marker,receipt) {
        return marker && snapshotIsCurrent(receipt,currentVersion(),true) && receipt.tabNonce===marker.tabNonce
            && receipt.owner?.username===marker.owner.username && receipt.owner?.subject===marker.owner.subject;
    }
    function resumeReloadHandoff(reg=registration) {
        const marker=readReloadHandoff(),worker=reg?.waiting;
        const automatic=automaticRelease === currentVersion() && !!serviceWorker?.controller;
        if ((!marker && !automatic) || !worker || handoffPostedWorker===worker || !visible() || busy()) return Promise.resolve(false);
        if (handoffFlight) return handoffFlight;
        handoffFlight=(async()=>{
            if (await askWorkerVersion(worker)!==currentVersion() || reg.waiting!==worker) return false;
            if (!await verifyShell(currentVersion()) || busy() || reg.waiting!==worker) return false;
            const receipt=await checkpoint(currentVersion(),true);
            if (!receipt?.ok) return false;
            const current = marker ? handoffReceiptMatches(readReloadHandoff(),receipt)
                : automaticRelease === currentVersion() && snapshotIsCurrent(receipt,currentVersion(),true);
            if (!current || reg.waiting!==worker) return false;
            const build='AgData v'+currentVersion();
            worker.postMessage({type:'SKIP_WAITING',protocol:'agdata-update-restore-v1',trigger:'update-auto',snapshotId:receipt.snapshotId,targetBuild:build,build,version:build});
            handoffPostedWorker=worker;
            return true;
        })().catch(error=>{reportUnexpected(error,'UPDATE_HANDOFF_FAILED');return false;}).finally(()=>{handoffFlight=null;});
        return handoffFlight;
    }
    function finishReloadHandoff(worker,version) {
        if (!readReloadHandoff() || worker!==serviceWorker?.controller || version!==currentVersion()) return;
        try { root.sessionStorage.removeItem(reloadMarkerKey); }
        catch (error) { reportUnexpected(error,'UPDATE_HANDOFF_MARKER_FAILED'); }
    }
    function finishActivation(tap, result) {
        if (activation !== tap) return false;
        activation = null;
        root.clearTimeout(activationTimer);
        activationTimer = null;
        tap.resolve(result);
        return result;
    }
    function beginUpdateActivation(target, receipt) {
        let resolve;
        const completion = new Promise(done => { resolve=done; });
        const tap = {worker:null, target, receipt, resolve, completion};
        activation = tap;
        activationTimer = root.setTimeout(() => {
            const ready = receipt.forceImmediate || automaticRelease===target && !registration?.installing;
            finishActivation(tap,ready && navigate(target,receipt,true));
        }, root.AgMetricUpdateControls?.remaining() ?? 900);
        return tap;
    }
    function activateWaitingWorker(tap, worker) {
        const build = 'AgData v' + tap.target;
        tap.worker = worker;
        try { worker.postMessage({type:'SKIP_WAITING',protocol:'agdata-update-restore-v1',trigger:tap.receipt.forceImmediate?'update-banner':'update-auto',snapshotId:tap.receipt.snapshotId,targetBuild:build,build,version:build}); }
        catch (error) { reportUnexpected(error,'UPDATE_ACTIVATION_MESSAGE_FAILED'); }
    }
    async function offerInstalledWorker(reg) {
        const tap=activation,worker=reg.waiting;
        if (!tap || !worker || tap.worker || !snapshotIsCurrent(tap.receipt,tap.target)) return;
        if (await askWorkerVersion(worker) !== tap.target) return;
        if (activation !== tap || reg.waiting !== worker || tap.worker || !snapshotIsCurrent(tap.receipt,tap.target)) return;
        activateWaitingWorker(tap,worker);
        if (!root.AgMetricUpdateControls) tap.resolve(true);
    }
    function finishUpdateActivation(worker, version) {
        const tap = activation;
        if (!tap || (tap.worker && tap.worker !== worker) || worker !== serviceWorker?.controller || tap.target !== version) return false;
        return finishActivation(tap,navigate(tap.target,tap.receipt));
    }
    function forceImmediate(target,receipt) {
        if (reloading || !visible() || target!==targetVersion) return false;
        if (activation) finishActivation(activation,false);
        const tap = beginUpdateActivation(target,receipt);
        root.AgMetricUpdateControls.install(registration || root.__swReg,worker=>{
            if (activation !== tap) return;
            if (worker) activateWaitingWorker(tap,worker);
            else finishActivation(tap,navigate(target,receipt,true));
        });
        return tap.completion;
    }
    async function applyTarget(target) {
        const [receipt,verified,reg] = await Promise.all([checkpoint(target),verifyShell(target),ensureRegistration(true)]);
        if (activation || !verified || !snapshotIsCurrent(receipt,target)) return false;
        if (receipt.idleTimeout && reg?.installing) return false;
        if (receipt.idleTimeout || (!reg?.waiting && !reg?.installing && !serviceWorker?.controller)) {
            return navigate(target,receipt,automaticRelease===target);
        }
        const tap = beginUpdateActivation(target,receipt);
        if (reg?.waiting) {
            void offerInstalledWorker(reg);
        } else if (!reg?.installing) {
            const worker = serviceWorker.controller;
            void askWorkerVersion(worker).then(version=>finishUpdateActivation(worker,version));
        }
        return tap.completion;
    }
    function applyAutomaticUpdate() {
        if (!targetVersion || root.AgMetricUpdateControls?.blocked(targetVersion) || !visible() || busy() || reloading || applyFlight || activation) return false;
        applyFlight = applyTarget(targetVersion).catch(error => {
            reportUnexpected(error,'UPDATE_AUTO_APPLY_FAILED');
            return false;
        }).finally(()=>{applyFlight=null;});
        return applyFlight;
    }
    // The sign-in owner observes authenticated mounts, page visibility and controller changes.
    // Also fence the runtime restore handoff and lifecycle events without a DOM transition.
    let idleRequest;
    function suspendHydration(loggedOut = false) {
        if (idleRequest !== undefined) root.cancelIdleCallback(idleRequest);
        idleRequest = undefined;
        postHydration(false,loggedOut);
    }
    function postHydration(idle,loggedOut = false) {
        const build = root.__APP_SHELL_BUILD__;
        if (!build || !root.GncSignInEntry || !serviceWorker?.controller) return;
        const authenticated = !loggedOut && root.GncSignInEntry.authenticatedReady() === true;
        try {
            serviceWorker.controller.postMessage({type:'GNC_SHELL_IDLE',build,authenticated,
                idle:idle && authenticated && visible() && !reloading});
        } catch (error) {
            reportUnexpected(error,'SHELL_IDLE_MESSAGE_FAILED');
        }
    }
    function resumeHydration() {
        if (!root.GncSignInEntry?.authenticatedReady() || !visible() || !root.requestIdleCallback) return;
        if (idleRequest !== undefined) return;
        idleRequest = root.requestIdleCallback(()=>{
            idleRequest = undefined;
            postHydration(true);
        });
    }
    doc.addEventListener('freeze',()=>suspendHydration());
    doc.addEventListener('resume',resumeHydration);
    root.addEventListener('offline',()=>suspendHydration());
    root.addEventListener('online',resumeHydration);
    root.addEventListener('agmetric:logout',()=>suspendHydration(true));
    root.addEventListener('storage',event=>{
        if (event.key==='gnc_explicit_logout_v1' && event.newValue==='1') suspendHydration(true);
    });
    root.addEventListener('pagehide',()=>suspendHydration());
    function onUpdateRuntimeReady() {
        resumeHydration();
        restoreReady = true;
        void retryPendingRestore();
        void resumeReloadHandoff();
        void applyAutomaticUpdate();
        void askWorkerVersion(serviceWorker?.controller).then(() => announceCurrentShell());
    }
    function retryPendingRestore() {
        if(!restoreReady || reloading || !visible() || typeof root.retryAppUpdateWorkRestore!=='function')return Promise.resolve(false);
        try { return Promise.resolve(root.retryAppUpdateWorkRestore()).catch(error=>{reportUnexpected(error,'UPDATE_RESTORE_RETRY_FAILED');return false;}); }
        catch(error){reportUnexpected(error,'UPDATE_RESTORE_RETRY_FAILED');return Promise.resolve(false);}
    }
    async function readUpdateManifest(signal) {
        const response=await root.fetch('./version.json?t='+Date.now(),{cache:'no-store',referrerPolicy:'no-referrer',credentials:'same-origin',headers:{Accept:'application/json'},signal});
        return response?.status === 200 && !response.redirected ? response.json() : null;
    }
    function shellRevision(shell) {
        const href = shell?.querySelector?.('link[rel=preload][href*="live-app-runtime-"]')?.getAttribute('href');
        return href && new URL(href,root.location.href).searchParams.get('rev');
    }
    async function stageSameVersionWorker(manifest) {
        const revision = manifest.commit, installed = shellRevision(doc);
        if (!registeredVersion || !installed || !/^[a-f0-9]{40}$/.test(revision) || installed===revision || busy() || !visible()) return;
        if (!await verifyShell(currentVersion(),revision) || busy() || !visible()) return;
        await ensureRegistration(true);
    }
    function updateManifestBackoff(manifest) {
        retryNotBefore = manifest ? 0 : Date.now() + manifestBackoff;
        manifestBackoff = manifest ? 45000 : Math.min(180000, manifestBackoff * 2);
    }
    function checkForLiveAppUpdate(reason='check',options={}) {
        if(reloading)return Promise.resolve(false);
        if(inFlightCheck)return inFlightCheck;
        if(!visible())return Promise.resolve(false);
        if (reason === 'interval' && Date.now() < retryNotBefore) return Promise.resolve(false);
        if(!options.force && Date.now()-lastCheckAt<1000)return Promise.resolve(false);
        lastCheckAt=Date.now();
        inFlightCheck=(async()=>{
            void retryPendingRestore();
            void resumeReloadHandoff();
            const controller=new root.AbortController();
            let manifest = null;
            try {
                manifest = await deadline(readUpdateManifest(controller.signal));
            } catch (error) {reportUnexpected(error,'UPDATE_MANIFEST_RESPONSE_FAILED');} finally {controller.abort();}
            updateManifestBackoff(manifest);
            automaticRelease = normalize(manifest?.version || manifest?.release);
            root.AgMetricUpdateControls?.checked(automaticRelease);
            if(manifest) {
                rememberTarget(automaticRelease);
                if (!targetVersion && automaticRelease===currentVersion()) await stageSameVersionWorker(manifest);
                void resumeReloadHandoff();
            }
            if (targetVersion && automaticRelease===targetVersion) { void applyAutomaticUpdate(); return true; }
            return false;
        })().finally(()=>{inFlightCheck=null;});return inFlightCheck;
    }
    function requestLiveAppUpdate(value,options={}) {
        if(rememberTarget(value)) {void applyAutomaticUpdate();return Promise.resolve(true);}
        return checkForLiveAppUpdate(options.reason || 'legacy-update',{force:options.force===true});
    }
    function isRetiredTestRegistration(candidate) {
        const base = new URL('./', root.location.href);
        const scope = new URL('test/', base);
        if (candidate.scope !== scope.href) return false;
        const workers = [candidate.active, candidate.waiting, candidate.installing].filter(Boolean);
        return workers.length > 0 && workers.every(worker => {
            const script = new URL(worker.scriptURL);
            return script.origin === scope.origin && script.pathname === scope.pathname + 'sw.js';
        });
    }
    function retireObsoleteWorkerRegistrations(worker) {
        if (retiredWorkerCleanupStarted || !serviceWorker?.getRegistrations) return;
        retiredWorkerCleanupStarted = true;
        const cleanup = serviceWorker.getRegistrations().then(registrations => {
            if (worker !== serviceWorker.controller || workerVersions.get(worker) !== currentVersion()) return;
            return Promise.all(registrations.filter(isRetiredTestRegistration).map(candidate => candidate.unregister()));
        }).catch(error => reportUnexpected(error, 'UPDATE_RETIRED_WORKER_CLEANUP_FAILED'));
        void deadline(cleanup);
    }
    function announceCurrentShell(worker = serviceWorker?.controller) {
        if (!restoreReady || !worker || worker !== serviceWorker.controller || workerVersions.get(worker) !== currentVersion()) return;
        retireObsoleteWorkerRegistrations(worker);
        try { worker.postMessage({ type: 'GNC_SHELL_READY', build: 'AgData v' + currentVersion() }); }
        catch (error) { reportUnexpected(error, 'UPDATE_CACHE_RETIREMENT_FAILED'); }
    }
    function start() {
        if(started)return false;started=true;
        const requestedVersion = new URL(root.location.href).searchParams.get('forceupgrade');
        if (requestedVersion) rememberTarget(requestedVersion);
        void ensureRegistration();void checkForLiveAppUpdate('boot',{force:true});
        root.BloomscapesBatteryGovernor?.schedule?.('shell-version', () => {
            if (!visible() || reloading || inFlightCheck || Date.now() < retryNotBefore) return;
            void checkForLiveAppUpdate('interval',{force:true});
        },45000);
        return true;
    }
    serviceWorker?.addEventListener?.('message',event=>{
        const data=event.data,worker=event.source;
        if(!data || !['GNC_SHELL_VERSION','GNC_SHELL_ACTIVATED'].includes(data.type))return;
        if(worker!==serviceWorker.controller && worker!==registration?.waiting && worker!==registration?.installing && worker!==registration?.active)return;
        const version=normalize(data.build || data.version);if(!version)return;
        workerVersions.set(worker,version);const waiter=workerWaiters.get(worker);
        if(waiter){root.clearTimeout(waiter.timer);workerWaiters.delete(worker);waiter.resolve(version);}
        if (worker === serviceWorker.controller && data.type === 'GNC_SHELL_ACTIVATED') announceCurrentShell(worker);
        finishReloadHandoff(worker,version);
        rememberTarget(version);
    });
    serviceWorker?.addEventListener?.('controllerchange',()=>{
        const worker = serviceWorker.controller;
        if (activation?.receipt.forceImmediate && activation.worker===worker) return finishUpdateActivation(worker,activation.target);
        void askWorkerVersion(worker).then(version=>{
            if (worker !== serviceWorker.controller) return;
            finishReloadHandoff(worker,version);
            if (finishUpdateActivation(worker,version)) return;
            if (rememberTarget(version)) void applyAutomaticUpdate();
            else announceCurrentShell(worker);
        });
    });
    const resumed=reason=>{if(visible())void checkForLiveAppUpdate(reason,{force:reason==='visible'||reason==='online'});};
    doc.addEventListener('visibilitychange',()=>resumed('visible'),{passive:true});
    root.addEventListener('online',()=>resumed('online'));root.addEventListener('pageshow',()=>resumed('pageshow'));root.addEventListener('focus',()=>resumed('focus'));
    let cameraResumeTimer;
    root.addEventListener('agdata:camera-settled',()=>{
        root.clearTimeout(cameraResumeTimer);
        if (!targetVersion) return;
        const delay=Math.max(0,Math.min(15000,root.GncCameraState.returnUntil-Date.now()));
        cameraResumeTimer=root.setTimeout(applyAutomaticUpdate,delay+1);
    });
    doc.addEventListener('focusout',()=>root.queueMicrotask(()=>void applyAutomaticUpdate()));
    root.addEventListener('agdata:update-work-settled',()=>{void resumeReloadHandoff();void applyAutomaticUpdate();});
    root.checkForLiveAppUpdate=checkForLiveAppUpdate;root.requestLiveAppUpdate=requestLiveAppUpdate;
    root.GncLiveAppUpdate=Object.freeze({start,forceImmediate,runtimeReady:onUpdateRuntimeReady,check:checkForLiveAppUpdate,request:requestLiveAppUpdate,requestApply:()=>applyFlight || Promise.resolve(false),scheduleApply:applyAutomaticUpdate,ensureRegistration,
        getState:()=>({targetVersion,currentVersion:currentVersion(),busy:busy(),checking:!!inFlightCheck,applying:!!applyFlight,userRequestedUpdateApply:false,reloading,lastShellProof})});
    if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',start,{once:true});else start();
}
