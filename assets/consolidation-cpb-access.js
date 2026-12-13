const keyAccountTokens = new Set(['K','KO']);
const smartSalesCompact = value=>String(value ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const smartSalesValueOf = (row,key)=>row?.[key] ?? row?.[key.toUpperCase()] ?? '';

function smartSalesNameAliases(raw) {
    const name = String(raw ?? '').split('@')[0].split(/\s+[-â€“â€”]\s+/)[0].trim();
    const [family,given] = name.split(',').map(value=>value.trim());
    return [smartSalesCompact(name),given && smartSalesCompact(given+family)].filter(Boolean);
}

function smartSalesAddAlias(index,alias,identity) {
    if (!alias) return;
    const current = index.get(alias);
    if (current && current!==identity) index.set(alias,null);
    else if (current!==null) index.set(alias,identity);
}

function smartSalesCustomerKey(row) {
    return String(smartSalesValueOf(row,'customeridentityid')).trim();
}

function smartSalesConsigneeKey(row) {
    return String(smartSalesValueOf(row,'consigneeidentityid') || smartSalesValueOf(row,'consigneeid')).trim();
}

function smartSalesHasKeyAccountMark(row) {
    return ['customergroup','desigcust','nationalaccount','customer_designator','salesrepid'].some(field=>
        keyAccountTokens.has(String(smartSalesValueOf(row,field)).trim().toUpperCase()));
}

function smartSalesRepAliases(row) {
    const code = smartSalesCompact(smartSalesValueOf(row,'salesrepid') || smartSalesValueOf(row,'salesrep_id'));
    const username = smartSalesCompact(smartSalesValueOf(row,'salesrep_username') || smartSalesValueOf(row,'rep_username') || smartSalesValueOf(row,'username'));
    const name = smartSalesValueOf(row,'salesrepname') || smartSalesValueOf(row,'salesrep_name') || smartSalesValueOf(row,'display_name') || smartSalesValueOf(row,'sales_rep');
    return {code,username,names:smartSalesNameAliases(name),label:String(name || username || code).trim()};
}

function smartSalesResolveAliases(index,{code,username,names}) {
    return [code,username,...names].reduce((identity,alias)=>identity || index.get(alias),null);
}

function smartSalesBuildRepAliases(roster) {
    const index = new Map();
    for (const row of roster) {
        const rep = smartSalesRepAliases(row);
        const id = rep.username || rep.code || rep.names[0];
        const existing = rep.code || rep.username
            ? index.get(rep.code) || index.get(rep.username) : smartSalesResolveAliases(index,rep);
        if (!id || keyAccountTokens.has(id.toUpperCase())) continue;
        const identity = existing || {id,label:rep.label};
        for (const alias of [rep.code,rep.username,...rep.names]) smartSalesAddAlias(index,alias,identity);
    }
    return index;
}

/** @param {object[]} roster Signed rep identities and known aliases. @param {object[]} directory Sales customer directory.
 * @param {object[]} history Customer history, used for backdated key-account attribution. @returns {object} Exact rep and KO resolver. */
function createSalesRepAttribution(roster,directory,history=[]) {
    const aliases = smartSalesBuildRepAliases(roster);
    const direct = new Map();
    const byCustomer = new Map();
    const keys = new Set();
    for (const row of [...directory,...history]) {
        const customer = smartSalesCustomerKey(row);
        if (customer && smartSalesHasKeyAccountMark(row)) keys.add(customer);
    }
    for (const row of directory) {
        const customer = smartSalesCustomerKey(row);
        if (!customer) continue;
        const attributed = smartSalesResolveAliases(aliases,smartSalesRepAliases(row));
        if (!attributed) continue;
        smartSalesAddAlias(byCustomer,customer,attributed);
        const consignee = smartSalesConsigneeKey(row);
        if (consignee) smartSalesAddAlias(direct,JSON.stringify([customer,consignee]),attributed);
    }
    return {
        resolve(row) {
            const customer = smartSalesCustomerKey(row);
            const rep = smartSalesResolveAliases(aliases,smartSalesRepAliases(row)) || direct.get(JSON.stringify([customer,smartSalesConsigneeKey(row)]))
                || byCustomer.get(customer) || null;
            return {rep,keyAccount:smartSalesHasKeyAccountMark(row) || keys.has(customer)};
        },
        selected(value) {
            return smartSalesResolveAliases(aliases,{code:smartSalesCompact(value),username:'',names:smartSalesNameAliases(value)});
        }
    };
}

/** @param {object} selection A canonical identity or the KO selection. @param {object} attribution Exact row attribution. @returns {boolean} */
function matchesSmartSalesRep(selection,attribution) {
    if (selection==='KO') return attribution.keyAccount;
    return !!selection?.id && selection.id===attribution.rep?.id;
}

function smartSalesQuantity(value) {
    if (value===null || value===undefined || value==='') return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount>=0 ? amount : null;
}

function smartSalesSumKnown(rows,field) {
    if (!Array.isArray(rows)) return null;
    const counted = new Map();
    let total = 0;
    for (const row of rows) {
        const amount = smartSalesQuantity(row[field]);
        if (amount===null || !row.id) return null;
        if (counted.has(row.id)) {
            if (counted.get(row.id)!==amount) return null;
            continue;
        }
        counted.set(row.id,amount);
        total += amount;
    }
    return total;
}

function smartSalesItemRows(rows,item,selectedLots) {
    return Array.isArray(rows) ? rows.filter(row=>row.itemcode===item
        && (!selectedLots.size || !row.lotcode || selectedLots.has(row.lotcode))) : null;
}

function smartSalesPhysicalFacts(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.map(row=>({location:row.locationcode,lot:row.lotcode,onHand:smartSalesQuantity(row.onHand),
        priority:row.priority,designators:[row.desigitem,row.desigcust,row.desigloc],
        managerRideComment:row.managerRideComment,lastShear:row.lastShear,lastSpray:row.lastSpray,reentryAt:row.reentryAt}));
}

/** @param {object} ledgers Signed cohorts of physical, inbound, future, order and reserve rows.
 * @param {object} selection Exact item, source mode and selected lots. @returns {object} Oklahoma coverage or missing operands. */
function computeOklahomaCoverage(ledgers,selection) {
    const lots = new Set(selection.lots || []);
    const pick = name=>smartSalesItemRows(ledgers[name],selection.itemcode,lots);
    const physical = pick(selection.mode==='ground' ? 'groundDrive' : 'trueSales');
    const plan = pick('schedule');
    const nextCropReady = plan?.filter(row=>row.cropReadyDate && row.status!=='NEEDS_REVIEW')
        .map(row=>row.cropReadyDate).sort()[0] || null;
    const parts = {
        onHand:smartSalesSumKnown(physical,'onHand'),inbound:smartSalesSumKnown(pick('inbound'),'remainingQty'),
        scheduled:smartSalesSumKnown(plan?.filter(row=>row.status!=='NEEDS_REVIEW'),'remainingToPlant'),
        openOrders:smartSalesSumKnown(pick('orders'),'unshippedQty'),reserves:smartSalesSumKnown(pick('reserves'),'remainingQty')
    };
    const {onHand,inbound,scheduled,openOrders,reserves} = parts;
    const missing = Object.keys(parts).filter(key=>parts[key]===null);
    if (plan?.some(row=>row.status==='NEEDS_REVIEW')) missing.push('schedule review');
    return {...parts,missing,nextCropReady,locations:smartSalesPhysicalFacts(physical),
        stockAfterReserves:onHand===null || reserves===null ? null : onHand-reserves,
        leftToSell:missing.length ? null : onHand+inbound+scheduled-openOrders-reserves};
}

function smartSalesFirstRunout(baseline,balances,currentDate) {
    if (!Array.isArray(balances) || baseline===null) return null;
    let remaining = baseline;
    if (remaining<=0) return currentDate;
    for (const period of balances) {
        const demand = smartSalesQuantity(period.demand);
        const arrivals = smartSalesQuantity(period.arrivals);
        if (demand===null || arrivals===null) return null;
        remaining += arrivals-demand;
        if (remaining<=0) return period.start;
    }
    return null;
}

/** @param {object} coverage Verified inventory coverage. @param {object} comparisons Historical and projected demand inputs.
 * @returns {object} Signed Long/Short values and first verified run-out period. */
function reserveCoveragePacing(coverage,comparisons) {
    const balance = coverage.stockAfterReserves;
    const against = value=>balance===null || smartSalesQuantity(value)===null ? null : balance-Number(value);
    return {sy26:against(comparisons.sy26),threeYear:against(comparisons.threeYear),fiveYear:against(comparisons.fiveYear),
        runout:smartSalesFirstRunout(balance,comparisons.periods,comparisons.asOf),nextReady:coverage.nextCropReady};
}

const smartSalesDayMs = 86400000;
function smartSalesUtcDay(value) {
    const day = Date.parse(String(value ?? '')+'T00:00:00Z');
    return Number.isFinite(day) ? day : null;
}

function smartSalesMetricValue(value) {
    return value===null || value===undefined || value==='' || !Number.isFinite(Number(value)) ? null : Number(value);
}

/** @param {object} period Sales calendar with a confirmed or provisional goal. @param {string} asOf Report date.
 * @returns {object|null} Elapsed-period goal, daily pacing and full goal. */
function calculateSalesGoalPacing(period,asOf) {
    const start = smartSalesUtcDay(period.start);
    const end = smartSalesUtcDay(period.end);
    const now = smartSalesUtcDay(asOf);
    const goal = smartSalesMetricValue(period.goal);
    if ([start,end,now,goal].includes(null) || end<start || goal<0) return null;
    const days = (end-start)/smartSalesDayMs+1;
    const elapsed = Math.min(days,Math.max(0,(now-start)/smartSalesDayMs+1));
    return {fullGoal:goal,dailyGoal:goal/days,periodToDate:goal*elapsed/days,elapsed,days,provisional:period.provisional===true};
}

function smartSalesQuantile(sorted,position) {
    const index = (sorted.length-1)*position;
    const low = Math.floor(index);
    return sorted[low]+(sorted[Math.ceil(index)]-sorted[low])*(index-low);
}

function smartSalesSummaries(values) {
    const sorted = values.slice().sort((a,b)=>a-b);
    return sorted.length ? {median:smartSalesQuantile(sorted,.5),average:sorted.reduce((total,n)=>total+n,0)/sorted.length,
        usualRange:[smartSalesQuantile(sorted,.25),smartSalesQuantile(sorted,.75)],observedHigh:sorted.at(-1),observedLow:sorted[0]} : null;
}

/** @param {object[]} orders Verified realized prices. @param {object} scope Authoritative SKU, buyer and history coverage.
 * @returns {object} Pricing distribution, period medians and recent sales. */
function summarizeCustomerPricing(orders,scope) {
    const observed = orders.filter(order=>order.itemcode===scope.itemcode && order.customerId===scope.customerId
        && order.invoiced===true && smartSalesMetricValue(order.netUnitPrice)>0);
    const selected = observed.filter(order=>(!scope.from || order.date>=scope.from) && (!scope.to || order.date<=scope.to));
    const grouped = Map.groupBy(selected.filter(order=>order.period),order=>order.period);
    const summary = smartSalesSummaries(selected.map(order=>Number(order.netUnitPrice)));
    const allTime = scope.historyComplete===true ? smartSalesSummaries(observed.map(order=>Number(order.netUnitPrice))) : null;
    return {summary,highestEver:allTime?.observedHigh ?? null,lowestEver:allTime?.observedLow ?? null,
        periods:[...grouped].map(([period,rows])=>({period,median:smartSalesSummaries(rows.map(order=>Number(order.netUnitPrice))).median})),
        recent:selected.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,10),historyComplete:scope.historyComplete===true};
}

function smartSalesAggregate(entries,field) {
    const numbers = entries.map(entry=>smartSalesMetricValue(entry[field]));
    return numbers.includes(null) ? null : numbers.reduce((sum,n)=>sum+n,0);
}

/** @param {object[]} lines Scoped SOC or Checker Copy facts for the requested day/week. @returns {object[]} Exact trip totals. */
function summarizeWeeklyTrips(lines) {
    const groups = Map.groupBy(lines.filter(line=>line.tripId && line.orderLineId),line=>line.tripId);
    return [...groups].map(([tripId,rows])=>{
        const unique = [...new Map(rows.map(row=>[row.orderLineId,row])).values()];
        const discount = smartSalesAggregate(unique,'discountPct');
        const drop = Map.groupBy(unique,row=>row.drop);
        return {tripId,value:smartSalesAggregate(unique,'value'),freight:smartSalesAggregate(unique,'freight'),landed:smartSalesAggregate(unique,'landed'),
            percentOff:discount===null ? null : discount/unique.length,held:unique.filter(row=>row.held===true).length,
            weight:smartSalesAggregate(unique,'weight'),volume:smartSalesAggregate(unique,'volume'),
            drops:[...drop].map(([name,orders])=>({name,weight:smartSalesAggregate(orders,'weight'),volume:smartSalesAggregate(orders,'volume')})),
            checkerCopyPct:Math.round(100*unique.filter(row=>row.checked===true).length/unique.length)};
    });
}

function quoteMoney(value) {
    if (value==null || String(value).trim()==='') return null;
    const number=Number(value);
    return Number.isFinite(number) && number>0 ? Math.round(number*100)/100 : null;
}

function quoteSupply(input) {
    const available=Number(input.leftToSell);
    const stock=Number(input.onHand);
    const reserved=Number(input.reserves);
    const known=input.leftToSell!=null && Number.isFinite(available);
    const pressure=stock>0 && reserved>=stock*.65;
    const tight=known && available<=Math.max(5,stock*.12) || pressure || input.demand==='HIGH';
    const surplus=known && available>=Math.max(25,stock*.35)
        && Boolean(input.aging || input.carryover || input.holdRisk || input.surplus);
    return {known,tight,surplus:surplus && !tight};
}

/** @param {object} input Signed inventory and demand context. @returns {string} Conservative discount headroom label. */
function smartSalesDiscountHeadroom(input) {
    const supply=quoteSupply(input);
    if (supply.tight) return 'Hold Price — Tight Supply';
    if (supply.surplus) return 'Room for Deeper Discount';
    return supply.known ? 'Review Discount Headroom' : 'Supply Pending';
}

function proposedQuote(input,list) {
    const direct=quoteMoney(input.proposedPrice);
    if (direct!==null) return direct;
    const value=input.proposedDiscount;
    if (value==null || String(value).trim()==='' || !list) return null;
    const discount=Number(value);
    return Number.isFinite(discount) && discount>=0 && discount<100 ? quoteMoney(list*(1-discount/100)) : null;
}

function marketQuoteFloor(input,list,low) {
    const explicit=quoteMoney(input.minimumPrice);
    const authorized=input.maxDiscount;
    const cap=authorized==null ? null : Number(authorized);
    const bounded=cap!==null && cap>=0 && cap<100 && list ? quoteMoney(list*(1-cap/100)) : null;
    return Math.max(explicit || 0,low || 0,bounded || 0) || null;
}

function quoteVerdict(proposed,median,list,floor,supply) {
    if (floor && proposed<floor) {
        return ['NO','Below the confirmed price floor.',supply.tight ? Math.max(floor,median||0,list||0) : Math.max(floor,median||0)];
    }
    if (supply.tight && proposed<Math.max(median||0,list||0,floor||0)) {
        return ['NO','Tight supply or high reserve pressure calls for a higher price.',Math.max(median||0,list||0,floor||0)];
    }
    if (median && proposed>=median) return ['YES','At or above the customer median.',null];
    if (supply.surplus && floor && median) return ['YES','Surplus stock supports this price above the confirmed floor.',null];
    return ['MAYBE',median ? 'Below the customer median. Request manager review.' : 'Realized pricing is incomplete. Request manager review.',null];
}

/** @param {object} input Realized price evidence, proposal and verified inventory. @returns {object|null} Result for a valid proposal. */
function evaluateSmartSalesQuote(input) {
    const list=quoteMoney(input.listPrice),median=quoteMoney(input.customerMedian),low=quoteMoney(input.customerLow);
    const proposed=proposedQuote(input,list);
    if (!proposed) return null;
    const supply=quoteSupply(input),floor=marketQuoteFloor(input,list,low);
    const [verdict,reason,counterPrice]=quoteVerdict(proposed,median,list,floor,supply);
    const toCents=value=>Math.round(value*100)/100;
    return {verdict,reason,counterPrice,proposedPrice:proposed,floor,
        gapToMedian:median ? toCents(median-proposed) : null,
        discountHeadroomPct:list && floor ? Math.max(0,toCents(100*(proposed-floor)/list)) : null};
}

/** @param {object[]} rows Confirmed priced period aggregates. @param {string} mode Month or week. @returns {object[]} Descending display periods. */
function formatSmartSalesPricingPeriods(rows,mode) {
    const valid=mode==='week' ? /^\d{4}-W\d{2}$/ : /^\d{4}-\d{2}$/;
    return rows.filter(row=>row.granularity===mode && valid.test(row.period)).slice().sort((a,b)=>b.period.localeCompare(a.period))
        .map(row=>({...row,source:row.source_kind==='live-soc' ? 'Live SOC History' : 'SOC Archive'}));
}

const smartSalesExecutiveRoles=new Set(['manager','admin','super-admin']);
const salesAnalyticsKinds=new Set(['roster','reps','items','periods','geo','overview']);
const salesDemandLevels=new Set(['HIGH','MODERATE','SOFT']);
const salesGeoFields=['itemcode','commonname','contsize','sales_rep','state_code'];

/** @param {string} role Signed role. @param {string} actor Username. @param {string} choice Optional manager filter. @returns {string} Effective rep selection. */
function smartSalesCallRepFilter(role,actor,choice='') {
    return smartSalesExecutiveRoles.has(role) ? String(choice).trim() : String(actor).trim();
}

function saleText(value) {
    return String(value??'').trim();
}

/** @param {object[]} rows Signed demand rows. @param {object} filters Known item, rep and region values. @returns {object[]} Exact local matches. */
function filterSmartSalesGeographicalDemand(rows,filters) {
    return rows.filter(row=>salesGeoFields.every(key=>{
        const value=saleText(filters[key]).toLowerCase();
        const actual=saleText(row[key]).toLowerCase();
        return !value || (key==='commonname' ? actual.includes(value) : actual===value);
    }));
}

/** @param {object} row Confirmed regional demand rollup. @returns {string} Demand signal for the displayed region. */
function smartSalesRegionalSignal(row) {
    if (Number(row.high_demand_reports)>0 || Number(row.growth_units)>0) return 'Hot';
    if (Number(row.growth_units)<0) return 'Soft';
    return Number(row.soc_units)>0 || Number(row.forecast_units)>0 ? 'Steady' : 'Soft';
}

/** @param {object} form Entered report values. @returns {object} Sanitized command fields. */
function normalizeSmartSalesCallReport(form) {
    const clean=Object.fromEntries(['customer_name','consignee_name','state_code','territory','call_date','target_period','requested_itemcode',
        'requested_commonname','requested_contsize','market_demand_level','competitor_price_note','summary_notes'].map(key=>[key,saleText(form[key])]));
    clean.forecast_dollars=Number(form.forecast_dollars||0);
    clean.forecast_units=Number(form.forecast_units||0);
    clean.state_code=clean.state_code.toUpperCase();
    clean.target_period=clean.target_period.toUpperCase();
    clean.market_demand_level=clean.market_demand_level.toUpperCase();
    if (!clean.customer_name || !/^20\d{2}-(?:0[1-9]|1[0-2]|W(?:0[1-9]|[1-4]\d|5[0-3]))$/.test(clean.target_period)
        || !salesDemandLevels.has(clean.market_demand_level)) throw Error('Choose a customer, target period and demand level.');
    if (!Number.isFinite(clean.forecast_dollars) || clean.forecast_dollars<0
        || !Number.isSafeInteger(clean.forecast_units) || clean.forecast_units<0) throw Error('Enter nonnegative forecast dollars and whole units.');
    if (clean.state_code && !/^[A-Z]{2}$/.test(clean.state_code)) throw Error('Choose a two-letter state.');
    if (!clean.call_date) delete clean.call_date;
    return clean;
}

async function runSalesIntelligenceRpc(context,name,input,write=false) {
    const deadline=AbortSignal.timeout(12000);
    const signal=!write && context.readSignal ? AbortSignal.any([context.readSignal,deadline]) : deadline;
    const inScope=()=>context.owner===getSupabaseReadIdentityScope() && context.farm===getBloomscapesFarm();
    if (!inScope() || !context.current()) throw new DOMException('Smart Sales scope changed','AbortError');
    signal.throwIfAborted();
    const {client,owner}=await requireBloomscapesSession();
    if (!inScope() || !context.current()) throw new DOMException('Smart Sales scope changed','AbortError');
    const {data,error}=await client.rpc(name,{p_farm:context.farm,...input}).abortSignal(signal);
    await requireBloomscapesOwner(owner);
    if (!inScope() || (!write && !context.current())) throw new DOMException('Smart Sales scope changed','AbortError');
    if (error) throw new Error(error.message || 'Smart Sales data is unavailable.');
    if (data?.farm_code!==context.farm) throw Error('Smart Sales returned a different farm.');
    return data;
}

async function readSalesIntelligence(context,kind,filters,offset) {
    if (!salesAnalyticsKinds.has(kind)) throw Error('Unknown Smart Sales report.');
    const data=await runSalesIntelligenceRpc(context,'read_smart_sales_intelligence_v1',{p_kind:kind,p_filters:filters,p_offset:offset});
    if (data.kind!==kind || !Array.isArray(data.rows)) throw Error('Smart Sales returned a different report.');
    return data;
}

async function readSalesCallReports(context,filters,offset) {
    const data=await runSalesIntelligenceRpc(context,'read_sales_call_reports_v1',{p_filters:filters,p_offset:offset});
    if (!Array.isArray(data.rows)) throw Error('Smart Sales did not return a call report page.');
    return data.rows;
}

async function saveSalesCallReport(context,id,form,archive) {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) throw Error('Missing call report identity.');
    const data=await runSalesIntelligenceRpc(context,'upsert_sales_call_report_v1',{
        p_id:id,p_input:archive ? {} : normalizeSmartSalesCallReport(form),p_archive:archive
    },true);
    if (data.ok!==true || data.id!==id || data.report?.id!==id || Boolean(data.report.archived_at)!==archive) {
        throw Error('The call report receipt did not match this action.');
    }
    return data.report;
}

/** @param {Function} current Tab and account guard. @param {AbortSignal} readSignal Current tab lifetime. @returns {object} Scoped analytics and call report commands. */
function createSmartSalesIntelligencePort(current,readSignal) {
    const context={current,readSignal,farm:getBloomscapesFarm(),owner:getSupabaseReadIdentityScope()};
    return {
        read:(kind,filters={},offset=0)=>readSalesIntelligence(context,kind,filters,offset),
        reports:(filters={},offset=0)=>readSalesCallReports(context,filters,offset),
        save:(id,form)=>saveSalesCallReport(context,id,form,false),
        archive:id=>saveSalesCallReport(context,id,{},true)
    };
}

const salesReads = {
    orders:['v_ph_soc_customer_pricing_history','line_key,farm_code,order_number,customer_id,customer_name,consignee_id,sales_rep_code,sales_rep,itemcode,lotcode,ordered_qty,shipped_qty,unit_price,list_price,realized_price,freight,landed,drop_weight,trip_number,dock_number,drop_number,plan_start,ship_date,hold_reason,is_live','line_key'],
    reserves:['v_ph_reserves_longitudinal_history','line_key,farm_code,order_number,itemcode,lotcode,reserved_qty,open_qty,plan_start,is_live','line_key'],
    stock:['prod_gnc_effective_inventory','unique_id,warehouse_id,itemcode,lotcode,locationcode,ptronhand,available,priority,desigitem,desigcust,desigloc,holdstopreason,holdstopcode,holdstopenddate','unique_id'],
    schedule:['v_ph_production_schedule_reconciled','schedule_row_id,farm_code,itemcode,target_date,remaining_to_plant_reconciled,planting_status','schedule_row_id'],
    inbound:['prod_ph_hl_po_master','id,farm_code,itemcode,remaining_po_qty,needed_on','id'],
    shipped:['prod_gnc_10_ph_shipped_cycle','row_id,farm_code,payload','row_id'],
    goals:['ph_sales_period_goals','farm_code,rep_auth_id,period_start,period_end,goal_amount,is_provisional','period_start'],
    forecasts:['ph_sales_weekly_forecasts','farm_code,rep_auth_id,week_start,forecast_amount,is_provisional','week_start'],
    destinations:['prod_ph_soc_master','unique_id,itemcode,consigneestate,wingdingunits','unique_id'],
    checker:['prod_ph_dock_item_status','unique_id,farm_code,checker_done','unique_id'],
    saved:['ph_user_saved_views','farm_code,view_name,settings','view_name'],
    flags:['ph_user_item_watchlists','farm_code,itemcode,group_name','itemcode']
};

function salesReadQuery(client,name,filters,cursor) {
    const [table,columns,key]=salesReads[name];
    let query=client.from(table).select(columns);
    if (name!=='destinations') query=query.eq(name==='stock' ? 'warehouse_id' : 'farm_code','10-PH');
    for (const [field,value] of Object.entries(filters)) {
        if (Array.isArray(value)) query=query.in(field,value);
        else if (value && typeof value==='object') query=query.gte(field,value.start).lt(field,value.end);
        else query=query.eq(field,value);
    }
    return query.order(key).range(cursor,cursor+249);
}

async function readSmartSalesRows(client,name,filters,signal) {
    const rows=[];
    for (let offset=0;offset<1000;offset+=250) {
        const {error,data}=await salesReadQuery(client,name,filters,offset).abortSignal(signal);
        if (error) throw new Error(error.message || 'Smart Sales data is unavailable.');
        rows.push(...data);
        if (data.length<250) return rows;
    }
    const last=await salesReadQuery(client,name,filters,1000).range(1000,1000).abortSignal(signal);
    if (last.error || last.data?.length) throw new Error('Narrow the Smart Sales selection to load the complete result.');
    return rows;
}

function salesDataPort(scope,routeSignal) {
    const current=()=>scope() && getBloomscapesFarm()==='10-PH';
    return async (operation,routeRead=true)=>{
        const deadline=AbortSignal.timeout(12000);
        const signal=routeRead && routeSignal ? AbortSignal.any([routeSignal,deadline]) : deadline;
        signal.throwIfAborted();
        const {client,owner}=await requireBloomscapesSession();
        if (!current()) throw new DOMException('Smart Sales scope changed','AbortError');
        signal.throwIfAborted();
        const result=await operation(client,signal);
        await requireBloomscapesOwner(owner);
        signal.throwIfAborted();
        if (!current()) throw new DOMException('Smart Sales scope changed','AbortError');
        return result;
    };
}

async function smartSalesCommand(client,table,values,signal,onConflict) {
    const {error}=await client.from(table).upsert({farm_code:'10-PH',...values},{onConflict,defaultToNull:false}).abortSignal(signal);
    if (error) throw new Error(error.message || 'Smart Sales changes could not be confirmed.');
}

function smartSalesCycleSummary(rows) {
    return rows.map(({payload})=>({itemcode:String(payload.item || ''),year:Number(payload.sy),units:Number(payload.gt_shipped)}))
        .filter(row=>row.itemcode && Number.isFinite(row.units)).sort((a,b)=>b.year-a.year);
}

/** @param {object[]} rows Native SOC pricing rows. @returns {object[]} Verified invoice facts consumed by the pricing engine. */
function mapSmartSalesPricingLines(rows) {
    return rows.filter(row=>row.ship_date && Number(row.shipped_qty)>0 && Number(row.realized_price)>0).map(row=>({
        ...row,customerId:row.customer_id,netUnitPrice:row.realized_price,invoiced:true,date:row.ship_date,period:row.ship_date.slice(0,7)
    }));
}

function smartSalesNullableNumber(value) {
    return value===null || value===undefined || value==='' || !Number.isFinite(Number(value)) ? null : Number(value);
}

function smartSalesOrderUnshipped(row) {
    const ordered=smartSalesNullableNumber(row.ordered_qty),shipped=smartSalesNullableNumber(row.shipped_qty);
    return ordered===null || shipped===null ? null : Math.max(0,ordered-shipped);
}

function smartSalesInventoryInput(item,ledgers) {
    const [stock,schedule,inbound,orders,reserves]=ledgers;
    const id=(row,key)=>({...row,id:row[key],itemcode:item});
    const drive=stock?.map(row=>({...id(row,'unique_id'),onHand:row.ptronhand,
        reentryAt:smartSalesReportedReentry(row)}));
    return {groundDrive:drive,trueSales:drive,
        schedule:schedule?.map(row=>({...id(row,'schedule_row_id'),status:row.planting_status,remainingToPlant:row.remaining_to_plant_reconciled,cropReadyDate:row.target_date})),
        inbound:inbound?.map(row=>({...id(row,'id'),remainingQty:row.remaining_po_qty})),
        orders:orders?.map(row=>({...id(row,'line_key'),unshippedQty:smartSalesOrderUnshipped(row)})),
        reserves:reserves?.map(row=>({...id(row,'line_key'),remainingQty:row.open_qty}))};
}

function smartSalesReportedReentry(row) {
    const hold=String(row.holdstopcode || '').trim().toUpperCase();
    const reported=String(row.holdstopenddate || '').trim();
    return ['REI','SPRAY_REI','SPRAY REI'].includes(hold) && reported ? reported : null;
}

function smartSalesMonthPeriods(ledgers) {
    const [,schedule,inbound,orders]=ledgers;
    if (!schedule || !inbound || !orders) return null;
    const rows=[...schedule.map(row=>[row.target_date,row.remaining_to_plant_reconciled,0]),
        ...inbound.map(row=>[row.needed_on,row.remaining_po_qty,0]),
        ...orders.map(row=>[row.plan_start,0,smartSalesOrderUnshipped(row)])];
    const totals=new Map();
    for (const [date,arrivals,demand] of rows) {
        const a=smartSalesNullableNumber(arrivals),d=smartSalesNullableNumber(demand);
        if (a===null || d===null) return null;
        if (a===0 && d===0) continue;
        if (!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}/.test(date || '')) return null;
        const start=date.slice(0,7)+'-01';
        const month=totals.get(start) || {start,arrivals:0,demand:0};
        month.arrivals+=a;
        month.demand+=d;
        totals.set(start,month);
    }
    return [...totals.values()].sort((a,b)=>a.start.localeCompare(b.start));
}

async function readSmartSalesCoverage(client,item,signal) {
    const filters={itemcode:item};
    const loads=await Promise.allSettled(['stock','schedule','inbound','orders','reserves'].map(name=>
        readSmartSalesRows(client,name,['orders','reserves'].includes(name) ? {...filters,is_live:true}
            : name==='stock' ? {...filters,is_drive_row:true} : filters,signal)));
    const ledgers=loads.map(result=>result.status==='fulfilled' ? result.value : null);
    const coverage=computeOklahomaCoverage(smartSalesInventoryInput(item,ledgers),{itemcode:item});
    return {...coverage,periods:smartSalesMonthPeriods(ledgers)};
}

async function readSmartSalesWeekEvidence(client,rows,signal,checkerAllowed) {
    const native=new Map(),checker=new Map();
    const keys=[...new Set(rows.map(row=>row.line_key))];
    for (let offset=0;offset<keys.length;offset+=40) {
        const filters={unique_id:keys.slice(offset,offset+40)};
        const [orders,checks]=await Promise.all([readSmartSalesRows(client,'destinations',filters,signal),
            checkerAllowed ? readSmartSalesRows(client,'checker',filters,signal) : []]);
        for (const order of orders) native.set(order.unique_id,order);
        for (const result of checks) checker.set(result.unique_id,result.checker_done);
    }
    return {native,checker};
}

async function readSmartSalesWeekly(client,period,signal) {
    const rows=await readSmartSalesRows(client,'orders',{plan_start:period,is_live:true},signal);
    const checkerAllowed=canAccessView('docks');
    const evidence=await readSmartSalesWeekEvidence(client,rows,signal,checkerAllowed);
    const facts=mapSmartSalesWeeklyLines(rows,evidence);
    const trips=summarizeWeeklyTrips(facts).map(trip=>({...trip,checkerCopyPct:checkerAllowed ? trip.checkerCopyPct : null}));
    const unbuilt=rows.filter(row=>!row.trip_number).map(row=>({...row,consigneestate:evidence.native.get(row.line_key)?.consigneestate || ''}));
    return {trips,unbuilt};
}
function mapSmartSalesWeeklyLines(rows,evidence) {
    return rows.map(row=>{
        const ordered=smartSalesNullableNumber(row.ordered_qty),rate=smartSalesNullableNumber(row.unit_price);
        const freight=smartSalesNullableNumber(row.freight),landed=smartSalesNullableNumber(row.landed);
        const list=smartSalesNullableNumber(row.list_price);
        const wingding=smartSalesNullableNumber(evidence.native.get(row.line_key)?.wingdingunits);
        return {tripId:row.trip_number,orderLineId:row.line_key,drop:row.drop_number,
            value:ordered===null || rate===null ? null : ordered*rate,
            freight:ordered===null || freight===null ? null : ordered*freight,
            landed:ordered===null || landed===null ? null : ordered*landed,
            discountPct:list>0 && rate!==null ? 100*(list-rate)/list : null,held:!!row.hold_reason,
            weight:row.drop_weight,volume:wingding===null || ordered===null ? null : wingding*ordered,
            checked:evidence.checker.get(row.line_key)===true};
    });
}

/** @param {Function} scope Current workspace ownership. @param {AbortSignal} [routeSignal] Active tab read lifetime. @returns {object} Signed Smart Sales data and receipt commands. */
function createSmartSalesPort(scope,routeSignal) {
    const request=salesDataPort(scope,routeSignal);
    const read=(name,filters={})=>request((client,signal)=>readSmartSalesRows(client,name,filters,signal));
    const save=(table,values,index)=>request((client,signal)=>smartSalesCommand(client,table,values,signal,index),false);
    return {
        read,
        intelligence:createSmartSalesIntelligencePort(scope,routeSignal),
        restrictions:(items,states)=>request(async(client,signal)=>{
            const result=await client.rpc('smart_sales_order_restrictions_v1',{p_farm:'10-PH',p_items:items,p_states:states,p_at:new Date().toISOString()})
                .abortSignal(signal);
            if (result.error) throw new Error(result.error.message || 'State restrictions could not be verified.');
            return result.data;
        }),
        coverage:item=>request((client,signal)=>readSmartSalesCoverage(client,item,signal)),
        shipped:async item=>smartSalesCycleSummary(await read('shipped',{'payload->>item':item})),
        pricing:async (item,customer)=>summarizeCustomerPricing(mapSmartSalesPricingLines(await read('orders',{itemcode:item,customer_id:customer})),
            {itemcode:item,customerId:customer,historyComplete:false}),
        trips:period=>request((client,signal)=>readSmartSalesWeekly(client,period,signal)),
        reportSales:calculateSalesGoalPacing,
        reportReserves:reserveCoveragePacing,
        repMatcher:(roster,directory,history)=>createSalesRepAttribution(roster,directory,history),
        matchesRep:matchesSmartSalesRep,
        saveView:(view_name,settings)=>save('ph_user_saved_views',{view_name,settings},'owner_id,farm_code,view_name'),
        flag:itemcode=>save('ph_user_item_watchlists',{itemcode},'owner_id,farm_code,itemcode,group_name'),
        saveForecast:(week_start,forecast_amount)=>save('ph_sales_weekly_forecasts',{week_start,forecast_amount},'farm_code,rep_auth_id,week_start')
    };
}

const consolidationLocationOrder = new Intl.Collator('en-US',{numeric:true});

/** @param {object} a First anchor. @param {object} b Second anchor. @returns {number} Established anchor tie-break order. */
function compareConsolidationAnchors(a,b) {
    return b.units-a.units || (a.plan.wingdings ?? Number.MAX_VALUE)-(b.plan.wingdings ?? Number.MAX_VALUE)
        || consolidationLocationOrder.compare(a.plan.destination,b.plan.destination);
}

/** @param {object} a First fit. @param {object} b Second fit. @param {string} source Source block. @returns {number} Nearest eligible fit order. */
function compareSuggestionDistance(a,b,source) {
    const [alpha,number]=source.split('.');
    const score=plan=>{
        const [targetAlpha,targetNumber]=plan.block.split('.');
        return (targetAlpha===alpha ? 0 : 1000)+Math.abs(Number(number)-Number(targetNumber));
    };
    return score(a)-score(b) || b.openBeds-a.openBeds
        || consolidationLocationOrder.compare(a.destination,b.destination);
}

const consolidationLocationPattern = /^[A-Z0-9]{1,4}\.[0-9]{2,3}\.[0-9]{3}$/;

function suggestionNumber(value) {
    if (value===null || value===undefined || value==='') return null;
    const number=Number(typeof value==='string' ? value.replaceAll(',','').trim() : value);
    return Number.isFinite(number) ? number : null;
}

function suggestionBlock(location) {
    return String(location).split('.').slice(0,2).join('.');
}

function consolidationPoolIncludes(year,pool,appSalesYear) {
    const value=Number(year);
    return Number.isInteger(value) && value>0 && (pool==='current' ? value===appSalesYear : value<appSalesYear);
}

function groupSuggestionStock(stock,pool,appSalesYear) {
    const groups=new Map();
    for (const row of stock) {
        if (row.farm_code!=='10-PH' || !row.itemcode
            || !consolidationPoolIncludes(row.sales_year,pool,appSalesYear) || !(Number(row.on_hand)>0)) continue;
        const rows=groups.get(row.itemcode) ?? [];
        rows.push(row);
        groups.set(row.itemcode,rows);
    }
    return groups;
}

function suggestionLocations(rows) {
    const locations=new Map();
    for (const row of rows) {
        const location=row.locationcode ?? '';
        const entry=locations.get(location) ?? {location,block:suggestionBlock(location),units:0,rows:[]};
        entry.units+=Number(row.on_hand);
        entry.rows.push(row);
        locations.set(location,entry);
    }
    return [...locations.values()].sort((a,b)=>consolidationLocationOrder.compare(a.location,b.location));
}

function suggestionCompatibility(source,destination) {
    return ['hydro_zone','shade_class','permanent_shade','fresh_water'].every(key=>{
        const left=source?.[key],right=destination?.[key];
        return left===null || left===undefined || left==='' || right===null || right===undefined || right===''
            || String(left).trim().toLowerCase()===String(right).trim().toLowerCase();
    });
}

function buildSuggestionReferences({stock:poolRows,stockDetails,blocked,capacities,locations,cpb,queue}) {
    const beds=new Map(capacities.map(row=>[row.block_alpha+'.'+row.block_number,row]));
    const cans=new Map(cpb.map(row=>[row.itemcode,{value:suggestionNumber(row.effective_cpb ?? row.cans_per_bed),source:row.cpb_source}]));
    const bays=new Map(locations.filter(row=>row.active!==false && consolidationLocationPattern.test(row.locationcode))
        .map(row=>[row.locationcode,row]));
    const baysByBlock=new Map();
    for (const location of [...bays.keys()].sort(consolidationLocationOrder.compare)) {
        const block=suggestionBlock(location);
        if (!baysByBlock.has(block)) baysByBlock.set(block,[]);
        baysByBlock.get(block).push(location);
    }
    const stock=new Map();
    const physical=new Map();
    for (const row of stockDetails ?? []) {
        if (row.warehouse_id!=='10-PH') continue;
        stock.set(row.unique_id,suggestionNumber(row.wingdingunits));
        if (!(suggestionNumber(row.ptronhand)>0)) continue;
        const key=JSON.stringify([row.itemcode,row.locationcode]);
        const ids=physical.get(key) ?? [];
        ids.push(row.unique_id);
        physical.set(key,ids);
    }
    const blockedDestinations=blocked ? new Set(blocked.map(pair=>JSON.stringify(pair))) : null;
    if (blockedDestinations) {
        for (const row of poolRows) stock.set(row.unique_id,suggestionNumber(row.wingdingunits));
    }
    const reserved=new Map();
    const pendingSources=new Set();
    for (const row of queue) {
        const block=suggestionBlock(row.to_locationcode);
        pendingSources.add(JSON.stringify([row.itemcode,row.lotcode,row.from_locationcode]));
        const capacity=cans.get(row.itemcode)?.value;
        const quantity=suggestionNumber(row.requested_qty);
        const prior=reserved.get(block);
        const count=capacity>0 && quantity>0 && prior!==null ? (prior ?? 0)+quantity/capacity : null;
        reserved.set(block,count);
    }
    return {beds,cans,bays,baysByBlock,stock,physical,blockedDestinations,reserved,pendingSources};
}

function consolidationMoveItems(donors,itemcode,destination) {
    const lines=new Map();
    for (const donor of donors) {
        for (const row of donor.rows) {
            const key=JSON.stringify([donor.location,row.lotcode]);
            const line=lines.get(key) ?? {itemcode,lotcode:row.lotcode,from_locationcode:donor.location,
                to_locationcode:destination,requested_qty:0};
            line.requested_qty+=Number(row.on_hand);
            lines.set(key,line);
        }
    }
    return [...lines.values()].sort((a,b)=>consolidationLocationOrder.compare(a.from_locationcode,b.from_locationcode)
        || consolidationLocationOrder.compare(a.lotcode,b.lotcode));
}

function consolidationWingdings(donors,stock) {
    let total=0;
    for (const row of donors.flatMap(donor=>donor.rows)) {
        const units=stock.get(row.unique_id);
        if (units===null || units===undefined || units<0) return null;
        total+=Number(row.on_hand)*units;
    }
    return total;
}

function describeConsolidationDonors(group,donors,refs) {
    const items=consolidationMoveItems(donors,group.itemcode,'');
    const blocked=!items.length || items.length>100 || items.some(row=>refs.pendingSources.has(
        JSON.stringify([row.itemcode,row.lotcode,row.from_locationcode])));
    return {donors,items,blocked,incoming:donors.reduce((sum,row)=>sum+row.units,0)/group.cpb,
        details:donors.map(({location,units})=>({location,units,beds:units/group.cpb})),
        wingdings:consolidationWingdings(donors,refs.stock)};
}

function createDestinationPlan(group,summary,destination,refs,kind) {
    const {donors,incoming}=summary;
    const block=suggestionBlock(destination);
    const capacity=refs.beds.get(block);
    const open=suggestionNumber(capacity && Object.hasOwn(capacity,'available_beds') ? capacity.available_beds : capacity?.open_beds);
    const total=suggestionNumber(capacity?.total_beds);
    const pending=refs.reserved.get(block);
    const reserved=pending ?? 0;
    if (summary.blocked || pending===null || open===null || !(total>0) || capacity?.rows_missing_cpb>0) return null;
    if (donors.some(row=>!suggestionCompatibility(refs.bays.get(row.location),refs.bays.get(destination)))) return null;
    const key=JSON.stringify([group.itemcode,destination]);
    if (refs.blockedDestinations?.has(key)) return null;
    const samePool=group.ids.get(destination);
    const occupied=refs.physical.get(key);
    if (occupied?.some(id=>!samePool?.has(id))) return null;
    const beforeOpenBeds=Math.max(0,open-reserved);
    if (incoming>beforeOpenBeds) return {destination,beforeOpenBeds,shortBy:incoming-beforeOpenBeds};
    const bedsFreed=donors.filter(row=>row.block!==block).reduce((sum,row)=>sum+row.units/group.cpb,0);
    const before=total-beforeOpenBeds;
    return {kind,destination,block,bedsFreed,beforeOpenBeds,wingdings:summary.wingdings,donors:summary.details,
        get items() {return summary.items.map(row=>({...row,to_locationcode:destination}));},
        beforePercent:100*before/total,afterPercent:100*(before+incoming)/total,openBeds:beforeOpenBeds-incoming};
}

function canRankConsolidationGroup(group,clearBlock) {
    const rows=group.locations;
    return group.cpb>0 && (rows.length>=2 || group.beds<1 || clearBlock)
        && rows.every(row=>consolidationLocationPattern.test(row.location) && row.rows.every(stock=>stock.lotcode));
}

function rankConsolidationAnchors(group,refs,clearBlock) {
    const rows=group.locations;
    if (clearBlock) return {fits:[],short:[]};
    const anchors=rows.map(anchor=>({
        units:anchor.units,plan:createDestinationPlan(group,describeConsolidationDonors(group,rows.filter(row=>row!==anchor),refs),
            anchor.location,refs,'anchor')
    })).filter(option=>option.plan);
    const fits=anchors.filter(option=>!option.plan.shortBy).sort(compareConsolidationAnchors).map(option=>option.plan);
    return {fits,short:anchors.map(option=>option.plan).filter(option=>option.shortBy)};
}

function prepareOpenConsolidation(group,refs,clearBlock) {
    const rows=group.locations;
    const donorBlocks=new Set(rows.map(row=>row.block));
    const largest=[...rows].sort((a,b)=>b.units-a.units)[0];
    const donors=describeConsolidationDonors(group,rows,refs);
    return {donorBlocks,donors,source:clearBlock || largest.block};
}

function rankSuggestionOptions(group,refs,clearBlock) {
    if (!canRankConsolidationGroup(group,clearBlock)) return [];
    const anchors=rankConsolidationAnchors(group,refs,clearBlock);
    const {donorBlocks,donors,source}=prepareOpenConsolidation(group,refs,clearBlock);
    const candidates=donors.blocked ? [] : [...refs.bays.keys()].filter(location=>!donorBlocks.has(suggestionBlock(location)))
        .map(location=>createDestinationPlan(group,donors,location,refs,'open')).filter(Boolean);
    const openPlans=candidates.filter(option=>!option.shortBy).sort((a,b)=>compareSuggestionDistance(a,b,source));
    return [...anchors.fits,...openPlans,...anchors.short,...candidates.filter(option=>option.shortBy)];
}

function firstOpenConsolidationPlan(group,donors,refs,locations) {
    for (const location of locations) {
        const plan=createDestinationPlan(group,donors,location,refs,'open');
        if (plan) return plan;
    }
    return null;
}

function bestConsolidationSuggestion(group,refs,clearBlock) {
    if (!canRankConsolidationGroup(group,clearBlock)) return {bestPlan:null,shortBy:Infinity};
    const {fits,short}=rankConsolidationAnchors(group,refs,clearBlock);
    let shortBy=Math.min(...short.map(plan=>plan.shortBy));
    let bestPlan=fits[0] ?? null;
    if (bestPlan) return {bestPlan,shortBy};
    const {donorBlocks,donors,source}=prepareOpenConsolidation(group,refs,clearBlock);
    if (donors.blocked) return {bestPlan,shortBy};
    for (const [block,locations] of refs.baysByBlock) {
        if (donorBlocks.has(block)) continue;
        const plan=firstOpenConsolidationPlan(group,donors,refs,locations);
        if (!plan) continue;
        if (plan.shortBy) shortBy=Math.min(shortBy,plan.shortBy);
        else if (!bestPlan || compareSuggestionDistance(plan,bestPlan,source)<0) bestPlan=plan;
    }
    return {bestPlan,shortBy};
}

function describeSuggestionGroup(itemcode,rows,refs,clearBlock) {
    const locations=suggestionLocations(rows);
    const units=locations.reduce((sum,row)=>sum+row.units,0);
    const {value:cpb,source:cpbSource}=refs.cans.get(itemcode) ?? {};
    const ids=new Map(locations.map(row=>[row.location,new Set(row.rows.map(stock=>stock.unique_id))]));
    const {commonname,contsize}=rows[0];
    const group={itemcode,commonname,contsize,locations,ids,units,cpb,cpbSource,beds:cpb>0 ? units/cpb : null};
    const choices=()=>rankSuggestionOptions(group,refs,clearBlock);
    return {...group,...bestConsolidationSuggestion(group,refs,clearBlock),
        choices,get options() {return choices().filter(row=>!row.shortBy);},
        get shortDestinations() {return choices().filter(row=>row.shortBy);}};
}

/** @param {object} input Complete native farm inputs and selected sales-year pool. @returns {object[]} Ranked plans and truthful unavailable reasons. */
function buildConsolidationSuggestions(input) {
    const {stock,pool,appSalesYear,clearBlock=''}=input;
    const refs=buildSuggestionReferences(input);
    return [...groupSuggestionStock(stock,pool,appSalesYear)]
        .filter(([,rows])=>!clearBlock || rows.some(row=>suggestionBlock(row.locationcode)===clearBlock))
        .map(([itemcode,rows])=>describeSuggestionGroup(itemcode,rows,refs,clearBlock));
}

/** @param {object[]} groups Computed plan groups. @param {string} sort Selected sort. @param {string} search Item code or common name. @returns {object[]} Visible ranked groups. */
function filterConsolidationSuggestions(groups,sort,search) {
    const term=search.trim().toLowerCase();
    const comparison={
        beds:(a,b)=>(b.bestPlan?.bedsFreed ?? -1)-(a.bestPlan?.bedsFreed ?? -1),
        wingdings:(a,b)=>(a.bestPlan?.wingdings ?? Number.MAX_VALUE)-(b.bestPlan?.wingdings ?? Number.MAX_VALUE),
        scattered:(a,b)=>b.locations.length-a.locations.length,
        total:(a,b)=>b.units-a.units
    };
    const rank=Object.hasOwn(comparison,sort) ? comparison[sort] : comparison.beds;
    return groups.filter(group=>[group.itemcode,group.commonname].some(value=>String(value ?? '').toLowerCase().includes(term)))
        .sort((a,b)=>rank(a,b) || b.locations.length-a.locations.length
            || b.units-a.units || consolidationLocationOrder.compare(a.itemcode,b.itemcode));
}

let warmedConsolidationPreview;
let consolidationPreviewPorts;
let consolidationHomeFrame;
let prefetchedHomeConsolidationOwner;
const consolidationPreviewStorage='agmetric:consolidation-preview';

/** @param {object[]} groups Candidate group receipt. @returns {boolean} Whether every group fits the signed scope. */
function isConsolidationFitSlice(groups) {
    return Array.isArray(groups) && groups.length<=24 && groups.every(row=>row.farm_code==='10-PH'
        && row.itemcode && row.unique_id && row.locationcode && row.location_count>=2 && row.effective_cpb>0
        && row.units>0 && row.beds_needed>0 && row.available_beds>=row.beds_needed && row.block_alpha && row.block_number);
}

function consolidationPreviewIdentity() {
    if (typeof getSupabaseReadIdentityScope!=='function') return '';
    return getSupabaseReadIdentityScope();
}

function readSavedConsolidationPreview(owner) {
    const revision=typeof getDatasetState==='function' ? getDatasetState('master')?.liveVerifiedRevision : null;
    if (!owner || revision==null || typeof sessionStorage==='undefined') return null;
    try {
        const saved=JSON.parse(sessionStorage.getItem(consolidationPreviewStorage));
        return saved?.owner===owner && saved.farm==='10-PH' && saved.revision===String(revision)
            && Date.now()-saved.checkedAt<15000 && isConsolidationFitSlice(saved.groups) ? saved.groups : null;
    } catch { return null; }
}

function saveConsolidationPreview(owner,{revision,groups}) {
    if (!owner || revision==null || typeof sessionStorage==='undefined') return;
    try {
        const receipt=JSON.stringify({owner,farm:'10-PH',revision:String(revision),groups,checkedAt:Date.now()});
        if (receipt.length<25000) sessionStorage.setItem(consolidationPreviewStorage,receipt);
    } catch { return; }
}

/** @param {Function} read Read the approved preview projection. @param {AbortSignal} signal View lifetime. @param {Function} onPreview Publish scoped fits. @returns {Promise<void>} First preview paint. */
async function showConsolidationPreview(read,signal,onPreview) {
    const owner=consolidationPreviewIdentity();
    const cached=readSavedConsolidationPreview(owner);
    if (cached?.length) onPreview(cached);
    const fresh=takeConsolidationPreview(read,signal).then(preview=>{
        if (signal?.aborted || owner!==consolidationPreviewIdentity()) return;
        saveConsolidationPreview(owner,preview);
        onPreview(preview.groups);
    });
    if (!cached?.length) await fresh;
    else void fresh.catch(error=>{
        if (!signal?.aborted && owner===consolidationPreviewIdentity()) {
            globalThis.GncRuntimeWatchdog?.capture?.(error,{action:'consolidation_preview_refresh'});
        }
    });
    if (typeof requestAnimationFrame==='function' && !document.hidden) {
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    }
}

function warmConsolidationPreview() {
    if (!consolidationPreviewPorts.authorized()) return;
    const owner=getSupabaseReadIdentityScope();
    const prior=warmedConsolidationPreview;
    if (prior?.owner===owner && Date.now()-prior.started<5000) return;
    prior?.controller.abort('view_navigation');
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]);
    const current=()=>consolidationPreviewPorts.authorized() && consolidationPreviewIdentity()===owner;
    const request=consolidationPreviewPorts.read(current,signal).then(preview=>{
        if (!signal.aborted && current()) saveConsolidationPreview(owner,preview);
        return preview;
    },error=>({error}));
    warmedConsolidationPreview={owner,controller,request,started:Date.now()};
}

function syncConsolidationPreviewRoute() {
    const view=document.body.dataset.currentView;
    if (view==='production') return;
    if (view==='department-inventory') return warmConsolidationPreview();
    if (view==='home') scheduleHomeConsolidationSlice();
    warmedConsolidationPreview?.controller.abort('view_navigation');
    warmedConsolidationPreview=null;
}

function warmHomeConsolidationSlice() {
    consolidationHomeFrame=null;
    if (document.body.dataset.currentView!=='home' || !consolidationPreviewPorts.authorized()) return;
    const owner=consolidationPreviewIdentity();
    if (!owner || owner===prefetchedHomeConsolidationOwner) return;
    prefetchedHomeConsolidationOwner=owner;
    warmConsolidationPreview();
}

function scheduleHomeConsolidationSlice() {
    if (consolidationHomeFrame==null && typeof requestAnimationFrame==='function') {
        consolidationHomeFrame=requestAnimationFrame(warmHomeConsolidationSlice);
    }
}

function onConsolidationInventoryIntent(event) {
    if (event.target.closest?.('#home-tile-inventory')) warmConsolidationPreview();
}

/** @param {object} ports Scope check and verified read. @returns {void} Connects bounded route prefetch. */
function installConsolidationPreviewLifecycle(ports) {
    if (!globalThis.document?.body || typeof MutationObserver!=='function') return;
    consolidationPreviewPorts=ports;
    new MutationObserver(syncConsolidationPreviewRoute).observe(document.body,{attributes:true,attributeFilter:['data-current-view']});
    const home=document.getElementById('home-dashboard-grid');
    if (home) new MutationObserver(scheduleHomeConsolidationSlice).observe(home,{childList:true});
    document.body.addEventListener('focusin',onConsolidationInventoryIntent,{passive:true});
    document.body.addEventListener('pointerdown',onConsolidationInventoryIntent,{passive:true,capture:true});
}

async function takeConsolidationPreview(read,signal) {
    const warm=warmedConsolidationPreview;
    warmedConsolidationPreview=null;
    if (warm && warm.owner===getSupabaseReadIdentityScope() && Date.now()-warm.started<5000) {
        signal?.addEventListener('abort',()=>warm.controller.abort(signal.reason),{once:true});
        const preview=await warm.request;
        if (preview.groups) return preview;
    }
    warm?.controller.abort('view_navigation');
    return read(signal);
}

const consolidationPageSize=1000;
const consolidationReadLimit=25000;
const consolidationStockColumns='farm_code,unique_id,itemcode,commonname,contsize,lotcode,locationcode,blockalpha,blocknumber,sales_year,on_hand,season';
const consolidationFitColumns=consolidationStockColumns+',effective_cpb,cpb_source';
const consolidationRelations = {
    carryover: {name:'v_ph_consolidation_carryover',columns:consolidationStockColumns,sort:['locationcode','unique_id']},
    current: {name:'v_ph_consolidation_current_sy',columns:consolidationStockColumns,sort:['locationcode','unique_id']},
    carryoverFit: {name:'v_ph_consolidation_carryover',columns:consolidationFitColumns,sort:['locationcode','unique_id']},
    currentFit: {name:'v_ph_consolidation_current_sy',columns:consolidationFitColumns,sort:['locationcode','unique_id']},
    preview: {name:'v_ph_consolidation_snapshot',columns:'farm_code,consolidation_group_preview',pool:'carryover',sort:[]},
    carryoverPlan: {name:'v_ph_consolidation_carryover',columns:'farm_code,consolidation_compact_plan',sort:[]},
    currentPlan: {name:'v_ph_consolidation_current_sy',columns:'farm_code,consolidation_compact_plan',sort:[]},
    carryoverStarter: {name:'v_ph_consolidation_snapshot',columns:'farm_code,consolidation_starter_plan',pool:'carryover',sort:[]},
    currentStarter: {name:'v_ph_consolidation_snapshot',columns:'farm_code,consolidation_starter_plan',pool:'current',sort:[]},
    capacity: {name:'v_ph_block_bed_occupancy',columns:'farm_code,block_alpha,block_number,total_beds,live_units,occupied_beds,planting_beds,rows_missing_cpb,open_beds,available_beds',sort:['block_alpha','block_number']},
    effectiveCpb: {name:'v_ph_effective_item_cpb',columns:'farm_code,itemcode,effective_cpb,cpb_source',sort:['itemcode']},
    cpb: {name:'ph_item_cans_per_bed',columns:'farm_code,itemcode,cans_per_bed',sort:['itemcode']},
    queue: {name:'ph_consolidation_queue_lines',columns:'farm_code,id,itemcode,lotcode,sales_year,from_locationcode,to_locationcode,requested_qty',sort:['from_locationcode','id']},
    stock: {name:'prod_gnc_effective_inventory',columns:'warehouse_id,unique_id,itemcode,locationcode,ptronhand,wingdingunits',scope:'warehouse_id',sort:['unique_id']},
    locations: {name:'prod_ph_location_beds',columns:'locationcode,permanent_shade,fresh_water,active',scope:null,sort:['locationcode']}
};

/** @returns {boolean} Whether the current native farm can open this workflow. */
function canOpenNativeConsolidation() {
    return document.documentElement.hasAttribute('data-agmetric-shadow') && nativeAuthSessionActive
        && getBloomscapesFarm()==='10-PH' && canViewFieldWorkConsolidation() && !borrowedHelpPreview();
}

function buildConsolidationReadQuery(client,contract,kind,{page,size,block,item,items}) {
    let query=client.from(contract.name).select(contract.columns);
    if (contract.scope!==null) query=query.eq(contract.scope || 'farm_code','10-PH');
    if (contract.pool) query=query.eq('pool',contract.pool);
    if (kind==='queue') query=query.is('completed_at',null);
    if (kind==='stock') query=query.eq('is_drive_row',true);
    if (kind==='locations') query=query.eq('active',true);
    if (kind==='queue' && block) query=query.like('from_locationcode',block+'.%');
    if (kind==='capacity' && block) query=query.eq('block_alpha',block[0]).eq('block_number',block[1]);
    if (kind==='cpb' && item) query=query.eq('itemcode',item);
    if (kind==='effectiveCpb' && items?.length) query=query.in('itemcode',items);
    for (const column of contract.sort) query=query.order(column,{ascending:true});
    return query.range(page*size,(page+1)*size-1);
}

function appendConsolidationPageBatch(output,pages) {
    let ended=false;
    for (const rows of pages) {
        if (ended && rows.length) throw new Error('Consolidation rows changed across the page boundary.');
        output.push(...rows);
        if (output.length>consolidationReadLimit) throw new Error('Consolidation exceeds the workspace read limit.');
        ended=rows.length<consolidationPageSize;
    }
    return ended;
}

async function readCompleteConsolidationRelation(read,kind,signal) {
    const size=consolidationPageSize;
    const output=[];
    const finalPage=consolidationReadLimit/size;
    for (let page=0;page<=finalPage;) {
        const parallel=page>0 && ['current','currentFit','effectiveCpb','stock'].includes(kind);
        const batchSize=kind==='currentFit' ? 6 : 3;
        const count=parallel ? Math.min(batchSize,finalPage-page+1) : 1;
        const batch=Array.from({length:count},(_,index)=>read(kind,{page:page+index,size,signal}));
        if (appendConsolidationPageBatch(output,await Promise.all(batch))) return verifyConsolidationPages(kind,output);
        page+=count;
    }
}

function verifyConsolidationPages(kind,rows) {
    const columns=consolidationRelations[kind].sort;
    const identities=new Set(rows.map(row=>JSON.stringify(columns.map(column=>row[column]))));
    if (identities.size!==rows.length) {
        throw new Error('Consolidation results changed during the read. Refresh to calculate the totals.');
    }
    return rows;
}

async function readConsolidationMovementInputs(collect) {
    const [stockDetails,locations,queue]=await Promise.all([collect('stock'),collect('locations'),collect('queue')]);
    return {stockDetails,locations,queue};
}

async function readConsolidationSuggestionInputs(read,pool,signal,options) {
    const collect=kind=>readCompleteConsolidationRelation(read,kind,signal);
    const {onPreview,complete=false}=options ?? {};
    if (pool==='carryover' && onPreview) await showConsolidationPreview(active=>readConsolidationPreview(read,active),signal,onPreview);
    const plan=await readConsolidationPlan(read,pool,signal,complete);
    if (plan) return completeConsolidationPlanInput(read,plan,signal);
    if (options) return readPagedConsolidationFitInputs(read,collect,pool,signal);
    const [stock,cpb,capacities]=await Promise.all([collect(pool),collect('effectiveCpb'),collect('capacity')]);
    const movement=cpb.length && capacities.some(row=>row.open_beds>0)
        ? await readConsolidationMovementInputs(collect) : {stockDetails:[],locations:[],queue:[]};
    return {stock,cpb,capacities,...movement};
}

async function readQueueCpb(read,queue,known,signal) {
    const codes=[...new Set(queue.map(row=>row.itemcode).filter(Boolean))];
    const missing=codes.filter(code=>!known.has(code));
    for (let start=0;start<missing.length;start+=50) {
        const rows=await read('effectiveCpb',{signal,items:missing.slice(start,start+50)});
        for (const row of rows) known.set(row.itemcode,row);
    }
    return codes.map(code=>known.get(code)).filter(Boolean);
}

async function readConsolidationPreview(read,signal) {
    const [receipt]=await read('preview',{size:1,signal});
    const {groups=[],revision}=receipt?.consolidation_group_preview ?? {};
    if (!isConsolidationFitSlice(groups)) throw new Error('Invalid Consolidation fit receipt.');
    return {groups,revision};
}

installConsolidationPreviewLifecycle({authorized:canOpenNativeConsolidation,
    read:(current,signal)=>createNativeConsolidationService(current).readPreview(signal)});

function formatConsolidationPlanReceipt(plan) {
    const {stock,blocked,capacities,locations,queue}=plan;
    if (![stock,blocked,capacities,locations,queue].every(Array.isArray) || stock.length>12000 || blocked.length>12000
        || queue.length>1000 || locations.length>12000 || capacities.length>1000
        || stock.some(row=>row?.length!==12) || blocked.some(row=>row?.length!==2)
        || capacities.some(row=>row.farm_code!=='10-PH') || queue.some(row=>row.farm_code!=='10-PH')) {
        throw new Error('Invalid Consolidation plan receipt.');
    }
    const rows=stock.map(([unique_id,itemcode,commonname,contsize,lotcode,locationcode,sales_year,on_hand,
        season,effective_cpb,cpb_source,wingdingunits])=>({farm_code:'10-PH',unique_id,itemcode,commonname,contsize,
        lotcode,locationcode,sales_year,on_hand,season,effective_cpb,cpb_source,wingdingunits}));
    const facets={season:plan.seasons,year:plan.years,block:plan.blocks};
    return {stock:rows,blocked,capacities,locations,queue,partial:plan.partial===true,facets};
}

async function readConsolidationPlan(read,pool,signal,complete) {
    const field=complete ? 'consolidation_compact_plan' : 'consolidation_starter_plan';
    const route=pool+(complete ? 'Plan' : 'Starter');
    const [receipt]=await read(route,{size:1,signal});
    const plan=receipt?.[field];
    if (plan && plan.paged!==true) return formatConsolidationPlanReceipt(plan);
    return null;
}

async function readPagedConsolidationFitInputs(read,collect,pool,signal) {
    const kind=pool==='carryover' ? 'carryoverFit' : 'currentFit';
    const [stock,capacities,movement]=await Promise.all([collect(kind),collect('capacity'),readConsolidationMovementInputs(collect)]);
    return completeConsolidationPlanInput(read,{stock,capacities,...movement},signal);
}

async function completeConsolidationPlanInput(read,plan,signal) {
    const {stock,queue}=plan;
    const known=new Map(stock.map(row=>[row.itemcode,row]));
    const queueCpb=await readQueueCpb(read,queue,known,signal);
    return {...plan,queueCpb,cpb:[...queueCpb,...known.values()]};
}

async function completeConsolidation(command,id,block,lines) {
    const result=await command('complete_block_consolidation_v1',{p_command:id,p_block:block,p_lines:lines},'completed');
    if (result.requestId!==id || result.block!==block || result.deliveryState!=='pending'
        || !lines.every(line=>result.line_ids?.includes(line.id))) throw new Error('Completion receipt does not match.');
    return result;
}

function createConsolidationCapacityService({session,verifyOwner,current}) {
    async function perform(operation,signal) {
        const {client,owner}=await session();
        if (!current()) throw new DOMException('Consolidation scope changed','AbortError');
        const result=await operation(client).abortSignal(signal ?? AbortSignal.timeout(12000));
        await verifyOwner(owner);
        if (!current()) throw new DOMException('Consolidation scope changed','AbortError');
        if (result.error) throw new Error(result.error.message || 'Consolidation is temporarily unavailable.');
        return result;
    }

    async function read(kind,{page=0,size=50,block,item,items,signal}={}) {
        const contract=consolidationRelations[kind];
        const snapshot=['preview','carryoverPlan','currentPlan','carryoverStarter','currentStarter'].includes(kind);
        if (!Object.hasOwn(consolidationRelations,kind) || !Number.isSafeInteger(page) || page<0
            || !(snapshot ? page===0 && size===1 : [50,1000].includes(size))) {
            throw new Error('Invalid consolidation page.');
        }
        const {data:rows}=await perform(client=>buildConsolidationReadQuery(client,contract,kind,{page,size,block,item,items}),signal);
        if (!Array.isArray(rows) || rows.length>size || (contract.scope!==null
            && rows.some(row=>row[contract.scope || 'farm_code']!=='10-PH'))) throw new Error('Invalid consolidation read receipt.');
        return rows;
    }

    async function command(route,input,status) {
        const {data:result}=await perform(client=>client.rpc(route,input));
        if (result?.status!==status) throw new Error('Consolidation command did not return a matching receipt.');
        return result;
    }

    return {
        read,
        readPreview:signal=>readConsolidationPreview(read,signal),
        suggestionInputs:(pool,signal,options)=>readConsolidationSuggestionInputs(read,pool,signal,options),
        async dispatch(id,items) {
            const result=await command('dispatch_consolidation_to_queue_v1',{p_command:id,p_items:items},'queued');
            if (result.command_id!==id || result.lines?.length!==items.length) throw new Error('Dispatch receipt does not match.');
            return result;
        },
        complete:(id,block,lines)=>completeConsolidation(command,id,block,lines),
        saveCapacity:(item,block,value)=>command('set_consolidation_capacity_v1',{p_itemcode:item,p_block:block,p_value:value},'saved')
    };
}

/** @param {Function} current Scope fence. @param {object} [ports] Native session and verification ports. @returns {object} Consolidation reads and commands. */
function createNativeConsolidationService(current,ports) {
    const {session,verifyOwner}=ports ?? {session:requireBloomscapesSession,verifyOwner:requireBloomscapesOwner};
    return createConsolidationCapacityService({session,verifyOwner,current});
}

const consolidationUsers = new Set(['dylan_collyge','megan_kelly']);

function canViewFieldWorkConsolidation(effectiveUser = activeConsolidationUser()) {
    if (!consolidationUsers.has(effectiveUser?.username)) return false;
    const level = effectiveUser.field_work_consolidation;
    return level === 'Y' || level === 'FULL_EDIT';
}

function activeConsolidationUser() {
    if (!nativeAuthSessionActive || !nativeAuthProfile?.id || getBloomscapesFarm() !== '10-PH') return null;
    const preview = borrowedHelpPreview();
    if (preview) return {username:preview.username,field_work_consolidation:preview.area_access?.field_work_consolidation};
    if (currentUser !== nativeAuthProfile.username) return null;
    const matrix = resolveUserAccessMatrix(currentUser);
    if (!matrix?.verified || matrix.profile_id !== nativeAuthProfile.id) return null;
    return {username:currentUser,field_work_consolidation:matrix.view_permissions?.field_work_consolidation};
}

function canEditConsolidationUserGrant(username) {
    return consolidationUsers.has(username);
}
