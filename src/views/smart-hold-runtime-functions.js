function renderSmartMoveCapacityShortcut(mode) {
    if (mode !== 'admin' || typeof canViewFieldWorkConsolidation !== 'function' || !canViewFieldWorkConsolidation()) return '';
    return '<button type="button" class="btn-green min-h-[44px]" onclick="return switchView(\'field-work-consolidation\')">Move Options</button>';
}

function renderSmartMoveFilters(model, mode, isAdmin, selectedRep) {
    const repOptions = Array.from(model.repOptions.values()).sort((left, right) => left.localeCompare(right));
    const stateOptions = Array.from(model.stateOptions).sort();
    const plantOptions = [...new Set(model.inventoryFacts.map(fact => fact.group))].sort().map(group => ({ key: group, label: group }));
    const sizeOptions = [...new Set(model.inventoryFacts.map(fact => fact.size))].sort((a,b) => a.localeCompare(b, undefined, { numeric: true }));
    const option = (value, label, selected) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    const adminMoves = [{ value: 'all', label: 'All Moves' }, { value: 'hold', label: 'Hold' }, { value: 'photo', label: 'Photo Bottleneck' }, { value: 'geo', label: 'Geo Surplus' }, { value: 'move-up', label: 'Move Up' }, { value: 'hold-risk', label: 'Hold Risk (GDD)' }, { value: 'shear-guard', label: 'Shear Load Guard' }];
    const reasonTabs = mode === 'admin' ? '<div class="smart-reason-tabs" role="group" aria-label="Reason views">' + adminMoves.map(entry => '<button type="button" aria-pressed="' + (salesIntelligenceFilters.move === entry.value) + '" onclick="return setSalesIntelligenceFilter(\'move\',\'' + entry.value + '\')">' + entry.label + '</button>').join('') + '</div>' : '';
    const repMoves = [{ value: 'all', label: 'All Opportunities' }, { value: 'missed', label: 'Missed Sales' }, { value: 'add-on', label: 'Customer Add-On' }];
    const filtersHtml = `<div class="sales-intelligence-filters">
        <label><span>Sales Rep</span><select onchange="return setSalesIntelligenceFilter('rep',this.value)" ${mode === 'rep' && !isAdmin ? 'disabled' : ''}>${option('', mode === 'rep' ? selectedRep || 'My Territory' : 'All Sales Reps', !salesIntelligenceFilters.rep)}${repOptions.map((rep) => option(rep, rep, normalizeRepMatchToken(salesIntelligenceFilters.rep || (mode === 'rep' ? selectedRep : '')) === normalizeRepMatchToken(rep))).join('')}</select></label>
        <label><span>State / Geography</span><select onchange="return setSalesIntelligenceFilter('state',this.value)">${option('', 'All States', !salesIntelligenceFilters.state)}${stateOptions.map((state) => option(state, state, salesIntelligenceFilters.state === state)).join('')}</select></label>
        <label><span>Plant Group</span><select onchange="return setSalesIntelligenceFilter('plant',this.value)">${option('', 'All Plant Groups', !salesIntelligenceFilters.plant)}${plantOptions.map((entry) => option(entry.key, entry.label, salesIntelligenceFilters.plant === entry.key)).join('')}</select></label>
        <label><span>Container Size</span><select onchange="return setSalesIntelligenceFilter('size',this.value)">${option('','All Sizes',!salesIntelligenceFilters.size)}${sizeOptions.map(size=>option(size,size,salesIntelligenceFilters.size===size)).join('')}</select></label>
        <label class="smart-move-type-filter"><span>Move Type</span><select onchange="return setSalesIntelligenceFilter('move',this.value)">${(mode === 'admin' ? adminMoves : repMoves).map((entry) => option(entry.value, entry.label, salesIntelligenceFilters.move === entry.value)).join('')}</select></label>
        <label><span>Hold Reason</span><select onchange="return setSalesIntelligenceFilter('hold',this.value)">${option('','All Hold Reasons', !salesIntelligenceFilters.hold)}${globalThis.AgDataHoldIntelligence.reasonsFor(fullInventory, getSmartHoldContext().history).map(reason => option(reason,reason,salesIntelligenceFilters.hold === reason)).join('')}</select></label>
        <label><span>Search</span><input aria-label="Search Smart Moves" value="${escapeHtml(salesIntelligenceFilters.search)}" onchange="return setSalesIntelligenceFilter('search',this.value)" placeholder="Item, name or location"></label>
    </div>`;
    return {reasonTabs,filtersHtml};
}

/** @returns {void} Paints Smart Moves from its authorized inventory model. */
export function renderSmartMovesIntelligence() {
    const root = document.getElementById('smart-moves-intelligence-panel');
    if (!root) return;
    warmSalesIntelligenceData();
    if (!salesIntelligenceRequiredDataReady()) {
        setTimeout(syncRequestSalesImpactEntrypoints, 0);
        root.innerHTML = '<section class="sales-intelligence-shell">'+renderSmartMoveCapacityShortcut(getSalesIntelligenceMode())
            +'<div class="sales-intelligence-empty" role="status">Hydrating live inventory, SOC, and reserves values…</div></section>';
        return;
    }
    const model = buildSalesIntelligenceModel();
    const mode = getSalesIntelligenceMode();
    const isAdmin = !!getRoleAccessState().isAdmin;
    const selectedRep = getSalesIntelligenceSelectedRep(model);
    if (!salesIntelligenceFilters.rep && mode === 'rep') salesIntelligenceFilters.rep = selectedRep;
    const repCards = mode === 'rep' ? buildSalesRepIntelligenceCards(model, selectedRep) : null;
    const specialView = mode === 'admin' && ['hold-risk','shear-guard'].includes(salesIntelligenceFilters.move);
    const filteredCards = applyInventoryExcelFilters('smart',(specialView ? buildSmartHoldCards(model) : mode === 'admin' ? model.moveCards : [...repCards.missed, ...repCards.customers]).filter(salesIntelligenceCardMatchesFilters));
    const cards = mode === 'admin' && salesIntelligenceFilters.move === 'all'
        ? prioritizeSalesIntelligenceCards(filteredCards)
        : filteredCards.slice().sort((left, right) => right.value - left.value).slice(0, 30);
    warmSmartHoldContext(cards.map(card => card.row));
    const {reasonTabs,filtersHtml} = renderSmartMoveFilters(model,mode,isAdmin,selectedRep);
    const kpiModel = getFilteredSmartMoveKpis(model, filteredCards);
    const kpis = mode === 'admin' ? `<div class="sales-intelligence-kpi-strip" aria-label="13-Week Live Rolling Position">
        ${renderSalesIntelligenceKpi('F1 OPEN STOCK (27.F1)', kpiModel.totals.f1Units, kpiModel.totals.f1Value, 'DriveAround', model.timestamps.drive, { rowCount: kpiModel.traceRows.f1, context: '<= 27.F1 Open Stock' })}
        ${renderSalesIntelligenceKpi('S1 PULL-FORWARD (27.S1)', kpiModel.totals.s1Units, kpiModel.totals.s1Value, 'DriveAround', model.timestamps.drive, { rowCount: kpiModel.traceRows.s1, context: '27.S1 Available' })}
        ${renderSalesIntelligenceKpi('TRAPPED ON HOLD', kpiModel.totals.trappedUnits, kpiModel.totals.trappedValue, 'DriveAround', model.timestamps.drive, { rowCount: kpiModel.traceRows.trapped, context: 'Hold/Stop inventory across the active horizon' })}
        ${renderSalesIntelligenceKpi('ACTIVE SOC + RESERVES', kpiModel.totals.coverageUnits, kpiModel.totals.coverageValue, kpiModel.coverage.source, Math.max(model.timestamps.soc, model.timestamps.reserves, model.timestamps.drive), { rowCount: kpiModel.traceRows.coverage, context: kpiModel.coverage.context })}
    </div>` : `<div class="sales-intelligence-rep-summary"><strong>${escapeHtml(selectedRep || 'Sales Rep')}</strong><span>${escapeHtml(Array.from(repCards.territoryStates).sort().join(', ') || 'Mapped customer geography')}</span></div>`;
    root.innerHTML = `<section class="sales-intelligence-shell" data-sales-intelligence-mode="${escapeHtml(mode)}"><div class="sales-intelligence-heading"><div><span>Smart Sales & Inventory Move Intelligence</span><h2>${mode === 'admin' ? 'Make the Correct Move' : 'Missed Sales & Geographical Leverage'}</h2><p>Live 13-week rolling position · ${escapeHtml(SALES_INTELLIGENCE_HORIZON.join(' → '))}</p></div><div class="sales-intelligence-mode-toggle"><button type="button" class="${mode === 'admin' ? 'active' : ''}" ${isAdmin ? '' : 'disabled'} onclick="return setSalesIntelligenceMode('admin')">ADMIN / INVENTORY COMMAND</button><button type="button" class="${mode === 'rep' ? 'active' : ''}" onclick="return setSalesIntelligenceMode('rep')">SALES REP VIEW</button></div></div><details class="smart-nursery-lifecycle"><summary>12-stage nursery lifecycle</summary><ol>${globalThis.AgDataHoldIntelligence.nurseryStages.map(stage => '<li>'+escapeHtml(stage.label+' · '+stage.timing)+'</li>').join('')}</ol><p>Clear the whole Location + ItemCode + SaleYear bed before Can Filling. Season Y shift lots are reserved for Planting.</p></details>${reasonTabs}${filtersHtml}${kpis}${specialView ? renderSmartWeatherBar() : ''}
        ${renderSmartMoveCapacityShortcut(mode)}<div class="sales-intelligence-section-title"><strong>${mode === 'admin' ? 'Prioritized Smart Move Cards' : 'MISSED SALES & GEO OPPORTUNITIES · MY CUSTOMERS, RESERVES & OPEN ORDERS'}</strong><span>${cards.length} prioritized</span></div>
        <div class="sales-intelligence-cards">${cards.map((card) => renderSalesIntelligenceCard(card, mode)).join('') || '<div class="sales-intelligence-empty">No verified opportunities match the active filters.</div>'}</div></section>`;
    mountInventoryExcelFilters('smart');
    syncRequestSalesImpactEntrypoints();
}
