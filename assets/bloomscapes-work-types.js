const BLOOMSCAPES_STUDIO_PHASES=[
    ['cans','Can Filling','CAN_FILLING','Can Filling',''],
    ['bunch','Bunch Notes','BUNCH_NOTES','Bunch & Tie','Overwinter Process: Grade · Bunch · Consolidate'],
    ['consolidate','Consolidate Inventory','HAULING','Consolidate',''],
    ['shear','Shearing','SHEARING','Add to Shear List',''],
    ['grading','Shift Grading','Y_GRADING','Shift Grading',''],
    ['hauling','Hauling','HAULING','Haul',''],
    ['counts','Block Counts & Poly / Spread','BUNCH_NOTES','Bunch Count','']
];

const BLOOMSCAPES_STUDIO_LEGACY_ROUTES=Object.assign(Object.create(null),{
    'field-jobs':'','bloomscapes-field-jobs':'','bunch-note':'bunch','bunch-notes':'bunch',
    'bloomscapes-bunch-notes':'bunch','grading':'grading','bloomscapes-grading':'grading','shift-grading':'grading',
    'can-fill':'cans','can-filling':'cans','bloomscapes-can-filling':'cans','shear-list':'shear',
    'shearing':'shear','bloomscapes-shearing':'shear','location-moves':'consolidate',
    'location-work':'consolidate','consolidate-inventory':'consolidate',
    'hauling':'hauling','field-work-hauling':'hauling','bloomscapes-hauling':'hauling'
});

/**
 * @param {string} route Requested studio route.
 * @returns {string|undefined} Work studio phase associated with a route.
 */
function bloomscapesStudioRoute(route) {
    return BLOOMSCAPES_STUDIO_LEGACY_ROUTES[route];
}

/**
 * @param {Element|Document} root Root of the mounted surface.
 * @param {HTMLFormElement} form Current form.
 * @param {object} options Configuration for this operation.
 * @returns {void} Selects the initial phase and shows its eligible controls.
 */
function bindBloomscapesWorkTypes(root,form,options) {
    const phase=BLOOMSCAPES_STUDIO_PHASES.find(([id])=>id===options.phase);
    if (!phase) return;
    root.dataset.studioPhase=phase[0];
    selectBloomscapesStudioAction(form,phase[3]);
    root.querySelector('[data-work-browser]').hidden=options.quick===true;
}

/**
 * @param {Element|Document} root Root of the mounted surface.
 * @param {string} sourceId Physical inventory row ID.
 * @returns {void} Mounts the current editor alongside the chosen row.
 */
function placeBloomscapesWorkRowEditor(root,sourceId) {
    const panel=root.querySelector('[data-work-row-editor]');
    const source=[...root.querySelectorAll('[data-work-source-row]')]
        .find(button=>button.dataset.workSourceRow===sourceId);
    (source?.closest('article') || root).appendChild(panel);
    panel.hidden=false;
}

/**
 * @param {HTMLElement} host Mounted view host.
 * @returns {void} Retains the row editor while the list is replaced.
 */
function parkBloomscapesWorkRowEditor(host) {
    const root=host.closest('[data-work-creator]');
    const panel=root?.querySelector('[data-work-row-editor]');
    if (panel && host.contains(panel)) root.appendChild(panel);
}

/**
 * @param {string} key View or filter key.
 * @returns {string} Area permission required by the work studio phase.
 */
function bloomscapesStudioPermission(key) {
    if (key === 'hauling') return 'field-work-hauling';
    if (key === 'consolidate') return 'consolidate-inventory';
    return 'studio-'+key;
}

/**
 * @param {string} kind Work queue kind.
 * @param {string} action Selected work action.
 * @returns {boolean} Whether the current user may create the selected work.
 */
function bloomscapesCanChooseWork(kind, action) {
    return !(typeof borrowedHelpPreview === 'function' && borrowedHelpPreview())
        && allowsBloomscapesMovementAction(action)
        && (isFullAppAdministrator() || bloomscapesFieldQueueState.canCreate?.[kind]===true);
}

/**
 * @param {string} action Selected work action.
 * @returns {boolean} Whether the active area permits the movement.
 */
function allowsBloomscapesMovementAction(action) {
    if (typeof isBloomscapesAreaScoped !== 'function' || !isBloomscapesAreaScoped()) return true;
    return getBloomscapesWorkActionPermission(action).every(key => allowsBloomscapesAreaSubview(key, 'FULL_EDIT'));
}

/**
 * @param {HTMLFormElement} form Current form.
 * @param {string} action Selected work action.
 * @returns {boolean} Whether the action was accepted and applied.
 */
function selectBloomscapesStudioAction(form,action) {
    const entry=BLOOMSCAPES_LIFECYCLE_ACTIONS.find(([label])=>label===action)
        || (action==='Custom Bunch Note' && [action,'BUNCH_NOTES']);
    if (!entry || !bloomscapesCanChooseWork(entry[1],action)) return false;
    form.elements.workView.value=entry[1];
    syncBloomscapesWorkCreatorKind(form);form.elements.actionType.value=action;
    syncBloomscapesWorkDetailFields(form);
    return true;
}

function syncBloomscapesWorkDetailFields(form) {
    const kind=form.elements.workView.value;
    form.elements.targetLocation.closest('label').hidden=!['HAULING','Y_GRADING'].includes(kind);
    form.elements.targetLocation.required=['HAULING','Y_GRADING'].includes(kind);
    form.elements.actionType.closest('label').hidden=kind!=='BUNCH_NOTES';
    form.elements.quantity.closest('label').hidden=kind==='SHEARING';
    form.elements.quantity.disabled=kind==='SHEARING';
    form.elements.percent.required=kind==='SHEARING';
    for (const name of ['container','media','fertilizer']) form.elements[name].closest('label').hidden=kind!=='CAN_FILLING';
}

/**
 * @param {Element|Document} root Root of the mounted surface.
 * @param {HTMLFormElement} form Current form.
 * @returns {void} Updates destination choices for the source row.
 */
function syncBloomscapesWorkDestinations(root,form) {
    const source=bloomscapesWorkBrowserRows().find(row=>String(row.UNIQUE_ID || row.unique_id)===form.elements.sourceId.value);
    if (!source) return;
    const consolidate=form.elements.actionType.value==='Consolidate';
    const rows=consolidate?bloomscapesConsolidationCandidates(source):bloomscapesWorkBrowserRows();
    const locations=[...new Set(rows.map(row=>row.LOCATIONCODE || row.locationcode))].filter(Boolean).sort();
    const prior=form.elements.targetLocation.value;
    form.elements.targetLocation.replaceChildren(new Option('Choose destination',''),...locations.map(location=>new Option(location,location)));
    if (locations.includes(prior)) form.elements.targetLocation.value=prior;
    let choices=root.querySelector('[data-consolidation-destinations]');
    if (!choices) {choices=document.createElement('div');choices.dataset.consolidationDestinations='true';form.elements.targetLocation.closest('label').after(choices);}
    choices.replaceChildren();choices.hidden=!consolidate;
    prefillBloomscapesPlanningWork(form,source);
    if (!consolidate) return;
    if (!rows.length) choices.textContent='No other location holds this item within the active App SaleYear.';
    void hydrateBloomscapesConsolidationSpace(root,form,choices,source);
    void ensureBloomscapesPlanningRows([source,...rows]).then(()=>{
        if (!choices.isConnected || form.elements.sourceId.value!==String(source.UNIQUE_ID || source.unique_id)) return;
        for (const button of choices.querySelectorAll('[data-consolidation-destination]')) {
            const row=rows.find(row=>(row.LOCATIONCODE || row.locationcode)===button.dataset.consolidationDestination);
            if (row) decorateBloomscapesConsolidationChoice(button,row,source);
        }
    });
    for (const row of rows) {
        const button=choices.appendChild(document.createElement('button'));button.type='button';
        const location=row.LOCATIONCODE || row.locationcode;button.dataset.consolidationDestination=location;button.dataset.consolidationLot=String(row.LOTCODE || row.lotcode);
        button.textContent=bloomscapesConsolidationDestinationLabel(row);
        button.addEventListener('click',()=>{form.elements.targetLocation.value=location;form.elements.targetLocation.dispatchEvent(new Event('change'));});
    }
}

async function hydrateBloomscapesConsolidationSpace(root,form,choices,source) {
    if (typeof readBloomscapesConsolidationDestinations!=='function') return;
    const id=String(source.UNIQUE_ID || source.unique_id),owner=getSupabaseReadIdentityScope();
    const revision=String(Number(root.dataset.destinationRevision || 0)+1);root.dataset.destinationRevision=revision;
    try {
        const rows=await readBloomscapesConsolidationDestinations(id);
        if (!root.isConnected || owner!==getSupabaseReadIdentityScope() || root.dataset.destinationRevision!==revision
            || form.elements.sourceId.value!==id || form.elements.actionType.value!=='Consolidate') return;
        for (const button of choices.querySelectorAll('[data-consolidation-destination]')) {
            const matches=rows.filter(row=>row.LOCATIONCODE===button.dataset.consolidationDestination);
            const lot=button.dataset.consolidationLot;
            const row=matches.find(row=>String(row.LOTCODE)===lot);
            if (row) {
                button.textContent=bloomscapesConsolidationDestinationLabel({...resolveCanonicalInventoryRow(row),open_beds:row.open_beds,can_space:row.can_space});
                decorateBloomscapesConsolidationChoice(button,row,source);
            }
        }
    } catch (error) {
        if (root.isConnected && root.dataset.destinationRevision===revision && form.elements.sourceId.value===id) {
            const status=choices.appendChild(document.createElement('p'));status.textContent=error.message;
        }
    }
}

function canDisplayFieldWorkSubview(key) {
    if (key === 'tree-grading' && !canCreateBloomscapesTreeGrading()) return false;
    if (key === 'water') return typeof phWaterMayOpen === 'function' && phWaterMayOpen();
    return key === 'consolidate' ? canViewFieldWorkConsolidation()
        : allowsBloomscapesAreaSubview(bloomscapesStudioPermission(key));
}

/** @param {Element} frame Mounted advisor workspace.
 * @returns {void} Binds the work type controls. */
function mountFieldWorkConsolidationSubview(frame) {
    const rail = frame.querySelector('[data-consolidation-subview]');
    if (canReturnToFieldWorkStudio()) {
        const back = document.createElement('button');
        back.type = 'button';
        back.dataset.studioReturn = '';
        back.textContent = '← Work Types';
        back.onclick = () => openBloomscapesFieldWorkStudio();
        rail.before(back);
    }
    const choices = BLOOMSCAPES_STUDIO_PHASES.filter(([key])=>canDisplayFieldWorkSubview(key));
    mountModuleSubviewDropdown(rail,{choices,value:'consolidate',select:key=>{
        if (key !== 'consolidate') openBloomscapesFieldWorkStudio(key);
    }});
}

const studioTilePaths = {
    cans: 'M5 9h14l-2 12H7L5 9Zm3 0V7a4 4 0 0 1 8 0v2',
    bunch: 'M12 21V10m0 5C6 15 4 10 4 5c5 0 8 4 8 10Zm0-4c0-5 3-8 8-9 0 6-3 9-8 9Z',
    consolidate: 'm2 7 5-3 5 3-5 3-5-3Zm0 0v6l5 3 5-3V7m0 7 5-3 5 3-5 3-5-3Zm0 0v5l5 3 5-3v-5',
    shear: 'M10 15 21 3M9 8l11 11M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm0 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    grading: 'M4 5h15M4 11h10M4 17h5m7-1 2 2 4-5',
    hauling: 'M2 5h12v12H2V5Zm12 5h4l4 4v3h-8M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    counts: 'M3 3h18v18H3zM9 3v18m6-18v18M3 9h18M3 15h18',
    'tree-grading': 'm12 2-6 8h3l-5 7h7v5h2v-5h7l-5-7h3l-6-8Z',
    water: 'M12 2S5 10 5 15a7 7 0 0 0 14 0c0-5-7-13-7-13Zm-3 14a3 3 0 0 0 3 3'
};

function renderStudioTile(key, label, kind, description) {
    const type = kind ? ' data-work-type="'+(kind==='HAULING'?'CONSOLIDATE_INVENTORY':kind)+'"' : '';
    return '<button type="button" hidden class="home-module-tile" data-open-module="'+key+'"'+type+'>'
        +'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"'
        +' stroke-linecap="round" stroke-linejoin="round"><path d="'+studioTilePaths[key]+'"/></svg>'
        +'<strong>'+esc(label)+'</strong>'+(description?' <span>'+esc(description)+'</span>':'')+'</button>';
}
