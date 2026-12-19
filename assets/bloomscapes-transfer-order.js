const BLOOMSCAPES_TRANSFER_ORIGINS=['60-HL','40-NC','20-TX'];
let bloomscapesTransferState={owner:'',lines:[],revision:0,pending:new Map()};

function bloomscapesTransferOwner() {
    return String(nativeAuthProfile?.id || currentUser || '');
}

/**  @returns {object} Account draft. */
function getBloomscapesTransferState() {
    const owner=bloomscapesTransferOwner();
    if (bloomscapesTransferState.owner!==owner) {
        bloomscapesTransferState={owner,lines:[],revision:0,pending:new Map()};
        try {
            const saved=JSON.parse(sessionStorage.getItem('gnc_transfer_draft_v1:'+owner) || 'null');
            if (saved?.owner===owner && Array.isArray(saved.lines) && saved.lines.every(validBloomscapesTransferLine)) bloomscapesTransferState.lines=saved.lines;
        } catch { globalThis.reportHandledRuntimeIssue?.('transfer_draft_restore','TRANSFER_DRAFT_STORAGE_FAILED'); }
    }
    return bloomscapesTransferState;
}

function validBloomscapesTransferLine(line) {
    return line && typeof line.id==='string' && typeof line.poId==='string' && typeof line.targetId==='string'
        && BLOOMSCAPES_TRANSFER_ORIGINS.includes(line.origin) && typeof line.blockKey==='string'
        && Number.isSafeInteger(line.quantity) && line.quantity>0 && Number.isFinite(line.cpb) && line.cpb>0;
}

function saveBloomscapesTransferDraft(state) {
    state.revision++;
    try {sessionStorage.setItem('gnc_transfer_draft_v1:'+state.owner,JSON.stringify({owner:state.owner,lines:state.lines}));}
    catch {globalThis.reportHandledRuntimeIssue?.('transfer_draft_save','TRANSFER_DRAFT_STORAGE_FAILED');}
}

/** @param {object} target Destination. @returns {string} Shared bed key. */
function bloomscapesTransferBlockKey(target) {
    const parts=String(target.locationcode || '').split('.');
    return ['10-PH',target.blockalpha || parts[0],String(target.blocknumber || parts[1] || '').replace(/^0+/, '')].join(':');
}

/** @param {object} po Purchase order. @param {object} target Destination. @param {string} excludeId Edited line. @returns {object} Remaining capacity. */
function bloomscapesTransferProjection(po,target,excludeId='') {
    const lines=getBloomscapesTransferState().lines.filter(line=>line.id!==excludeId);
    const blockKey=bloomscapesTransferBlockKey(target);
    const cpb=Number(target.cpb),total=Number(target.block_total_beds ?? target.bed_capacity);
    const occupied=Number(target.occupied_beds),queued=Number(target.queued_beds || 0);
    const measured=target.capacity_measured===true && Number.isFinite(total) && Number.isFinite(occupied) && cpb>0;
    const staged=lines.filter(line=>line.blockKey===blockKey).reduce((sum,line)=>sum+line.quantity/line.cpb,0);
    const open=measured ? Math.max(0,total-occupied-queued-staged) : null;
    const poDraft=lines.filter(line=>line.poId===po.po_id).reduce((sum,line)=>sum+line.quantity,0);
    const sourceDraft=lines.filter(line=>line.origin===po.origin_farm && line.itemcode===po.itemcode && line.lotcode===target.lotcode)
        .reduce((sum,line)=>sum+line.quantity,0);
    const itemDraft=lines.filter(line=>line.itemcode===po.itemcode).reduce((sum,line)=>sum+line.quantity,0);
    const remaining=Math.max(0,Number(po.remaining_on_po)-Number(po.queued_quantity || 0)-poDraft);
    const available=Math.max(0,Number(target.origin_available || 0)-Number(target.origin_queued_quantity || 0)-sourceDraft);
    const demand=Math.max(0,Number(po.demand_14_days || 0)-itemDraft-Number(po.queued_quantity || 0));
    const space=open===null ? null : Math.floor(open*cpb);
    const suggested=space===null ? 0 : Math.max(0,Math.floor(Math.min(remaining,available,space,demand || space)));
    return {blockKey,cpb,total,occupied,queued,staged,open,space,demand,remaining,available,suggested,measured};
}

/** @param {object} po Purchase order. @param {object} target Destination. @param {number} quantity Units. @returns {void} Reserve draft stock. */
function addBloomscapesTransferLine(po,target,quantity) {
    if (!target || po.targets && !matchingBloomscapesPoTargets(po).some(row=>row.row_id===target.row_id)) throw new Error('Choose a receiving row matching the PO season and origin.');
    const state=getBloomscapesTransferState(),q=Number(quantity);
    const previous=state.lines.find(line=>line.poId===po.po_id && line.targetId===target.row_id);
    const projection=bloomscapesTransferProjection(po,target,previous?.id);
    if (state.pending.get(po.origin_farm)?.busy) throw new Error('This farm order is being submitted.');
    if (!Number.isSafeInteger(q) || q<=0 || !projection.measured || q>projection.remaining || q>projection.available
        || q>projection.space) throw new Error('Choose a quantity within the available PO, origin stock and receiving plan.');
    if (previous) previous.quantity=q;
    else state.lines.push({id:crypto.randomUUID(),poId:po.po_id,targetId:target.row_id,origin:po.origin_farm,
        itemcode:po.itemcode,commonname:po.commonname,location:target.locationcode,lotcode:target.lotcode,
        blockKey:projection.blockKey,cpb:projection.cpb,quantity:q});
    state.pending.delete(po.origin_farm);saveBloomscapesTransferDraft(state);
    return state;
}

/** @param {object} po Purchase order. @param {string} season Filter. @returns {boolean} Season match. */
function matchesBloomscapesPoSeason(po,season) {
    const bucket=po.season_bucket || String(po.po_season || '').split('.').at(-1);
    return season==='ALL' || (season==='OTHER' ? !['F1','S1'].includes(bucket) : bucket===season);
}

/**
 * @param {object} target Candidate location in PH.
 * @returns {boolean} Whether the placement is a Central Plant Bank block.
 */
function isCentralPlantBankTarget(target) {
    return /^10-PH:C:1[345]$/.test(bloomscapesTransferBlockKey(target));
}

/** @param {object} po Purchase order. @returns {object[]} Matching destinations. */
function matchingBloomscapesPoTargets(po) {
    const bucket=po.season_bucket || String(po.po_season || '').split('.').at(-1);
    return (po.targets || []).filter(target=>po.po_season ? target.lotcode===po.po_season
        : !bucket || bucket==='UNKNOWN' || String(target.lotcode || '').split('.').at(-1)===bucket)
        .sort((a,b)=>Number(b.lotcode===po.po_season)-Number(a.lotcode===po.po_season)
            || Number(isCentralPlantBankTarget(b))-Number(isCentralPlantBankTarget(a)));
}

/** @param {string} id Draft ID. @returns {boolean} Removal outcome. */
function removeBloomscapesTransferLine(id) {
    const state=getBloomscapesTransferState(),line=state.lines.find(entry=>entry.id===id);
    if (!line || state.pending.get(line.origin)?.busy) return false;
    state.lines=state.lines.filter(entry=>entry.id!==id);
    state.pending.delete(line.origin);saveBloomscapesTransferDraft(state);
    return true;
}

/** @param {string} origin Farm. @param {Set} ids Eligible order IDs. @returns {object} Draft totals. */
function summarizeBloomscapesTransferOrder(origin,ids) {
    const lines=getBloomscapesTransferState().lines.filter(line=>line.origin===origin && (!ids || ids.has(line.poId)));
    return {origin,rows:lines.length,cans:lines.reduce((sum,line)=>sum+line.quantity,0),
        beds:lines.reduce((sum,line)=>sum+line.quantity/line.cpb,0),lines};
}

/** @param {string} origin Farm. @param {Set} ids Eligible order IDs. @returns {object|null} Submission attempt. */
function beginBloomscapesTransferSubmission(origin,ids) {
    const state=getBloomscapesTransferState(),summary=summarizeBloomscapesTransferOrder(origin,ids);
    if (!summary.rows || state.pending.get(origin)?.busy) return null;
    const input=summary.lines.map(line=>({id:line.id,poId:line.poId,targetId:line.targetId,quantity:line.quantity}));
    const signature=JSON.stringify(input),previous=state.pending.get(origin);
    const attempt=previous?.signature===signature ? previous : {owner:state.owner,origin,signature,input,requestId:crypto.randomUUID()};
    attempt.busy=true;state.pending.set(origin,attempt);
    return attempt;
}

/** @param {object} attempt Submission. @param {object} receipt Confirmed jobs. @returns {boolean} Successful completion. */
function finishBloomscapesTransferSubmission(attempt,receipt) {
    const state=getBloomscapesTransferState();
    if (attempt.owner!==state.owner || state.pending.get(attempt.origin)!==attempt) return false;
    attempt.busy=false;
    if (!receipt) return false;
    if (receipt.ok!==true || receipt.command_id!==attempt.requestId || receipt.origin_farm!==attempt.origin
        || receipt.destination_farm!=='10-PH' || !matchingBloomscapesTransferLines(receipt.lines,attempt.input)
        || !Array.isArray(receipt.jobs) || !receipt.jobs.length) throw new Error('Transfer Order receipt did not match the submitted draft.');
    const submitted=new Set(attempt.input.map(line=>line.id));
    state.lines=state.lines.filter(line=>!submitted.has(line.id));
    state.pending.delete(attempt.origin);saveBloomscapesTransferDraft(state);
    return true;
}

function matchingBloomscapesTransferLines(actual,expected) {
    return Array.isArray(actual) && actual.length===expected.length && expected.every((line,index)=>
        ['id','poId','targetId','quantity'].every(key=>actual[index]?.[key]===line[key]));
}

/**  @returns {boolean} Draft exists. */
function hasBloomscapesTransferDraft() {
    return getBloomscapesTransferState().lines.length>0;
}
