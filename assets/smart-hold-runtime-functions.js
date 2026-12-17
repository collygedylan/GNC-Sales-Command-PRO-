const salesMoney=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const salesAmount=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});

/** @param {number|null} value Signed amount. @param {boolean} [currency] Formats dollars. @returns {string} Display value. */
function formatSmartSalesAmount(value,currency=false) {
    return value===null || value===undefined ? '—' : (currency?salesMoney:salesAmount).format(value);
}

/** @param {string} start ISO start date. @returns {object} Exact seven-day date fence. */
function smartSalesWeek(start) {
    const day=new Date(start+'T00:00:00Z');
    if (!Number.isFinite(day.getTime())) throw new Error('Choose the first day of the trip week.');
    day.setUTCDate(day.getUTCDate()+7);
    return {start,end:day.toISOString().slice(0,10)};
}

/** @param {object[]} trips Verified current trip totals. @param {Function} quote Escapes literal labels. @returns {string} Trip cards and drop summaries. */
function renderSmartSalesWeeklyTrips(weekly,quote) {
    const {trips,unbuilt=[]}=Array.isArray(weekly) ? {trips:weekly} : weekly;
    const amount=formatSmartSalesAmount;
    const drop=item=>`<li>Drop ${quote(item.name || '—')} · ${amount(item.weight)} weight · ${amount(item.volume)} volume</li>`;
    const tripMarkup=trips.map(trip=>`<article class="smart-sales-data-card"><h3>Trip ${quote(trip.tripId)}</h3><dl>
      <div><dt>$ Value</dt><dd>${amount(trip.value,true)}</dd></div><div><dt>Freight</dt><dd>${amount(trip.freight,true)}</dd></div>
      <div><dt>Landed</dt><dd>${amount(trip.landed,true)}</dd></div><div><dt>Average discount %</dt><dd>${amount(trip.percentOff)}</dd></div>
      <div><dt>Held</dt><dd>${amount(trip.held)}</dd></div><div><dt>Weight</dt><dd>${amount(trip.weight)}</dd></div>
      <div><dt>Volume</dt><dd>${amount(trip.volume)}</dd></div><div><dt>Checker Copy %</dt><dd>${amount(trip.checkerCopyPct)}</dd></div>
      </dl><ul>${trip.drops.map(drop).join('')}</ul></article>`).join('') || '<p>No current trips in the selected week.</p>';
    const orders=unbuilt.map(row=>[quote(row.order_number || ''),quote(row.itemcode || ''),quote(row.customer_name || '')].join(' · ')
        +' '+renderSmartSalesRestrictionBadge(row,quote)).map(html=>'<li>'+html+'</li>').join('');
    return tripMarkup+(orders ? '<details class="smart-sales-data-card" ontoggle="loadSmartSalesCheckerRestrictions(this)"><summary>Unbuilt Orders</summary><ul>'+orders+'</ul></details>' : '');
}

/** @param {object[]} rows Item matches. @param {string[]} fields Ordered sort keys. @returns {object[]} Sorted item rows. */
function salesFinderRows(rows,fields) {
    const value=(row,key)=>key==='units' ? Number(row.ptronhand) : String(key==='location' ? row.locationcode : row.itemcode);
    const compare=(a,b,key)=>key==='units' ? value(b,key)-value(a,key) : value(a,key).localeCompare(value(b,key),undefined,{numeric:true});
    return rows.slice().sort((a,b)=>compare(a,b,fields[0]) || compare(a,b,fields[1]));
}

/** @param {object[]} rows Priority results. @param {Set} flagged Signed item flags. @returns {string} Results markup. */
function renderSalesFinder(rows,flagged) {
    return rows.map(row=>`<article class="smart-sales-data-card"><strong>${escapeHtml(row.itemcode)}</strong>
      <span>${escapeHtml(row.locationcode)} · ${formatSmartSalesAmount(row.ptronhand)} On Hand</span>
      <button type="button" data-sales-flag="${escapeHtml(row.itemcode)}" aria-pressed="${flagged.has(row.itemcode)}"
        onclick="return flagSmartSalesItem(this)">★ Flag</button></article>`).join('') || '<p>No Priority 1 matches.</p>';
}

function smartSalesOpportunityGroups(rows,key) {
    const groups=new Map();
    for (const row of rows) {
        const value=key(row);
        if (!groups.has(value)) groups.set(value,[]);
        groups.get(value).push(row);
    }
    return groups;
}

function smartSalesOpportunityMembership(facts,rep) {
    const rows=facts.map(fact=>({...fact.row,salesrepname:fact.rep || fact.row?.salesrepname}));
    const match=createSalesRepAttribution(rows,rows);
    const name=String(rep).trim().toUpperCase();
    const selected=['K','KO'].includes(name) ? 'KO' : match.selected(rep);
    if (!selected) return fact=>normalizeRepMatchToken(fact.rep)===normalizeRepMatchToken(rep);
    return fact=>matchesSmartSalesRep(selected,match.resolve({...fact.row,salesrepname:fact.rep || fact.row?.salesrepname}));
}

/** @param {object} model Existing Smart Moves domain model. @param {string} [repName] Exact representative or KO. @returns {object} Authorized opportunity cards. */
function buildSalesRepIntelligenceCards(model, repName = '') {
    const repKey = normalizeRepMatchToken(repName);
    const territoryStates = new Set(model.repTerritories.get(repKey) || []);
    const members=smartSalesOpportunityMembership(model.demandFacts,repName);
    const ownDemand=model.demandFacts.filter(members);
    ownDemand.forEach((fact) => { if (fact.state) territoryStates.add(fact.state); });
    const ownItems = new Set(ownDemand.map((fact) => fact.itemCode).filter(Boolean));
    const missedCards=buildSmartSalesPeerCards(model,ownItems,repName,territoryStates,members);
    const customers=ownDemand.filter(fact=>['SOC','Reserves'].includes(fact.source) && fact.quantity>0);
    const customerGroups=smartSalesOpportunityGroups(customers,fact=>JSON.stringify([fact.customer,fact.consignee,fact.itemCode]));
    const customerCards = [];
    customerGroups.forEach((facts) => {
        const inventory = model.inventoryByItem.get(facts[0].itemCode) || [];
        const openFacts = inventory.filter((fact) => fact.season === 'F1' && (fact.salesYear == null || fact.salesYear <= SALES_INTELLIGENCE_TARGET_YEAR) && fact.openStock > 0);
        if (!openFacts.length) return;
        const representative = openFacts.slice().sort((left, right) => right.openStock - left.openStock)[0];
        const openUnits = openFacts.reduce((sum, fact) => sum + Math.max(0, fact.openStock), 0);
        const demandUnits = facts.reduce((sum, fact) => sum + fact.quantity, 0);
        const units = Math.min(openUnits, Math.max(1, demandUnits));
        customerCards.push({ type: 'add-on', title: 'MY CUSTOMER ADD-ON', itemCode: representative.itemCode, group: representative.group, size: representative.size,
            row: representative.row, units, value: units * representative.listPrice, states: new Set(facts.map((fact) => fact.state).filter(Boolean)), reps: new Set([repName]),
            source: facts.some((fact) => fact.source === 'Reserves') ? 'Reserves + DriveAround' : 'SOC + DriveAround', timestamp: Math.max(representative.timestamp, ...facts.map((fact) => fact.timestamp)),
            customer: `${facts[0].customer}${facts[0].consignee ? ` · ${facts[0].consignee}` : ''}`,
            summary: `${Math.round(openUnits).toLocaleString()} <= 27.F1 Open Stock units can be added to an active ${facts[0].source.toLowerCase()} position.`,
            calculation: `${Math.round(units).toLocaleString()} units × ${formatSalesIntelligenceMoney(representative.listPrice)} = ${formatSalesIntelligenceMoney(units * representative.listPrice)}` });
    });
    return { missed: missedCards.sort((left, right) => right.value - left.value), customers: customerCards.sort((left, right) => right.value - left.value), territoryStates };
}

function buildSmartSalesPeerCards(model,ownItems,repName,territoryStates,members) {
    const missedCards = [];
    const ready=model.inventoryFacts.filter(fact=>fact.season==='F1' && (fact.salesYear==null || fact.salesYear<=SALES_INTELLIGENCE_TARGET_YEAR)
        && fact.available>0 && fact.listPrice>0);
    const itemGroups=smartSalesOpportunityGroups(ready,fact=>JSON.stringify([fact.itemCode,fact.size]));
    itemGroups.forEach((facts) => {
        const representative = facts.slice().sort((left, right) => right.available - left.available)[0];
        if (ownItems.has(representative.itemCode)) return;
        const peerDemand = (model.demandByGroup.get(normalizeRepMatchToken(representative.group)) || []).filter((fact) => !members(fact)
            && (!territoryStates.size || territoryStates.has(fact.state)));
        if (!peerDemand.length && territoryStates.size) return;
        const available = facts.reduce((sum, fact) => sum + Math.max(0, fact.available), 0);
        const peerUnits = peerDemand.reduce((sum, fact) => sum + fact.quantity, 0);
        const units = Math.min(available, Math.max(1, peerUnits || available));
        missedCards.push({ type: 'missed', title: 'MISSED SALES & GEO OPPORTUNITY', itemCode: representative.itemCode, group: representative.group, size: representative.size,
            row: representative.row, units, value: units * representative.listPrice, states: new Set(peerDemand.map((fact) => fact.state).filter(Boolean)), reps: new Set([repName]),
            source: 'DriveAround + SOC / Reserves', timestamp: Math.max(representative.timestamp, ...peerDemand.map((fact) => fact.timestamp), 0),
            summary: `${Math.round(available).toLocaleString()} ready <= 27.F1 units are available; peer customers in ${Array.from(new Set(peerDemand.map((fact) => fact.state).filter(Boolean))).join(', ') || 'the mapped territory'} are buying this plant group.`,
            calculation: `${Math.round(units).toLocaleString()} units × ${formatSalesIntelligenceMoney(representative.listPrice)} = ${formatSalesIntelligenceMoney(units * representative.listPrice)}`,
            status: `${representative.photoReady ? 'Photo ready' : 'Photo needed'} · ${representative.specReady ? 'Spec ready' : 'Spec needed'}` });
    });
    return missedCards;
}

/** @returns {string} Current Park Hill report date. */
function salesWorkspaceDate() {
    return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}

/** @param {object} state Saved finder draft. @returns {string} Finder form. */
function renderSalesWorkspaceFinder(state) {
    return `<form onsubmit="return findSmartSalesPriority(this)"><label>Priority 1 item codes
        <input name="items" value="${escapeHtml(state.draft.items || '')}" placeholder="Up to 20 item codes" required></label>
      <label>Sort by <select name="first"><option value="itemcode">Item Code</option><option value="units">On Hand</option><option value="location">Location</option></select></label>
      <label>Then by <select name="second"><option value="location">Location</option><option value="units">On Hand</option><option value="itemcode">Item Code</option></select></label>
      <button>Find Priority 1</button></form>`;
}

/** @param {HTMLFormElement} form Finder inputs. @param {object} state Current draft. @param {Function} run Signed read launcher.
 * @param {Function} update Shows validation feedback. @returns {boolean} Consumes the form. */
function runSmartSalesPriorityFinder(form,state,run,update) {
    const {items,first,second}=Object.fromEntries(new FormData(form));
    const codes=[...new Set(items.toUpperCase().split(/[\s,]+/).filter(Boolean))];
    state.draft.items=items;
    if (!codes.length || codes.length>20 || codes.some(code=>!/^[A-Z0-9._-]+$/.test(code))) {
        update(state,'Enter up to 20 exact item codes.');
        return false;
    }
    run(async port=>{
        const [rows,flags]=await Promise.all([port.read('stock',{itemcode:codes,priority:'1',is_drive_row:true}),port.read('flags',{itemcode:codes})]);
        state.flagged=new Set(flags.map(row=>row.itemcode));
        return renderSalesFinder(salesFinderRows(rows,[first,second]),state.flagged);
    });
    return false;
}

/** @param {HTMLButtonElement} control Exact item flag. @param {object} state Scoped flags. @param {object} port Signed command owner.
 * @param {Function} current Verifies the visit. @param {Function} update Shows command feedback. @returns {boolean} Consumes the command. */
function flagSmartSalesPriorityItem(control,state,port,current,update) {
    const item=control.dataset.salesFlag;
    if (state.flagged.has(item)) return false;
    control.disabled=true;
    port.flag(item).then(()=>{
        state.flagged.add(item);
        document.querySelectorAll('[data-sales-flag]').forEach(button=>{
            if (button.dataset.salesFlag===item && current()) button.setAttribute('aria-pressed','true');
        });
    },error=>update(state,error.message)).finally(()=>{control.disabled=false;});
    return false;
}

/** @param {object[]} goals Visible period goals. @param {object[]} forecasts Visible forecasts. @param {Function} pace Computes elapsed pacing. @param {string} asOf Reporting day. @returns {string} Goal and forecast rows. */
function renderSmartSalesGoals(goals,forecasts,pace,asOf) {
    const amount=value=>formatSmartSalesAmount(value,true);
    const goalRows=goals.map(row=>{
        const result=pace({start:row.period_start,end:row.period_end,goal:row.goal_amount,provisional:row.is_provisional},asOf);
        return `<article class="smart-sales-data-card"><strong>${row.period_start} to ${row.period_end}</strong>
          <span>Goal ${amount(result?.fullGoal)} · To date ${amount(result?.periodToDate)} · Daily ${amount(result?.dailyGoal)}</span>
          ${row.is_provisional ? '<span>Provisional</span>' : ''}</article>`;
    });
    const forecastRows=forecasts.map(row=>`<article class="smart-sales-data-card"><strong>Week of ${row.week_start}</strong>
       <span>${amount(row.forecast_amount)}${row.is_provisional ? ' · Provisional' : ''}</span></article>`);
    return `<h3>Period goals</h3>${goalRows.join('') || '<p>No period goals in your scope.</p>'}
        <h3>Weekly forecasts</h3>${forecastRows.join('') || '<p>No forecasts in your scope.</p>'}`;
}

/** @param {object} port Signed goals transport. @param {object} input Active goal form. @returns {Promise<string>} Current goals and forecasts. */
async function readSmartSalesGoals(port,input) {
    if (input.mode==='save') {
        if (!input.forecastWeek || input.forecast==='' || !Number.isFinite(Number(input.forecast)) || Number(input.forecast)<0) {
            throw new Error('Enter a forecast and its Monday start date.');
        }
        await port.saveForecast(input.forecastWeek,Number(input.forecast));
    }
    const [goals,forecasts]=await Promise.all([port.read('goals'),port.read('forecasts')]);
    return '<p>Rep Call-Report Forecast <strong data-goal-call-forecast>'+formatSmartSalesAmount(input.callForecast,true)+'</strong></p>'+
        renderSmartSalesGoals(goals,forecasts,port.reportSales,salesWorkspaceDate());
}

/** @param {object|null} summary Latest signed rollup. @returns {string} Executive Smart Sales metrics. */
function renderSmartSalesExecutiveOverview(summary) {
    const metrics=[['Live Pipeline',formatSmartSalesAmount(summary?.pipeline_dollars,true)],
        ['Rep Call-Report Forecast',formatSmartSalesAmount(summary?.forecast_dollars,true)],
        ['Avg Realized Discount',summary?.avg_discount_pct==null?'—':formatSmartSalesAmount(summary.avg_discount_pct)+'%'],
        ['Top Growth States',summary?.growth_states?.join(', ')||'—'],
        ['Supply-Constrained Items',formatSmartSalesAmount(summary?.constrainedItems)]];
    return '<dl class="sales-executive-overview" aria-label="Smart Sales overview">'+metrics.map(([label,value])=>
        '<div><dt>'+label+'</dt><dd>'+escapeHtml(value)+'</dd></div>').join('')+'</dl>';
}

function refreshSmartSalesOverviewDisplay(state) {
    const workspace=document.getElementById('smart-sales-data-workspace');
    const summary=workspace?.querySelector('[data-sales-executive]');
    if (summary) summary.innerHTML=renderSmartSalesExecutiveOverview(state.overview);
    const goals=workspace?.querySelector('[data-goal-call-forecast]');
    if (goals) goals.textContent=formatSmartSalesAmount(state.overview?.forecast_dollars,true);
}

/** @param {object} state Current summary state. @param {object} ports Scoped read and lifetime checks. @param {boolean} force Whether a confirmed write invalidated the summary. @returns {void} Refreshes the executive strip. */
function startSmartSalesOverview(state,ports,force=false) {
    if (!ports.current() || (!force && (state.overviewRead || state.overview?.loaded))) return;
    if (force) state.overviewRead?.abort('view_navigation');
    const controller=new AbortController();
    const port=ports.intelligence(controller.signal);
    if (!port) return;
    state.overviewRead=controller;
    void port.read('overview').then(data=>{
        if (controller.signal.aborted || !ports.current()) return;
        state.overview={...state.overview,...data.rows[0],loaded:true};
        refreshSmartSalesOverviewDisplay(state);
    },error=>{
        if (controller.signal.aborted || !ports.current()) return;
        state.overview={...state.overview,unavailable:error.message};
        refreshSmartSalesOverviewDisplay(state);
    }).finally(()=>{if (state.overviewRead===controller) state.overviewRead=null;});
}

/** @param {object} state Current executive model. @param {object[]} cards Signed Smart Moves. @returns {void} Updates surfaced supply counts. */
function syncSalesSupplyConstrained(state,cards) {
    const items=new Set(cards.filter(card=>{
        const available=card.row?.AVAILABLE ?? card.row?.available;
        return available!=null && available!=='' && Number.isFinite(Number(available)) && Number(available)<=5;
    }).map(card=>card.itemCode).filter(Boolean));
    state.overview={...state.overview,constrainedItems:items.size};
    refreshSmartSalesOverviewDisplay(state);
}

/** @param {object} request Scoped signal, ownership check and status writer.
 * @param {Function} operation Signed read. @param {Function} apply Current result consumer.
 * @returns {Promise<void>} Settled panel update. */
async function runSmartSalesRead(request,operation,apply) {
    const {controller,owned,status}=request;
    status('Loading…');
    try {
        const result=await operation(createSmartSalesPort(owned,controller.signal));
        if (!owned()) return;
        apply(result);
        if (owned()) status('');
    } catch (error) {
        if (!owned()) return;
        status(error?.message || 'Smart Sales could not refresh.');
        controller.abort('read_failed');
    }
}

/** @param {object} state Mounted tab within the signed workspace and view fence.
 * @param {object} input Normalized form filters. @param {boolean} append Continue the demand table.
 * @param {Function} apply Publish both pages together. @returns {Promise<void>} Shared in-flight read. */
function readSmartSalesDemand(state,input,append,apply) {
    const warehouse=getBloomscapesFarm();
    const drill=state.drill;
    const filters=drill ? {...input,state_code:drill,drill:true} : input;
    const offset=append?state.rows.length:0;
    const key=JSON.stringify(['geo',warehouse,drill,append,offset,filters]);
    const current=()=>state.mode==='geo' && state.drill===drill && getBloomscapesFarm()===warehouse;
    return state.panel.read(port=>{
        const geoSummaryPromise=port.intelligence.read('geo',filters,offset);
        const buyerRosterPromise=drill && !append ? port.intelligence.read('roster',filters) : null;
        return Promise.all([geoSummaryPromise,buyerRosterPromise]);
    },apply,{key,current});
}

/** @param {HTMLElement} host Current panel. @param {Function} routeCurrent Signed route and tab fence. @returns {object} Scoped read and write controls. */
function createSmartSalesPanel(host,routeCurrent) {
    let open=true,generation=0,active=null;
    const current=()=>open && host.isConnected && routeCurrent();
    const status=message=>{if(current()) host.querySelector('[data-sales-panel-status]').textContent=message;};
    /** @param {Function} operation Signed read. @param {Function} apply Current result consumer.
     * @param {object} [scope] Optional normalized query key and owner guard.
     * @returns {Promise<void>} Shared work for the active query only. */
    function read(operation,apply,scope) {
        if (!current()) return Promise.resolve();
        if (scope && active?.key===scope.key && active.owned()) return active.promise;
        const token=++generation;
        active?.controller.abort('view_navigation');
        const controller=new AbortController();
        const owned=()=>token===generation && current() && !controller.signal.aborted && (!scope || scope.current());
        const request={key:scope?.key,controller,owned,status};
        active=request;
        request.promise=runSmartSalesRead(request,operation,apply).finally(()=>{
            if (token===generation && active===request) active=null;
        });
        return request.promise;
    }
    function close() {
        open=false;
        active?.controller.abort('view_navigation');
        host.onclick=null;
        host.onsubmit=null;
        host.oninput=null;
        host.onchange=null;
        host.replaceChildren();
    }
    return {current,read,close,status,command:()=>createSmartSalesPort(current).intelligence};
}

/** @param {string} tab Workspace section. @returns {boolean} Whether a dedicated panel owns this tab. */
function salesIntelligenceTab(tab) {
    return tab==='pricing' || tab==='call-geo';
}

function mountSelectedSmartSalesPanel(state,ports) {
    const host=document.querySelector('[data-sales-special-panel]');
    const tab=state.tab;
    if (!host || !salesIntelligenceTab(tab)) return;
    const current=()=>ports.current() && state.tab===tab;
    state.releaseSpecial=tab==='pricing' ? mountSmartSalesCustomerPricing(host,current)
        : mountSmartSalesCallAndGeo(host,current,ports.refreshOverview);
}

/** @param {object} state Current tabs. @param {object} ports Scoped shell callbacks. @param {boolean} explicitMount Active tab changed. @returns {void} Replaces only the retired tab shell. */
function refreshSmartSalesTab(state,ports,explicitMount=false) {
    const node=document.getElementById('smart-sales-data-workspace');
    if (!node || !ports.current()) return;
    if (!explicitMount && salesIntelligenceTab(state.tab) && node.querySelector('[data-sales-special-panel]')) return;
    state.releaseSpecial?.();
    state.releaseSpecial=null;
    node.outerHTML=ports.render();
    mountSelectedSmartSalesPanel(state,ports);
}

/** @param {object} state Active workspace. @param {Function} cancelReport Cancels the current report. @returns {void} Retires the signed tab scope. */
function releaseSmartSalesWorkspace(state,cancelReport) {
    cancelReport();
    state.releaseSpecial?.();
    state.overviewRead?.abort('view_navigation');
    Object.assign(state,{releaseSpecial:null,overviewRead:null,overview:null});
}

/** @param {object} state Active report scope. @param {object} input Selected filters. @returns {string} Cached report identity. */
function smartSalesReportKey(state,input=state.draft) {
    const period=state.tab==='trips' ? input.week || salesWorkspaceDate() : '';
    const item=state.tab==='reserves' ? state.item : '';
    return JSON.stringify([state.tab,period,item,...['master','soc','reserves'].map(getDatasetLoadSignature)]);
}

const pricingMoney=value=>formatSmartSalesAmount(value,true);

function shippedCycleList(rows) {
    return rows.length ? '<ul>'+rows.map(row=>`<li>SY ${row.year} · ${formatSmartSalesAmount(row.units)} shipped</li>`).join('')+'</ul>'
        : '<p>No shipped-cycle totals for this item.</p>';
}

/** @param {object[]} rows Confirmed pre-capture item totals. @returns {string} Separate shipped-cycle evidence. */
function renderSmartSalesShippedCycle(rows) {
    return '<details class="smart-sales-data-card"><summary>Shipped-Cycle Aggregate (Item Totals)</summary>'+shippedCycleList(rows)+'</details>';
}

/** @param {object} row Exact roster choice. @returns {string} Human-readable customer and consignee. */
function smartSalesCustomerLabel(row) {
    return [row.customer_name,row.consignee_name].filter(Boolean).join(' · ');
}

function pricingBuyerFilters(row) {
    return {customer_id:row.customer_id,consignee_id:row.consignee_id||'',sales_rep:row.sales_rep};
}

function priceRosterForm() {
    return '<form data-pricing-filter><label>Customer or consignee <input name="search" type="search" maxlength="120"></label>'+
        '<label data-pricing-rep hidden>Sales Rep <select name="sales_rep"><option value="">All Reps</option></select></label>'+
        '<button type="submit">Search</button></form><div data-pricing-buyers></div>';
}

function priceBuyerMarkup(rows) {
    return rows.map((row,index)=>`<button type="button" data-pricing-buyer="${index}">${escapeHtml(smartSalesCustomerLabel(row))}</button>`).join('')
        || '<p>No customers match this search.</p>';
}

function priceItemMarkup(row,index) {
    return `<article class="smart-sales-data-card"><button type="button" data-pricing-item="${index}">${escapeHtml(row.commonname || row.itemcode)}
        · ${escapeHtml(row.contsize || 'Size unavailable')} · ${escapeHtml(row.itemcode)}</button>
        <span>List ${pricingMoney(row.list_price)} · Customer Median ${pricingMoney(row.median_price)} · Avg Discount
        ${formatSmartSalesAmount(row.avg_discount_pct)}%</span><span>Live SOC ${formatSmartSalesAmount(row.live_units)} units ·
        SOC Archive ${formatSmartSalesAmount(row.archive_units)} units</span></article>`;
}

function mountPricingRoster(state,append=false) {
    const form=state.host.querySelector('[data-pricing-filter]');
    const filters=Object.fromEntries(new form.ownerDocument.defaultView.FormData(form));
    const offset=append ? state.buyers.length : 0;
    void state.panel.read(port=>port.intelligence.read('roster',filters,offset),data=>{
        state.buyers=append ? state.buyers.concat(data.rows) : data.rows;
        state.host.querySelector('[data-pricing-rep]').hidden=!data.can_view_all_reps;
        const markup=priceBuyerMarkup(append?data.rows:state.buyers);
        const list=state.host.querySelector('[data-pricing-buyers]');
        if (append) {
            list.querySelector('[data-pricing-more-buyers]')?.remove();
            list.insertAdjacentHTML('beforeend',priceBuyerMarkup(data.rows).replaceAll(/data-pricing-buyer="(\d+)"/g,(_,index)=>
                'data-pricing-buyer="'+(offset+Number(index))+'"'));
        } else list.innerHTML=markup;
        if (data.rows.length===40) list.insertAdjacentHTML('beforeend','<button type="button" data-pricing-more-buyers>Load more customers</button>');
    });
}

function loadPricingReps(state,select) {
    if (state.repsReady) return;
    void state.panel.read(port=>port.intelligence.read('reps'),data=>{
        state.repsReady=true;
        select.append(...data.rows.map(row=>new Option(row.sales_rep,row.sales_rep)));
    });
}

function mountPricingItems(state,append=false) {
    const search=state.host.querySelector('[data-pricing-item-search]').value.trim();
    const offset=append?state.items.length:0;
    const filters={...pricingBuyerFilters(state.buyer),search};
    void state.panel.read(port=>port.intelligence.read('items',filters,offset),data=>{
        state.items=append?state.items.concat(data.rows):data.rows;
        const list=state.host.querySelector('[data-pricing-items]');
        if (append) list.querySelector('[data-pricing-more-items]')?.remove();
        else list.replaceChildren();
        const markup=data.rows.map((row,index)=>priceItemMarkup(row,index+offset)).join('');
        list.insertAdjacentHTML('beforeend',markup || '<p>No items in this selection.</p>');
        if (data.rows.length===40) list.insertAdjacentHTML('beforeend','<button type="button" data-pricing-more-items>Load more items</button>');
    });
}

function choosePricingBuyer(state,index) {
    const buyer=state.buyers[index];
    if (!buyer) return;
    state.buyer=buyer;
    state.host.querySelector('[data-pricing-detail]').innerHTML=`<h3>${escapeHtml(smartSalesCustomerLabel(buyer))}</h3>
      <form data-pricing-item-filter><label>Search items <input data-pricing-item-search type="search" maxlength="120"
      placeholder="Common name, size or item"></label><button>Search items</button></form><div data-pricing-items></div><div data-pricing-advisor></div>`;
    mountPricingItems(state);
}

function quoteAdvisorMarkup(item) {
    return `<article class="smart-sales-data-card" data-smart-price-advisor><h3>${escapeHtml(item.commonname || item.itemcode)} Price Advisor</h3>
        <dl><div><dt>Customer Median</dt><dd>${pricingMoney(item.median_price)}</dd></div><div><dt>Historical Low</dt><dd>${pricingMoney(item.low_price)}</dd></div></dl>
        <form data-pricing-proposal><label><select name="mode" aria-label="Proposal type"><option value="price">Proposed Price $</option>
          <option value="discount">Proposed Discount %</option></select><input name="amount" aria-label="Proposed value" type="number" min="0" step=".01"></label></form>
        <output data-pricing-verdict aria-live="polite"></output><div class="sales-price-period-tabs">
        <button type="button" data-pricing-period="month" aria-pressed="true">By Month</button>
        <button type="button" data-pricing-period="week" aria-pressed="false">By Week</button></div>
        <div data-pricing-periods></div><div data-pricing-shipped></div></article>`;
}

function paintQuoteProposal(state,form) {
    const item=state.item,coverage=state.coverage;
    if (!item) return;
    const input=new FormData(form),amount=input.get('amount');
    const quote=evaluateSmartSalesQuote({listPrice:item.list_price,customerMedian:item.median_price,customerLow:item.low_price,
        onHand:coverage?.onHand,leftToSell:coverage?.leftToSell,reserves:coverage?.reserves ?? item.open_reserves,
        proposedPrice:input.get('mode')==='price'?amount:null,proposedDiscount:input.get('mode')==='discount'?amount:null});
    const target=state.host.querySelector('[data-pricing-verdict]');
    if (!quote) { target.replaceChildren(); return; }
    const labels={YES:'YES — Approve Price',MAYBE:'MAYBE — Manager Review',NO:'NO — Counter Higher'};
    target.innerHTML=`<strong data-quote-verdict="${quote.verdict}">${labels[quote.verdict]}</strong>
        <span>${escapeHtml(quote.reason)}${quote.counterPrice ? ' Suggested Counter Price '+pricingMoney(quote.counterPrice)+'.' : ''}
        ${quote.gapToMedian>0 ? ' Gap to median '+pricingMoney(quote.gapToMedian)+'.' : ''}
        ${quote.discountHeadroomPct!=null ? ' Headroom '+formatSmartSalesAmount(quote.discountHeadroomPct)+' percentage points.' : ''}</span>`;
}

function paintPricingPeriods(state,periods,mode) {
    const rows=formatSmartSalesPricingPeriods(periods,mode).map(row=>`<li><strong>${escapeHtml(row.period)} · ${row.source}</strong>
      <span>High ${pricingMoney(row.high_price)} · Low ${pricingMoney(row.low_price)} · Median ${pricingMoney(row.median_price)} ·
      Avg Discount ${formatSmartSalesAmount(row.avg_discount_pct)}% · ${formatSmartSalesAmount(row.units)} units</span></li>`);
    state.host.querySelector('[data-pricing-periods]').innerHTML=rows.length?'<ul>'+rows.join('')+'</ul>':'<p>No realized prices for this period.</p>';
}

function loadPricingPeriods(state,mode,withEvidence=false) {
    const filters={...pricingBuyerFilters(state.buyer),itemcode:state.item.itemcode,granularity:mode};
    const tabs=state.host.querySelectorAll('[data-pricing-period]');
    for(const tab of tabs) tab.setAttribute('aria-pressed',String(tab.dataset.pricingPeriod===mode));
    void state.panel.read(async port=>{
        const periods=await port.intelligence.read('periods',filters);
        if (!withEvidence) return {periods};
        const [coverage,shipped]=await Promise.allSettled([port.coverage(state.item.itemcode),port.shipped(state.item.itemcode)]);
        return {periods,coverage,shipped};
    },({periods,coverage,shipped})=>{
        paintPricingPeriods(state,periods.rows,mode);
        if (coverage?.status==='fulfilled') state.coverage=coverage.value;
        if (shipped?.status==='fulfilled') state.host.querySelector('[data-pricing-shipped]').innerHTML=renderSmartSalesShippedCycle(shipped.value);
        paintQuoteProposal(state,state.host.querySelector('[data-pricing-proposal]'));
    });
}

function openPricingItem(state,index) {
    state.item=state.items[index];
    if (!state.item) return;
    state.coverage=null;
    state.host.querySelector('[data-pricing-advisor]').innerHTML=quoteAdvisorMarkup(state.item);
    loadPricingPeriods(state,'month',true);
}

function pricingButton(event,state) {
    const button=event.target.closest('button[type="button"]');
    if (!button) return;
    if (button.dataset.pricingBuyer!==undefined) return choosePricingBuyer(state,Number(button.dataset.pricingBuyer));
    if (button.dataset.pricingItem!==undefined) return openPricingItem(state,Number(button.dataset.pricingItem));
    if (button.dataset.pricingPeriod) return loadPricingPeriods(state,button.dataset.pricingPeriod);
    if (button.hasAttribute('data-pricing-more-buyers')) return mountPricingRoster(state,true);
    if (button.hasAttribute('data-pricing-more-items')) return mountPricingItems(state,true);
}

function pricingSubmit(event,state) {
    const form=event.target;
    event.preventDefault();
    if (form.matches('[data-pricing-filter]')) mountPricingRoster(state);
    if (form.matches('[data-pricing-item-filter]')) mountPricingItems(state);
}

/** @param {HTMLElement} host Current pricing tab. @param {Function} current Route guard. @returns {Function} Releases the tab. */
function mountSmartSalesCustomerPricing(host,current) {
    host.innerHTML=priceRosterForm()+'<div data-pricing-detail></div><p data-sales-panel-status role="status"></p>';
    const state={host,panel:createSmartSalesPanel(host,current),buyers:[],items:[],coverage:null};
    host.onclick=event=>pricingButton(event,state);
    host.onsubmit=event=>pricingSubmit(event,state);
    host.oninput=event=>{if(event.target.form?.matches('[data-pricing-proposal]')) paintQuoteProposal(state,event.target.form);};
    const rep=host.querySelector('[name="sales_rep"]');
    rep.onfocus=()=>loadPricingReps(state,rep);
    rep.onchange=()=>mountPricingRoster(state);
    mountPricingRoster(state);
    return state.panel.close;
}

/** @param {object} row Item price facts. @param {object} card Canonical Smart Move. @returns {string} Price and supply strip. */
function renderSmartSalesMovePriceStrip(row,card) {
    const plant=card.row || {};
    const available=plant.AVAILABLE ?? plant.available;
    const headroom=smartSalesDiscountHeadroom({leftToSell:available,onHand:plant.PTRONHAND ?? plant.ptronhand,
        reserves:row?.open_reserves,aging:card.type==='hold',carryover:card.type==='geo',holdRisk:card.type==='hold-risk'});
    return `<dl data-move-price-strip><div><dt>List Price</dt><dd>${pricingMoney(row?.list_price ?? plant.LISTPRICE ?? plant.listprice)}</dd></div>
      <div><dt>Avg / Median Realized</dt><dd>${pricingMoney(row?.average_price)} / ${pricingMoney(row?.median_price)}</dd></div>
      <div><dt>Historical High / Low</dt><dd>${pricingMoney(row?.high_price)} / ${pricingMoney(row?.low_price)}</dd></div>
      <div><dt>Discount Headroom</dt><dd>${escapeHtml(headroom)}</dd></div></dl>`;
}

/** @param {object} row Physical SOC order line. @param {Function} quote Safe attribute encoder. @returns {string} State restriction placeholder. */
function renderSmartSalesRestrictionBadge(row,quote) {
    const item=String(row.ITEMCODE ?? row.itemcode ?? '').trim().toUpperCase();
    const state=String(row.CONSIGNEESTATE ?? row.consignee_state ?? row.consigneestate ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9._-]{1,100}$/.test(item) || !/^[A-Z]{2}$/.test(state)) return '';
    return `<small hidden data-sales-restriction-item="${quote(item)}" data-sales-restriction-state="${quote(state)}"></small>`;
}

function paintSmartSalesRestrictions(targets,rows) {
    const keys=new Set(rows.map(row=>row.itemcode+'|'+row.state));
    for (const node of targets) {
        const {salesRestrictionItem,salesRestrictionState}=node.dataset;
        const restricted=keys.has(salesRestrictionItem+'|'+salesRestrictionState);
        node.hidden=!restricted;
        node.textContent=restricted ? '🚫 STATE RESTRICTION ('+salesRestrictionState+')' : '';
    }
}

/** @param {HTMLDetailsElement} details Owned Checker Copy disclosure. @returns {void} Starts a signed, bounded restriction lookup. */
function loadSmartSalesCheckerRestrictions(details) {
    if (!details.open || getBloomscapesFarm()!=='10-PH' || !document.documentElement.hasAttribute('data-agmetric-shadow')) return;
    const targets=[...details.querySelectorAll('[data-sales-restriction-item]')];
    if (!targets.length) return;
    const owner=getSupabaseReadIdentityScope(), current=()=>details.open && details.isConnected && getSupabaseReadIdentityScope()===owner;
    const port=createSmartSalesPort(current);
    void readSmartSalesCheckerBatches(port,targets).then(rows=>{
        if (current()) paintSmartSalesRestrictions(targets,rows);
    },error=>{
        if (current()) details.dataset.salesRestrictionRead=error.name==='AbortError' ? 'canceled' : 'unavailable';
    });
}

async function readSmartSalesCheckerBatches(port,targets) {
    const rows=[];
    for (let offset=0;offset<targets.length;offset+=50) {
        const batch=targets.slice(offset,offset+50);
        const items=[...new Set(batch.map(node=>node.dataset.salesRestrictionItem))];
        const states=[...new Set(batch.map(node=>node.dataset.salesRestrictionState))];
        rows.push(...await port.restrictions(items,states));
    }
    return rows;
}

const salesPanelReports=['reports','geo'];
const callReportFields=[
    ['call_date','Call Date','date'],['target_period','Target Ship Week / Month','text'],
    ['forecast_dollars','Forecast $','number'],['forecast_units','Forecast Units','number'],
    ['requested_itemcode','Itemcode','text'],['requested_commonname','Common Name','text'],['requested_contsize','Cont Size','text'],
    ['territory','Territory','text']
];

function salesRole() {
    return nativeAuthProfile?.role || '';
}

function salesRepFilter(filters) {
    return {...filters,sales_rep:smartSalesCallRepFilter(salesRole(),nativeAuthProfile?.username||'',filters.sales_rep)};
}

function canSeeSalesTeam() {
    return smartSalesCallRepFilter(salesRole(),'self','team')==='team';
}

function demandLevelOptions(selected='') {
    return '<option value="">All demand levels</option>'+['HIGH','MODERATE','SOFT'].map(level=>
        `<option value="${level}"${selected===level?' selected':''}>${level.charAt(0)+level.slice(1).toLowerCase()}</option>`).join('');
}

function salesRepInput() {
    return canSeeSalesTeam() ? '<label>Sales Rep <select name="sales_rep"><option value="">All Sales Reps</option></select></label>' : '';
}

function callReportFilter() {
    return '<form data-call-filter>'+salesRepInput()+'<label>State <input name="state_code" maxlength="2"></label>'+
        '<label>Target Period <input name="target_period" maxlength="8"></label><label>Demand <select name="market_demand_level">'+
        demandLevelOptions()+'</select></label><button>Filter reports</button></form>';
}

function geoDemandFilter() {
    return '<form data-geo-filter><label>Common Name <input name="commonname" maxlength="120"></label>'+
        '<label>Itemcode <input name="itemcode" maxlength="80"></label><label>Cont Size <input name="contsize" maxlength="80"></label>'+
        salesRepInput()+'<label>State <input name="state_code" maxlength="2"></label><button>Filter demand</button></form>';
}

function callReportCard(row,index) {
    const owns=row.sales_rep===nativeAuthProfile?.username;
    return `<article class="smart-sales-data-card"><h3>${escapeHtml(smartSalesCustomerLabel(row))}</h3>
      <span>${escapeHtml(row.sales_rep)} · ${escapeHtml(row.target_period)} · ${escapeHtml(row.state_code||'State unavailable')}</span>
      <span>${formatSmartSalesAmount(row.forecast_dollars,true)} forecast · ${formatSmartSalesAmount(row.forecast_units)} units ·
      ${escapeHtml(row.market_demand_level)}</span>${owns?`<button type="button" data-call-edit="${index}">Edit report</button>`:''}</article>`;
}

function readCallAndGeoFilters(state,selector) {
    const form=state.host.querySelector(selector);
    const data=Object.fromEntries(new FormData(form));
    if (data.state_code) data.state_code=data.state_code.trim().toUpperCase();
    if (data.itemcode) data.itemcode=data.itemcode.trim().toUpperCase();
    if (data.target_period) data.target_period=data.target_period.trim().toUpperCase();
    return salesRepFilter(data);
}

function paintCallReportList(state) {
    const list=state.host.querySelector('[data-call-output]');
    list.innerHTML=state.rows.map(callReportCard).join('') || '<p>No call reports match.</p>';
    if (state.more) list.insertAdjacentHTML('beforeend','<button type="button" data-call-more>Load more reports</button>');
}

function readCallReportPage(state,append=false) {
    const filters=readCallAndGeoFilters(state,'[data-call-filter]');
    void state.panel.read(port=>port.intelligence.reports(filters,append?state.rows.length:0),rows=>{
        state.rows=append ? state.rows.concat(rows) : rows;
        state.more=rows.length===40;
        paintCallReportList(state);
    });
}

function callReportEditorFields(row) {
    return callReportFields.map(([key,label,type])=>{
        const numeric=key==='forecast_units'?' min="0" step="1"':key==='forecast_dollars'?' min="0" step=".01"':'';
        const value=row[key] ?? (key==='call_date'?salesWorkspaceDate():'');
        return `<label>${label} <input name="${key}" type="${type}" maxlength="240" value="${escapeHtml(value)}"${numeric}></label>`;
    }).join('');
}

function callReportDialogMarkup(row) {
    const currentOption=row.customer_name?'<option value="existing">'+escapeHtml(smartSalesCustomerLabel(row))+'</option>':'<option value="">Choose a customer</option>';
    return '<form data-call-editor><h3>'+ (row.id?'Edit Call Report':'Log Call Report')+'</h3>'+
        '<p>Sales Rep '+escapeHtml(nativeAuthProfile?.username||'')+'</p><label>Find a customer <input data-call-buyer-search type="search" maxlength="120"></label>'+
        '<button type="button" data-call-buyer-find>Search Customers</button><label>Customer / Consignee <select name="buyer" required>'+
        currentOption+'</select></label><label>State <input name="state_code" maxlength="2" value="'+escapeHtml(row.state_code||'')+'" readonly></label>'+
        callReportEditorFields(row)+'<label>Market Demand <select name="market_demand_level" required>'+
        demandLevelOptions(row.market_demand_level || 'MODERATE').replace('All demand levels','Choose demand level')+'</select></label>'+
        '<label>Competitor Price Note <textarea name="competitor_price_note" maxlength="1200">'+escapeHtml(row.competitor_price_note||'')+'</textarea></label>'+
        '<label>Summary Notes <textarea name="summary_notes" maxlength="3000">'+escapeHtml(row.summary_notes||'')+'</textarea></label>'+
        '<output role="status"></output><button type="submit">Save Call Report</button><button type="button" data-call-close>Cancel</button>'+
        (row.id?'<button type="button" data-call-archive>Archive Report</button>':'')+'</form>';
}

function readCallCustomers(state) {
    const dialog=state.host.querySelector('dialog'),select=dialog.querySelector('[name="buyer"]');
    const search=dialog.querySelector('[data-call-buyer-search]').value.trim();
    void state.panel.read(port=>port.intelligence.read('roster',{search,sales_rep:canSeeSalesTeam()?'':nativeAuthProfile?.username||''}),data=>{
        if (!dialog.open || !select.isConnected) return;
        state.buyers=data.rows;
        select.querySelectorAll('option[data-call-lookup]').forEach(option=>option.remove());
        for (const [index,row] of data.rows.entries()) {
            const option=new Option(smartSalesCustomerLabel(row),String(index));
            option.dataset.callLookup='';
            select.append(option);
        }
    });
}

function openCallEditor(state,row={}) {
    state.editing={row,id:row.id || crypto.randomUUID()};
    const dialog=state.host.querySelector('dialog');
    dialog.innerHTML=callReportDialogMarkup(row);
    dialog.showModal();
    readCallCustomers(state);
}

function selectedCallBuyer(state,selection) {
    return selection==='existing' ? state.editing.row : selection==='' ? null : state.buyers[Number(selection)];
}

async function commitCallEditor(state,archive=false) {
    const dialog=state.host.querySelector('dialog'),form=dialog.querySelector('form');
    if (!state.panel.current() || state.saving || !state.editing || !form) return;
    const input=Object.fromEntries(new FormData(form));
    const buyer=selectedCallBuyer(state,input.buyer);
    if (!buyer && !archive) { form.querySelector('output').textContent='Choose a customer.'; return; }
    const port=state.panel.command(),editing=state.editing;
    state.saving=true;
    form.querySelector('output').textContent='Saving…';
    try {
        if (archive) await port.archive(editing.id);
        else await port.save(editing.id,{...input,customer_name:buyer.customer_name,consignee_name:buyer.consignee_name,state_code:buyer.state_code});
        if (!state.panel.current() || editing!==state.editing) return;
        dialog.close();
        state.onChange();
        readCallReportPage(state);
    } catch (error) {
        if (state.panel.current() && editing===state.editing) form.querySelector('output').textContent=error.message;
    } finally { state.saving=false; }
}

function geographyCell(row,index) {
    const label=row.itemcode ? [row.commonname,row.contsize,row.itemcode].filter(Boolean).join(' · ') : row.state_code;
    const title=row.itemcode ? escapeHtml(label) : `<button type="button" data-geo-state="${index}">${escapeHtml(label)}</button>`;
    return `<tr><th scope="row">${title}</th><td>${formatSmartSalesAmount(row.active_customers)}</td>
       <td>${formatSmartSalesAmount(row.soc_units)} · ${formatSmartSalesAmount(row.soc_dollars,true)}</td>
       <td>${formatSmartSalesAmount(row.reserves_units)}</td><td>${formatSmartSalesAmount(row.forecast_units)}</td>
       <td>${formatSmartSalesAmount(row.avg_realized_price,true)}</td><td>${formatSmartSalesAmount(row.high_price,true)} /
       ${formatSmartSalesAmount(row.low_price,true)}</td><td>${formatSmartSalesAmount(row.avg_discount_pct)}%</td>
       <td>${smartSalesRegionalSignal(row)}</td></tr>`;
}

function paintGeoDemand(state) {
    state.host.querySelector('[data-geo-output]').innerHTML=(state.drill?'<button type="button" data-geo-back>Back to States</button><h3>'+escapeHtml(state.drill)+'</h3>':'')+
        '<div class="sales-geo-table"><table><thead><tr><th>State / Item</th><th>Active Customers</th><th>SOC Units & $</th>'+
        '<th>Reserves Units</th><th>Call Forecast Units</th><th>Avg Realized</th><th>High / Low</th><th>Avg Discount</th><th>Demand</th></tr></thead><tbody>'+
        state.rows.map(geographyCell).join('')+'</tbody></table></div>'+
        (state.drill?'<p>Customers in this state</p><ul>'+state.buyers.map(row=>'<li>'+escapeHtml(smartSalesCustomerLabel(row))+'</li>').join('')+'</ul>':'')+
        (state.more?'<button type="button" data-geo-more>Load more demand</button>':'');
}

/** @param {object} state Mounted tab. @param {boolean} [append] Keep previously loaded rows.
 * @returns {void} Dispatch a single fenced demand update. */
function readGeoPage(state,append=false) {
    const filters=readCallAndGeoFilters(state,'[data-geo-filter]');
    void readSmartSalesDemand(state,filters,append,([data,roster])=>{
        state.rows=append ? state.rows.concat(data.rows) : data.rows;
        state.more=data.rows.length===40;
        if (roster) state.buyers=roster.rows;
        paintGeoDemand(state);
    });
}

function fillCallGeoRepChoices(state,rep) {
    if (rep.options.length>1) return;
    const apply=data=>rep.append(...data.rows.map(row=>new Option(row.sales_rep,row.sales_rep)));
    void state.panel.read(port=>port.intelligence.read('reps'),apply);
}

function selectCallAndGeoMode(state,mode) {
    if (!salesPanelReports.includes(mode)) return;
    state.mode=mode;
    state.rows=[];
    state.buyers=[];
    state.drill='';
    for (const button of state.host.querySelectorAll('[data-call-geo-mode]')) {
        button.setAttribute('aria-pressed',String(button.dataset.callGeoMode===mode));
    }
    const content=state.host.querySelector('[data-call-geo-content]');
    const call=mode==='reports';
    content.innerHTML=call?callReportFilter()+'<button type="button" data-call-new>+ Log Call Report</button><div data-call-output></div><dialog aria-label="Sales Call Report"></dialog>':
        geoDemandFilter()+'<div data-geo-output></div>';
    const rep=content.querySelector('[name="sales_rep"]');
    if (rep) rep.onfocus=()=>fillCallGeoRepChoices(state,rep);
    if (call) readCallReportPage(state);
    else readGeoPage(state);
}

function dispatchCallAndGeoButton(state,button) {
    if (button.dataset.callGeoMode) return selectCallAndGeoMode(state,button.dataset.callGeoMode);
    const actions={
        'call-new':()=>openCallEditor(state),
        'call-edit':()=>openCallEditor(state,state.rows[Number(button.dataset.callEdit)]),
        'call-more':()=>readCallReportPage(state,true),
        'call-close':()=>state.host.querySelector('dialog').close(),
        'call-buyer-find':()=>readCallCustomers(state),
        'call-archive':()=>void commitCallEditor(state,true),
        'geo-state':()=>{state.drill=state.rows[Number(button.dataset.geoState)]?.state_code||'';readGeoPage(state);},
        'geo-back':()=>{state.drill='';readGeoPage(state);},
        'geo-more':()=>readGeoPage(state,true)
    };
    const name=Object.keys(actions).find(key=>button.hasAttribute('data-'+key));
    if (name) actions[name]();
}

/** @param {HTMLElement} host Active call report tab. @param {Function} current Route fence.
 * @param {Function} onChange Invalidates forecast totals after a durable receipt. @returns {Function} Releases the tab. */
function mountSmartSalesCallAndGeo(host,current,onChange) {
    host.innerHTML='<nav aria-label="Sales reports"><button type="button" data-call-geo-mode="reports">Call Reports</button>'+
        '<button type="button" data-call-geo-mode="geo">Geographical Demand</button></nav>'+
        '<p role="status" data-sales-panel-status></p><div data-call-geo-content></div>';
    const state={host,panel:createSmartSalesPanel(host,current),rows:[],buyers:[],onChange};
    host.onclick=event=>{const button=event.target.closest('button[type="button"]');if(button)dispatchCallAndGeoButton(state,button);};
    host.onsubmit=event=>{
        event.preventDefault();
        if (event.target.matches('[data-call-editor]')) return void commitCallEditor(state);
        if (state.mode==='geo') {state.drill='';return readGeoPage(state);}
        return readCallReportPage(state);
    };
    host.onchange=event=>{
        if (event.target.matches('[name="buyer"]')) {
            const buyer=selectedCallBuyer(state,event.target.value);
            event.target.form.querySelector('[name="state_code"]').value=buyer?.state_code||'';
        }
    };
    selectCallAndGeoMode(state,'reports');
    return state.panel.close;
}

/** @param {object} coverage Exact inventory coverage inputs. @param {object} pacing Signed reserve comparisons. @param {Function} quote Safe markup. @returns {string} Oklahoma coverage and physical locations. */
function renderSmartSalesCoverage(coverage,pacing,quote) {
    const metrics=[['On Hand',coverage.onHand],['Inbound',coverage.inbound],
        ['Remaining to Plant',coverage.scheduled],['Unshipped Orders',coverage.openOrders],
        ['Open Reserves',coverage.reserves],['True Oklahoma Left to Sell',coverage.leftToSell],
        ['Long / Short vs SY26',pacing.sy26],['Long / Short vs 3-Year Average',pacing.threeYear],['Long / Short vs 5-Year Average',pacing.fiveYear]];
    const locations=coverage.locations.map(row=>`<li>${quote(row.location || '')} · ${quote(row.lot || '')} · ${formatSmartSalesAmount(row.onHand)} On Hand${row.reentryAt ? ` <strong>Spray REI · ${quote(row.reentryAt)}</strong>` : ''}</li>`).join('');
    return `<article class="smart-sales-data-card"><h3>Reserves & Left to Sell</h3>
      <dl>${metrics.map(([label,value])=>`<div><dt>${label}</dt><dd>${formatSmartSalesAmount(value)}</dd></div>`).join('')}</dl>
      <p>Run-out month ${quote(pacing.runout?.slice(0,7) || '—')} · Next planned date ${quote(pacing.nextReady || '—')}</p>
      ${coverage.missing.length ? `<p>Pending data for ${quote(coverage.missing.join(', '))}.</p>` : ''}
      <ul>${locations}</ul></article>`;
}

const smartSalesKpiDetails=[
    ['f1','DriveAround','<= 27.F1 Open Stock'],['s1','DriveAround','27.S1 Available'],
    ['trapped','DriveAround','Hold/Stop inventory across the active horizon'],['coverage']
];

/** @param {object} model Canonical totals context. @param {object[]} cards Filtered cards. @param {string} mode Inventory or sales mode.
 * @param {string} rep Selected representative. @param {object} repCards Authorized territory cards. @param {string[]} labels KPI labels. @returns {string} Totals or territory. */
function renderSmartSalesMoveKpis(model,cards,mode,rep,repCards,labels) {
    if (mode!=='admin') return '<div class="sales-intelligence-rep-summary"><strong>'+escapeHtml(rep || 'Sales Rep')+
        '</strong><span>'+escapeHtml(Array.from(repCards.territoryStates).sort().join(', ') || 'Mapped customer geography')+'</span></div>';
    const {totals,traceRows,coverage}=getFilteredSmartMoveKpis(model,cards);
    const {drive,soc,reserves}=model.timestamps;
    const entries=smartSalesKpiDetails.map(([key,source,context],index)=>renderSalesIntelligenceKpi(labels[index],
        totals[key+'Units'],totals[key+'Value'],source || coverage.source,key==='coverage' ? Math.max(drive,soc,reserves) : drive,
        {rowCount:traceRows[key],context:context || coverage.context}));
    return '<div class="sales-intelligence-kpi-strip" aria-label="13-Week Live Rolling Position">'+entries.join('')+'</div>';
}

const smartMoveKeys=['master','soc','reserves'];
let smartMovesVisit;

/** @param {HTMLElement} root Active Smart Sales root. @returns {object|null} First-paint owner. */
function currentNativeSmartSalesMoves(root) {
    const visit=smartMovesVisit;
    if (visit?.root!==root || !visit.ports.current()) return null;
    return visit.state.tab==='moves' ? visit : {paintReady:false};
}

function prepareSmartSalesVisit(root,state,ports) {
    if (smartMovesVisit?.root===root && smartMovesVisit.state===state) return smartMovesVisit;
    retireNativeSmartSalesView();
    const visit={root,state,ports,controller:new AbortController(),paintReady:false,read:null,moveRead:null,cards:[],shown:0};
    smartMovesVisit=visit;
    state.tab='moves';
    state.output='';
    state.status='';
    root.innerHTML='<section class="sales-intelligence-shell">'+ports.render()
        +'<div data-smart-sales-moves><p role="status">Preparing live inventory and orders…</p></div></section>';
    afterNavigationPaint('smart-moves',navTransitionSeq,()=>{
        if (visit.controller.signal.aborted) return;
        visit.paintReady=true;
        visit.ports.overview?.();
        if (salesIntelligenceRequiredDataReady()) renderSmartMovesIntelligence();
    });
    return visit;
}

/** @param {HTMLElement} root Active root. @param {object} state Scoped tab state. @param {object} ports Workspace operations. @returns {Promise|undefined} Shared canonical inventory reads. */
function openNativeSmartSalesMoves(root,state,ports) {
    const visit=prepareSmartSalesVisit(root,state,ports);
    if (visit.state.tab!=='moves' || visit.read || salesIntelligenceRequiredDataReady()) return visit.read;
    const missing=smartMoveKeys.filter(key=>!isDatasetLoaded(key,'full'));
    if (!missing.length) return;
    visit.moveRead=new AbortController();
    const signal=AbortSignal.any([visit.controller.signal,visit.moveRead.signal]);
    visit.read=Promise.allSettled(missing.map(key=>ensureDatasetLoaded(key,'full',{signal,preserveRequestedMode:true})))
        .then(()=>{
            if (!signal.aborted && visit.paintReady && salesIntelligenceRequiredDataReady()) renderSmartMovesIntelligence();
        });
    return visit.read;
}

/** @returns {void} Releases only the departed Smart Sales panels and read lifetimes. */
function retireNativeSmartSalesView() {
    if (!smartMovesVisit) return;
    const {root,state,ports,controller}=smartMovesVisit;
    smartMovesVisit=null;
    controller.abort('view_navigation');
    ports.cancel();
    state.output='';
    state.reports.clear();
    root.replaceChildren();
    salesIntelligenceActionRows.clear();
    salesIntelligenceCache={key:'',model:null};
}

function smartSalesMoveSummary(mode,cards) {
    const name=mode==='admin' ? 'Prioritized Smart Move Cards' : 'MISSED SALES & GEO OPPORTUNITIES · MY CUSTOMERS, RESERVES & OPEN ORDERS';
    return '<div class="sales-intelligence-section-title"><strong>'+name+'</strong><span>'+cards.length+' prioritized</span></div>';
}

function smartSalesMoveBody({mode,toolbar,kpis,specialView,cards,reasonTabs},visible) {
    const lifecycle=globalThis.AgDataHoldIntelligence.nurseryStages.map(stage=>'<li>'+escapeHtml(stage.label+' · '+stage.timing)+'</li>').join('');
    const markup=visible.map(card=>renderSalesIntelligenceCard(card,mode)).join('');
    return '<div class="sales-intelligence-heading"><h2>'+(mode==='admin'?'Smart Moves':'Sales Rep Opportunities')+'</h2></div>'+toolbar+
        '<details class="smart-nursery-lifecycle"><summary>12-stage nursery lifecycle</summary><ol>'+lifecycle+'</ol>'+
        '<p>Clear the whole Location + ItemCode + SaleYear bed before Can Filling. Season Y shift lots are reserved for Planting.</p></details>'+
        reasonTabs(mode)+kpis+(specialView?renderSmartWeatherBar():'')+smartSalesMoveSummary(mode,cards)+
        '<div class="sales-intelligence-cards">'+(markup || '<div class="sales-intelligence-empty">No verified opportunities match the active filters.</div>')+'</div>';
}

/** @param {HTMLElement} root Active view. @param {object} results Canonical model projection. @returns {void} Paints the bounded visible slice. */
function paintSmartSalesMoveResults(root,results) {
    const {native,cards,mode}=results;
    const ports=native?.ports ?? results.ports;
    results.toolbar=ports.toolbar({...results,filtersOpen:!!root.querySelector('.smart-sales-filter-drawer[open]'),includeWorkspace:!native});
    results.reasonTabs=ports.reasonTabs;
    if (!native) {
        root.innerHTML='<section class="sales-intelligence-shell" data-sales-intelligence-mode="'+escapeHtml(mode)+'">'+smartSalesMoveBody(results,cards)+'</section>';
        return;
    }
    const target=root.querySelector('[data-smart-sales-moves]');
    if (!target) return;
    const shown=Math.min(native.shown || 20,cards.length);
    Object.assign(native,{cards,shown,mode});
    target.parentElement.dataset.salesIntelligenceMode=mode;
    const mounted=cards.slice(0,shown);
    target.innerHTML=smartSalesMoveBody(results,mounted)+(shown<cards.length
        ? '<button type="button" class="ui-action" onclick="return loadMoreSmartSalesMoves(this)">Load more</button>' : '');
    native.ports.constrained?.(cards);
    mountSmartSalesPriceBatch(native,target.querySelector('.sales-intelligence-cards'),mounted,0);
}

function paintMovePriceBatch(targets,rows) {
    const prices=new Map(rows.map(row=>[row.itemcode,row]));
    for (const [host,card] of targets) {
        if (host.isConnected) host.innerHTML=renderSmartSalesMovePriceStrip(prices.get(card.itemCode),card);
    }
}

function readSmartSalesPriceBatch(visit,port,itemcodes) {
    const key=JSON.stringify(itemcodes.slice().sort());
    const batches=visit.priceBatches ??=new Map();
    if (batches.has(key)) return batches.get(key);
    if (batches.size>=4) batches.delete(batches.keys().next().value);
    const pending=port.read('items',{itemcodes}).catch(error=>{
        if (batches.get(key)===pending) batches.delete(key);
        throw error;
    });
    batches.set(key,pending);
    return pending;
}

function mountSmartSalesPriceBatch(visit,list,cards,offset) {
    if (!visit.ports.pricing || !list || !cards.some(card=>card.itemCode)) return;
    const targets=[];
    for (const [index,card] of cards.entries()) {
        const row=list.children[offset+index];
        if (!row || !card.itemCode) continue;
        const host=row.appendChild(document.createElement('div'));
        host.dataset.movePricing='';
        host.innerHTML=renderSmartSalesMovePriceStrip(null,card);
        targets.push([host,card]);
    }
    visit.priceRead ??=new AbortController();
    const signal=AbortSignal.any([visit.priceRead.signal,visit.controller.signal]);
    const port=visit.ports.pricing(signal);
    if (!port || !targets.length) return;
    const itemcodes=[...new Set(targets.map(([,card])=>card.itemCode))];
    void readSmartSalesPriceBatch(visit,port,itemcodes).then(data=>{
        if (!signal.aborted && visit.ports.current()) paintMovePriceBatch(targets,data.rows);
    },error=>{
        if (signal.aborted || !visit.ports.current()) return;
        for (const [host] of targets) if (host.isConnected) host.title=error.message||'Historical prices unavailable';
    });
}

/** @param {HTMLButtonElement} control Visible results button. @returns {boolean} Consumes the in-place action. */
function loadMoreSmartSalesMoves(control) {
    const visit=smartMovesVisit;
    if (!visit || !visit.ports.current() || !visit.root.contains(control)) return false;
    const next=visit.cards.slice(visit.shown,visit.shown+20);
    const list=control.parentElement.querySelector('.sales-intelligence-cards');
    list.insertAdjacentHTML('beforeend',next.map(card=>renderSalesIntelligenceCard(card,visit.mode)).join(''));
    mountSmartSalesPriceBatch(visit,list,next,visit.shown);
    visit.shown+=next.length;
    if (visit.shown>=visit.cards.length) control.remove();
    return false;
}

/** @param {object} state Selected Smart Sales tab. @returns {void} Releases the hidden Moves results. */
function scopeSmartSalesMoveTab(state) {
    const visit=smartMovesVisit;
    if (visit?.state!==state) return;
    const pane=visit.root.querySelector('[data-smart-sales-moves]');
    if (!pane) return;
    pane.hidden=state.tab!=='moves';
    if (pane.hidden) {
        visit.moveRead?.abort('view_navigation');
        visit.priceRead?.abort('view_navigation');
        Object.assign(visit,{read:null,moveRead:null,priceRead:null,priceBatches:null,cards:[],shown:0});
        salesIntelligenceActionRows.clear();
        salesIntelligenceCache={key:'',model:null};
        pane.replaceChildren();
        return;
    }
    if (!pane.children.length) pane.innerHTML='<p role="status">Preparing live inventory and orders…</p>';
    renderSmartMovesIntelligence();
}

/** @param {object} port Authorized report transport. @param {string} item Exact item code. @returns {Promise<string>} Current reserves and pacing. */
async function readSmartSalesReserveReport(port,item) {
    const [coverage,shipped]=await Promise.all([port.coverage(item),port.shipped(item)]);
    const mean=shipped.length===3 ? shipped.reduce((total,row)=>total+row.units,0)/3 : null;
    const pacing=port.reportReserves(coverage,{asOf:salesWorkspaceDate(),sy26:shipped.find(row=>row.year===26)?.units,threeYear:mean,periods:coverage.periods});
    return renderSmartSalesCoverage(coverage,pacing,escapeHtml);
}

const smartSalesWorkspaceTabs = [['moves','Smart Moves'],['trips','Weekly Trips & Orders'],['goals','Goals & Forecast'],
    ['pricing','Customer Pricing'],['reserves','Reserves & Left to Sell'],['call-geo','Call Reports & Geo Demand']];
let smartSalesWorkspaceState;
function smartSalesIdentity() {
    return getSupabaseReadIdentityScope()+':'+getBloomscapesFarm();
}

function currentSmartSalesWorkspace() {
    const owner=smartSalesIdentity();
    if (smartSalesWorkspaceState?.owner!==owner) {
        smartSalesWorkspaceState={owner,tab:'moves',item:'',draft:{},output:'',status:'',revision:0,saved:[],flagged:new Set(),reports:new Map(),read:null};
    }
    return smartSalesWorkspaceState;
}

function isSmartSalesWorkspaceCurrent(state) {
    return smartSalesWorkspaceState===state && state.owner===smartSalesIdentity() && isViewVisible('smart-moves');
}

function salesWorkspaceForm(state) {
    const d=state.draft;
    if (state.tab==='trips') return `<label>Week starting <input name="week" type="date" value="${escapeHtml(d.week || salesWorkspaceDate())}" required></label>`;
    if (state.tab==='goals') return '<button name="goalMode" value="read">Load goals and forecasts</button>'+
        '<label>Week starting (Monday) <input name="forecastWeek" type="date"></label>'+
        '<label>Forecast <input name="forecast" type="number" min="0" step="0.01"></label><button name="goalMode" value="save">Save forecast</button>';
    return '<label>Item code <input name="item" aria-label="Item code" value="'+escapeHtml(state.item)+'" required></label>';
}

function renderSalesWorkspacePresets(state) {
    return `<form onsubmit="return saveSmartSalesPreset(this)"><label>Saved view name <input name="name" maxlength="100" required></label>
      <button>Save View</button></form><button type="button" onclick="return showSmartSalesPresets()">Saved Views</button>
      ${state.saved.map((row,index)=>`<button type="button" onclick="return applySmartSalesPreset(${index})">${escapeHtml(row.view_name)}</button>`).join('')}`;
}

/** @returns {boolean} Whether the authorized Park Hill workspace owns the route. */
function usesNativeSmartSales() {
    return typeof document!=='undefined' && document.documentElement.hasAttribute('data-agmetric-shadow')
        && nativeAuthSessionActive && getBloomscapesFarm()==='10-PH';
}

function renderSmartSalesDataWorkspace(state) {
    const tabs=smartSalesWorkspaceTabs.map(([key,title])=>`<button type="button" aria-pressed="${state.tab===key}"
      onclick="return selectSmartSalesWorkspace('${key}')">${title}</button>`).join('');
    const view=salesIntelligenceTab(state.tab) ? '<div data-sales-special-panel></div>' : state.tab==='moves' ? '' : `<form onsubmit="return loadSmartSalesWorkspace(this,event)" oninput="rememberSmartSalesWorkspaceInputs(this)">
        ${salesWorkspaceForm(state)}${state.tab==='goals' ? '' : '<button>Load</button>'}</form>`;
    return `<section class="smart-sales-workspace" id="smart-sales-data-workspace" data-tab="${state.tab}">
      <div data-sales-executive>${renderSmartSalesExecutiveOverview(state.overview)}</div><div class="smart-sales-workspace-tabs" aria-label="Smart Sales tabs">${tabs}</div>
      ${view}<details class="smart-sales-workspace-settings"><summary>Priority Finder & Saved Views</summary>
      ${renderSalesWorkspaceFinder(state)}${renderSalesWorkspacePresets(state)}</details>
      <p role="status" data-smart-sales-result-status>${escapeHtml(state.status)}</p><div data-smart-sales-results>${state.output}</div></section>`;
}

function repaintSmartSalesWorkspace(state,explicitMount=false) {
    refreshSmartSalesTab(state,{current:()=>isSmartSalesWorkspaceCurrent(state),
        render:()=>renderSmartSalesDataWorkspace(state),refreshOverview:()=>loadWorkspaceOverview(state,true)},explicitMount);
}

function updateSmartSalesWorkspaceStatus(state,message) {
    state.status=message;
    const panel=document.getElementById('smart-sales-data-workspace');
    if (panel && isSmartSalesWorkspaceCurrent(state)) panel.querySelector('[data-smart-sales-result-status]').textContent=message;
}

function smartSalesWorkspacePort(state,signal) {
    return createSmartSalesPort(()=>isSmartSalesWorkspaceCurrent(state),signal);
}

function loadWorkspaceOverview(state,force=false) {
    startSmartSalesOverview(state,{current:()=>isSmartSalesWorkspaceCurrent(state),
        intelligence:signal=>smartSalesWorkspacePort(state,signal).intelligence},force);
}

function cancelSmartSalesRead(state) {
    state.read?.abort('view_navigation');
    state.read=null;
}

/** @param {HTMLElement} root Active panel. @returns {Promise|undefined} Active native inventory load. */
function warmNativeSmartSalesMoves(root) {
    if (!root || !isViewVisible('smart-moves')) return;
    const state=currentSmartSalesWorkspace();
    return openNativeSmartSalesMoves(root,state,{
        current:()=>isSmartSalesWorkspaceCurrent(state),cancel:()=>releaseSmartSalesWorkspace(state,()=>cancelSmartSalesRead(state)),
        overview:()=>loadWorkspaceOverview(state),constrained:cards=>syncSalesSupplyConstrained(state,cards),
        pricing:signal=>smartSalesWorkspacePort(state,signal).intelligence,
        render:()=>renderSmartSalesDataWorkspace(state),toolbar:renderSmartSalesToolbar,reasonTabs:renderSmartSalesReasonTabs
    });
}

function runSmartSalesReport(state,input) {
    const {tab}=state;
    const key=smartSalesReportKey(state,input);
    runSmartSalesWorkspace(state,async port=>{
        const result=await readSmartSalesReport(port,state,input);
        if (isSmartSalesWorkspaceCurrent(state) && smartSalesReportKey(state)===key) state.reports.set(tab,{key,result});
        return result;
    });
}

/** @param {string} tab Active Smart Sales route. @returns {boolean} Consumes the tab control. */
function selectSmartSalesWorkspace(tab) {
    const state=currentSmartSalesWorkspace();
    if (!smartSalesWorkspaceTabs.some(([key])=>key===tab)) return false;
    const changed=tab!==state.tab;
    if (!changed && salesIntelligenceTab(tab)) return false;
    if (changed) {
        cancelSmartSalesRead(state);
        Object.assign(state,{tab,output:'',status:'',revision:state.revision+1});
    }
    const cached=state.reports.get(tab);
    const reusable=cached?.key===smartSalesReportKey(state);
    if (reusable) state.output=cached.result;
    repaintSmartSalesWorkspace(state,changed);
    if (changed) scopeSmartSalesMoveTab(state);
    if (tab==='goals' && !reusable && !state.read) runSmartSalesReport(state,{});
    return false;
}

/** @param {HTMLFormElement} form Active report form. @returns {void} Records the active form draft. */
function rememberSmartSalesWorkspaceInputs(form) {
    const state=currentSmartSalesWorkspace();
    Object.assign(state.draft,Object.fromEntries(new FormData(form)));
    if (state.draft.item!==undefined) state.item=state.draft.item.trim().toUpperCase();
}

async function runSmartSalesWorkspace(state,operation) {
    cancelSmartSalesRead(state);
    const read=new AbortController();
    state.read=read;
    const revision=++state.revision;
    updateSmartSalesWorkspaceStatus(state,'Loading…');
    try {
        const result=await operation(smartSalesWorkspacePort(state,read.signal));
        if (read.signal.aborted || revision!==state.revision || !isSmartSalesWorkspaceCurrent(state)) return;
        if (typeof result==='string') state.output=result;
        state.status='';
        repaintSmartSalesWorkspace(state);
    } catch (error) {
        if (!read.signal.aborted && revision===state.revision) updateSmartSalesWorkspaceStatus(state,error.message);
    } finally {
        if (state.read===read) state.read=null;
    }
}

async function readSmartSalesReport(port,state,input) {
    if (state.tab==='trips') return renderSmartSalesWeeklyTrips(await port.trips(smartSalesWeek(input.week)),escapeHtml);
    if (state.tab==='goals') return readSmartSalesGoals(port,{...input,callForecast:state.overview?.forecast_dollars});
    const item=state.item;
    if (!/^[A-Z0-9._-]{1,100}$/.test(item)) throw new Error('Enter an exact item code.');
    return readSmartSalesReserveReport(port,item);
}

/** @param {HTMLFormElement} form Active report filters. @param {SubmitEvent} event Clicked command. @returns {boolean} Prevents document navigation. */
function loadSmartSalesWorkspace(form,event) {
    const state=currentSmartSalesWorkspace();
    rememberSmartSalesWorkspaceInputs(form);
    const mode=event.submitter?.value;
    if (mode==='save') state.reports.delete(state.tab);
    runSmartSalesReport(state,{...state.draft,mode});
    return false;
}

/** @param {HTMLFormElement} form Exact items and sort levels. @returns {boolean} Prevents document navigation. */
function findSmartSalesPriority(form) {
    const state=currentSmartSalesWorkspace();
    return runSmartSalesPriorityFinder(form,state,operation=>runSmartSalesWorkspace(state,operation),updateSmartSalesWorkspaceStatus);
}

/** @param {HTMLButtonElement} control Exact item flag. @returns {boolean} Consumes the command. */
function flagSmartSalesItem(control) {
    const state=currentSmartSalesWorkspace();
    return flagSmartSalesPriorityItem(control,state,smartSalesWorkspacePort(state),
        ()=>isSmartSalesWorkspaceCurrent(state),updateSmartSalesWorkspaceStatus);
}

/** @param {HTMLFormElement} form Named preset. @returns {boolean} Prevents document navigation. */
function saveSmartSalesPreset(form) {
    const state=currentSmartSalesWorkspace(),name=String(new FormData(form).get('name') || '').trim();
    if (name) runSmartSalesWorkspace(state,async port=>{
        await port.saveView(name,{tab:state.tab,item:state.item,draft:state.draft});
        state.saved=await port.read('saved');
    });
    return false;
}

/** @returns {boolean} Consumes the saved-view picker. */
function showSmartSalesPresets() {
    const state=currentSmartSalesWorkspace();
    runSmartSalesWorkspace(state,async port=>{state.saved=await port.read('saved');});
    return false;
}

/** @param {number} index Scoped saved-view position. @returns {boolean} Consumes the saved-view command. */
function applySmartSalesPreset(index) {
    const state=currentSmartSalesWorkspace(),saved=state.saved[index]?.settings;
    if (!saved || !smartSalesWorkspaceTabs.some(([key])=>key===saved.tab)) return false;
    Object.assign(state,{item:String(saved.item || ''),draft:saved.draft || {},output:'',status:''});
    return selectSmartSalesWorkspace(saved.tab);
}

const smartSalesAdminMoves = [
    {value:'all',label:'All Moves'},{value:'hold',label:'Hold'},{value:'photo',label:'Photo Bottleneck'},
    {value:'geo',label:'Geo Surplus'},{value:'move-up',label:'Move Up'},{value:'hold-risk',label:'Hold Risk (GDD)'},
    {value:'shear-guard',label:'Shear Load Guard'}
];

/** @param {string} mode Sales or inventory mode. @returns {string} Existing Smart Move reason buttons. */
function renderSmartSalesReasonTabs(mode) {
    return mode === 'admin' ? '<div class="smart-reason-tabs" role="group" aria-label="Reason views">' + smartSalesAdminMoves.map(entry => '<button type="button" aria-pressed="' + (salesIntelligenceFilters.move === entry.value) + '" onclick="return setSalesIntelligenceFilter(\'move\',\'' + entry.value + '\')">' + entry.label + '</button>').join('') + '</div>' : '';
}

function smartSalesFilterControls(model,mode,isAdmin,selectedRep) {
    const repOptions = [...new Set([...model.repOptions.values(),...(isAdmin ? ['KO'] : [])])].sort((left,right)=>left.localeCompare(right));
    const stateOptions = Array.from(model.stateOptions).sort();
    const plantOptions = [...new Set(model.inventoryFacts.map(fact => fact.group))].sort().map(group => ({ key: group, label: group }));
    const sizeOptions = [...new Set(model.inventoryFacts.map(fact => fact.size))].sort((a,b) => a.localeCompare(b, undefined, { numeric: true }));
    const option = (value, label, selected) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;

    const repMoves = [{ value: 'all', label: 'All Opportunities' }, { value: 'missed', label: 'Missed Sales' }, { value: 'add-on', label: 'Customer Add-On' }];
    return `<div class="sales-intelligence-filters">
        <label><span>Sales Rep</span><select onchange="return setSalesIntelligenceFilter('rep',this.value)" ${mode === 'rep' && !isAdmin ? 'disabled' : ''}>${option('', mode === 'rep' ? selectedRep || 'My Territory' : 'All Sales Reps', !salesIntelligenceFilters.rep)}${repOptions.map((rep) => option(rep, rep, normalizeRepMatchToken(salesIntelligenceFilters.rep || (mode === 'rep' ? selectedRep : '')) === normalizeRepMatchToken(rep))).join('')}</select></label>
        <label><span>State / Geography</span><select onchange="return setSalesIntelligenceFilter('state',this.value)">${option('', 'All States', !salesIntelligenceFilters.state)}${stateOptions.map((state) => option(state, state, salesIntelligenceFilters.state === state)).join('')}</select></label>
        <label><span>Plant Group</span><select onchange="return setSalesIntelligenceFilter('plant',this.value)">${option('', 'All Plant Groups', !salesIntelligenceFilters.plant)}${plantOptions.map((entry) => option(entry.key, entry.label, salesIntelligenceFilters.plant === entry.key)).join('')}</select></label>
        <label><span>Container Size</span><select onchange="return setSalesIntelligenceFilter('size',this.value)">${option('','All Sizes',!salesIntelligenceFilters.size)}${sizeOptions.map(size=>option(size,size,salesIntelligenceFilters.size===size)).join('')}</select></label>
        <label class="smart-move-type-filter"><span>Move Type</span><select onchange="return setSalesIntelligenceFilter('move',this.value)">${(mode === 'admin' ? smartSalesAdminMoves : repMoves).map((entry) => option(entry.value, entry.label, salesIntelligenceFilters.move === entry.value)).join('')}</select></label>
        <label><span>Hold Reason</span><select onchange="return setSalesIntelligenceFilter('hold',this.value)">${option('','All Hold Reasons', !salesIntelligenceFilters.hold)}${globalThis.AgDataHoldIntelligence.reasonsFor(fullInventory, getSmartHoldContext().history).map(reason => option(reason,reason,salesIntelligenceFilters.hold === reason)).join('')}</select></label>
        <label><span>Search</span><input aria-label="Search Smart Moves" value="${escapeHtml(salesIntelligenceFilters.search)}" onchange="return setSalesIntelligenceFilter('search',this.value)" placeholder="Item, name or location"></label>
    </div>`;
}

/** @param {object} context Existing filter state and authorized shell mode. @returns {string} Inline modes and filter disclosure. */
function renderSmartSalesToolbar({model,mode,isAdmin,selectedRep,filtersOpen,includeWorkspace=true}) {
    const count = Object.entries(salesIntelligenceFilters).filter(([key,value])=>value && (key!=='move' || value!=='all')).length;
    const controls = smartSalesFilterControls(model,mode,isAdmin,selectedRep);
    const workspace=includeWorkspace && usesNativeSmartSales() ? renderSmartSalesDataWorkspace(currentSmartSalesWorkspace()) : '';
    return workspace+`<div class="smart-sales-toolbar"><div class="sales-intelligence-mode-toggle">
      <button type="button" aria-pressed="${mode==='admin'}" class="${mode==='admin'?'active':''}" ${isAdmin?'':'disabled'} onclick="return setSalesIntelligenceMode('admin')">Smart Moves</button>
      <button type="button" aria-pressed="${mode==='rep'}" class="${mode==='rep'?'active':''}" onclick="return setSalesIntelligenceMode('rep')">Sales Rep</button>
      </div><details class="smart-sales-filter-drawer"${filtersOpen?' open':''}><summary>Filters (${count}) ▾</summary>
      ${controls}</details></div>`;
}

/** @param {object} model @param {Array<object>} cards @returns {object} */
function getFilteredSmartMoveKpis(model, cards) {
            if (!['rep','state','plant','size','hold','search'].some(key=>salesIntelligenceFilters[key]) && salesIntelligenceFilters.move==='all') return model;
            const groups=new Set(cards.map(card=>globalThis.AgDataHoldIntelligence.wholeGroupKey(card.row)));
            const facts=model.inventoryFacts.filter(fact=>groups.has(globalThis.AgDataHoldIntelligence.wholeGroupKey(fact.row)));
            const f1=facts.filter(f=>f.season==='F1'&&(f.salesYear==null||f.salesYear<=SALES_INTELLIGENCE_TARGET_YEAR)),s1=facts.filter(f=>f.season==='S1'&&f.salesYear===SALES_INTELLIGENCE_TARGET_YEAR),held=facts.filter(f=>f.hold);
            const items=new Set(facts.map(f=>f.itemCode));
            const demand=model.demandFacts.filter(f=>items.has(f.itemCode)&&(!salesIntelligenceFilters.state||f.state===salesIntelligenceFilters.state)&&(!salesIntelligenceFilters.rep||normalizeRepMatchToken(f.rep)===normalizeRepMatchToken(salesIntelligenceFilters.rep)));
            const coverage=buildSalesIntelligenceCoverage(demand,facts,{socLoaded:isDatasetLoaded('soc','full'),reservesLoaded:isDatasetLoaded('reserves','full')});
            const sum=(rows,qty,value=false)=>rows.reduce((n,f)=>n+Math.max(0,f[qty])*(value?f.listPrice:1),0);
            return {...model,coverage,traceRows:{f1:f1.length,s1:s1.length,trapped:held.length,coverage:coverage.rowCount},totals:{f1Units:sum(f1,'openStock'),f1Value:sum(f1,'openStock',true),s1Units:sum(s1,'available'),s1Value:sum(s1,'available',true),trappedUnits:sum(held,'onHand'),trappedValue:sum(held,'onHand',true),coverageUnits:coverage.units,coverageValue:coverage.value}};
        }

/** @param {string} table @param {string} query @param {number} maxRows @returns {Promise<Array<object>>} */
async function fetchSmartHoldBoundedRows(table, query, maxRows) {
            const firstLimit=Math.min(1000,maxRows),first=(await fetchSupabaseRowsPage(table,query,firstLimit,0)).rows;
            if(first.length<firstLimit||maxRows<=firstLimit)return first;
            const second=(await fetchSupabaseRowsPage(table,query,maxRows-firstLimit,firstLimit)).rows;
            return first.concat(second).slice(0,maxRows);
        }

async function fetchSmartHoldContextDirect(itemcodes) {
            const scope='&itemcode=in.('+itemcodes.map(encodeURIComponent).join(',')+')';
            const specs=[['summaries','ph_hold_stop_itemcode_summaries','select=*'+scope+'&order=unique_id.asc',30],['cycles','ph_hold_stop_itemcode_cycles','select=*'+scope+'&order=episode_start_date.desc,unique_id.desc',1500],['releases','ph_hold_release_cycles','select=*'+scope+'&order=hold_started_on.desc,unique_id.desc',1500],['profiles','ph_hold_learning_profiles','select=*'+scope+'&order=unique_id.asc',1500],['observations','ph_drive_around_report_rows_snapshot_v3039','select=unique_id,file_id,file_name,report_date,itemcode,locationcode,lotcode,holdstopcode,holdstopreason,hold_reason_category,holdstopbegindate,hsreasonbegin,itemspec,locationnote'+scope+'&order=report_date.desc,unique_id.desc',1500],['weather','ph_weather_daily','select=date,temperature_high_f,temperature_low_f&station_key=eq.park_hill_ok&order=date.desc',90],['docks','ph_dock_trip_status','select=tripnumber,dock_num,status&order=tripnumber.asc',500]];
            const reads=await Promise.allSettled(specs.map(([,table,query,limit])=>fetchSmartHoldBoundedRows(table,query,limit)));
            return {ok:true,history:[],partial:reads.some(r=>r.status!=='fulfilled'),...Object.fromEntries(specs.map(([key],i)=>[key,reads[i].status==='fulfilled'?reads[i].value:[]]))};
        }

async function readProductionHoldPage(client, table, filters, limit, signal) {
    let read = client.from(table).select(filters.columns || '*');
    if (filters.codes) read = read.in('itemcode', filters.codes);
    else read = read.eq('station_key', 'park_hill_ok');
    read = read.order(filters.order, {ascending:filters.ascending});
    if (filters.order !== 'unique_id') read = read.order('unique_id');
    const first = bloomscapesData(await read.range(0, Math.min(999, limit - 1)).abortSignal(signal));
    if (limit <= 1000 || first.length < 1000) return first;
    const second = bloomscapesData(await read.range(1000, limit - 1).abortSignal(signal));
    return first.concat(second);
}

async function fetchProductionSmartHoldContext(codes) {
    const {client,owner} = await requireBloomscapesSession();
    const signal = AbortSignal.timeout(8000);
    const identity = {codes,order:'unique_id',ascending:true};
    const specs = [
        ['summaries','ph_hold_stop_itemcode_summaries',identity,30],
        ['cycles','ph_hold_stop_itemcode_cycles',{codes,order:'episode_start_date',ascending:false},1500],
        ['profiles','ph_hold_learning_profiles',identity,1500],
        ['observations','ph_drive_around_report_rows_snapshot_v3039',{codes,order:'report_date',ascending:false,
            columns:'unique_id,file_id,file_name,report_date,itemcode,locationcode,lotcode,holdstopcode,holdstopreason,hold_reason_category,holdstopbegindate,hsreasonbegin,itemspec,locationnote'},1500],
        ['weather','ph_weather_daily',{order:'date',ascending:false,columns:'date,temperature_high_f,temperature_low_f'},90]
    ];
    const reads = await Promise.allSettled(specs.map(([,table,filters,limit]) => readProductionHoldPage(client,table,filters,limit,signal)));
    await requireBloomscapesOwner(owner);
    const result = Object.fromEntries(specs.map(([key],index) => [key,reads[index].value || []]));
    return {...result,ok:true,partial:reads.some(read => read.status === 'rejected')};
}

/** @returns {object} */
function getSmartHoldContext() {
            const owner = getSupabaseReadIdentityScope();
            if (smartHoldContext.owner !== owner) smartHoldContext = { owner, history: [], docks: [], key: '', pending: null, requested: '', weatherAt: 0 };
            return smartHoldContext;
        }

/** @param {Array<object>} [rows] @returns {void} */
function warmSmartHoldContext(rows = []) {
            const context = getSmartHoldContext(), H = globalThis.AgDataHoldIntelligence;
            if (!H || !currentUser || document.hidden) return;
            const production = document.documentElement.hasAttribute('data-agmetric-shadow') && nativeAuthSessionActive;
            if (!production && globalThis.GncBloomscapesEnvironment?.projectRef==='kzrnyjsosryejjejliii'
                && typeof nativeAuthSessionActive!=='undefined' && nativeAuthSessionActive) {
                context.partial=true;
                return;
            }
            const repaint = () => { if (context !== getSmartHoldContext()) return; if (isViewVisible('smart-moves')) renderSmartMovesIntelligence(); if (isViewVisible('shear-list')) renderShearList(); if (isViewVisible('weather-hold')) renderWeatherHold(); };
            if (!production && Date.now() - context.weatherAt > 3600000) { context.weatherAt = Date.now(); H.refreshWeather().then(repaint); }
            context.loadedCodes ||= new Set();
            const wanted = [...new Set(rows.map(row => getSalesIntelligenceItemCode(row)).filter(Boolean))].sort();
            const itemcodes = wanted.filter(code => !context.loadedCodes.has(code)).slice(0,30);
            if (!itemcodes.length || context.pending || Date.now() < (context.retryAfter || 0)) return;
            const owner = context.owner;
            const request = production ? fetchProductionSmartHoldContext(itemcodes)
                : postAppFunctionJson(APP_API_FUNCTION_URL, { action:'smart_hold_context',itemcodes }, {timeoutMs:12000,label:'Hold history'})
                    .then(async result => { if(result?.ok && result.enabled!==false && result.partial) { const direct=await fetchSmartHoldContextDirect(itemcodes); return {...direct,history:result.history||[]}; } return result; },()=>fetchSmartHoldContextDirect(itemcodes));
            context.pending = request
                .then(result => {
                    if (context !== getSmartHoldContext() || owner !== context.owner || !result?.ok || result.enabled === false) return;
                    if (result.partial) { context.partial=true; context.retryAfter=Date.now()+30000; }
                    const scope=new Set(itemcodes); context.history=[...context.history.filter(row=>!scope.has(String(row.itemcode||'').toUpperCase())),...H.historicalModels(result)];
                    context.docks=result.docks||context.docks; H.setWeather(result.weather||[]); if(!result.partial)itemcodes.forEach(code=>context.loadedCodes.add(code));
                    context.partial=!!result.partial; context.key=[...context.loadedCodes].sort().join('|'); repaint();
                }).catch(()=>{context.partial=true;context.retryAfter=Date.now()+30000;})
                .finally(()=>{context.pending=null;if(context===getSmartHoldContext() && !context.partial && wanted.some(code=>!context.loadedCodes.has(code)))warmSmartHoldContext(rows);});
        }

function getSmartShearGuard(row) {
            const H = globalThis.AgDataHoldIntelligence, context = getSmartHoldContext();
            if (!H) return { conflict: false };
            const indexKey = [getDatasetLoadSignature('soc'), getDatasetLoadSignature('reserves'), context.key].join('|');
            if (context.indexKey !== indexKey) { context.indexKey = indexKey; context.loadIndex = H.buildLoadIndex(socInventory, reservesInventory, context.docks); }
            return H.shearGuard(row, context.loadIndex, H.getWeather(), context.history, fullInventory);
        }

/** @returns {string} */
function renderSmartWeatherBar() {
            const H = globalThis.AgDataHoldIntelligence, weather = H.getWeather(), today = H.today(), day = H.weatherDay(today, weather);
            return '<div class="smart-weather-bar"><span>Today’s Temp: <b>' + day.high + '°F / ' + day.low + '°F</b></span><span>Today’s GDD Gain: <b>+' + H.dailyGdd(day.high, day.low).toFixed(1) + ' GDD</b></span><span>7-Day Forecast GDD: <b>+' + H.sumGdd(today, H.addDays(today, 7), weather) + '</b></span><span>14-Day Forecast GDD: <b>+' + H.sumGdd(today, H.addDays(today, 14), weather) + '</b></span><small>Park Hill, OK · ' + escapeHtml(day.source) + ' · max(0, (High + Low − 50) / 2) · <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather by Open-Meteo</a></small></div>';
        }

/** @param {object} row @param {string} [reason] @returns {string} */
function renderSmartHoldMetrics(row, reason = '') {
            const H = globalThis.AgDataHoldIntelligence, risk = H.holdRisk(row, H.getWeather(), getSmartHoldContext().history, H.today(), reason);
            return '<div class="smart-hold-metrics"><div><small>Hold Reason</small><b>' + escapeHtml(risk.exact || 'No recorded holdreason') + '</b></div><div><small>GDD Until ON HOLD</small><b>' + (risk.held ? 'CURRENTLY ON HOLD' : risk.onRemaining == null ? 'History unavailable' : risk.onRemaining + ' GDD · ' + (risk.onDate || 'Forecast unavailable')) + '</b></div><div><small>GDD Until OFF HOLD</small><b>' + (risk.offRemaining == null ? 'History unavailable' : risk.offRemaining + ' GDD · ' + (risk.offDate || 'Forecast unavailable')) + '</b></div><small class="smart-estimate">' + escapeHtml(risk.basis) + ' · ' + risk.sampleCount + ' completed cycles. Hold release requires field review; cleanup, treatment and cold holds are not resolved by heat alone.</small></div>';
        }

function smartShearGuardMessage(guard) {
            return 'Outbound Load Commitment: ' + guard.orders + ' Active Order(s) · ' + guard.qty + ' Units · Earliest Load Plan Start: ' + (guard.shipDate || 'Date unconfirmed') + '\nSOC / Dock Load: ' + guard.loads.map(load => load.source + ' ' + (load.order || load.trip) + (load.dock ? ' · Dock ' + load.dock : '')).join(', ') + '\nGDD Before Shear Hold: ' + (guard.onRemaining ?? 'History unavailable') + ' GDD | GDD to Come Off Sheared Hold: ' + (guard.recovery ?? 'History unavailable') + ' GDD | Forecast GDD Before Load Ships: ' + guard.forecast + ' GDD (Short by ' + guard.deficit + ' GDD!)\nProjected Off-Hold Date If Sheared Today: ~' + (guard.offDate || 'History unavailable') + '\nDO NOT SHEAR THIS LOCATION BEFORE LOAD SHIPS — Ship ' + guard.qty + ' units first' + (guard.alternatives.length ? ' (or confirm unsheared alternate location ' + guard.alternatives.join(', ') + ')' : '') + ', then shear!\n' + guard.scope + ' · Planning estimate; confirm field recovery.';
        }

/** @param {object} row @returns {string} */
function renderSmartShearGuard(row) {
            const guard = getSmartShearGuard(row);
            return guard.conflict ? '<aside class="smart-shear-alert" role="note"><strong>🛑 DO NOT SHEAR — GOING OUT ON LOAD</strong><p>' + escapeHtml(smartShearGuardMessage(guard)).replace(/\n/g, '<br>') + '</p></aside>' : '';
        }

/** @param {Array<object>} rows @returns {Promise<boolean>} */
async function confirmSmartShearLoadGuard(rows) {
            warmSalesIntelligenceData();
            warmSmartHoldContext(rows);
            const guards = rows.map(getSmartShearGuard).filter(guard => guard.conflict);
            if (!guards.length && !getSmartHoldContext().partial && rows.every(row=>getSmartHoldContext().loadedCodes?.has(getSalesIntelligenceItemCode(row))) && isDatasetLoaded('soc', 'full') && isDatasetLoaded('reserves', 'full')) return true;
            return showAppConfirm(guards.length ? guards.map(smartShearGuardMessage).join('\n\n') : 'Outbound commitments are still refreshing. Confirm the load plan with the crew before shearing.', { title: guards.length ? '🛑 DO NOT SHEAR — GOING OUT ON LOAD' : 'Verify Outbound Load Plan', confirmLabel: 'I reviewed the load conflict — Continue', tone: 'danger' });
        }

/** @param {object} model @returns {*} */
function buildSmartHoldCards(model) {
            const H = globalThis.AgDataHoldIntelligence;
            const type = salesIntelligenceFilters.move;
            return model.inventoryFacts.filter(fact => fact.onHand > 0).filter(fact => type !== 'shear-guard' || getSmartShearGuard(fact.row).conflict).map(fact => {
                const demand = model.demandByItem.get(fact.itemCode) || [];
                return { ...fact, type, title: type === 'shear-guard' ? 'SHEAR LOAD GUARD' : 'HOLD RISK (GDD)', value: fact.onHand * fact.listPrice, units: fact.onHand, states: new Set(demand.map(d=>d.state).filter(Boolean)), reps: new Set(demand.map(d=>d.rep).filter(Boolean)), source: 'DriveAround + SOC / Reserves', summary: H.holdReason(fact.row).exact + ' · ' + (H.field(fact.row,'locationcode') || 'Location unconfirmed') + ' · ' + H.field(fact.row,'lotcode'), rowCount: 1 };
            });
        }
