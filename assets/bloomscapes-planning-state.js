let bloomscapesPlanningState={owner:'',rows:new Map(),scopes:new Map()};

/** Build the visible nursery plan from inventory, reference rows and confirmed decisions.
 * @param {object} context Mounted nursery controller.
 * @returns {object} Compiled plan and nursery metrics.
 */
function compileNurseryTableProjection(context) {
    const inventory=context.options.inventory();
    const {refs}=context.state;
    const initial=context.model.compile(inventory,refs,context.state);
    if (!context.options.request?.publishedReferences) return initial;
    const decisions=refs.ph_dylan_decisions_store || [];
    const qualified=decisions.filter(row=>!context.options.request.requiresApprovalReceipt || !row._optimistic &&
        row.approval_verified===true && row.review_status==='VERIFIED' && !context.state.pending?.has('ph_dylan_decisions_store:'+row.plan_id));
    const saved=new Set(qualified.map(row=>row.plan_id));
    if (!initial.plans.some(plan=>plan.approved && !saved.has(plan.plan_id))) return initial;
    const heldIds=new Set(initial.plans.filter(plan=>plan.approved && !saved.has(plan.plan_id)).map(plan=>plan.plan_id));
    const held=decisions.map(row=>heldIds.has(row.plan_id)?{...row,decision:context.model.DECISIONS[4]}:row);
    const existing=new Set(held.map(row=>row.plan_id));
    for (const plan_id of heldIds) if (!existing.has(plan_id)) held.push({plan_id,decision:context.model.DECISIONS[4]});
    return context.model.compile(inventory,{...refs,ph_dylan_decisions_store:held},context.state);
}

/** Resolve the planning cache for the current account and farm.
 * @returns {object} Account-scoped rows and pending scope reads.
 */
function getBloomscapesPlanningState() {
    const owner=getSupabaseReadIdentityScope()+':'+getBloomscapesFarm();
    if (bloomscapesPlanningState.owner!==owner) bloomscapesPlanningState={owner,rows:new Map(),scopes:new Map()};
    return bloomscapesPlanningState;
}

function bloomscapesPlanningScope(row) {
    const location=inventoryFacetValue(row,'locationcode');
    return {farm:bloomscapesRowFarm(row),block:location.split('.').slice(0,2).join('.'),item:''};
}

/** Load one planning scope through its existing single-flight request.
 * @param {object} scope Farm, block and optional item.
 * @returns {Promise<boolean>} Whether the scope is ready.
 */
function ensureBloomscapesPlanningScope(scope) {
    const state=getBloomscapesPlanningState(),key=JSON.stringify(scope);
    const prior=state.scopes.get(key);
    if (prior?.promise || prior?.ready || prior?.retryAt>Date.now()) return prior.promise || Promise.resolve(false);
    const entry={ready:false};state.scopes.set(key,entry);
    entry.promise=readBloomscapesPlanning(scope).then(rows=>{
        if (state!==getBloomscapesPlanningState() || scope.farm!==getBloomscapesFarm()) return false;
        for (const row of rows) state.rows.set([row.import_id,row.source_sheet,row.source_row].join(':'),row);
        entry.ready=true;return true;
    }).catch(error=>{
        entry.retryAt=Date.now()+15000;
        globalThis.reportHandledRuntimeIssue?.('planning_reference',error.code || 'PLANNING_READ_FAILED');
        return false;
    }).finally(()=>{entry.promise=null;});
    return entry.promise;
}

/** Hydrate each distinct physical scope while the caller remains current.
 * @param {Array} rows Displayed inventory rows.
 * @param {Function} current Check that the calling view still owns this request.
 * @returns {Promise<boolean[]>} Readiness of each visited scope.
 */
async function ensureBloomscapesPlanningRows(rows,current=()=>true) {
    const scopes=new Map(rows.map(row=>{const scope=bloomscapesPlanningScope(row);return [JSON.stringify(scope),scope];}));
    const owner=getBloomscapesPlanningState().owner,results=[];
    for (const scope of scopes.values()) {
        if (!current() || owner!==getBloomscapesPlanningState().owner) break;
        results.push(await ensureBloomscapesPlanningScope(scope));
    }
    return results;
}

/** Select published planning evidence for an inventory row.
 * @param {object} source Physical inventory row.
 * @param {string} kind Optional planning row type.
 * @param {boolean} blockOnly Match the block instead of an individual item.
 * @returns {Array} Matching planning rows.
 */
function bloomscapesPlanningRows(source,kind='',blockOnly=false) {
    const code=inventoryFacetValue(source,'itemcode'),location=inventoryFacetValue(source,'locationcode'),lot=inventoryFacetValue(source,'lotcode');
    const farm=bloomscapesRowFarm(source),block=location.split('.').slice(0,2).join('.');
    const rows=[...getBloomscapesPlanningState().rows.values()].filter(row=>row.farm_code===farm && (!kind || row.kind===kind)
        && (blockOnly?row.locationcode.split('.').slice(0,2).join('.')===block
            :row.itemcode===code && row.locationcode===location && (!row.lotcode || row.lotcode===lot)));
    const preferred=rows.filter(row=>row.source_name.includes('Workflow'));
    return preferred.length?preferred:rows;
}

/** Describe the split between units to haul and held units.
 * @param {object} plan Planning source row.
 * @returns {string} Shift status.
 */
function bloomscapesPlanningShiftStatus(plan) {
    const shift=Number(plan.still_to_haul_shift_qty),trapped=Number(plan.trapped_units_on_row);
    if (shift>0 && trapped>0) return 'SPLIT (Part Shift + Part Trapped .Y)';
    if (trapped>0) return 'TRAPPED .Y (Excess / Unscheduled .Y to Reclass to Sellable)';
    return shift>0?'SHIFTING TO 2027 PROD SCHED':'Shift disposition requires source review';
}

/** Read upcoming planting reservations for the physical block.
 * @param {object} source Physical inventory row.
 * @param {Date} now Lower bound for upcoming plantings.
 * @returns {object} Reservation evidence and display text.
 */
function bloomscapesPlanningShield(source,now=new Date()) {
    const rows=bloomscapesPlanningRows(source,'SHIELD',true).filter(row=>row.csv_target_plant_date
        && row.csv_target_plant_date>=now.toISOString().slice(0,10) && Number(row.required_cans)>0);
    return {reserved:rows.length>0,rows,label:rows.length?'2027 Planting Fallback Shield · RESERVED · '+rows.map(row=>row.csv_target_plant_date).join(', ')
        :'2027 Planting Fallback Shield · No upcoming reservation in imported references'};
}

/** Resolve a unique haul destination from the published instruction.
 * @param {object} plan Published planning row.
 * @returns {string} Location code, or an empty string for an ambiguous target.
 */
function bloomscapesPlanningTarget(plan) {
    const locations=[...new Set((plan.haul_to_dest_instruction || '').match(/[A-Z]+\.\d{2}\.\d{3}/g) || [])];
    return locations.length===1?locations[0]:'';
}
