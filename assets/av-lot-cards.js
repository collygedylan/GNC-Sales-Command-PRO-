const dailyUpdateTextFields = [
    ['loc','Location','LOCATIONCODE','LOC'], ['name','Common Name','COMMONNAME','DESCRIPTION'],
    ['block','Block','BLOCKALPHA'], ['item','ItemCode','ITEMCODE'], ['size','Size','CONTSIZE','ITEMSPEC'],
    ['lot','Lot / Season','LOTCODE','SEASON'], ['desig','Desig','DESIGLOC'], ['src','Src','SOURCE','SRC'],
    ['pri','Pri','PRIORITY','PRI'], ['hold','Hold / Status','HOLDSTOPCODE','STATUS'],
    ['spec','Spec','LOC_SPEC','SPEC'], ['cal','Caliper','LOC_CALIPER','CALIPER'],
    ['match','Match %','LOC_MATCH_PCT','MATCH_PCT'], ['av','AV Note','AV_NOTE','AVNOTE']
];
const dailyUpdateGridMetrics = [
    ['hand','On Hand',row => getCardPtrOnHandValue(row,{ preserveUnknown:true })],
    ['review','Review',row => getCardPtrReviewedValue(row,{ preserveUnknown:true })],
    ['avail','Available',row => getCardPtrAvailableValue(row,{ preserveUnknown:true })],
    ['stock','Open Stock',row => getCardOpenStockValue(row,{ preserveUnknown:true })],
    ['locmatch','Loc Photo Match',(row,view) => getDisplayLocMatchQtyValue(row,view)],
    ['lochand','Loc On Hand',row => getCardLocationOnHandValue(row)]
];

function dailyUpdateText(row, keys) {
    return keys.map(key => row?.[key] ?? row?.[key.toLowerCase()]).find(value => value != null && value !== '') ?? '';
}

function dailyUpdatePicture(row, view) {
    const url = getPhotoUrlList(getRowPhotoLink(row,view) || getSharedAppPhotoLinkCsv(row,{includePending:false}))[0];
    return url ? getDirectImageUrl(url,'card-thumb') : '';
}

function dailyUpdateFromFields([id,label,...keys]) {
    return { id, label, value:row => dailyUpdateText(row,keys) };
}

/** @param {string} view Drive or AV. @returns {Array} Ordered Daily Update column definitions. */
function dailyUpdateGridColumns(view) {
    const privateFields = view === 'drive' ? [
        ['eval','Eval / Location Note','LOCATION_NOTE','EVAL_NOTE','LOC_NOTE'],
        ['owner','Eval Owner','EVAL_OWNER','EVAL_USER','ASSIGNED_EVAL_USER']
    ].map(dailyUpdateFromFields) : [];
    const fields = dailyUpdateTextFields.map(dailyUpdateFromFields);
    return [
        { id:'pick', label:'Pick' }, { id:'photo', label:'Photo', value:dailyUpdatePicture },
        ...fields.slice(0,10), ...dailyUpdateGridMetrics.map(([id,label,value]) => ({id,label,value})),
        ...fields.slice(10), ...privateFields,
        dailyUpdateFromFields(['date','Photo Date','LOC_PHOTO_DATE','PHOTO_DATE'])
    ];
}


const driveReport2MetricReaders = {
    PTRONHAND: row => getCardPtrOnHandValue(row, { preserveUnknown: true }),
    PTRAVAILABLE: row => getCardPtrAvailableValue(row, { preserveUnknown: true }),
    PTRREVIEWED: row => getCardPtrReviewedValue(row, { preserveUnknown: true }),
    OPENSTOCK: row => getCardOpenStockValue(row, { preserveUnknown: true }),
    LOC_MATCH_QTY: row => getDisplayLocMatchQtyValue(row, 'drive')
};
/** @param {object} row Visible inventory row. @returns {object} Custom report projection. */
function projectDriveReport2Row(row) {
    let canonical;
    return { row, value: key => {
        if (key === 'SALEYEAR') return driveReport2Value(driveCardSalesYear(row));
        if (key === 'PRIORITY') return driveReport2Value(driveCardPriority(row));
        const readMetric = driveReport2MetricReaders[key];
        if (readMetric) return driveReport2Value(readMetric(canonical ||= resolveCanonicalInventoryRow(row) || row));
        return driveReport2Value(getDriveColumnItemValue(row, key));
    } };
}

/** @param {object} grid Mounted grid controller. @returns {void} Connects passive scroll and delegated commands. */
function bindDailyUpdateGridEvents(grid) {
    const { scroll, table } = grid;
    scroll.addEventListener('scroll', () => grid.schedule(), { passive:true });
    table.addEventListener('change', event => {
        const input = event.target.closest('[data-du-pick]');
        if (input) toggleGlobalItem(input.dataset.duPick,input.checked,grid.view);
    });
    table.addEventListener('click', event => {
        const sort = event.target.closest('[data-du-sort]');
        if (sort) {
            grid.sort(sort.dataset.duSort);
            return;
        }
        const row = event.target.closest('[data-du-row]');
        if (row && event.target.closest('[data-du-gallery]')) {
            openAvGallery(grid.rows[Number(row.dataset.duRow)]);
            return;
        }
        if (event.target.closest('button,input')) return;
        if (row) grid.open(Number(row.dataset.duRow));
    });
    table.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !event.target.matches('[data-du-row]')) return;
        event.preventDefault();
        grid.open(Number(event.target.dataset.duRow));
    });
}

const dailyUpdateRowHeight = 46;
const dailyUpdateOverscan = 7;
const dailyUpdateSortOrder = new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
const dailyUpdateMaxRows = 86;
const dailyUpdateLayouts = new WeakMap();
const dailyUpdateWindows = new WeakMap();
let dailyUpdateStyleMounted = false;

const dailyUpdateStyle = `
    [data-daily-update-scroll] { --du-bg:#fff; --du-alt:#edf6f0; --du-text:#133529; --du-rule:#8aa699;
        background:var(--du-bg); color:var(--du-text); overflow:auto; overflow-anchor:none;
        width:100%; max-width:100%; min-width:0; max-height:max(270px,calc(100dvh - 245px)); overscroll-behavior:contain; }
    :is(.dark,[data-theme=dark],.theme-dark) [data-daily-update-scroll] {
        --du-bg:#112d23; --du-alt:#193c2e; --du-text:#f4fbf7; --du-rule:#729784; }
    .daily-update-table { border-collapse:separate; border-spacing:0; table-layout:fixed; width:max-content; font-size:13px; }
    .daily-update-table th,.daily-update-table td { box-sizing:border-box; border-block-end:1px solid var(--du-rule);
        width:118px; min-width:118px; max-width:118px; height:46px; padding:0 8px;
        text-align:left; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
    .daily-update-table tbody td { background:var(--du-bg); }
    .daily-update-table thead { position:sticky; top:0; z-index:4; }
    .daily-update-table thead th { background:var(--du-alt); }
    .daily-update-table [data-du-col=pick] { --du-left:0px; width:56px; min-width:56px; max-width:56px; }
    .daily-update-table [data-du-col=photo] { --du-left:56px; width:66px; min-width:66px; max-width:66px; }
    .daily-update-table [data-du-col=loc] { --du-left:122px; width:106px; min-width:106px; max-width:106px; }
    .daily-update-table [data-du-col=name] { --du-left:228px; width:180px; min-width:180px; max-width:180px; }
    .daily-update-table :is([data-du-col=pick],[data-du-col=photo],[data-du-col=loc],[data-du-col=name]) {
        position:sticky; left:var(--du-left); z-index:1; }
    .daily-update-table [data-du-col=name] { border-inline-end:1px solid var(--du-rule); }
    .daily-update-table thead :is([data-du-col=pick],[data-du-col=photo],[data-du-col=loc],[data-du-col=name]) { z-index:2; }
    .daily-update-table img { display:block; width:44px; height:38px; object-fit:cover; border-radius:4px; }
    .daily-update-table [data-du-gallery] { position:relative; display:block; padding:0; border:0; background:none; }
    .daily-update-table [data-du-gallery] span { position:absolute; right:0; bottom:0; padding:1px 3px;
        color:white; background:#12352e; border-radius:4px; font:600 11px/1.2 system-ui; }
    .daily-update-table tr[data-du-row] { cursor:pointer; }
    .daily-update-table tr[data-du-row]:is(:hover,:focus-within) td { background:var(--du-alt); }
    .daily-update-table .daily-update-spacer td { padding:0; border:0; }
`;

/** @param {HTMLElement} host Result container. @param {string} view Inventory view. @param {Function} render Existing renderer. @returns {object} Mounted view. */
function mountDailyUpdateMode(host, view, render) {
    if (!dailyUpdateStyleMounted) {
        const style = document.createElement('style');
        style.textContent = dailyUpdateStyle;
        document.head.append(style);
        dailyUpdateStyleMounted = true;
    }
    const mounted = { mode:'', render, owner:'' };
    bindInventoryLayout(host,{
        mode:() => mounted.mode,
        select:choice => {
            dailyUpdateLayout(window,mounted.owner,view,choice);
            mounted.render();
        },
        resize:() => {
            if (dailyUpdateLayout(window,mounted.owner,view).mode !== mounted.mode) mounted.render();
        }
    });
    dailyUpdateLayouts.set(host,mounted);
    return mounted;
}

/** @param {HTMLElement} host Result container. @param {string} view Drive or AV. @param {Function} render Existing view renderer. @returns {boolean} Whether the grid is selected. */
function syncDailyUpdateMode(host,view,render) {
    if (!host || !usesScopedProductionSoc()) return false;
    const mounted = dailyUpdateLayouts.get(host) || mountDailyUpdateMode(host,view,render);
    mounted.owner = getSupabaseReadIdentityScope();
    mounted.render = render;
    mounted.mode = dailyUpdateLayout(window,mounted.owner,view).mode;
    return mounted.mode === 'grid';
}

function dailyUpdateHead(columns) {
    return columns.map(({id,label}) => {
        const title = ['pick','photo'].includes(id) ? label : `<button type="button" data-du-sort="${id}">${label}</button>`;
        return `<th scope="col" data-du-col="${id}">${title}</th>`;
    }).join('');
}

/** @param {object} row Canonical inventory. @returns {string} Accessible AV thumbnail and count. */
function dailyAvThumbnail(row) {
    const urls = resolveCanonicalPhotoUrls(row,'av');
    if (!urls.length) return '—';
    const attributes = avThumbnailAttributes(urls[0],'card-thumb');
    return '<button type="button" data-du-gallery data-fast-press-ignore aria-label="View '+urls.length+' photos">'
        +'<img '+attributes+' alt=""><span>1/'+urls.length+'</span></button>';
}

/** @param {object} column Field. @param {object} row Canonical inventory. @param {object} grid View. @returns {string} Cell HTML. */
function dailyUpdateCell(column,row,grid) {
    const { id,value } = column;
    if (grid.view === 'av' && id === 'photo') return dailyAvThumbnail(row);
    const data = value?.(row,grid.view) ?? '';
    if (grid.view === 'av' && id === 'date' && row.PHOTO_DATE) return esc(formatPhotoDateLabel_(row.PHOTO_DATE));
    const text = data === '' ? '—' : esc(String(data));
    if (id === 'photo' && data) return `<img src="${text}" alt="" decoding="async" loading="lazy">`;
    if (id !== 'pick') return text;
    const dom = row.DOM_ID ?? row.dom_id;
    if (!dom || !canCurrentUserSelectDriveWorkflowRow(row,grid.view)) return '—';
    return `<input type="checkbox" data-du-pick="${esc(dom)}" aria-label="Pick row" ${selectedItems.has(dom) ? 'checked' : ''}>`;
}

function dailyUpdateRowNode(grid,raw,index) {
    const template = grid.template;
    const row = resolveCanonicalInventoryRow(raw) || raw;
    const uid = raw.UNIQUE_ID ?? raw.unique_id ?? '';
    const cells = grid.columns.map(column => `<td data-du-col="${column.id}">${dailyUpdateCell(column,row,grid)}</td>`);
    template.innerHTML = `<tr tabindex="0" data-du-row="${index}" data-row-uid="${esc(uid)}" aria-rowindex="${index+2}">${cells.join('')}</tr>`;
    return template.content.firstElementChild;
}

function patchDailyUpdateRow(grid,index,existing) {
    const next = dailyUpdateRowNode(grid,grid.rows[index],index);
    if (!existing || existing.dataset.rowUid !== next.dataset.rowUid) return next;
    for (const [position,cell] of Array.from(next.cells).entries()) {
        if (cell.innerHTML !== existing.cells[position].innerHTML) existing.cells[position].replaceWith(cell);
    }
    return existing;
}

function dailyUpdateSpacer(table, span) {
    const row = table.createElement('tr');
    row.className = 'daily-update-spacer';
    row.setAttribute('aria-hidden','true');
    const cell = row.insertCell();
    cell.colSpan = span;
    return row;
}

function dailyUpdateRowsForRender(grid) {
    const viewTop = Math.max(0,Math.floor(grid.scroll.scrollTop / dailyUpdateRowHeight));
    const start = Math.max(0,viewTop - dailyUpdateOverscan);
    const size = Math.min(dailyUpdateMaxRows,Math.ceil(grid.scroll.clientHeight / dailyUpdateRowHeight) + 2*dailyUpdateOverscan);
    return [start, Math.min(grid.rows.length,start + size)];
}

function dailyUpdatePaint(grid) {
    grid.frame = 0;
    if (!grid.scroll.isConnected) return;
    const [start,end] = dailyUpdateRowsForRender(grid);
    if (grid.start === start && grid.end === end && !grid.dirty) return;
    const nodes = new Map();
    for (let index = start; index < end; index++) {
        const existing = grid.nodes.get(index);
        nodes.set(index,grid.dirty || !existing ? patchDailyUpdateRow(grid,index,existing) : existing);
    }
    for (const [index,node] of grid.nodes) {
        if (nodes.get(index) !== node) node.remove();
    }
    let next = grid.bottom;
    for (const node of [...nodes.values()].reverse()) {
        if (node.nextElementSibling !== next) grid.body.insertBefore(node,next);
        next = node;
    }
    grid.top.cells[0].style.height = start*dailyUpdateRowHeight + 'px';
    grid.bottom.cells[0].style.height = (grid.rows.length-end)*dailyUpdateRowHeight + 'px';
    Object.assign(grid,{start,end,nodes,dirty:false});
}

function dailyUpdateSortRows(grid,key,changedByUser = true) {
    const column = grid.columns.find(entry => entry.id === key);
    if (!column?.value) return;
    if (changedByUser) grid.direction = grid.sortKey === key ? -grid.direction : 1;
    grid.sortKey = key;
    const sortable = grid.source.map((raw,index) => ({
        raw,index,value:String(column.value(resolveCanonicalInventoryRow(raw) || raw,grid.view) ?? '')
    }));
    sortable.sort((a,b) => grid.direction * dailyUpdateSortOrder.compare(a.value,b.value) || a.index-b.index);
    grid.rows = sortable.map(record => record.raw);
    const button = grid.table.querySelector(`[data-du-sort="${key}"]`);
    grid.table.querySelector('[aria-sort]')?.removeAttribute('aria-sort');
    button?.closest('th')?.setAttribute('aria-sort',grid.direction === 1 ? 'ascending' : 'descending');
    if (changedByUser) grid.scroll.scrollTop = 0;
    grid.dirty = true;
    dailyUpdatePaint(grid);
}

function dailyUpdateOpenRow(grid,index) {
    const row = grid.rows[index];
    if (!row) return;
    const uid = row.UNIQUE_ID ?? row.unique_id;
    if (uid) openDetail(uid,grid.sourceView,{sourceDomId:row.DOM_ID ?? row.dom_id});
}

/** @param {HTMLElement} host Results. @param {string} view Owner. @param {string} prefix Leading markup. @returns {object} Mounted grid. */
function createDailyUpdateGrid(host,view,prefix) {
    const columns = dailyUpdateGridColumns(view);
    const root = document.createElement('div');
    root.innerHTML = `${prefix}<div data-daily-update-scroll role="region" tabindex="0" aria-label="Daily Update ${view} grid">
        <table class="daily-update-table"><thead><tr>${dailyUpdateHead(columns)}</tr></thead><tbody></tbody></table></div>`;
    const scroll = root.querySelector('[data-daily-update-scroll]');
    const table = scroll.querySelector('table');
    const body = table.tBodies[0];
    const top = dailyUpdateSpacer(document,columns.length);
    const bottom = dailyUpdateSpacer(document,columns.length);
    body.append(top,bottom);
    const grid = {root,scroll,table,body,top,bottom,view,columns,nodes:new Map(),direction:1,template:document.createElement('template')};
    grid.schedule = () => { if (!grid.frame) grid.frame = requestAnimationFrame(() => dailyUpdatePaint(grid)); };
    grid.sort = key => dailyUpdateSortRows(grid,key);
    grid.open = index => dailyUpdateOpenRow(grid,index);
    bindDailyUpdateGridEvents(grid);
    window.GncCardWindow?.destroy(host);
    host.replaceChildren(root);
    dailyUpdateWindows.set(host,grid);
    host.dataset.dailyUpdateLayout = 'grid';
    return grid;
}

/** @param {HTMLElement} host Results container. @param {Array} records Authorized canonical inventory records. @param {object} options Grid identity and source. @returns {boolean} Whether a grid was mounted. */
function renderDailyUpdateGrid(host,records,{view,key,prefix='',sourceView=view}) {
    if (!host) return false;
    const mounted = dailyUpdateWindows.get(host);
    const grid = mounted?.root.isConnected && mounted.view === view ? mounted : createDailyUpdateGrid(host,view,prefix);
    if (grid.key === key && grid.sourceView === sourceView) return true;
    Object.assign(grid,{source:records,rows:records,key,sourceView,dirty:true});
    grid.table.setAttribute('aria-rowcount',String(records.length+1));
    if (grid.sortKey) {
        dailyUpdateSortRows(grid,grid.sortKey,false);
    } else dailyUpdatePaint(grid);
    return true;
}

/** @param {HTMLElement} host Drive results. @param {Array} rows Exact visible Drive inventory. @param {object} state Current browse context. @returns {boolean} Whether Drive used the grid. */
function renderDriveDailyUpdateGrid(host,rows,{tokenKey,crumb,crumbText,renderKey,prefix}) {
    if (!syncDailyUpdateMode(host,'drive',renderDrive)) return false;
    cancelChunkRenderWorkForContainer(host,String(tokenKey || 'drive-grid'));
    syncDriveCrumb(crumb,crumbText);
    host.dataset.driveDisplay = 'grid';
    return renderDailyUpdateGrid(host,rows,{view:'drive',key:renderKey+'|'+getCanonicalInventoryRevision(),prefix});
}

let avValidPhotosOnly = false;
let avSeasonRead;
let avPhotoRead;

function repaintConfirmedAvScope(scope) {
    if (scope !== getSupabaseReadIdentityScope() || !isViewVisible('av')) return;
    invalidateAvFilterSelectionCaches();
    scheduleAVRender(0, 16, true);
}

/** @param {object} row Realtime settings receipt. @returns {boolean} Whether the current setting was applied. */
function applyAvSeasonReceipt(row) {
    const settings = parseRemoteAppSeasonSettingsRow(row);
    if (!settings || settings.revision < getCurrentAppSeasonSettings().revision) return false;
    writeLocalAppSeasonSettings(settings);
    appSeasonSettingsRemoteLoaded = true;
    invalidateAvFilterSelectionCaches();
    if (isViewVisible('av')) scheduleAVRender(0, 16, true);
    return true;
}

async function readAvSeason(scope) {
    if (!shouldUseProductionLiveSyncSideLoad()) return refreshCurrentSeasonSettingsFromRemote();
    const context = getProductionLiveSyncContext();
    const adapter = productionLiveSyncSideAdapters.getAdapter('side:settings', context);
    const settings = await adapter.stage({signal:productionLiveSyncNavigation.signal});
    if (scope !== getSupabaseReadIdentityScope() || settings.revision < getCurrentAppSeasonSettings().revision) return;
    adapter.commit(settings);
}

function confirmAvSeason(scope) {
    if (appSeasonSettingsRemoteLoaded || avSeasonRead?.scope === scope) return;
    const before = getCurrentAppSeasonSettings();
    const flight = {scope};
    avSeasonRead = flight;
    readAvSeason(scope).then(() => {
        const settings = getCurrentAppSeasonSettings();
        if (settings.seasonCode !== before.seasonCode || settings.salesYear !== before.salesYear) {
            repaintConfirmedAvScope(scope);
        }
    }).catch(error => {
        if (error.code !== 'REQUEST_ABORTED') reportHandledRuntimeIssue('confirmAvSeason','HANDLED_OPERATION_FAILURE',error);
    })
        .finally(() => {
            if (avSeasonRead === flight) avSeasonRead = null;
        });
}

/** @returns {void} Share the authenticated settings and complete master reads with normal AV navigation. */
function queueAvCatalogReads() {
    const scope = getSupabaseReadIdentityScope();
    confirmAvSeason(scope);
    if (!(avValidPhotosOnly || ['valid_photos','photos'].includes(getAvPhotoMode()))) return;
    if (!isAvLiveCatalogIncomplete() || avPhotoRead?.scope === scope) return;
    const flight = {scope};
    avPhotoRead = flight;
    ensureDatasetLoaded('master','full',{preserveRequestedMode:true}).then(() => {
        if (!isAvLiveCatalogIncomplete()) repaintConfirmedAvScope(scope);
    }).catch(error => reportHandledRuntimeIssue('queueAvCatalogReads','HANDLED_OPERATION_FAILURE',error))
        .finally(() => {
            if (avPhotoRead === flight) avPhotoRead = null;
        });
}

/** @returns {boolean} Suppresses the default action after toggling current valid-photo membership. */
function toggleAvValidPhotos() {
    avValidPhotosOnly = !avValidPhotosOnly;
    invalidateResolvedViewStateCaches();
    invalidateAvFilterSelectionCaches();
    scheduleAVRender(0, 16, true);
    return false;
}

/** @param {Element} container Mounted AV filter surface. @returns {void} Synchronizes the valid-photo control with the active filter. */
function syncAvValidPhotosButton(container) {
    const button = container.querySelector('#av-valid-photos');
    if (!button) return;
    button.setAttribute('aria-pressed', String(avValidPhotosOnly));
}

function getAvLotGroupSources(row) {
    return row.__canonicalAvLotRows || row.__physicalInventoryRows || [row];
}

function groupAvLotCard(rows, resolve) {
    const display = rows[0];
    const sources = rows.flatMap(getAvLotGroupSources);
    if (sources.length === 1 || !getCanonicalAvLotKey(display)) return display;
    const card = resolve({...display, __canonicalAvLotRows:sources});
    const owner = rows.find(row => canonicalInventoryRowUid(row) === canonicalInventoryRowUid(card));
    return {...card, DOM_ID:owner?.DOM_ID || card.DOM_ID || display.DOM_ID};
}

function getAvDisplayLotGroupKey(row) {
    const table = String(row.SOURCE_TABLE || row.source_table || 'ph_master_inventory').toLowerCase();
    if (table !== 'ph_master_inventory') return row;
    const uid = canonicalInventoryRowUid(row);
    return getCanonicalAvLotKey(row) || (uid ? 'uid:' + uid : row);
}

function indexCanonicalAvLotRows(rows) {
    const groups = new Map();
    for (const row of rows) {
        if (!row) continue;
        const key = getAvDisplayLotGroupKey(row);
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
    }
    return Array.from(groups.values());
}

/** @param {Array<object>} rows Authorized physical inventory rows. @param {Function} [resolve] Exact canonical row resolver. @returns {Array<object>} Display cards keyed by canonical physical lot. */
function collapseCanonicalAvLotRows(rows, resolve = resolveCanonicalInventoryRow) {
    const collapse=()=>indexCanonicalAvLotRows(rows).map(group=>groupAvLotCard(group,resolve));
    const canonical=typeof resolveCanonicalInventoryRow==='function' && resolve===resolveCanonicalInventoryRow;
    return canonical ? getCanonicalDriveProjection(rows,'av-physical-lots',collapse) : collapse();
}


function getAvResolvedCardCacheKey({safeTab,liveCatalogIncomplete,usePreparedSalesRows,preparedIdentity}) {
    return [
        resolvedViewStateEpoch, getCanonicalInventoryRevision(),
        usePreparedSalesRows ? 'prepared-sales-rows' : 'synchronous-sales-rows',
        liveCatalogIncomplete ? 'live-catalog-pending' : 'live-catalog-complete',
        preparedIdentity ? preparedIdentity.signature : '',
        safeTab,
        activeAvOpenTab,
        activeAvHotPriceTab,
        activeAvReserveMode,
        activeAvSalesBucket,
        activeAvPhotoMode,
        avValidPhotosOnly,
        getConfiguredCurrentSeasonCode(),
        String(getConfiguredCurrentSalesYearCode()),
        selectedAvResRep || '',
        selectedAvSalesRepName || '',
        selectedAvRepCustomerKey || '',
        [...selectedAvSeasons].sort().join('|'),
        avHoldFilterMode,
        avGenusSelectionMode,
        [...selectedAvGenusNames].sort().join('|'),
        avContSizeSelectionMode,
        [...selectedAvContSizes].sort().join('|'),
        buildAvColumnFilterStateKey(),
        getRepU3VisibilityScopeKey(),
        getDatasetLoadSignature('master'),
        getDatasetLoadSignature('avOpen'),
        getDatasetLoadSignature('reserves'),
        getDatasetLoadSignature('avHotPriceKeys')
    ].join('::');
}

function applyAvShiftedReportFilter(report) {
    const validPhotosOnly = avValidPhotosOnly || getAvPhotoMode() === 'valid_photos';
    const rows = validPhotosOnly ? report.items.filter(hasValidRowPhoto) : report.items;
    const items = globalThis.GncCustomDriveReports?.booked?.apply(rows) || rows;
    return items===report.items ? report : {...report,items};
}

/** @param {object} [options] AV projection options including prepared sales rows. @returns {object} Current scoped AV rows, filter metadata and completeness. */
function buildResolvedAVBaseState(options = {}) {
    const report = globalThis.GncCustomDriveReports?.av?.projection();
    if (report) return applyAvShiftedReportFilter(report);
    const term = getAvSearchTerm();
    const safeTab = String(activeAVTab || 'open').trim();
    const photoMode = getAvPhotoMode();
    const liveCatalogIncomplete = isAvLiveCatalogIncomplete();
    const exactSearchRows = safeTab === 'open' && liveCatalogIncomplete
        ? getCurrentExactAvSearchHydrationRows() : [];
    const usePreparedSalesRows = !avValidPhotosOnly && photoMode !== 'valid_photos' && safeTab === 'open' && !exactSearchRows.length
        && !!(options && options.usePreparedSalesRows);
    const preparedIdentity = usePreparedSalesRows ? getAvSalesDerivationIdentity(activeAvSalesBucket) : null;
    const projectionKey = getAvResolvedCardCacheKey({safeTab,liveCatalogIncomplete,usePreparedSalesRows,preparedIdentity});
    const cacheKey = JSON.stringify([projectionKey,term,globalThis.GncCustomDriveReports?.booked?.version()]);
    if (avResolvedBaseStateKey === cacheKey && avResolvedBaseStateCache) {
        incrementInternalPerfCounter('viewStateCacheHits');
        return avResolvedBaseStateCache;
    }
    const reusable = avResolvedBaseStateKey && !liveCatalogIncomplete && !avValidPhotosOnly && photoMode==='all'
        && avResolvedBaseStateCache?.projectionKey===projectionKey && !avResolvedBaseStateCache.isPartial;
    const preparedSalesRows = !reusable && usePreparedSalesRows ? getAvSalesRowsForRendering(activeAvSalesBucket, preparedIdentity) : null;
    const exactSalesRows = exactSearchRows.length ? getAvSalesRowsForBucket(activeAvSalesBucket, exactSearchRows) : null;
    const filterBaseItems = reusable ? avResolvedBaseStateCache.filterBaseItems
        : buildAvRawFilterMembership(safeTab,preparedSalesRows || (exactSalesRows ? {rows:exactSalesRows} : null));
    const avFilterState = reusable ? avResolvedBaseStateCache.avFilterState : buildAvSharedFilterState(filterBaseItems);
    let items = avValidPhotosOnly ? avFilterState.filteredItems.filter(hasValidRowPhoto) : avFilterState.filteredItems;
    let needsLotCollapse = avValidPhotosOnly || photoMode === 'valid_photos';
    const searchProfile = isAvCustomerSalesBucket(activeAvSalesBucket) ? 'av_reserves' : 'av_open';
    if (term) items = filterBySearch(items, term, searchProfile);
    if (typeof applyInventoryExcelFilters === 'function') items = applyInventoryExcelFilters('av',items);
    if (!avValidPhotosOnly && term && (!items.length || liveCatalogIncomplete) && safeTab === 'open' && photoMode === 'photos') {
        const matching = findAvPhotoSearchMatches(term, searchProfile);
        if (matching.length) {
            items = items.concat(matching);
            needsLotCollapse = true;
        }
    }
    // The ordinary raw open tab already resolves each lot before filtering.
    if (safeTab === 'open' && needsLotCollapse) items = collapseCanonicalAvLotRows(items);
    items = globalThis.GncCustomDriveReports?.booked?.apply(items) || items;
    avResolvedBaseStateKey = cacheKey;
    avResolvedBaseStateCache = { items, term, filterBaseItems, avFilterState, projectionKey,
        isPartial: liveCatalogIncomplete || !!preparedSalesRows?.partial };
    return avResolvedBaseStateCache;
}

function buildAvRawFilterMembership(tab, prepared) {
    if (avValidPhotosOnly) {
        const rows = getCanonicalValidPhotoRows();
        return isBloomscapesDriveTour() ? scopeSalesRepValidPhotos(rows) : getAvSalesRowsForBucket(activeAvSalesBucket,rows);
    }
    if (getAvPhotoMode() === 'valid_photos') {
        const candidates = canonicalAvPhotoCandidates(fullInventory, getManagerAssignedColumnState(), getSupabaseReadIdentityScope());
        return getAvRawTabItems(tab, {photoCandidates:candidates});
    }
    const rows = getAvRawTabItems(tab,prepared ? {salesRows:prepared.rows} : {});
    return prepared || getAvPhotoMode() === 'photos' ? filterAvStockWindow(tab, rows) : rows;
}

/** @param {string} tab Active AV source. @param {object[]} rows Authorized projection. @returns {object[]} Stock window. */
function filterAvStockWindow(tab, rows) {
    if (tab !== 'open' || activeAvSalesBucket !== 'current' || getAvPhotoMode() === 'valid_photos') return rows;
    const season = getConfiguredCurrentSeasonCode();
    const year = getConfiguredCurrentSalesYearCode();
    return getCanonicalDriveProjection(rows, 'av-season:' + season + ':' + year, () => rows.filter(row => {
        const sale = row.SALEYEAR ?? row.saleyear ?? row.SALESYEAR ?? row.salesyear;
        const code = row.SEASON || row.season;
        if (!sale && !code) return itemMatchesAvCurrentSeasonBucket(row);
        const value = normalizeNcrSalesYearValue(sale);
        return value != null && value <= year && String(code || '').trim().toUpperCase() === season;
    }));
}


function findAvPhotoSearchMatches(term, searchProfile) {
    const extra = getAvNamePhotoSearchRows(term);
    if (!extra.length) return [];
    const eligible = getAvSalesRowsForBucket(activeAvSalesBucket, extra);
    const photos = filterAvStockWindow('open', getAvRawTabItems('open', {salesRows: eligible}));
    const filtered = applyAvColumnFiltersToItems(photos).filter(createAvTopFilterPredicate());
    return filterBySearch(filtered, term, searchProfile);
}

/** @param {object[]} items Authorized cards. @param {string} term Search query. @returns {object} Current AV display projection. */
function getAvDisplayExportContext(items,term) {
    return orderedAvSeasonContext(items, term, avResolvedBaseStateCache, activeAVTab === 'open' ? inventoryActiveSeason() : '');
}
function queueAvViewReads() {
    if (activeAVTab === 'open') {
        const openStockDatasetKey = shouldUseRepAvOpenDataset() ? 'avOpen' : 'master';
        if (!isDatasetLoaded(openStockDatasetKey, 'initial')) {
            queueDatasetLoad(openStockDatasetKey, 'initial', isTouchConstrainedDevice() ? 2200 : 900);
        }
    }
    if (activeAVTab === 'reserves' && !isDatasetLoaded('reserves', 'full')) queueDatasetLoad('reserves', 'full', isTouchConstrainedDevice() ? 2200 : 900);
    if (shouldPrepareAvRepCustomerFilterData()) {
        if (!isDatasetLoaded('reserves', 'full')) queueDatasetLoad('reserves', 'full', isTouchConstrainedDevice() ? 2200 : 900);
        if (!isDatasetLoaded('customerRepMap', 'full')) queueDatasetLoad('customerRepMap', 'full', isTouchConstrainedDevice() ? 2200 : 900);
    }
}

function renderEmptyAvInventory(container, crumb, avState, warm) {
    const { term } = avState;
    if (avState.isPartial && !warm) {
        updateAVExportButton(0);
        renderAvPhotoOutreachPanel([]);
        setContainerHtmlWithSignature(container,
            '<div class="p-8 text-center text-gray-400" role="status">Loading latest AV rows…</div>',
            `av-preparing|${activeAvSalesBucket}|${activeAvPhotoMode}|${term}`);
        crumb.innerText = 'Loading AV inventory';
        return;
    }
    const bucketOption = getAvSalesBucketOption();
    const bucketLabel = bucketOption.emptyLabel || String(bucketOption.label || 'AV rows').toLowerCase();
    const emptyLabel = avState.reportLabel || (getAvPhotoMode() === 'photos' ? `${bucketLabel} with photos` : bucketLabel);
    updateAVExportButton(0);
    renderAvPhotoOutreachPanel([]);
    const emptySignature = buildRowsRenderSignature(`av-empty|${activeAvSalesBucket}|${activeAvPhotoMode}|${term}|${emptyLabel}`, []);
    setContainerHtmlWithSignature(container, `<div class="p-8 text-center text-gray-400">${['valid_photos','photos'].includes(getAvPhotoMode()) ? 'No rows with valid photos match your search.' : `No ${esc(emptyLabel)} found.`}</div>`, emptySignature);
    crumb.innerText = term.length > 0 ? 'Search Results (0)' : `No ${avState.reportLabel || getAvSalesBucketLabel()} rows`;
}

function renderAvInventoryRecords(container,crumb,rows,{sourceView,term,caption,warm}) {
    const prefix = activeAVTab === 'open'
        ? ['av-open',sourceView,activeAvSalesBucket,activeAvPhotoMode]
        : ['av-reserves',sourceView,activeAvReserveMode];
    const pageKey = buildAVBrowsePageKey([...prefix,term,caption].join('|'),rows);
    if (syncDailyUpdateMode(container,'av',renderAV)) {
        crumb.innerText = caption;
        return renderDailyUpdateGrid(container,rows,{view:'av',key:pageKey,sourceView});
    }
    const page = getClientBrowsePage('av',pageKey,rows);
    const footer = renderClientBrowsePageFooter('av',page.key,rows.length,page);
    if (shouldUseChunkedAVOpenRender(page.rows)) {
        renderAVOpenCardsChunked(container,crumb,page.rows,sourceView,caption,footer,{firstPreviewCardSync:warm});
        return;
    }
    crumb.innerText = caption;
    const keys = activeAVTab === 'open'
        ? ['CAV_HOT_PRICE','CAV_ITEMCODE','CAV_HOT_PRICE_MATCH_KEY','AV_RESERVE_CUSTOMER_PREVIEW','AV_RESERVE_QTY_TOTAL']
        : ['ITEMCODE','LOTCODE','LOCATIONCODE','AV_RESERVE_CUSTOMER_PREVIEW','AV_RESERVE_SALESREP_PREVIEW','AV_RESERVE_ROW_COUNT','AV_RESERVE_QTY_TOTAL'];
    const signature = buildRowsRenderSignature(pageKey,page.rows,keys);
    const markup = page.rows.map((row,rowIndex) => generateCard(row,sourceView,'status-teal',{rowIndex})).join('');
    setContainerHtmlWithSignature(container,markup+footer,signature+':page:'+page.pageIndex);
    scheduleDeferredCardPhotoHydration(container);
}

function renderAvInventoryItems(container,crumb,{items,term,isPartial,reportLabel}) {
    const rows = getAvDisplayExportContext(items,term).rows;
    const open = activeAVTab === 'open';
    const sourceView = open && getAvPhotoMode() === 'photos' ? 'av-photo' : 'av';
    const caption = open ? formatAvReadySummary(reportLabel || getAvSalesBucketLabel(),rows.length)
        : term.length > 0 ? `Search Results (${rows.length})`
        : activeAvReserveMode === 'photos' ? `Reserve Location Photos (${rows.length} items)` : `All Reserve Locations (${rows.length} items)`;
    renderAvPhotoOutreachPanel(open && !isPartial ? rows : []);
    renderAvInventoryRecords(container,crumb,rows,{sourceView,term,caption,warm:open && isPartial === true});
}
/** @param {string} farm Warm authorized farm code. @returns {void} Schedules the existing AV derivation for that farm. */
function prepareBloomscapesFarmAvBrowse(farm) {
    if (usesScopedProductionSoc() || !window.AgMetricAvDerivedRows || !window.BloomscapesBatteryGovernor?.canPrewarm()) return;
    const owner=getSupabaseReadIdentityScope();
    const prepare=()=>{
        if (document.hidden || getCurrentVisibleViewId()==='av' || farm!==getBloomscapesFarm()
            || owner!==getSupabaseReadIdentityScope() || !canRenderWarmAvInventory()) return;
        getAvSalesRowsForRendering(activeAvSalesBucket);
    };
    if (typeof requestIdleCallback==='function') requestIdleCallback(prepare,{timeout:3000});
    else setTimeout(prepare,250);
}
function hasPreparedWarmAvRows() {
    const service=window.AgMetricAvDerivedRows;
    if (!service) return false;
    const identity=getAvSalesDerivationIdentity(activeAvSalesBucket);
    return service.peek(identity.key,identity.scope)?.sourceKey===identity.sourceKey;
}

/** @returns {void} Paints the currently authorized AV view and its active filters. */
function renderAV() {
    const container = document.getElementById('av-content');
    const crumb = document.getElementById('av-crumb');
    const prior = container?.__avPendingChunk;
    if (prior) prior.retained = false;
    else cancelChunkRenderWorkForView('av');
    try {
        queueAvCatalogReads();
        const warm = canRenderWarmAvInventory();
        if (ensureViewDataForRender('av')) return;
        applyRepScopedAvState();
        syncAvSecondaryTabs();
        ensureAvDefaultSeasonSelection();
        queueAvViewReads();
        const avState = getCurrentAVBaseItems({usePreparedSalesRows: activeAVTab === 'open'
            && (!warm || usesScopedProductionSoc() || hasPreparedWarmAvRows())});
        const { items, filterBaseItems, avFilterState } = avState;
        renderAvTopControls(filterBaseItems ?? [], avFilterState);
        syncDailyUpdateMode(container,'av',renderAV);
        if (!items.length) {
            return renderEmptyAvInventory(container, crumb, avState, warm);
        }
        updateAVExportButton(avState.isPartial ? 0 : getAVVisibleExportCount(items));
        renderAvInventoryItems(container,crumb,avState);
    } finally {
        if (prior && container.__avPendingChunk === prior && !prior.retained) {
            if (prior.token === avRenderChunkToken) cancelChunkRenderWorkForView('av');
            delete container.__avPendingChunk;
        }
    }
}

/** @param {object} context Authorized AV result window and continuation marker. @returns {IntersectionObserver} Observer owned by that window. */
function mountAvScrollPage(context) {
    const {container,marker}=context;
    const edge=document.createElement('div');
    edge.dataset.avPageEdge='';
    edge.setAttribute('aria-hidden','true');
    marker.replaceWith(edge);
    return newAvScrollObserver(edge,{...context,container,edge});
}

function newAvScrollObserver(edge,context) {
    const observer=new IntersectionObserver(entries=>{
        if (entries.some(entry=>entry.isIntersecting)) queueAvScrollBatch(context);
    },{root:getMainAreaScrollTarget(),rootMargin:'900px'});
    observer.observe(edge);
    return observer;
}

function queueAvScrollBatch(context) {
    const {rows,state}=context;
    if (state.loading || !isAvScrollBatchCurrent(context)) return;
    state.loading=true;
    const end=getAvCardWindowEnd(rows.length,state.index);
    requestAnimationFrame(()=>paintAvScrollBatch(context,end,''));
}

function isAvScrollBatchCurrent({container,edge,state}) {
    return container._avCardWindow===state && edge.isConnected && getCurrentVisibleViewId()==='av';
}
function paintAvScrollBatch(context,end,markup) {
    const {container,edge,rows,sourceView,state}=context;
    if (!isAvScrollBatchCurrent(context)) {
        state.loading=false;
        return;
    }
    const sliceEnd=Math.min(end,state.index+4);
    for (;state.index<sliceEnd;state.index++) {
        markup+=generateCard(rows[state.index],sourceView,'status-teal',{rowIndex:state.index});
    }
    if (state.index<end) {
        requestAnimationFrame(()=>paintAvScrollBatch(context,end,markup));
        return;
    }
    edge.insertAdjacentHTML('beforebegin',markup);
    container.dataset.avWindowCount=String(state.index);
    state.loading=false;
    refreshCartButtons(rows.slice(0,state.index).map(row=>row.DOM_ID));
    scheduleDeferredCardPhotoHydration(container);
    state.observer.disconnect();
    if (state.index>=rows.length) edge.remove();
    else state.observer.observe(edge);
}
