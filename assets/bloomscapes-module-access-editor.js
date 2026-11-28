const PERSONAL_SCOPE_EDIT_MODULES = Object.freeze({
    drive:'Drive Mode',studio:'Field Work Studio',request:'Que',walkie:'Push to Talk',
    'borrowed-work':'Borrowed Help','time-cards':'Time Cards',av:'AV','disease-pest':'QC',
    'hl-order':'PO Management','smart-moves':'Smart Sales & Move Intelligence',managers:'Managers',
    messages:'Messages',reports:'Reports',docks:'Docks','historical-requests':'Historical Requests',
    'flyer-folders':'Flyer Folders','field-work-consolidation':'Consolidate',eval2:'Eval Reports'
});

async function mountBloomscapesPersonalScopeEditor(host,username) {
    if (currentUser!=='dylan_collyge' || username===currentUser || borrowedHelpPreview()) return;
    const owner=getSupabaseReadIdentityScope();
    const section=host.appendChild(document.createElement('details'));
    section.innerHTML='<summary>User scope</summary><p role="status"></p>';
    const status=section.querySelector('p');
    section.addEventListener('toggle',async()=>{
        if (!section.open) return;
        try {
            status.textContent='Loading user scope…';
            const scope=await requestBloomscapesPersonalScope(username);
            if (section.isConnected && owner===getSupabaseReadIdentityScope()) {
                renderBloomscapesPersonalScopeEditor(section,status,username,scope,owner);
            }
        } catch (error) { if (section.isConnected) status.textContent=error.message; }
    },{once:true});
}

function renderBloomscapesPersonalScopeEditor(section,status,username,scope,owner) {
    const form=section.appendChild(document.createElement('form'));
    form.innerHTML='<label>Allowed warehouses <input name="warehouses" required></label>'
        +'<label>Allowed plant groups <input name="plantgroups" required></label>'
        +'<fieldset><legend>Module access</legend></fieldset><button type="submit">Save user scope</button>';
    form.elements.warehouses.value=scope.allowed_warehouses?.join(', ') || '';
    form.elements.plantgroups.value=scope.allowed_plantgroupcodes?.join(', ') || '';
    const fieldset=form.querySelector('fieldset');
    for (const [key,title] of Object.entries(PERSONAL_SCOPE_EDIT_MODULES)) {
        const label=fieldset.appendChild(document.createElement('label'));
        label.textContent=title;
        const select=label.appendChild(document.createElement('select'));
        select.name=key;
        for (const level of ['HIDDEN','VIEW_ONLY','FULL_EDIT']) select.add(new Option(level,level));
        select.value=scope.module_access?.[key] || 'HIDDEN';
    }
    status.textContent='';
    form.onsubmit=event=>{
        event.preventDefault();
        void saveBloomscapesPersonalScopeEditor(form,status,username,owner);
    };
}

async function saveBloomscapesPersonalScopeEditor(form,status,username,owner) {
    const button=form.querySelector('button');
    const values=new FormData(form);
    const tokens=name=>String(values.get(name)).split(',').map(value=>value.trim()).filter(Boolean);
    button.disabled=true;
    try {
        await requestBloomscapesPersonalScope(username,{
            allowed_warehouses:tokens('warehouses'),allowed_plantgroupcodes:tokens('plantgroups'),
            module_access:Object.fromEntries(Object.keys(PERSONAL_SCOPE_EDIT_MODULES).map(key=>[key,values.get(key)]))
        });
        if (form.isConnected && owner===getSupabaseReadIdentityScope()) status.textContent='User scope saved.';
    } catch (error) { if (form.isConnected) status.textContent=error.message; }
    finally { if (form.isConnected) button.disabled=false; }
}

/** Mount the user and role access editor for the signed-in administrator.
 * @param {HTMLElement} host Editor container.
 * @returns {Promise<void>} Resolves after the permissions are displayed.
 */
async function mountBloomscapesModuleAccess(host) {
    const owner=getSupabaseReadIdentityScope();
    const root=host.appendChild(document.createElement('details'));
    root.dataset.moduleAccess='true';
    root.appendChild(document.createElement('summary')).textContent='Module access · Users and roles · HIDDEN / VIEW_ONLY / FULL_EDIT';
    const status=root.appendChild(document.createElement('p'));status.setAttribute('role','status');
    try {
        const rows=await readBloomscapesModuleAccess();
        if (!root.isConnected || owner!==getSupabaseReadIdentityScope()) return;
        for (const row of rows) appendBloomscapesModuleAccess(root,status,row);
    } catch(error) {if (status.isConnected) status.textContent=error.message;}
}

function appendBloomscapesModuleAccess(root,status,row) {
    const names={hl_po:'PO Management',messages:'Messages',walkie:'Push to Talk Walkie',nursery_command:'Nursery Command reference tables'};
    const label=root.appendChild(document.createElement('label'));
    label.textContent=row.subject_type+' '+row.subject_key+' · '+names[row.view_key];
    const select=label.appendChild(document.createElement('select'));
    for (const level of ['HIDDEN','VIEW_ONLY','FULL_EDIT']) select.add(new Option(level,level));
    select.value=row.access_level;
    select.disabled=row.subject_type==='USER' && row.subject_key==='dylan_collyge';
    select.addEventListener('change',()=>void dispatchBloomscapesModuleAccess(select,status,row));
}

async function dispatchBloomscapesModuleAccess(select,status,row) {
    const owner=getSupabaseReadIdentityScope(),level=select.value;
    select.disabled=true;
    try {
        const receipt=await saveBloomscapesModuleAccess(row,level);
        if (!select.isConnected || owner!==getSupabaseReadIdentityScope()) return;
        invalidateScopedSecondarySnapshots('picker-users:');
        row.access_level=receipt.access_level;status.textContent='Saved '+row.subject_key+' · '+row.view_key+' · '+level;
    } catch(error) {
        if (select.isConnected) {select.value=row.access_level;status.textContent=error.message;}
    } finally {select.disabled=false;}
}

/** Mount the consolidation grant for the selected directory subject.
 * @param {HTMLElement} host Editor container.
 * @param {string} type Subject type.
 * @param {string} key Subject identifier.
 * @returns {void}
 */
function mountConsolidationGrantControl(host,type,key) {
    if (borrowedHelpPreview() || currentUser !== 'dylan_collyge') return;
    const owner = getSupabaseReadIdentityScope();
    const current = () => label.isConnected && owner === getSupabaseReadIdentityScope() && !borrowedHelpPreview();
    const label = host.appendChild(document.createElement('label'));
    label.className = 'consolidation-grant-control';
    label.textContent = 'Field Work Consolidation';
    const select = label.appendChild(document.createElement('select'));
    select.setAttribute('aria-label','Field Work Consolidation');
    select.disabled = true;
    select.add(new Option('N','N'));
    select.add(new Option('Y','Y'));
    const status = label.appendChild(document.createElement('span'));
    status.setAttribute('role','status');
    status.textContent = 'Loading…';
    const editable = type === 'USER' && canEditConsolidationUserGrant(key);
    void runConsolidationAccessSettings(type,key).then(grant => {
        if (!current()) return;
        select.value = grant;
        select.disabled = !editable;
        status.textContent = '';
        if (editable) select.onchange = () => void dispatchConsolidationGrant(select,status,key,current);
    }).catch(error => { if (current()) status.textContent = error.message; });
}

async function dispatchConsolidationGrant(select,status,key,current) {
    const requested = select.value;
    select.disabled = true;
    status.textContent = 'Saving…';
    try {
        const grant = await runConsolidationAccessSettings('USER',key,requested === 'Y');
        if (!current()) return;
        select.value = grant;
        status.textContent = 'Saved.';
        if (key === currentUser) await window.GncUserAccessControl?.loadSelf?.({force:true});
    } catch (error) {
        if (!current()) return;
        select.value = requested === 'Y' ? 'N' : 'Y';
        status.textContent = error.message;
    } finally {
        if (current()) select.disabled = false;
    }
}

Object.assign(globalThis,{mountConsolidationGrantControl});

/** Mount the dock workflow controls for one directory subject.
 * @param {HTMLElement} host Editor container.
 * @param {string} type Subject type.
 * @param {string} subject Subject identifier.
 * @returns {void}
 */
function mountDockPipelineAccess(host,type,subject) {
    if (!subject || borrowedHelpPreview()) return;
    const identity = getSupabaseReadIdentityScope();
    const root = document.createElement('fieldset');
    root.dataset.dockPipelineAccess = subject;
    root.innerHTML = '<legend>Docks workflow access</legend><p role="status">Loading access…</p>';
    host.append(root);
    const current = () => root.isConnected && identity === getSupabaseReadIdentityScope() && !borrowedHelpPreview();
    const status = root.querySelector('[role="status"]');
    void requestDockPipelineSettings(type,subject).then(receipt=>{
        if (!current()) return;
        status.textContent = '';
        for (const field of dockPipelineViews) appendDockPipelineAccessField(root,field,receipt,status,current);
        if (type === 'USER' && receipt.view_shipping) {
            const capability = root.appendChild(document.createElement('output'));
            capability.textContent = 'Shipping · '+receipt.view_shipping;
        }
    }).catch(error=>{if (current()) status.textContent = error.message;});
}

function appendDockPipelineAccessField(root,[key,name],receipt,status,current) {
    const label = document.createElement('label');
    label.textContent = name;
    const select = document.createElement('select');
    select.name = key;
    select.add(new Option('N','N'));
    select.add(new Option('Y','Y'));
    select.value = receipt.permissions[key] === 'Y' ? 'Y' : 'N';
    select.disabled = !receipt.editable;
    label.append(select);
    root.append(label);
    select.addEventListener('change',()=>void saveDockPipelineAccessField(select,key,receipt,status,current));
}

async function saveDockPipelineAccessField(select,key,receipt,status,current) {
    const former = receipt.permissions[key] === 'Y' ? 'Y' : 'N';
    const value = select.value;
    select.disabled = true;
    try {
        const saved = await requestDockPipelineSettings(receipt.subject_type,receipt.subject_key,{[key]:value});
        if (!current()) return;
        receipt.permissions[key] = saved.permissions[key];
        select.value = saved.permissions[key] === 'Y' ? 'Y' : 'N';
        status.textContent = 'Saved';
    } catch (error) {
        if (!current()) return;
        select.value = former;
        status.textContent = error.message;
    } finally {
        if (current()) select.disabled = false;
    }
}
