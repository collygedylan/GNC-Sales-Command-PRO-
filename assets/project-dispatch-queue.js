const projectDispatchPanels = new WeakSet();

/** @param {HTMLElement} panel @returns {void} */
function attachProjectDispatchEvents(panel) {
    if (projectDispatchPanels.has(panel)) return;
    projectDispatchPanels.add(panel);
    panel.addEventListener('click', handleProjectDispatchClick);
    panel.addEventListener('submit', handleProjectDispatchSubmit);
    panel.addEventListener('input', handleProjectDispatchInput);
}

function handleProjectDispatchClick(event) {
    if (activeReqTab !== 'projects') return;
    const button=event.target.closest('button');
    if (button?.dataset.projectOpen) return selectProjectLevel(button.dataset.projectOpen);
    if (button?.dataset.projectRow && projectDrill) return selectProjectLevel(projectDrill.id,button.dataset.projectRow);
    if (button?.hasAttribute('data-project-finish')) return void completeProjectLocations(button);
    const filter = event.target.closest('[data-project-filter]');
    if (filter) {
        projectDrill=null;
        projectQueueFilter = filter.dataset.projectFilter;
        renderCurrentInventoryProjectQueue(true);
    }
    if (event.target.closest('[data-project-refresh]')) ensureQueueInventoryProjectsData(true);
}

async function completeProjectLocations(button) {
    const root=button.closest('.project-queue-card');
    const forms=[...root.querySelectorAll('form[data-project-action="complete"]')];
    if (button.disabled || !forms.length || !forms.every(form=>form.reportValidity())) return;
    const scope=getSupabaseReadIdentityScope();
    button.disabled=true;
    try {
        for (const form of forms) {
            if (!form.isConnected || scope!==getSupabaseReadIdentityScope()) return;
            if (!await submitProjectDispatchForm(form,true)) return;
            const saved=inventoryProjectRows.find(row=>row.project_id===form.dataset.projectId && row.id===form.dataset.projectRowId);
            if (saved?.status!=='done' || !saved.completed_at) return;
            form.replaceWith(document.createTextNode('Completed by '+saved.completed_by+' · '+saved.completed_at));
        }
        selectProjectLevel('');
    } finally {
        button.disabled=false;
    }
}

function handleProjectDispatchInput(event) {
    const form = event.target.closest('form[data-project-action]');
    if (!form) return;
    if (event.target.name === 'directoryQuery') return filterProjectDispatchDirectory(event.target);
    form.dataset.dirty = 'true';
    delete form.dataset.commandId;
}

function handleProjectDispatchSubmit(event) {
    const form = event.target.closest('form[data-project-action]');
    if (!form) return;
    event.preventDefault();
    void submitProjectDispatchForm(form);
}

async function submitProjectDispatchForm(form,batch=false) {
    if (form.dataset.saving === 'true') return;
    const project = inventoryProjects.find(row => row.id === form.dataset.projectId);
    if (!project || !form.reportValidity()) return;
    const scope = getSupabaseReadIdentityScope();
    const status = form.querySelector('[data-project-command-status]');
    const controls = [...form.elements].filter(control => !control.disabled);
    const values = new FormData(form);
    form.dataset.saving = 'true';
    controls.forEach(control => { control.disabled = true; });
    status.textContent = 'Saving…';
    try {
        const rowId = form.dataset.projectRowId;
        const receipt = rowId ? await completeProjectDispatchWork(form, values, project, scope)
            : await sendProjectDispatchAssignment(form, values, project);
        if (scope !== getSupabaseReadIdentityScope()) return;
        resolveProjectDispatchReceipt(receipt, project.id, rowId);
        syncRequestTabButtons();
        if (batch) return true;
        if (form.isConnected && activeReqTab === 'projects') {
            projectDrill=null;
            // Keep the worker's next assignment in view after a row receipt.
            renderCurrentInventoryProjectQueue(true);
        }
    } catch (error) {
        status.textContent = error.message;
    } finally {
        delete form.dataset.saving;
        controls.forEach(control => { control.disabled = false; });
    }
}

function sendProjectDispatchAssignment(form, values, project) {
    const commandId = form.dataset.commandId ||= crypto.randomUUID();
    return inventoryProjectApi('project_dispatch', {
        commandId, projectId: project.id, updatedAt: project.updated_at, workers: values.getAll('worker'), notes: values.get('notes')
    });
}

function collectProjectDispatchAnswers(project, values) {
    return Object.fromEntries(getInventoryProjectCustomDefinitions(project).flatMap(def => {
        const answer = String(values.get('custom-' + def.id) || '').trim();
        if (!answer) return [];
        const type = def.answer_type || def.type;
        const value = type === 'number' ? Number(answer) : type === 'boolean' ? answer === 'true' : answer;
        return [[def.id, value]];
    }));
}

async function completeProjectDispatchWork(form, values, project, scope) {
    const rowId = form.dataset.projectRowId;
    const worker = values.get('performer') || getProjectDispatchUser();
    const identity = { projectId: project.id, rowId, worker };
    const file = form.elements.namedItem('photo')?.files?.[0];
    const proof = file?.size ? await uploadProjectDispatchPhoto(form, file, identity, scope) : '';
    if (scope !== getSupabaseReadIdentityScope()) throw new Error('The signed-in account changed.');
    const counts = Object.fromEntries(['qty_graded_out','qty_hauled','qty_discarded'].map(key =>
        [key, values.get(key) ? Number(values.get(key)) : null]));
    const receipt = await inventoryProjectApi('project_complete_work', {
        ...identity, completion: { ...counts, photo_path: proof, notes: values.get('notes'),
            marked_with: values.get('marked_with'), custom_variables: collectProjectDispatchAnswers(project,values),
            task_checks: Object.fromEntries(getProjectTaskTypes(project).map(task => [task.type, values.has('task-' + task.type)])) }
    });
    const saved = receipt?.rows?.find(row => row.id === rowId);
    const override = form.projectProof?.mlReview;
    if (override?.id && saved?.status === 'done' && saved.completion_meta?.photo_url === form.projectProof.url) {
        void globalThis.GncMlPhotoGuard?.published(override,form.projectProof.url,
            () => scope === getSupabaseReadIdentityScope());
    }
    return receipt;
}

async function uploadProjectDispatchPhoto(form, file, identity, scope) {
    if (form.projectProof?.file === file) return form.projectProof.path;
    const optimized = await optimizePhotoBlobForUpload(file, file.name, { mainOnly:false });
    if (scope !== getSupabaseReadIdentityScope()) throw new Error('The signed-in account changed.');
    const mlReview = await reviewProjectPhoto(optimized,identity,form,scope);
    const blob = optimized.blob || file;
    const encoded = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('The photo could not be read.'));
        reader.readAsDataURL(blob);
    });
    if (scope !== getSupabaseReadIdentityScope()) throw new Error('The signed-in account changed.');
    const result = await inventoryProjectApi('project_upload_proof', { ...identity, bytes: encoded, mime: blob.type });
    if (!result?.path) throw new Error('Photo upload could not be verified.');
    form.projectProof = {file,path:result.path,url:result.publicUrl,mlReview};
    return result.path;
}

async function reviewProjectPhoto(optimized, identity, form, scope) {
    const guard = globalThis.GncMlPhotoGuard;
    if (!guard) return {};
    const row = inventoryProjectRows.find(candidate => candidate.id === identity.rowId && candidate.project_id === identity.projectId);
    if (!row) return {};
    const result = await guard.review({optimized,identity:guard.identity(row,identity.rowId),
        current:()=>form.isConnected && scope === getSupabaseReadIdentityScope()});
    if (!result.cancelled) return result;
    form.elements.namedItem('photo').value = '';
    throw new Error('Select a replacement photo to complete this row.');
}

function bloomProjectSalesSelection(draft, value) {
    const salesrep = value('salesrep');
    const customername = value('customername');
    const consigneename = value('consigneename');
    const rep = getAllRequestModalRepOptions().find(row => normalizeRepDisplayOrder(row.label) === salesrep);
    const pair = draft.pairs.find(row => getCustomerRepMapCustomerValue(row) === customername
        && getCustomerRepMapConsigneeValue(row) === consigneename);
    if (!rep || (!pair && !(customername === 'N/A' && consigneename === 'N/A'))) {
        throw new Error('Choose a Sales Rep and one of their Customer / Consignee pairs.');
    }
    return { salesrep, customername, consigneename, salesrepid: pair?.salesrepid || pair?.SALESREPID || rep.salesrepId || '' };
}

function bloomProjectQuestions(draft, form, value) {
    const checked = (key, id) => form.elements.namedItem('custom-' + key + '-' + id)?.checked === true;
    return draft.customVariables.filter(id => checked('include',id)).map(id => {
        const type = value('custom-type-' + id);
        const choices = type === 'select' ? [...new Set(value('custom-choices-' + id).split(',').map(word => word.trim()).filter(Boolean))] : [];
        if (type === 'select' && !choices.length) throw new Error('Add at least one dropdown choice.');
        return { id, label: value('custom-label-' + id), type: type === 'select' ? 'text' : type,
            answer_type: type, choices, required: checked('required',id), save_template: checked('save',id) };
    });
}

function bloomProjectSnapshotRow(row, gradeQty, marking, assigned) {
    return {
        itemcode: row.ITEMCODE, locationcode: row.LOCATIONCODE, lotcode: row.LOTCODE, commonname: row.COMMONNAME || '',
        contsize: row.CONTSIZE || '', grade_qty: gradeQty, marked_with: marking, grader_username: assigned,
        snapshotMetrics: {
            master_uid: row.UNIQUE_ID || row.unique_id || '', onHand: row.PTRONHAND, available: row.PTRAVAILABLE,
            openStock: getCardOpenStockValue(row), locOnHand: getCardLocationOnHandValue(row), spec: row.SPEC || '',
            photo: getRowPhotoLink(row,'drive') || ''
        }
    };
}

function bloomProjectPhysicalRows(rows, grade, marking, assigned) {
    const weights = rows.map(row => Math.max(1, Number(String(row.PTRONHAND || 0).replaceAll(',','')) || 1));
    let remaining = grade?.target_qty || rows.length;
    let weight = weights.reduce((sum, quantity) => sum + quantity, 0);
    return rows.map((row,index) => {
        const left = rows.length - index - 1;
        const qty = left ? Math.min(remaining - left, Math.max(1, Math.round(remaining * weights[index] / weight))) : remaining;
        remaining -= qty;
        weight -= weights[index];
        return bloomProjectSnapshotRow(row, qty, marking, assigned);
    });
}

function buildBloomProjectPayload(draft, form) {
    const value = name => String(form.elements.namedItem(name)?.value || '').trim();
    const start_date = value('startDate');
    const finish_by_date = value('finishByDate');
    if (finish_by_date < start_date) throw new Error('Finish By Date must be on or after Start Date.');
    const definitions = bloomProjectQuestions(draft, form, value);
    const tasks = collectBloomProjectTasks(form);
    const grade = tasks.find(task => task.type === 'grading');
    if (grade && (!Number.isSafeInteger(grade.target_qty) || grade.target_qty < draft.rows.length)) {
        throw new Error('Target Count must be a whole number with at least one plant per selected row.');
    }
    const parameters = { ...draft.parameters, count: Boolean(grade), spec: Boolean(grade) };
    const marked_with = parameters.marking ? value('task-ribbon') || 'N/A' : '';
    const project_meta = {
        builder_version: 2, display_id: draft.displayId, ...(tasks.length ? { tasks } : {}), priority: value('priority') || 'Normal',
        target_lot: grade?.target_lot || '', marked_with, mode: draft.mode, parameters, target_notes: parameters.notes ? value('targetNotes') : '',
        custom_variables: definitions.filter(definition => definition.required),
        optional_custom_variables: definitions.filter(definition => !definition.required),
        custom_templates: definitions.filter(definition => definition.save_template)
    };
    const production = isProductionProjectQueue();
    const assigned = production ? '' : resolveBloomProjectLegacyAssignee(value('assignedTo'));
    if (!production && !assigned) throw new Error('Choose a team or an active Greenleaf user.');
    if (production) {
        project_meta.department = value('project-department');
        project_meta.dispatch = Object.fromEntries(['supervisor','foreman'].map(key =>
            [key, value('project-' + key)]).filter(([,username]) => username));
        parameters.photo_required = parameters.photo && value('completionPhoto') === 'required';
    }
    const sales = parameters.sales ? bloomProjectSalesSelection(draft, value)
        : { salesrep: '', salesrepid: '', customername: 'N/A', consigneename: 'N/A' };
    const rows = bloomProjectPhysicalRows(draft.rows, grade, marked_with || 'N/A', assigned);
    return { projectId: draft.id, projectName: value('projectName'), ...sales, project_meta, start_date, finish_by_date, rows };
}

function resolveBloomProjectLegacyAssignee(selected) {
    const teams = { 'QC Team':'QC', 'Eval Team':'Eval', 'Production Team':'Production' };
    const grader = getAssignableAppUserOptions().find(user => [user.display,user.username].includes(selected));
    return teams[selected] || grader?.username || '';
}

/** @param {HTMLFormElement} form @returns {Promise<boolean>} */
async function submitBloomInventoryProject(form) {
    const draft = bloomInventoryProjectDraft;
    if (!draft || draft.busy || draft.owner !== getSupabaseReadIdentityScope() || !form.reportValidity()) return false;
    const status = form.querySelector('[data-project-status]');
    let payload;
    try {
        payload = buildBloomProjectPayload(draft, form);
    } catch (error) {
        status.textContent = error.message;
        return false;
    }
    if (draft.previewOnly) return renderProjectSandboxResult(payload);
    saveInventoryProjectDraft(payload);
    draft.busy = true;
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    status.textContent = 'Saving project…';
    try {
        const result = await inventoryProjectApi('project_create_from_bloom', payload);
        if (draft.owner !== getSupabaseReadIdentityScope()) return false;
        resolveProjectDispatchReceipt(result, draft.id);
        rememberBloomProjectVariables(payload.project_meta);
        try {
            localStorage.removeItem(inventoryProjectCacheKey() + ':draft');
        } catch (error) {
            globalThis.reportHandledRuntimeIssue?.('project_draft_clear', error.name);
        }
        form.closest('dialog').close();
        syncRequestTabButtons();
        if (activeReqTab === 'projects' && isViewVisible('request')) renderCurrentInventoryProjectQueue(true);
        showToast('Inventory Project Created', payload.rows.length + ' selected rows added to Que → Projects.');
    } catch (error) {
        status.textContent = error.message + ' Your draft remains on this device. Retry to confirm cloud publication.';
    } finally {
        draft.busy = false;
        button.disabled = false;
    }
    return false;
}

let projectQueueFilter = '';
let projectQueueScope = '';
const projectQueueFilters = [
    ['planned','Needs Assignment'],['assigned','Assigned / In Progress'],['mine','My Work'],['completed','Completed']
];

function renderProjectDispatchRow(project, row, state) {
    const actor = getProjectDispatchUser();
    const canComplete = state === 'assigned' && (project.assigned_users.includes(actor) || projectDispatchIsLead(project));
    const marking = row.snapshot_metrics?.marked_with || project.project_meta?.marked_with;
    const instructions = [row.row_instructions, marking && 'Marked with ' + marking].filter(Boolean);
    const item = [row.commonname || row.itemcode, row.contsize, row.locationcode, row.lotcode].filter(Boolean).join(' · ');
    return `<article class="project-row-card"><strong>${esc(item)}</strong><p>${esc(row.itemcode)}</p>
        ${instructions.map(value => '<p>' + esc(value) + '</p>').join('')}
        ${row.status === 'done' ? renderProjectCompletedRow(project, row) : canComplete ? `<form data-project-action="complete"
            data-project-id="${esc(project.id)}" data-project-row-id="${esc(row.id)}">
            ${renderProjectCompletionWorker(project)}${renderProjectCompletionQuestions(project,row)}
            <p data-project-command-status role="status"></p><button type="submit">Mark Done</button></form>` : ''}
    </article>`;
}

function renderProjectCompletedRow(project, row) {
    const saved = row.completion_meta || {};
    const answers = getInventoryProjectCustomDefinitions(project).flatMap(definition => {
        const answer = saved.custom_variables?.[definition.id];
        if (answer == null) return [];
        const display = typeof answer === 'boolean' ? (answer ? 'Yes' : 'No') : answer;
        return [`<p>${esc(definition.label)} · ${esc(String(display))}</p>`];
    }).join('');
    const photo=String(saved.photo_url || '');
    const image = /^https:\/\//.test(photo) ? `<a href="${esc(photo)}" target="_blank" rel="noopener">View photo proof</a>` : '';
    const time=row.completed_at ? new Date(row.completed_at).toLocaleString() : '';
    return `<p>Completed by ${esc(saved.performed_by || row.completed_by || '')} · ${esc(time)}</p>${answers}${image}`;
}

let projectDrill = null;

function selectProjectLevel(id,row='') {
    projectDrill = id ? {id,row,scope:getSupabaseReadIdentityScope()} : null;
    renderCurrentInventoryProjectQueue(true);
}

/** @returns {boolean} Whether one level was closed. */
function backProjectLevel() {
    if (!projectDrill || projectDrill.scope!==getSupabaseReadIdentityScope()) return false;
    selectProjectLevel(projectDrill.row ? projectDrill.id : '');
    return true;
}

/** @param {object} entry Current project and location rows. @returns {string} Visible drill level. */
function renderProjectDispatchCard({project,rows,status}) {
    if (projectDrill?.scope!==getSupabaseReadIdentityScope()) projectDrill=null;
    const meta=project.project_meta || {};
    const dispatch=meta.dispatch || {};
    const progress=rows.filter(row=>row.status==='done').length+' / '+rows.length;
    const due=project.finish_by_date || meta.finish_by_date || '';
    const info=[meta.department,dispatch.supervisor,progress,status,due].filter(Boolean).join(' · ');
    if (!projectDrill) {
        return '<section class="project-queue-card"><h2><button class="w-full text-left" type="button" data-project-open="'
            +esc(project.id)+'">'+esc(project.project_name)+'</button></h2><small>'+esc(info)+'</small></section>';
    }
    if (projectDrill.id!==project.id) return '';
    const heading='<h2>'+esc(project.project_name)+'</h2><small>'+esc(info)+'</small>';
    const body=projectDrill.row ? projectInstructions(project,rows,status) : projectLocationList(project,rows,status);
    return '<section class="project-queue-card">'+heading+body+'</section>';
}

function projectLocationList(project,rows,status) {
    const canAssign=status!=='completed' && !rows.some(row=>row.status==='done') && projectDispatchIsLead(project);
    const canFinish=status==='assigned' && (project.assigned_users.includes(getProjectDispatchUser()) || projectDispatchIsLead(project));
    const crew=project.assigned_users.length ? '<p>Assigned to · '+esc(project.assigned_users.join(', '))+'</p>' : '';
    const items=rows.map(row=>{
        const title=[row.locationcode,row.lotcode,row.commonname || row.itemcode,row.status].map(value=>'<span>'+esc(value || '—')+'</span>').join('');
        return '<button class="project-row-card w-full text-left p-2" type="button" data-project-row="'+esc(row.id)+'">'+title+'</button>';
    });
    const finish=canFinish ? '<button type="button" data-project-row="all">Review all remaining locations</button>' : '';
    return crew+(canAssign ? renderProjectDispatchForm(project) : '')+items.join('')+finish;
}

function projectInstructions(project,rows,status) {
    const meta=project.project_meta || {};
    const notes=[project.instructions || meta.target_notes,meta.dispatch?.notes].filter(Boolean);
    const all=projectDrill.row==='all';
    const selected=rows.filter(row=>all ? row.status!=='done' : row.id===projectDrill.row);
    const work=selected.map(row=>renderProjectDispatchRow(project,row,status)).join('');
    const finish=all && selected.length ? '<button type="button" data-project-finish>Mark Project Done</button>' : '';
    return notes.map(note=>'<p>'+esc(note)+'</p>').join('')+work+finish;
}

/** @returns {object[]} Project cards for the current queue search and account. */
function buildProjectDispatchQueue() {
    const groups = new Map();
    for (const row of inventoryProjectRows) {
        if (!groups.has(row.project_id)) groups.set(row.project_id, []);
        groups.get(row.project_id).push(row);
    }
    return inventoryProjects.map(project => {
        const rows = groups.get(project.id) || [];
        const status = projectQueueStatus(project, rows);
        const mine = status !== 'completed' && project.assigned_users.includes(getProjectDispatchUser());
        return { project, rows, status, mine };
    }).filter(entry => projectQueueMatches(getQueHeaderSearchTerm(), entry.project, entry.rows))
        .sort((left, right) => Number(right.mine) - Number(left.mine));
}

function renderLegacyInventoryProjectRow(project,row,meta,params,definitions,field) {
    const live=getInventoryProjectLiveRow(row),snapshot=row.snapshot_metrics||{},saved=row.completion_meta||{};
    const done=row.status==='done',photo=live?getRowPhotoLink(live,'drive'):snapshot.photo;
    const editable=!done&&canCompleteInventoryProjectRow(project,row);
    const finished=done&&row.completed_at?'✅ Finished: '+new Date(row.completed_at).toLocaleString('en-US',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true})+' by '+(row.completed_by||''):'⏳ In Progress';
    return `<form class="project-row-card" data-project-row-id="${escapeHtml(row.id)}" oninput="updateInventoryProjectProgress(this)" onsubmit="event.preventDefault();return completeQueueInventoryProjectRow(this)"><div class="project-plant-summary">${photo?'<img width="84" height="84" loading="lazy" decoding="async" alt="Plant" src="'+escapeHtml(photo)+'">':''}<div><strong>${escapeHtml(row.commonname||row.itemcode)} ${escapeHtml(row.contsize||'')} · ${escapeHtml(row.locationcode)} · ${escapeHtml(row.lotcode)}</strong><p>${escapeHtml(row.itemcode)}</p><p>On Hand: ${escapeHtml(live?.PTRONHAND??snapshot.onHand??'—')} · Available: ${escapeHtml(live?.PTRAVAILABLE??snapshot.available??'—')} · Open Stock: ${escapeHtml(live?getCardOpenStockValue(live):snapshot.openStock??'—')}</p><p>Spec: ${escapeHtml(live?.SPEC??snapshot.spec??'—')}</p></div></div><p class="project-finished">${escapeHtml(finished)}</p>
                <fieldset ${editable?'':'disabled'}>${renderInventoryProjectTaskWork(project,row)}
                ${params.count?field('How Many Graded Out',`<input name="qty_graded_out" type="number" min="0" step="1" required value="${escapeHtml(row.qty_graded_out??'')}">`):''}
                ${params.marking?field('Marked With',`<input name="marked_with" maxlength="200" required value="${escapeHtml(saved.marked_with??snapshot.marked_with??'N/A')}">`):''}
                ${params.count||params.notes?field(params.count?'Graded Spec / Notes':'Worker Notes',`<textarea name="notes" maxlength="4000">${escapeHtml(saved.notes||'')}</textarea>`):''}
                ${params.photo?field('Photo Proof · optional',`<input name="photo_file" type="file" accept="image/*" ><input name="photo_url" type="hidden" value="${escapeHtml(saved.photo_url||'')}">${saved.photo_url?'<a href="'+escapeHtml(saved.photo_url)+'" target="_blank" rel="noopener">View photo proof</a>':''}`):''}
                ${definitions.map(def=>renderInventoryProjectCustomAnswer(def,saved.custom_variables?.[def.id])).join('')}
                </fieldset><p role="status" data-project-row-status></p>${editable?'<button type="submit">✅ Complete Project</button>':''}${done&&Number(row.qty_graded_out)>0&&(meta.builder_version!==2||meta.target_lot)?'<button type="button" onclick="return moveGradedInventoryProjectQty(this.form.dataset.projectRowId)">⇄ Move Graded Qty to Open Stock</button>':''}</form>`;
}

/** @param {object} project @param {string} targetId @returns {string} */
function renderLegacyInventoryProjectCard(project,targetId) {
    const date=value=>value?new Date(value.length===10?value+'T12:00:00':value).toLocaleDateString('en-US',{year:'numeric',month:'2-digit',day:'2-digit'}):'—';
    const field=(label,input)=>`<label class="project-work-field"><span>${escapeHtml(label)}</span>${input}</label>`;
    const meta=project.project_meta||{};
    const params=meta.parameters||{count:true,marking:true,notes:true};
    const definitions=getInventoryProjectCustomDefinitions(project);
    const rows=inventoryProjectRows.filter(row=>row.project_id===project.id);
    return `<section class="project-queue-card">${renderInventoryProjectHeader(project)}${targetId==='inventory-projects-panel'?'<div class="project-pills"><button type="button" data-id="'+escapeHtml(project.id)+'" onclick="return openInventoryProject(this.dataset.id)">Project Details</button><button type="button" data-id="'+escapeHtml(project.id)+'" onclick="return deleteInventoryProject(this.dataset.id)">Delete Project</button></div>':''}<p>Assigned To: ${escapeHtml((project.assigned_users||[]).map(u=>['QC','Eval','Production'].includes(u)?u+' Team':u).join(', ')||project.created_by)}</p><p>Start Date: ${escapeHtml(date(project.start_date))} · Finish By Date: ${escapeHtml(date(project.finish_by_date))}</p>${meta.goal?'<p>Target: '+escapeHtml(meta.goal)+'</p>':''}${meta.target_notes?'<p>'+escapeHtml(meta.target_notes)+'</p>':''}${params.sales?'<p>'+escapeHtml(project.instructions)+'</p>':''}
        ${rows.map(row=>renderLegacyInventoryProjectRow(project,row,meta,params,definitions,field)).join('')}</section>`;
}

/** @param {boolean} [force] @returns {boolean} Whether to stop the default renderer. */
function renderCurrentInventoryProjectQueue(force = false) {
    if (!canOpenProjectQueue()) return renderQueueInventoryProjects(force);
    ensureQueueInventoryProjectsScope();
    const panel = document.getElementById('request-content');
    if (!panel || (!force && panel.querySelector('form[data-dirty="true"]'))) return false;
    return renderProjectDispatchQueue(panel);
}

/** @param {HTMLElement} panel @returns {boolean} */
function renderProjectDispatchQueue(panel) {
    const scope = getSupabaseReadIdentityScope();
    if (projectQueueScope !== scope) {
        projectQueueScope = scope;
        projectQueueFilter = '';
    }
    const entries = buildProjectDispatchQueue();
    const filter = projectQueueFilter || projectQueueDefault(inventoryProjects);
    const matches = (entry, key) => key === 'mine' ? entry.mine : entry.status === key;
    const pills = projectQueueFilters.map(([key, label]) =>
        `<button type="button" data-project-filter="${key}" aria-pressed="${filter === key}">${label}
        (${entries.filter(entry => matches(entry, key)).length})</button>`).join('');
    const cards = entries.filter(entry => matches(entry,filter)).map(renderProjectDispatchCard).join('');
    panel.innerHTML = `<div class="project-pills">${pills}<button type="button" data-project-refresh>Refresh</button></div>
        <p role="status" data-project-refresh-status>${esc(queueInventoryProjectsError)}</p>
        ${cards || '<p class="p-6">No matching projects.</p>'}`;
    attachProjectDispatchEvents(panel);
    const crumb = document.getElementById('request-crumb');
    if (crumb) crumb.textContent = 'Projects';
    updateGlobalBackButton();
    return false;
}
