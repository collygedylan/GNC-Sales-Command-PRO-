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
    if (usesScopedProductionSoc() && currentUser === 'dylan_collyge' && subject !== currentUser) {
        appendTrafficGrantField(root,type,subject,current);
    }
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

function appendTrafficGrantField(root,type,subject,current) {
    const label = root.appendChild(document.createElement('label'));
    label.textContent = 'Traffic';
    const select = label.appendChild(document.createElement('select'));
    select.setAttribute('aria-label','Traffic access');
    select.add(new Option('Set Traffic access',''));
    select.options[0].disabled = true;
    select.add(new Option('Y','Y'));
    select.add(new Option('N','N'));
    const status = label.appendChild(document.createElement('output'));
    status.setAttribute('role','status');
    select.onchange = () => void saveTrafficGrantField(select,status,type,subject,current);
}

async function saveTrafficGrantField(select,status,type,subject,current) {
    select.disabled = true;
    try {
        const saved = await saveTrafficDirectoryGrant(type,subject,select.value);
        if (current()) status.textContent = 'Traffic access saved: '+saved;
    } catch (error) {
        if (current()) {
            select.value = '';
            status.textContent = error.message;
        }
    } finally {
        if (current()) select.disabled = false;
    }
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

function renderLegacyPermissionMatrix(container,users,deps) {
    const mode=container.dataset.accessEditMode||'user';
    const columns=deps.accessPermissionColumns(container.dataset.accessCategory||'actions');
    const entries=mode==='role'?legacyRoleEntries(container,users,deps):users;
    const value=(user,flag)=>resolveMatrixCell(mode,user,flag,users,deps);
    const disabled=(user,flag)=>!deps.isVerifiedManager() || deps.matrixSaves.size>0 ||
        mode==='user' && user.active===false && flag!=='view_all_requests';
    const change=(user,flag,next,label)=>commitLegacyCell({container,users,deps,mode,user,flag,next,label});
    renderPermissionMatrixTable(container,{mode,entries,columns,value,disabled,change});
}

function legacyRoleEntries(container,users,deps) {
    const roles=deps.ROLE_KEYS.filter(role=>!container.dataset.accessRole||role===container.dataset.accessRole);
    return roles.map(role=>{
        const count=users.filter(user=>deps.normalizeRole(user.role)===role).length;
        return {username:role,role,display_name:role.replaceAll('_',' ')+' ('+count+' users)'};
    });
}

async function commitLegacyCell({container,users,deps,mode,user,flag,next,label}) {
    const pending=deps.saveAccessPermission(mode,user.username,flag,next);
    deps.renderAccessMatrix(container,users);
    try {
        const result=await pending;
        if(result)deps.root.showToast?.('Permissions Saved',mode==='role'?"Role '"+user.role+"' updated: set "+label+' = '+next+' for all '+result.count+" users in role '"+user.role+"'.":'Updated '+label+' = '+next+' for '+user.display_name+' only.');
    } catch(error){deps.root.showToast?.('Access save failed',String(error.message||error),true);}
    deps.renderManager(container);
}
    function resolveMatrixCell(mode,user,flag,users,deps) {
        const {state,resolveUserAccessMatrix,accessPermissionValue,normalizeRole}=deps;
        const matrix=mode==='role'?(state.roleMatrices||[]).find(r=>r.role===user.role)?.matrix||{}:resolveUserAccessMatrix(user.username,user.role);
        if(mode!=='role'||flag in matrix||matrix.view_permissions?.[flag]||matrix.sales_rep_access?.[flag.slice(4)])return accessPermissionValue(matrix,flag,mode==='user'?user:null);
        const values=users.filter(u=>normalizeRole(u.role)===user.role).map(u=>accessPermissionValue(resolveUserAccessMatrix(u.username,u.role),flag,u));
        return values.length&&values.every(v=>v===values[0])?values[0]:'—';
    }

/** @returns {Array} Grower inspection permissions shared by both editing modes. */
function growerMatrixColumns() {
    return [['view_grower_tab','View Grower Tab'],['edit_grower_inspections','Edit Grower Inspections'],
        ['view_grower_in_drive','View Grower in Drive'],['edit_note_for_grower','Edit Note for Grower']];
}

function isGrowerMatrixKey(key) {
    return [...growerMatrixColumns(),...pestColumns].some(([field])=>field===key);
}

function matrixRow(document,entry,model) {
    const row=document.createElement('tr'),name=document.createElement('th');
    name.scope='row';name.append(model.name?.(document,entry) ?? (entry.display_name||entry.username));row.append(name);
    for(const [key,label] of model.columns) {
        const value=model.value(entry,key),cell=row.insertCell(),button=document.createElement('button');
        button.type='button';button.textContent=value;button.disabled=model.disabled(entry,key);
        button.setAttribute('aria-label',[entry.username,label,value].join(' '));
        Object.assign(button.dataset,{matrixUser:entry.username,matrixKey:key,value});
        button.onclick=()=>model.change(entry,key,['Y','ALL'].includes(value)?'N':'Y',label);
        cell.append(button);
    }
    return row;
}

/** @param {Element} container Matrix workspace. @param {object} model Entries, columns and commands. @returns {void} */
function renderPermissionMatrixTable(container,model) {
    const document=container.ownerDocument,host=document.createElement('div'),table=document.createElement('table');
    host.className='agdata-access-matrix';host.setAttribute('aria-label',model.mode==='role'?'Role permission matrix':'User permission matrix');
    const head=table.createTHead().insertRow();
    for(const label of [model.mode==='role'?'Role':'User',...model.columns.map(c=>c[1])]){
        const cell=document.createElement('th');cell.scope='col';cell.textContent=label;head.append(cell);
    }
    const body=table.createTBody();
    for(const entry of model.entries)body.append(matrixRow(document,entry,model));
    host.append(table);container.querySelector('.agdata-access-matrix')?.remove();container.append(host);
}

async function requestGrowerMatrix(command={}) {
    const {client,owner}=await requireBloomscapesSession();
    const {data,error}=await client.functions.invoke('prod-app-api/grower_permissions',{body:command});
    await requireBloomscapesOwner(owner);
    if(error || !Array.isArray(data?.users) || !Array.isArray(data?.roles))throw Error('Grower permissions could not be confirmed.');
    return data;
}

async function saveGrowerMatrixCell(mode,target,key,value,previous,normalizeRole) {
    const role=previous.find(row=>normalizeRole(row.role)===target)?.role || target;
    const command={p_scope:mode,p_target:mode==='role'?role:target,p_key:key,p_value:value};
    const data=await (pestColumns.some(([field])=>field===key)?requestPestControl('permissions',command):requestGrowerMatrix(command));
    const affected=data.users.filter(row=>mode==='role'?row.role===role:row.username===target);
    const byName=new Map(previous.map(row=>[row.username,row]));
    return {ok:true,matrixRows:affected.map(row=>({...byName.get(row.username),...row}))};
}

const pestColumns=[['view_pest_control_tab','View Pest Control Tab'],
    ['review_pest_diagnostics','Review Pest Diagnostics'],['edit_scout_reports','Edit Scout Reports']];

globalThis.GncGrowerMatrix={columns:()=>[...growerMatrixColumns(),...pestColumns],isKey:isGrowerMatrixKey,save:saveGrowerMatrixCell,renderLegacy:renderLegacyPermissionMatrix};
