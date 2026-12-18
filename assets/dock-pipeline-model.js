const dockPipelineViews = Object.freeze([
    ['docks_order_pulling','Order Pulling'],
    ['docks_checker_copy','Checker Copy'],
    ['docks_inspector_copy','Inspector Copy'],
    ['docks_mistake_guy','Mistake Guy'],
    ['docks_tagging_view','Tagging View'],
    ['docks_loading_crew','Loading Crew']
]);

const dockPipelineActions = Object.freeze({
    docks_checker_copy:[['check','✓ Check Off Load']],
    docks_inspector_copy:[['flag','⚠ Mark Mistake'],['inspect','✓ Mark Completed']],
    docks_mistake_guy:[['fix','✓ Fixed — Mark Done']],
    docks_loading_crew:[['load','✓ Mark Loaded']]
});

/** @param {object} state Stage. @param {string} search Filter. @param {object} path Drill. @returns {object} Current page. */
function dockPipelineQuery({view,trip,offset,preview}, search, {level,dock,stop}) {
    const query = {view,search,offset};
    if (preview) query.preview = preview;
    if (level >= 1) query.dock = dock;
    if (level >= 2) {
        query.trip = trip;
        query.stopnumber = stop;
    }
    return query;
}

const shippingStages = ['PTR & Docks','Order Pulling','Checker Copy','Loading Crew','Pick Confirm','📺 TV Board'];
const shippingPhases = ['All Phases Kanban','PTR & Docks','Order Pulling / Tag Hut','Checker Copy & Inspection','Loading & Pick Confirm'];
let shippingVisit;

function shippingScopeKey() {
    return JSON.stringify([getSupabaseReadIdentityScope(),getBloomscapesFarm(),borrowedHelpPreview()?.username]);
}

/** @returns {object} Signed Shipping state. */
function shippingWorkspace() {
    const key = shippingScopeKey();
    if (shippingVisit?.key !== key) {
        shippingVisit = {key,farm:getBloomscapesFarm(),rows:[],byId:new Map(),stage:0,phase:0,selected:'',page:0,
            query:'',revision:'',error:'',retry:0,history:[],target:'',serial:0};
    }
    return shippingVisit;
}

/** @param {object} row SOC identity. @returns {object} Matched durable receipt. */
function shippingReceiptFor(row) {
    if (!shippingVisit || shippingVisit.key!==shippingScopeKey()) return;
    const id = row.DOCK_SUSPEND_SOURCE_UID || row.dock_suspend_source_uid || row.source_order_id || row.UNIQUE_ID || row.unique_id;
    return shippingVisit.byId.get(id);
}

/** @param {string} field Command. @returns {string} Receipt scope. */
function shippingFieldOwner(field) {
    if ('verified inspected issue help checkedQty pickQty backorder removed consult range scan missing returned ack'.split(' ').includes(field)) return 'work';
    if ('ready arrived dock keyed dockAck ptr initials set dot batch early final checker inspector puller'.split(' ').includes(field)) return 'load';
    return 'drop';
}

/** @param {object} row Line. @returns {boolean} Open hold. */
function shippingBlocked(row) {
    return Boolean(row.esp && !row.closed || row.externalIssue || row.work.issue || row.work.help==='Y');
}

/** @param {object} row Line. @param {string} query Search. @returns {boolean} Match. */
function shippingFind(row,query) {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const [start,end] = (row.work.range || '').split('-').map(Number);
    if (/^\d+$/.test(q) && Number(q)>=start && Number(q)<=end) return true;
    if (q==='missing') return Boolean(row.work.missing);
    return [row.trip,'Dock '+(row.load.dock || row.dock),row.item,row.loc,row.name,row.tag,row.owner,
        row.work.scan,row.work.missing,row.work.returned,row.customer].join(' ').toLowerCase().includes(q);
}

/** @param {Array} rows Load lines. @returns {object} Rollup. */
function shippingSummary(rows) {
    const first = rows[0];
    const load = first.load;
    const stops = Map.groupBy(rows,row=>row.stop);
    const done = [...stops.values()].filter(group=>group[0].drop.loaded && group.every(row=>row.verified && !shippingBlocked(row))).length;
    const cleared = rows.every(row=>row.inspected && row.drop.approved && !shippingBlocked(row));
    const phase = load.ptr!=='Set Complete' ? 1 : !load.ready ? 2 : cleared ? 4 : 3;
    return {first,load,rows,stops,done,phase,dock:load.dock || first.dock || '—',
        pending:load.dock && !load.dockAck,missing:rows.filter(r=>r.work.missing).length,
        esp:rows.filter(r=>r.esp && !r.closed).length,owners:[...new Set(rows.map(r=>r.owner).filter(Boolean))]};
}

/** @param {object} state Visit. @returns {Array} Filtered trips. */
function shippingLoads(state) {
    const trips = Map.groupBy(state.rows,row=>row.trip);
    return [...trips.values()].filter(rows=>rows.some(row=>shippingFind(row,state.query))).map(shippingSummary)
        .filter(load=>state.stage!==5 || !state.phase || state.phase===load.phase)
        .sort((a,b)=>String(a.load.ready || 'Z').localeCompare(b.load.ready || 'Z') || a.first.trip.localeCompare(b.first.trip));
}

/** @param {string} start ISO start. @param {string} end ISO end. @returns {string} Duration. */
function shippingElapsed(start,end) {
    if (!start) return '—';
    const minutes = Math.max(0,Math.floor(((Date.parse(end) || Date.now())-Date.parse(start))/60000));
    return Math.floor(minutes/60)+'h '+minutes%60+'m';
}

function shippingPublish(state,result) {
    if (result.revision===state.revision) return;
    if (!result.revision || !Array.isArray(result.rows)) throw Error('Shipping snapshot incomplete');
    state.rows=result.rows;
    state.revision=result.revision;
    state.byId=new Map(result.rows.map(row=>[row.id,row]));
    invalidateDockWorkflowResolvedState();
}

/** @param {object} state Visit. @returns {Promise<void>} Shared lookup. */
async function shippingRead(state) {
    if (state.write) return state.write.catch(error=>{state.error=error.message;});
    if (state.read) return state.read;
    const serial=state.serial;
    state.read=shippingRequest(state,{revision:state.revision}).then(result=>{
        if (serial!==state.serial) return;
        shippingPublish(state,result);
        state.retry=0;
        state.error='';
    }).catch(error=>{
        state.retry=Math.min(4,state.retry+1);
        state.error=error.message;
    }).finally(()=>{ state.read=null; });
    return state.read;
}

/** @param {object} state Visit. @param {object} row Line. @param {string} field Command. @param {string} value Edit. @param {string} note Reason. @returns {Promise<void>} Durable update. */
async function shippingChange(state,row,field,value,note='') {
    if (state.write || state.byId.get(row.id)!==row) throw Error('Review the current line before saving');
    state.serial++;
    const input = {id:row.id,key:row.key,trip:row.trip,field,value:String(value),before:row[shippingFieldOwner(field)],note};
    state.write=shippingRequest(state,input).then(result=>{
        if (!result.receipt) throw Error('Shipping receipt missing');
        shippingPublish(state,result);
        state.history=[];
        state.error='';
    }).finally(()=>{state.write=null;});
    return state.write;
}

/** @param {object} state Visit. @param {object} row Drop. @param {number} cursor Prior event. @returns {Promise<void>} One page. */
async function shippingHistory(state,row,cursor) {
    const result=await shippingRequest(state,{trip:row.trip,history:row.stop,cursor});
    state.target=row.id;
    state.history=Array.isArray(result.history) ? result.history : [];
}

/** @param {object} row SOC line. @param {string} stage Operation. @returns {Promise<object>} Progress. */
async function shippingVerify(row,stage) {
    const state=shippingWorkspace();
    const id=dockStageUid(row);
    if (!state.byId.has(id)) await shippingRead(state);
    const order=state.byId.get(id);
    if (!order) throw Error(state.error || 'Refresh the Shipping trip first');
    await shippingChange(state,order,stage==='checker'?'verified':'inspected','Y');
    const saved=state.byId.get(id);
    if (!saved?.verified || stage==='inspector' && !saved.inspected) throw Error('Review the current Dock stage');
    return {checker:saved.verified,inspector:saved.inspected};
}

/** @param {string} action Operation. @param {string} id Line. @returns {Promise<void>} Checks loading release. */
async function guardShippingHandoff(action,id) {
    if (!['load','complete_loading'].includes(action)) return;
    const state=shippingWorkspace();
    await shippingRead(state);
    const row=state.byId.get(id);
    if (state.error || !row?.drop.loaded) throw Error('Confirm this drop in Shipping → Loading Crew first.');
    if (state.rows.some(other=>other.trip===row.trip && other.stop===row.stop && shippingBlocked(other))) {
        throw Error('Resolve the open hold before closing the drop.');
    }
}
