/** @param {string} scope View whose filters are mounted. @returns {Element|null} Visible filter host. */
function getInventoryExcelHost(scope) {
    if (scope==='reclass') return null;
    const browse=getBloomscapesBrowseFilterHost(scope);
    if (browse) return browse;
    const hosts = {drive:'view-drive',av:'view-av',docks:'view-docks',suspend:'view-request',request:'view-request',evalwork:'view-request',locationwork:'view-request',recount:'view-request',shear:'view-shear-list',queueshear:'view-request',smart:'smart-moves-intelligence-panel',eval2:'view-managers',reclass:'argos-reclass-item-inquiry'};
    if (scope==='po') return document.querySelector('[data-transfer-excel]');
    if (scope==='studio') return document.getElementById('view-'+getCurrentVisibleViewId())?.querySelector('[data-studio-excel]');
    const host=document.getElementById(hosts[scope]);
    if (!host || host.closest('.hidden') || host.style.display==='none') return null;
    const view = typeof getCurrentVisibleViewId === 'function' ? getCurrentVisibleViewId() : '';
    if (scope==='eval2' && (view!=='managers' || activeHomeTab !== MANAGER_EVAL_REPORTS_2_VIEW)) return null;
    if (hosts[scope]==='view-request') {
        const tab=normalizeRequestTabValue(activeReqTab), tabs={suspend:['suspend-tag'],request:['pending','reps'],evalwork:['eval-work','shear-test'],locationwork:['location-work','moves'],recount:['recount'],queueshear:['shear-list']};
        if(!tabs[scope]?.includes(tab)) return null;
    }
    if (scope === 'drive') return host.querySelector('#drive-toolbar-rail');
    if (scope === 'av') return host.querySelector('#av-filter-options');
    if (scope === 'docks') return getBloomscapesDocksFilterHost(host);
    if (scope === 'suspend') return host.querySelector('#request-filter-toolbar');
    if (hosts[scope] === 'view-request') return host.querySelector('#request-filter-toolbar');
    if (scope === 'eval2') return host.querySelector('.manager-eval2-native-filters .mobile-browse-filter-panel');
    return host;
}

function getBloomscapesDocksFilterHost(root) {
    mountDocksFilterDisclosure(root);
    const controls=root.querySelector('#docks-filter-controls');
    if (!controls) return null;
    ensureDockFilterControlsShell(controls);
    controls.parentElement.dataset.docksExcelDrawer='true';
    let host=controls.querySelector('[data-docks-excel-fields]');
    if (!host) {
        host=document.createElement('div');
        host.dataset.docksExcelFields='true';
        controls.appendChild(host);
    }
    const existing=root.querySelector(':scope > [data-inventory-excel-scope="docks"]');
    if (existing) host.appendChild(existing);
    return host;
}

/** @param {string} scope Active inventory view. @returns {Array} Filter field and label pairs visible in this view. */
function getVisibleInventoryExcelFields(scope) {
    return getInventoryExcelFields(scope).filter(([field]) => {
        if (scope === 'drive' && isBloomscapesDriveTour()) return field === 'contsize';
        return scope !== 'av' || getAvPhotoMode() !== 'valid_photos' || field !== 'season';
    });
}

/** @param {string} scope Active inventory view. @returns {boolean} Whether the visible toolbar was mounted immediately. */
function commitVisibleExcelFilters(scope) {
    const view=getCurrentVisibleViewId();
    if (scope==='docks' && view==='docks' && getInventoryExcelHost(scope)) {
        mountInventoryExcelFilters(scope);
        return true;
    }
    if (view !== 'request') return false;
    const host=getInventoryExcelHost(scope);
    if (host?.id !== 'request-filter-toolbar') return false;
    mountInventoryExcelFilters(scope);
    return true;
}

/** @param {string} scope The active view. @returns {void} Renders its authorized filter controls. */
function mountInventoryExcelFilters(scope) {
    if (scope === 'drive') mountDriveExcelHeaderFilters();
    if (scope === 'drive') document.querySelectorAll('[data-inventory-excel-scope="'+scope+'"]').forEach(bar=>{if(!bar.closest('#view-drive'))bar.remove();});
    const host=getInventoryExcelHost(scope); if(!host) return;
    let bar=host.querySelector('[data-inventory-excel-scope]');
    if(bar && bar.dataset.inventoryExcelScope!==scope) {bar.remove();bar=null;}
    if(!bar) {bar=document.createElement('section');bar.className='inventory-excel-bar';bar.dataset.inventoryExcelScope=scope;host.appendChild(bar);}
    const fields = getVisibleInventoryExcelFields(scope);
    const fieldKey = JSON.stringify(fields.map(([key])=>key));
    if (bar.dataset.fieldKey === fieldKey && bar.contains(document.activeElement) && bar.querySelector('[data-excel-search]')) return;
    const state=getInventoryExcelState(scope), signature=JSON.stringify([state.revision,state.rows.length,scope === 'av' && getAvPhotoMode(),fields.map(([k])=>[k,state.filters[k]?[...state.filters[k]]:null])]);
    bar.hidden=false;
    if(bar.dataset.signature===signature) {
        if (scope === 'docks') mountDocksPrimaryFilters(host.closest('#view-docks'),bar);
        return;
    }
    bar.dataset.fieldKey = fieldKey;
    bar.dataset.signature=signature;
    bar.innerHTML=inventoryExcelBarHtml(scope);
    if (scope==='studio') bindStudioAssignedFilter(bar,state);
    if (scope === 'docks') mountDocksPrimaryFilters(host.closest('#view-docks'),bar);
}

function moveDriveAdvancedToolbarFields(rail) {
    const retained=document.getElementById('drive-advanced-filters');
    for (const id of ['drive-excel-salesyear-btn','drive-excel-season-btn','drive-excel-lotcode-btn','drive-filters-btn']) {
        const control=document.getElementById(id);
        if (control && retained && rail.contains(control)) retained.appendChild(control);
    }
}

function restoreDriveAdvancedToolbar(rail) {
    // Recover controls from older mobile disclosure markup before removing its wrapper.
    for (const id of ['drive-advanced-filters', 'drive-drill-tabs']) {
        const control = document.getElementById(id);
        if (control && rail.contains(control)) rail.after(control);
    }
    rail.querySelectorAll(':scope > .mobile-browse-filters,#drive-excel-header-filters').forEach(node => node.remove());
}

function mountDriveToolbarFilter(rail,key,label,selected,next) {
    let button = document.getElementById('drive-excel-' + key + '-btn')
        || rail.querySelector('[data-drive-excel-field="' + key + '"]');
    if (!button) {
        button = document.createElement('button');
        button.type = 'button';
    }
    button.id = 'drive-excel-' + key + '-btn';
    button.classList.add('drive-excel-filter-pill');
    button.classList.remove('hidden');
    button.hidden = false;
    button.dataset.excelField = key;
    button.dataset.driveExcelField = key;
    button.setAttribute('aria-haspopup', 'dialog');
    const action = "return openInventoryExcelFilter('drive',this.dataset.excelField,this)";
    if (button.getAttribute('onclick') !== action) button.setAttribute('onclick', action);
    const text = (key === 'contsize' ? 'Size' : 'Hold') + ' ▾';
    if (selected) button.dataset.filterCount = String(selected.size);
    else delete button.dataset.filterCount;
    button.setAttribute('aria-label',label + (selected ? ' (' + selected.size + ' selected)' : ''));
    if (button.textContent !== text) button.textContent = text;
    for (const [property,value] of [['display','inline-flex'],['visibility','visible'],['opacity','1']]) {
        if (button.style.getPropertyValue(property) !== value || button.style.getPropertyPriority(property) !== 'important') {
            button.style.setProperty(property,value,'important');
        }
    }
    if (button.parentElement !== rail || button.nextElementSibling !== next) rail.insertBefore(button,next);
    return button;
}

/** @returns {boolean} Whether the Drive toolbar was available and its controls were mounted. */
function ensureDriveToolbarControls() {
    const rail = document.getElementById('drive-toolbar-rail');
    if (!rail) return false;
    rail.classList.remove('mobile-browse-rail', 'hidden');
    rail.hidden = false;
    const mode = document.getElementById('drive-mobile-mode');
    if (mode && mode.parentElement !== rail) rail.prepend(mode);
    syncBloomscapesDriveTourToolbar(rail, mode);

    moveDriveAdvancedToolbarFields(rail);

    const state = getInventoryExcelState('drive');
    let next = rail.querySelector('[data-inventory-excel-scope="drive"]');
    if (next) next.hidden = false;
    for (const [key, label] of getDriveExcelHeaderFields().filter(([key])=>key==='contsize' || key==='holdstopcode' && !isBloomscapesDriveTour()).reverse()) {
        next = mountDriveToolbarFilter(rail,key,label,state.filters[key],next);
    }
    if (mode && mode.nextElementSibling !== next) rail.insertBefore(mode, next);

    restoreDriveAdvancedToolbar(rail);
    placeBloomscapesFarmFilter(document.getElementById('bloomscapes-farm-selector')?.parentElement, 'drive');
    return true;
}

/** @returns {{missing:boolean,scope?:string}} Whether a mounted view lacks authorized filter controls. */
function getInventoryExcelParityAudit() {
    for (const [scope,state] of getInventoryExcelState.cache?.scopes || []) {
        const host = getInventoryExcelHost(scope);
        if (!host || !state.rows.length) continue;
        const bar = host.querySelector('[data-inventory-excel-scope="'+scope+'"]');
        const primary = scope === 'docks' ? host.closest('#view-docks')?.querySelector('[data-docks-primary-filters]') : null;
        const missing = getVisibleInventoryExcelFields(scope).some(([key]) =>
            !bar?.querySelector('[data-field="'+key+'"]') && !primary?.querySelector('[data-field="'+key+'"]'));
        if (!bar || missing) return {missing:true,scope};
    }
    return {missing:false};
}

function bindStudioAssignedFilter(bar,state) {
    bindBloomscapesChoiceFields(bar,{'studio-assigned':()=>{
        const options=getInventoryExcelOptions(state,'username');
        return [['','All Assigned Users ('+state.optionTotals.get('username')+')'],
            ...options.map(option=>[option.key,(option.label || 'Unassigned')+' ('+option.count+')'])];
    }});
    bar.querySelector('[data-inventory-select="username"]').onchange=event=>setBloomscapesCountedFilter('studio','username',event.target.value);
}
