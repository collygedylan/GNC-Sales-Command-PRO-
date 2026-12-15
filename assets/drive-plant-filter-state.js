function drivePlantDimensionKey(mode, selection, search) {
    return [mode, mode === 'all' ? null : [...selection].sort(), search];
}

/** @param {Array<object>} baseItems @returns {string} */
function getDrivePlantFilterScopeKey(baseItems) {
    const source = baseItems === driveBaseFilterCacheItems || baseItems === drivePlantFilterItemsCache
        ? driveBaseFilterCacheKey : activeDriveTab;
    return JSON.stringify([getInventoryExcelState('drive').revision, String(driveBaseFilterCacheKey || ''),
        getInventoryExcelState('drive').owner,source,baseItems.length,inventoryActiveSeason(),
        drivePlantDimensionKey(driveGenusSelectionMode,selectedDriveGenusNames,driveGenusSearchTerm),
        drivePlantDimensionKey(driveContSizeSelectionMode,selectedDriveContSizes,driveContSizeSearchTerm),
        drivePlantDimensionKey(driveLocationSelectionMode,selectedDriveLocationCodes,driveLocationSearchTerm),
        drivePlantDimensionKey(driveLotSelectionMode,selectedDriveLotCodes,driveLotSearchTerm)]);
}

/** @param {Array<object>} items @returns {object} */
function buildDrivePlantOptionLists(items) {
    const genus=new Set(), size=new Set(), location=new Set(), lot=new Set();
    for (const item of items) {
        genus.add(getDrivePlantGenusValue(item));
        size.add(getDrivePlantContSize(item));
        location.add(getDrivePlantLocationCode(item));
        lot.add(getDrivePlantLotCode(item));
    }
    const compare = new Intl.Collator().compare;
    return {
        genus:[...genus].sort((a,b)=>compare(String(a),String(b))),
        size:[...size].filter(Boolean).sort(compareDrivePlantContSize),
        location:[...location].filter(Boolean).sort(compareLocationCodeValues),
        lot:[...lot].filter(Boolean)
    };
}

/** @param {Array<object>} inventory @returns {object} */
function prepareBloomscapesDriveProjection(inventory) {
    const rows = buildDriveModeRows(inventory);
    const assignedFields=buildDriveColumnFilterFields(rows,true);
    const fields=assignedFields.filter(field=>field.key!=='ASSIGNEDTO');
    return {rows,names:buildDriveCommonNameGroups(rows),options:buildDrivePlantOptionLists(rows),fields,assignedFields};
}

function getDrivePlantOptionLists(items) {
    const prepared = preparedDriveProjection();
    return getCanonicalDriveProjection(items, 'plant-options', () => matchesPreparedDriveRows(items, prepared) ? prepared.options : buildDrivePlantOptionLists(items));
}

function filteredDrivePlantOptions(options,term) {
    const value = String(term || '').trim().toLowerCase();
    return value ? options.filter(option=>doesExcelFilterSearchMatchStart(option,value)) : options;
}

/** @param {object} options Prepared inventory choices. @returns {object} Selection state with live lot order. */
function getDrivePlantSelections(options) {
    return {
        genus:syncDriveGenusSelectionState(options.genus),size:syncDriveContSizeSelectionState(options.size),
        location:syncDriveLocationSelectionState(options.location),lot:syncDriveLotSelectionState(options.lot.toSorted(inventoryBucketComparator()))
    };
}

function isCompleteDrivePlantSelection(selection) {
    return selection.options.length > 0 && selection.selected.size === selection.options.length;
}

function filterDrivePlantRows(items,state) {
    const genus = isCompleteDrivePlantSelection(state.genus) ? null : state.genus.selected;
    const size = isCompleteDrivePlantSelection(state.size) ? null : state.size.selected;
    const location = isCompleteDrivePlantSelection(state.location) ? null : state.location.selected;
    const lot = isCompleteDrivePlantSelection(state.lot) ? null : state.lot.selected;
    if (!genus && !size && !location && !lot) return items;
    const filtered = items.filter(item=>(!genus || genus.has(getDrivePlantGenusValue(item)))
        && (!size || size.has(getDrivePlantContSize(item))) && (!location || location.has(getDrivePlantLocationCode(item)))
        && (!lot || lot.has(getDrivePlantLotCode(item))));
    return filtered.length===items.length ? items : filtered;
}

function createDrivePlantFilterModel(baseItems,state) {
    const genusAllSelected=isCompleteDrivePlantSelection(state.genus),contSizeAllSelected=isCompleteDrivePlantSelection(state.size);
    const locationAllSelected=isCompleteDrivePlantSelection(state.location),lotAllSelected=isCompleteDrivePlantSelection(state.lot);
    return {
        baseItems,filteredItems:filterDrivePlantRows(baseItems,state),
        genusOptions:state.genus.options,filteredGenusOptions:filteredDrivePlantOptions(state.genus.options,driveGenusSearchTerm),
        sizeOptions:state.size.options,filteredSizeOptions:filteredDrivePlantOptions(state.size.options,driveContSizeSearchTerm),
        locationOptions:state.location.options,filteredLocationOptions:filteredDrivePlantOptions(state.location.options,driveLocationSearchTerm),
        lotOptions:state.lot.options,filteredLotOptions:filteredDrivePlantOptions(state.lot.options,driveLotSearchTerm),
        genusSelectedCount:state.genus.selected.size,contSizeSelectedCount:state.size.selected.size,
        locationSelectedCount:state.location.selected.size,lotSelectedCount:state.lot.selected.size,
        genusAllSelected,contSizeAllSelected,locationAllSelected,lotAllSelected,
        hasActiveFilters:!(genusAllSelected && contSizeAllSelected && locationAllSelected && lotAllSelected),
        hasTypedSearch:!![driveGenusSearchTerm,driveContSizeSearchTerm,driveLocationSearchTerm,driveLotSearchTerm].some(term=>String(term || '').trim())
    };
}

/** @param {Array<object>} [items] @returns {object} */
function buildDrivePlantFilterState(items = []) {
    const baseItems = Array.isArray(items) ? items : [];
    const stateScopeKey = getDrivePlantFilterScopeKey(baseItems);
    if (drivePlantFilterStateCacheKey===stateScopeKey && drivePlantFilterStateCache?.baseItems===baseItems) {
        incrementInternalPerfCounter('viewStateCacheHits');
        return drivePlantFilterStateCache;
    }
    const state = getDrivePlantSelections(getDrivePlantOptionLists(baseItems));
    drivePlantFilterStateCacheKey = getDrivePlantFilterScopeKey(baseItems);
    drivePlantFilterStateCache = createDrivePlantFilterModel(baseItems,state);
    return drivePlantFilterStateCache;
}

/** @param {Array<object>} [items] @param {boolean} [exposeAssignedTo] @returns {Array<object>} */
function buildDriveColumnFilterFields(items = [],exposeAssignedTo = false) {
    const fieldsByKey = new Map();
    const seenRawKeys = new Set();
    (Array.isArray(items) ? items : []).forEach((item) => {
        if (!item || typeof item !== 'object') return;
        Object.keys(item).forEach((rawKey) => {
            if (seenRawKeys.has(rawKey)) return;
            seenRawKeys.add(rawKey);
            const key = normalizeDriveColumnFilterKey(rawKey);
            if (key === 'ASSIGNEDTO' && !exposeAssignedTo) return;
            if (!key || fieldsByKey.has(key) || !DRIVE_COLUMN_FILTER_ALLOWED_HEADER_KEYS.has(key)) return;
            fieldsByKey.set(key, { key, sourceKey: rawKey, label: formatDriveColumnHeaderLabel(key) });
        });
    });
    if (exposeAssignedTo && !fieldsByKey.has('ASSIGNEDTO')) fieldsByKey.set('ASSIGNEDTO', { key: 'ASSIGNEDTO', sourceKey: 'ASSIGNEDTO', label: 'Assigned To' });
    const priorityIndex = new Map(DRIVE_COLUMN_FILTER_COMMON_HEADERS.map((key, index) => [key, index]));
    return DRIVE_COLUMN_FILTER_ALLOWED_HEADERS
        .filter((entry) => fieldsByKey.has(entry.key))
        .map((entry) => Object.assign({}, fieldsByKey.get(entry.key), { label: formatDriveColumnHeaderLabel(entry.key) }))
        .sort((a, b) => {
        const aPriority = priorityIndex.has(a.key) ? priorityIndex.get(a.key) : 9999;
        const bPriority = priorityIndex.has(b.key) ? priorityIndex.get(b.key) : 9999;
        if (aPriority !== bPriority) return aPriority - bPriority;
        return String(a.label || a.key).localeCompare(String(b.label || b.key), undefined, { numeric: true, sensitivity: 'base' });
    });
}

/** @param {Array<object>} [items] @returns {Array<object>} */
function getDriveColumnFilterFields(items = []) {
    const prepared = preparedDriveProjection();
    const exposeAssignedTo = activeDriveTab==='season-sales-notes';
    return getCanonicalDriveProjection(items, 'column-fields:' + exposeAssignedTo, () => matchesPreparedDriveRows(items, prepared)
        ? (exposeAssignedTo ? prepared.assignedFields : prepared.fields) : buildDriveColumnFilterFields(items, exposeAssignedTo));
}

/** @param {string} contextKey @returns {string} */
function getDriveQuickFilterStateKey(contextKey) {
    return [
        contextKey,
        String(driveQuickFilterName || '').toLowerCase().trim(),
        String(driveQuickFilterLocation || '').trim(),
        String(driveQuickFilterLot || '').trim(),
        String(driveQuickFilterSize || '').trim(),
        getDriveQuickPriorityValues().join('|'),
        String(driveQuickFilterLtsMode || '').trim(),
        String(driveQuickFilterLtsValue || '').trim(),
        buildDriveColumnFilterStateKey()
    ].join('::');
}

function getDrivePlantGenusValue(item) {
    return String(getTaskGenusName(item) || '').trim() || '(Blank)';
}
/** @param {object} item @returns {string} */
function getDrivePlantCommonName(item) {
    const name = String(firstNonEmptyValue(item?.COMMONNAME,item?.DESCRIPTION,item?.PLANT_NAME,item?.ITEMCODE,'')).trim();
    return name.includes('\\') ? normalizeEscapedDisplayText(name) : name;
}

function driveCardSortFields(item) {
    const priority = parseFloat(item.PRIORITY);
    const qty = parseAppNumber(firstNonEmptyValue(item.PTRAVAILABLE,item.ptravailable,item.PRTAVAILABLE,item.prtavailable,'0'));
    return {item,priority:Number.isNaN(priority)?Infinity:priority,name:String(item.COMMONNAME || ''),
        size:String(item.CONTSIZE || ''),code:String(item.ITEMCODE || ''),lot:String(item.LOTCODE || ''),
        assignment:getDriveCardAssignmentRank(item),quantity:Number.isFinite(qty)?qty:-1};
}

/** @param {Array<object>} items @returns {Array<object>} */
function sortDriveCardItems(items) {
    const text = new Intl.Collator().compare;
    const numeric = new Intl.Collator(undefined,{numeric:true}).compare;
    const sorted = items.map(driveCardSortFields).sort((a,b)=>
        a.priority-b.priority || text(a.name,b.name) || numeric(a.size,b.size) || numeric(a.code,b.code)
        || a.assignment-b.assignment || b.quantity-a.quantity || numeric(a.lot,b.lot)
        || compareLocationCodeValues(a.item.LOCATIONCODE,b.item.LOCATIONCODE));
    return sorted.map(entry=>entry.item);
}

function buildDriveModeRows(items) {
    const rows = applyRepU3VisibilityScope(applyForemanPriorityRowScope(items)
        .filter(item=>!isDepletedReclassRow(item) && !shouldHideNotOnInventoryApprovalRowFromInventory(item)));
    return indexDriveSearchRows(rows,items);
}
function getDriveModeItems() {
    if (activeDriveMode!=='ok') return [];
    const prepared = preparedDriveProjection();
    if (prepared) return typeof rowsInBloomscapesPersonalScope === 'function'
        ? rowsInBloomscapesPersonalScope(prepared.rows) : prepared.rows;
    const scope = [getRepU3VisibilityScopeKey(), getRoleAccessState().isForeman].join('|');
    const rows = getCanonicalDriveProjection(fullInventory, 'drive-rows:' + scope, () => buildDriveModeRows(fullInventory));
    return typeof rowsInBloomscapesPersonalScope === 'function' ? rowsInBloomscapesPersonalScope(rows) : rows;
}

/** @returns {object|null} Current authorized Drive projection. */
function preparedDriveProjection() {
    const snapshot = typeof getBloomscapesWarmFarm === 'function' && typeof nativeAuthSessionActive !== 'undefined' && nativeAuthSessionActive
        ? getBloomscapesWarmFarm(getBloomscapesFarm()) : null;
    return snapshot?.inventory === fullInventory && canonicalPreparedDriveIsCurrent(fullInventory) ? snapshot.driveProjection : null;
}

/** @param {object[]} items Candidate rows. @param {object} prepared Warm projection. @returns {boolean} Whether rows match in order. */
function matchesPreparedDriveRows(items, prepared) {
    return prepared && (items === prepared.rows || items.length === prepared.rows.length && items.every((row, i) => row === prepared.rows[i]));
}

/** @param {Element} container Results. @param {Element} crumb Breadcrumb. @param {string} [driveModeLabel] Mode. @param {object|null} [viewStateOverride] Report projection. @returns {void} */
function renderDriveCommonNameDrill(container, crumb, driveModeLabel = '', viewStateOverride = null) {
    ensureDriveToolbarControls();
    const resolvedDriveModeLabel = String(driveModeLabel || DRIVE_MODE_LABELS[activeDriveMode] || 'Drive Mode');
    const driveViewState = viewStateOverride && typeof viewStateOverride === 'object'
        ? viewStateOverride
        : buildDriveVisibleItemsState();
    const { visibleItems, reportCards, reportSort } = driveViewState;
    const forceTopLevelSearchResults = shouldLockDriveSearchToTopLevel();
    if (!visibleItems.length) {
        applyDriveRenderMarkup(container, crumb, `${resolvedDriveModeLabel} > Common Name`, `<div class="p-8 text-center text-gray-400">No rows match the current Drive filters.</div>`, 'drive:name:empty');
        container.dataset.driveCommonnameState = 'complete'; container.dataset.driveCommonnameCount = '0';
        return;
    }
    if (driveViewLevel <= 0 || !selectedDriveName || forceTopLevelSearchResults) {
        renderDriveCommonNameList(container,crumb,resolvedDriveModeLabel,visibleItems,reportSort,reportCards);
        return;
    }
    const selectedNameItems = visibleItems.filter((item) => getDrivePlantCommonName(item) === selectedDriveName);
    if (!selectedNameItems.length) {
        applyDriveRenderMarkup(container, crumb, `${resolvedDriveModeLabel} > ${selectedDriveName}`, `<div class="p-8 text-center text-gray-400">No rows match the current Drive filters for ${esc(selectedDriveName)}.</div>`, 'drive:name:selected-empty');
        return;
    }
    if (driveViewLevel <= 1 || !selectedDriveSize) {
        renderDriveCommonNameSizes(container,crumb,resolvedDriveModeLabel,selectedNameItems,reportSort);
        return;
    }
    const selectedSizeIsAll = isDriveDrillAllValue(selectedDriveSize);
    const selectedSizeLabel = getDriveDrillDisplayValue(selectedDriveSize);
    const selectedSizeItems = selectedSizeIsAll ? selectedNameItems : selectedNameItems.filter((item) => getDrivePlantContSize(item) === selectedDriveSize);
    if (!selectedSizeItems.length) {
        applyDriveRenderMarkup(container, crumb, `${resolvedDriveModeLabel} > ${selectedDriveName} > ${selectedSizeLabel}`, `<div class="p-8 text-center text-gray-400">No rows match the current Drive filters for ${esc(selectedSizeLabel)}.</div>`, 'drive:name:size-empty');
        return;
    }
    if (!reportCards && (driveViewLevel <= 2 || !selectedDriveSeason)) {
        renderDriveCommonNameSeasons(container,crumb,resolvedDriveModeLabel,selectedSizeItems,selectedSizeLabel);
        return;
    }
    renderDriveCommonNameRows(container,crumb,resolvedDriveModeLabel,selectedSizeItems,selectedSizeLabel,reportCards);
}

function renderDriveCommonNameList(container,crumb,resolvedDriveModeLabel,visibleItems,reportSort,reportCards) {
    const prepared = preparedDriveProjection();
    const key = reportSort ? 'common-names:report-order' : 'common-names';
    const groups = getCanonicalDriveProjection(visibleItems, key, () => !reportSort && matchesPreparedDriveRows(visibleItems, prepared)
        ? prepared.names : buildDriveCommonNameGroups(visibleItems, reportSort));
    renderDriveDrillEntries(container, crumb, `${resolvedDriveModeLabel} > Select Common Name (${groups.length} names)`, groups, 'drive:name:list', renderDriveCommonNameGroupCard, {
        emptyMessage: 'No common names match the current Drive search.',
        approxCardHeight: 84, reportCards
    });
    return;
}

/** @param {Element} container Results. @param {Element} crumb Breadcrumb. @param {string} resolvedDriveModeLabel Mode. @param {object[]} selectedNameItems Name rows. @param {boolean} reportSort Custom ordering. @returns {void} */
function renderDriveCommonNameSizes(container,crumb,resolvedDriveModeLabel,selectedNameItems,reportSort) {
    const compare = reportSort ? ()=>0 : compareDrivePlantContSize;
    const grouped = groupDriveBrowseRows(selectedNameItems,item=>getDrivePlantContSize(item) || '-',compare);
    const groups = grouped.map(([size,rows])=>{
        const seasons = new Set(rows.map(inventoryRowBucket));
        return {size,rowCount:rows.length,seasonCount:seasons.size,
            __driveRenderKeyValue:`${selectedDriveName}|${size}|${rows.length}|${seasons.size}`};
    });
    const allSeasons = new Set(selectedNameItems.map(inventoryRowBucket));
    const sizeGroups = [{
        size: DRIVE_DRILL_ALL_VALUE,
        displaySize: DRIVE_DRILL_ALL_LABEL,
        rowCount: selectedNameItems.length,
        seasonCount: allSeasons.size,
        isAll: true,
        __driveRenderKeyValue: `${selectedDriveName}|ALL|${selectedNameItems.length}|${allSeasons.size}`
    }].concat(groups);
    renderDriveDrillEntries(container, crumb, `${resolvedDriveModeLabel} > ${selectedDriveName} > Select Container Size (${groups.length} sizes)`, sizeGroups, 'drive:name:sizes', renderDriveContSizeGroupCard, {
        emptyMessage: 'No container sizes match the current Drive filters.',
        approxCardHeight: 84
    });
    return;
}

/** @param {Element} container Results. @param {Element} crumb Breadcrumb. @param {string} resolvedDriveModeLabel Mode. @param {object[]} selectedSizeItems Size rows. @param {string} selectedSizeLabel Size. @returns {void} */
function renderDriveCommonNameSeasons(container,crumb,resolvedDriveModeLabel,selectedSizeItems,selectedSizeLabel) {
    const buckets = groupDriveBrowseRows(selectedSizeItems, inventoryRowBucket, inventoryBucketComparator());
    const groups = buckets.map(([season, rows]) => ({
        season,
        rowCount: rows.length,
        __driveRenderKeyValue: [selectedDriveName, selectedDriveSize, season, rows.length].join('|')
    }));
    const seasonGroups = [{
        season: DRIVE_DRILL_ALL_VALUE,
        displaySeason: DRIVE_DRILL_ALL_LABEL,
        rowCount: selectedSizeItems.length,
        isAll: true,
        __driveRenderKeyValue: `${selectedDriveName}|${selectedSizeLabel}|ALL|${selectedSizeItems.length}`
    }].concat(groups);
    renderDriveDrillEntries(container, crumb, `${resolvedDriveModeLabel} > ${selectedDriveName} > ${selectedSizeLabel} > Select Season (${groups.length} seasons)`, seasonGroups, 'drive:name:seasons', renderDriveSeasonGroupCard, {
        emptyMessage: 'No seasons match the current Drive filters.',
        approxCardHeight: 84
    });
    return;
}

/** @param {Element} container Results. @param {Element} crumb Breadcrumb. @param {string} resolvedDriveModeLabel Mode. @param {object[]} selectedSizeItems Size rows. @param {string} selectedSizeLabel Size. @param {boolean} reportCards Custom report. @returns {void} */
function renderDriveCommonNameRows(container,crumb,resolvedDriveModeLabel,selectedSizeItems,selectedSizeLabel,reportCards) {
    const selectedSeasonIsAll = reportCards || isDriveDrillAllValue(selectedDriveSeason);
    const selectedSeasonLabel = getDriveDrillDisplayValue(selectedDriveSeason, 'Unknown');
    const selected = inventoryBucketCode(selectedDriveSeason);
    const seasonItems = selectedSeasonIsAll ? selectedSizeItems : selectedSizeItems.filter(item => inventoryRowBucket(item) === selected);
    const ordered = reportCards ? seasonItems : sortDriveCardsForActiveFilters(seasonItems);
    const finalItems = !reportCards && selectedSeasonIsAll ? inventorySeasonSections(ordered) : ordered;
    const seasonPath = reportCards ? '' : ' > '+selectedSeasonLabel;
    const crumbText = `${resolvedDriveModeLabel} > ${selectedDriveName} > ${selectedSizeLabel}${seasonPath} (${finalItems.length} items)`;
    const renderKey = buildDriveRenderKey('drive:name:cards', crumbText, finalItems);
    if (!finalItems.length) {
        applyDriveRenderMarkup(container, crumb, crumbText, `<div class="p-8 text-center text-gray-400">No rows match the selected season.</div>`, 'drive:name:cards-empty');
        return;
    }
    renderDriveRecordResults('drive-name-card', container, crumb, finalItems, crumbText, renderKey, {
        approxCardHeight: 310, reportCards
    });
}

/** @param {object[]} visibleItems Filtered rows. @param {boolean} [reportSort] Preserve report order. @returns {object[]} Name groups. */
function buildDriveCommonNameGroups(visibleItems, reportSort = false) {
    const nameMap = new Map();
    const facts = getPreparedDriveReportFacts();
    for (const item of visibleItems) addDriveCommonNameGroup(nameMap,item,facts?.get(item));
    return finishDriveCommonNameGroups(nameMap, reportSort);
}

/** @param {Map} nameMap Group accumulator. @param {object} item Physical row. @param {object} [facts] Prepared facts. @returns {void} */
function addDriveCommonNameGroup(nameMap,item,facts) {
    const commonName = (facts?.cleanCommonName ?? getDrivePlantCommonName(item)) || 'Unknown';
    if (!nameMap.has(commonName)) nameMap.set(commonName, { name: commonName, rowCount: 0, sizes: new Set() });
    const entry = nameMap.get(commonName);
    entry.rowCount += 1;
    entry.sizes.add((facts?.sizeKey ?? getDrivePlantContSize(item)) || '-');
}

/** @param {Map} nameMap Groups. @param {boolean} [reportSort] Retain report order. @returns {object[]} Display groups. */
function finishDriveCommonNameGroups(nameMap, reportSort = false) {
    const groups = [...nameMap.values()]
        .map((entry) => ({
            name: entry.name,
            rowCount: entry.rowCount,
            sizeCount: entry.sizes.size,
            __driveRenderKeyValue: `${entry.name}|${entry.rowCount}|${entry.sizes.size}`
        }));
    if (!reportSort) sortDriveCommonNameGroups(groups);
    return groups;
}

function sortDriveCommonNameGroups(groups) {
    const query = document.getElementById('drive-search')?.value || '';
    if (!query) return groups.sort((a,b)=>a.name.localeCompare(b.name));
    const ranks = new Map(groups.map(group=>[group.name,getPlantSearchRank(group.name,query)]));
    return groups.sort((a,b)=>ranks.get(a.name)-ranks.get(b.name) || a.name.localeCompare(b.name));
}

/** @param {Element} crumb Breadcrumb. @param {string} [crumbText] Label. @returns {void} */
function syncDriveCrumb(crumb, crumbText = '') {
    if (!crumb) return;
    const nextText = String(crumbText || '');
    if (crumb.textContent !== nextText) crumb.textContent = nextText;
}
