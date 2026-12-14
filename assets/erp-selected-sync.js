
let selectedErpRun = null;
let selectedErpState = null;

/**
 * @returns {string[]} Saved table selection for the Bloomscapes importer.
 */
function getSelectedErpSyncKeys() {
    try { return readSelectedErpSyncKeys(localStorage); }
    catch (error) {
        globalThis.reportHandledRuntimeIssue?.('erp_selection',error.message);
        return [...DEFAULT_CORE_SYNC_KEYS];
    }
}

/**
 * @param {string[]} keys Selected target identities.
 * @returns {string[]} Validated target selection.
 */
function setSelectedErpSyncKeys(keys) {
    return writeSelectedErpSyncKeys(localStorage,keys);
}

/**
 * @returns {object|null} Sync state for the current account and farm.
 */
function getSelectedErpSyncState() {
    return selectedErpState?.owner===getSupabaseReadIdentityScope() ? selectedErpState : null;
}

/**
 * @returns {boolean} Whether this shell uses the standalone production watcher.
 */
function usesProductionDropScan() {
    return document.documentElement.hasAttribute('data-agmetric-shadow');
}

async function requestProductionDropScan(nonce,start,owner) {
    assertSelectedErpOwner(owner);
    const headers = await getNativeAuthRequestHeaders(false);
    assertSelectedErpOwner(owner);
    if (!headers?.Authorization) throw Error('An authenticated ERP session is required.');
    const response = await fetchWithTimeout(APP_API_FUNCTION_URL+'/drop-scan',{
        method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({nonce,start}),
        cache:'no-store',referrerPolicy:'no-referrer'
    },5000,'Manual Sync Override');
    assertSelectedErpOwner(owner);
    if (!response.ok) throw Error('Pending folder scan failed (HTTP '+response.status+').');
    return response.json();
}

async function readProductionDropScan(owner) {
    const issued=crypto.randomUUID();
    let response=await requestProductionDropScan(issued,true,owner);
    const nonce=response.nonce;
    if (typeof nonce!=='string') throw Error('Missing drop scan command receipt.');
    const deadline=Date.now()+600000;
    for (let attempt=0; response.status==='queued' && attempt<90 && Date.now()<deadline; attempt++) {
        await new Promise(resolve=>setTimeout(resolve,Math.min(7500,500*1.35**attempt)));
        response=await requestProductionDropScan(nonce,false,owner);
        if (response.nonce!==nonce) throw Error('Drop scan command changed.');
    }
    if (response.status!=='complete' || response.scan?.checked!==25 || response.scan?.failures?.length!==0 ||
        !Number.isInteger(response.scan.published) || response.scan.published<0) throw Error('Drop scan completion is unconfirmed.');
    return response.scan;
}

/**
 * @returns {Promise<object>} Matching completion receipt for all Pending folders.
 */
function runProductionDropScan() {
    if (selectedErpRun) return selectedErpRun;
    const owner=getSupabaseReadIdentityScope();
    assertSelectedErpOwner(owner);
    selectedErpState={owner,dropScan:true,active:true,percent:0};
    openErpSyncProgressModal();
    selectedErpRun=readProductionDropScan(owner).then(scan=>{
        assertSelectedErpOwner(owner);
        selectedErpState={owner,dropScan:true,active:false,percent:100,scan};
        return scan;
    }).catch(error=>{
        selectedErpState={owner,dropScan:true,active:false,percent:0,error:error.message};
        throw error;
    }).finally(()=>{
        selectedErpRun=null;
        if (owner===getSupabaseReadIdentityScope()) renderErpSyncProgressModal();
    });
    return selectedErpRun;
}

/**
 * @param {string[]} [targetKeysOverride] Optional explicit targets for the table importer.
 * @returns {Promise<object|object[]>} Verified scan or target receipts.
 */
function runSelectedErpSyncTargets(targetKeysOverride) {
    if (usesProductionDropScan()) return runProductionDropScan();
    if (selectedErpRun) return selectedErpRun;
    if (!canRunManualInventoryImport()) return Promise.reject(new Error('ERP sync access is required.'));
    const keys = targetKeysOverride===undefined ? getSelectedErpSyncKeys() : targetKeysOverride;
    selectErpSyncTargets(keys);
    const owner = getSupabaseReadIdentityScope();
    const runner = createErpTargetRunner({commandId:()=>crypto.randomUUID(),
        assertCurrent:()=>assertSelectedErpOwner(owner),execute:executeSelectedErpTarget,
        delay:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
        publish:state=>{ selectedErpState={...state,owner}; renderErpSyncProgressModal(); }
    });
    openErpSyncProgressModal();
    selectedErpRun = runner(keys).then(async receipts=>{
        assertSelectedErpOwner(owner);
        await refreshManualErpHomeRevisionMetadata(true).catch(error=>
            globalThis.reportHandledRuntimeIssue?.('erp_home_metadata',error.message));
        assertSelectedErpOwner(owner);
        void refreshBloomscapesWarmFarm(getBloomscapesFarm());
        return receipts;
    }).finally(()=>{ selectedErpRun=null; });
    return selectedErpRun;
}

function assertSelectedErpOwner(owner) {
    if (owner!==getSupabaseReadIdentityScope() || !canRunManualInventoryImport()) throw new Error('ERP account or farm changed.');
    if (document.hidden || navigator.onLine===false) throw new Error('ERP sync paused; return online and run again to resume.');
}
