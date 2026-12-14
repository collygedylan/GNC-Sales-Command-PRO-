const field=(row,key)=>row[key] ?? row[key.toUpperCase()];
const amount=value=>Math.max(0,Number(String(value ?? '').replaceAll(',','')) || 0);

function knownAmount(value) {
    if (value===null || value===undefined || String(value).trim()==='') return false;
    const parsed=Number(String(value).replaceAll(',',''));
    return Number.isFinite(parsed) && parsed>=0;
}

function compareRowKeys(left,right) {
    const a=String(field(left,'unique_id')),b=String(field(right,'unique_id'));
    if (a<b) return -1;
    if (a>b) return 1;
    return 0;
}

/** @param {object} row Canonical ERP or inventory row. @returns {string[]} Approved lineage bucket. */
export function shearLineageBucket(row) {
    return ['warehouse_id','itemcode','locationcode','lotcode','source','plantgroupcode']
        .map(key=>String(field(row,key) ?? '').trim().toUpperCase());
}

/** @param {object[]} rows Complete ERP bucket. @returns {object} Combined baseline with pre-existing hash stock. */
export function snapshotShearBucket(rows) {
    const totals={unshearedOnHand:0,unshearedReviewed:0,unshearedAvailable:0,hashOnHand:0,hashAvailable:0,stockKnown:true};
    for (const row of rows) {
        const keys=String(field(row,'desigitem') ?? '').trim()==='#' ? ['ptronhand','ptravailable'] : ['ptronhand','ptravailable','ptrreviewed'];
        totals.stockKnown &&= keys.every(key=>knownAmount(field(row,key)));
        if (String(field(row,'desigitem') ?? '').trim()==='#') {
            totals.hashOnHand+=amount(field(row,'ptronhand'));
            totals.hashAvailable+=amount(field(row,'ptravailable'));
        } else {
            totals.unshearedOnHand+=amount(field(row,'ptronhand'));
            totals.unshearedReviewed+=amount(field(row,'ptrreviewed'));
            totals.unshearedAvailable+=amount(field(row,'ptravailable'));
        }
    }
    return totals;
}

/** @param {object} split Durable baseline and quantity. @param {object} current Fresh combined ERP totals.
 * @returns {object} Monotonic absorption and safely displayable overlay. */
export function reconcileShearSplit(split,current) {
    const quantity=amount(split.quantity);
    const growth=Math.max(0,current.hashOnHand-amount(split.base.hashOnHand)-amount(split.reservedHashBefore));
    const depleted=current.stockKnown!==false && current.unshearedOnHand+current.hashOnHand===0;
    const absorbed=depleted ? quantity : Math.min(quantity,Math.max(amount(split.absorbed),growth));
    const remaining=Math.max(0,quantity-absorbed);
    return {absorbed,remaining,applied:Math.min(remaining,current.unshearedAvailable),done:remaining===0};
}

/** @param {object[]} rows Fresh unsheared rows in one lineage bucket. @param {number} deduction Active split.
 * @returns {Array<object>} Stable UID allocations ordered by available quantity descending. */
export function shearWaterfall(rows,deduction) {
    let remaining=amount(deduction);
    const ordered=rows.slice().sort((a,b)=>amount(field(b,'ptravailable'))-amount(field(a,'ptravailable'))
        || compareRowKeys(a,b));
    return ordered.map(row=>{
        const available=amount(field(row,'ptravailable'));
        const taken=Math.min(available,remaining);
        remaining-=taken;
        return {id:String(field(row,'unique_id')),taken,available:available-taken};
    });
}
