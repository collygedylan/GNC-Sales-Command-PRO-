const nurseryTableLocal_global = window;
'use strict';
/** @param {object} context Mounted table and reference state. @returns {object} Loading and coalesced rendering for that mount. */
function createNurseryInventoryLifecycle(context) {
    return {
        load: () => nurseryTable_load(context),
        scheduleStableViewRender: () => nurseryTable_scheduleStableViewRender(context)
    };
}

function nurseryTable_scheduleStableViewRender(context) {
    if (context.stableRenderPending || context.state.destroyed) return;
    context.stableRenderPending = true;
    (context.global.requestAnimationFrame || context.global.setTimeout)(() => {
        context.stableRenderPending = false;
        context.draw();
    });
}

async function nurseryTable_load(context) {
    context.state.loading = true;
    context.state.error = '';
    context.draw();
    const tables = Object.keys(context.model.FIELDS);
    try {
        await Promise.all(tables.map(table => nurseryTable_loadReference(context,table)));
    } catch (error) {
        context.state.error = error.message || 'Reference refresh failed; retained data is still shown.';
    } finally {
        context.model.publishBunchDecisions?.(context.options.identity,context.state.refs.ph_dylan_decisions_store || []);
        context.state.loading = false;
        context.cache.loaded = !context.state.error && Object.keys(context.state.refs).length === tables.length;
        context.draw();
    }
}

async function nurseryTable_loadReference(context, table) {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
        const result = await context.request({table, operation:'read', payload:{offset,limit:1000}});
        rows.push(...result.rows);
        if (result.rows.length < 1000) break;
    }
    if (!context.state.destroyed && ![...context.state.pending.keys()].some(key => key.startsWith(table + ':'))) {
        context.state.refs[table] = rows;
    }
}

let nurseryInventoryObserverSequence = 0;

/** @param {object} context Mounted table state and revision readers. @returns {Function} Cancels just this mount's refresh. */
function startNurseryInventoryObserver(context) {
    let inventory = context.options.inventory(), revision = context.options.revision?.();
    let inFlight = false, retryNotBefore = 0;
    function poll() {
        if (context.state.destroyed || !context.root.isConnected || document.hidden || inFlight || Date.now() < retryNotBefore) return;
        inFlight = true;
        try {
            if (context.options.authorized?.() === false) {
                context.state.destroyed = true;
                context.root.replaceChildren();
                timer();
                return;
            }
            const next = context.options.inventory(), rev = context.options.revision?.();
            if (next !== inventory || rev !== revision) {
                inventory = next;
                revision = rev;
                nurseryTable_scheduleInventoryRefresh(context);
            }
        } catch (error) {
            retryNotBefore = Date.now() + 5000;
            context.state.error = String(error?.message || error);
            globalThis.GncRuntimeWatchdog?.captureHandled?.('nursery_inventory_refresh');
        } finally { inFlight = false; }
    }
    const name = 'nursery-inventory-' + ++nurseryInventoryObserverSequence;
    const timer = window.BloomscapesBatteryGovernor.schedule(name, poll, 45000);
    return timer;
}

function nurseryTable_scheduleInventoryRefresh(context) {
    if (context.state.draft || context.state.pending.size
        || document.activeElement?.matches('[data-nursery-edit],[data-bunch-inline-note],[data-bunch-inline-target]')) return;
    context.scheduleStableViewRender();
}

  const nurseryTableLocal_model=nurseryTableLocal_global.GncNurseryModel;
  let nurseryTableLocal_cache={scope:'',refs:{},loaded:false,pending:new Map(),retries:new Map(),failedDrafts:new Map()};
  const nurseryTableLocal_escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const nurseryTableLocal_numeric=new Set(['block_number','house_count','total_beds','cpb','water_rank','col_index','planned_qty','req_qty','cutoff_qty','beds_needed','override_qty']);
  const nurseryTableLocal_president=['PLAN_ID','DYLAN_DECISION','DYLAN_OVERRIDE_TARGET_LOC','DYLAN_OVERRIDE_QTY','DYLAN_EXECUTIVE_NOTES','COMPATIBILITY_SCORE','GEM_CHAIN_OF_COMMAND','WORKFLOW_TYPE','PRIORITY_TIER','ITEMCODE','COMMONNAME','CONTSIZE','LOT_OR_TARGET_DATE','SOURCE','PLAN_QTY','CPB','BEDS_NEEDED','FROM_OR_STAGED_LOC','RECOMMENDED_TARGET_LOC','DEST_OPEN_BEDS','HYDRO-ZONE & DAILY WATER','SUPERVISOR 7-GATE COMPATIBILITY & OTHER LOCATIONS'];
  const nurseryTableLocal_execution=['CREW_DONE','EXEC_STEP','PLAN_ID','DYLAN_STATUS','WORKFLOW_TYPE','FROM_OR_STAGED_LOC','FINAL_APPROVED_TARGET_LOC','ITEMCODE','COMMONNAME','CONTSIZE','LOT_OR_PLANT_DATE','SOURCE','FINAL_APPROVED_QTY','BEDS_NEEDED','HYDRO-ZONE & DAILY WATER','COMPATIBILITY & DYLAN NOTES'];
  const nurseryTableLocal_waterText=p=>[p.water?.hydro_zone,p.water?.schedule_flag,...['1','2','3','5','7'].filter(n=>p.water?.['dwu_'+n]).map(n=>'#'+n+': '+p.water['dwu_'+n])].filter(Boolean).join(' | ')||'Water profile requires review';
function mountNurseryTables(root,options){
    const context = {
      get escape() { return nurseryTableLocal_escape; },
      get state() { return state; },
      get model() { return nurseryTableLocal_model; },
      get issueFilters() { return issueFilters; },
      get ownedCache() { return ownedCache; },
      get cache() { return nurseryTableLocal_cache; }, set cache(value) { nurseryTableLocal_cache = value; },
      get activeBunchWrites() { return activeBunchWrites; }, set activeBunchWrites(value) { activeBunchWrites = value; },
      get bunchWriteWaiters() { return bunchWriteWaiters; },
      get global() { return nurseryTableLocal_global; },
      get stableRenderPending() { return stableRenderPending; }, set stableRenderPending(value) { stableRenderPending = value; },
      get execution() { return nurseryTableLocal_execution; },
      get waterText() { return nurseryTableLocal_waterText; },
      get president() { return nurseryTableLocal_president; },
      get numeric() { return nurseryTableLocal_numeric; },
      root, options
    };
    Object.assign(context, createNurseryTableController(context));
    if(nurseryTableLocal_cache.scope!==options.identity)nurseryTableLocal_cache={scope:options.identity,refs:{},loaded:false,pending:new Map(),retries:new Map(),failedDrafts:new Map()};
    const ownedCache=nurseryTableLocal_cache;
    const state={view:options.selected,refs:nurseryTableLocal_cache.refs,q:'',column:'',columnValue:'',location:'G.10.000',season:'F1',year:'2027',mode:'ALL_MOVES_AND_PLANTINGS',page:0,subview:options.selected==='prod-schedule'?'planting':'table',bunchSimulatorDrillLevel:'alpha',alpha:'',blockNumber:'',plantDrafts:new Map(),cardFilter:'all',selectedCards:null,cardDrafts:new Map(),sendPending:false,issueFilter:'all',currentIssues:[],error:'',loading:true,destroyed:false,pending:nurseryTableLocal_cache.pending,bunchRetries:nurseryTableLocal_cache.retries,generation:0};
    
    
    const issueFilters=[['all','All Issues'],['destination','Unresolved Haul-To (???)'],['partial',"Partial / Won’t-Fit Split"],['conflict','Planting Shield / Water Conflict'],['inventory','Drive Mode / TA Mismatch'],['crew','Drape / Look-Alike / Crew Prefix'],['approved','Approved / Resolved']];
    
    let activeBunchWrites=0;const bunchWriteWaiters=[];
    
    let stableRenderPending=false;
    root.bunchSimulatorBack = () => nurseryTable_back(context);
    nurseryTableLocal_global.addEventListener?.('gnc:bunch-settled',context.onBunchSettled);
    root.addEventListener('focusin',context.preparePlantingChoices);root.addEventListener('change',context.change);root.addEventListener('click',context.click);root.addEventListener('input',context.onSearchInput);
    installNurseryExcelProvider(context);
    const timer = startNurseryInventoryObserver(context);
    if(nurseryTableLocal_cache.loaded){state.loading=false;context.draw();}else void context.load();
    return {refresh:context.draw,destroy(){nurseryTableLocal_global.removeEventListener?.('gnc:bunch-settled',context.onBunchSettled);document.getElementById('bunch-note-issue-modal')?.remove();state.draft=null;state.destroyed=true;state.generation++;timer();clearTimeout(state.searchTimer);root.removeEventListener('focusin',context.preparePlantingChoices);root.removeEventListener('change',context.change);root.removeEventListener('click',context.click);root.removeEventListener('input',context.onSearchInput);}};
  }
  nurseryTableLocal_global.GncNurseryTables=Object.freeze({mount: mountNurseryTables,back:()=>document.getElementById('manager-table-management-root')?.bunchSimulatorBack?.()||false});
