let projectDispatchDirectory = { scope: '', roster: [], defaults: {}, admin: false };

function isProductionProjectQueue() {
    return document.documentElement.hasAttribute('data-agmetric-shadow');
}

/** @returns {boolean} Whether the visible account can enter the Projects queue. */
function canOpenProjectQueue() {
    return isProductionProjectQueue() && nativeAuthSessionActive && canAccessView('request') && getBloomscapesFarm() === '10-PH';
}

function getProjectDispatchDirectory() {
    return projectDispatchDirectory.scope === getSupabaseReadIdentityScope()
        ? projectDispatchDirectory : { roster: [], defaults: {}, admin: false };
}

function installProjectDispatchDirectory(data, scope) {
    projectDispatchDirectory = {
        scope, roster: data.dispatch_roster || [], defaults: data.defaults || {}, admin: data.admin === true
    };
}

function getProjectDispatchUser() {
    return String(currentUser || '').toLowerCase();
}

function projectQueueStatus(project, rows) {
    if (['COMPLETED', 'completed'].includes(project.status) || (rows.length && rows.every(row => row.status === 'done'))) return 'completed';
    if (project.status === 'ASSIGNED' || project.assigned_users?.length) return 'assigned';
    return 'planned';
}

function projectDispatchIsLead(project) {
    const { supervisor, foreman } = project.project_meta?.dispatch || {};
    return getProjectDispatchDirectory().admin || [supervisor, foreman].includes(getProjectDispatchUser());
}

function projectQueueDefault(projects) {
    if (!getProjectDispatchDirectory().admin && !projects.some(projectDispatchIsLead)) return 'mine';
    const hasPlanned = projects.some(project => !isInventoryProjectCompleted(project) && !project.assigned_users.length);
    return hasPlanned ? 'planned' : 'assigned';
}

function projectQueueMatches(query, project, rows) {
    const search = [project.project_name, project.instructions, ...project.assigned_users,
        ...rows.flatMap(row => [row.commonname, row.itemcode, row.locationcode, row.lotcode])].join(' ').toLowerCase();
    return query.trim().toLowerCase().split(/\s+/).every(word => search.includes(word));
}

function resolveProjectDispatchReceipt(receipt, projectId, rowId) {
    if (receipt?.project?.id !== projectId || !Array.isArray(receipt.rows)
        || (rowId && !receipt.rows.some(row => row.id === rowId && row.status === 'done' && row.completed_at))) {
        throw new Error('Project receipt is missing. Retry to confirm the saved work.');
    }
    inventoryProjects = [...inventoryProjects.filter(project => project.id !== projectId), receipt.project];
    inventoryProjectRows = [...inventoryProjectRows.filter(row => row.project_id !== projectId), ...receipt.rows];
    cacheInventoryProjects();
}

/** @returns {string} Routing controls for the project creator. */
function renderBloomProjectRouting() {
    if (!isProductionProjectQueue()) return renderBloomProjectPicker('assignedTo', 'Assigned User', 'QC Team');
    return '<label>Department<select name="project-department"><option value="">All departments</option></select></label>'
        + '<label>Supervisor<select name="project-supervisor"></select></label>'
        + '<label>Foreman<select name="project-foreman"></select></label>';
}

/** @param {HTMLFormElement|null} form @returns {void} */
function fillBloomProjectRouting(form) {
    if (!isProductionProjectQueue() || !form) return;
    const directory = getProjectDispatchDirectory();
    const department = form.elements.namedItem('project-department');
    if (department && directory.roster.length && !department.dataset.loading) {
        department.dataset.loading = 'true';
        void loadProjectDepartments(form,department,directory);
    }
    for (const key of ['supervisor','foreman']) {
        const select = form.elements.namedItem('project-' + key);
        if (!select) continue;
        const prior = select.dataset.loaded === 'true' ? select.value : directory.defaults[key] || '';
        select.replaceChildren(new Option('Choose ' + key, ''), ...directory.roster.filter(person => person.available)
            .map(person => new Option(person.name, person.username)));
        select.value = prior;
        if (directory.roster.length) select.dataset.loaded = 'true';
    }
}

async function loadProjectDepartments(form,select,directory) {
    const scope=getSupabaseReadIdentityScope();
    try {
        const groups=await readProjectDepartments();
        if (!form.isConnected || scope!==getSupabaseReadIdentityScope()) return;
        const roster=directory.roster.filter(person=>person.available);
        const choices=new Set(roster.map(person=>groups[person.username]).filter(Boolean));
        for (const name of [...choices].sort()) select.add(new Option(name,name));
        select.onchange=()=>chooseDepartmentLeads(form,roster,groups,select.value);
    } catch (error) {
        select.options[0].textContent='Departments unavailable';
        delete select.dataset.loading;
        globalThis.reportHandledRuntimeIssue?.('project_departments',error.message);
    }
}

function chooseDepartmentLeads(form,roster,groups,name) {
    const members=roster.filter(person=>!name || groups[person.username]===name);
    for (const key of ['supervisor','foreman']) {
        const reports=new Set(members.map(person=>person[key]).filter(Boolean));
        const candidates=roster.filter(person=>members.includes(person) || reports.has(person.username));
        const field=form.elements.namedItem('project-'+key);
        const previous=field.value;
        field.replaceChildren(new Option('Choose '+key,''),...candidates.map(person=>new Option(person.name,person.username)));
        field.value=candidates.some(person=>person.username===previous) ? previous : '';
    }
}

function projectCrewRoster(project) {
    const route = project.project_meta?.dispatch || {};
    const leads = new Set([route.supervisor, route.foreman, getProjectDispatchUser()].filter(Boolean));
    const belongs = person => leads.has(person.supervisor) || leads.has(person.foreman);
    const available = getProjectDispatchDirectory().roster.filter(person => person.available);
    return { crew: available.filter(belongs), directory: available.filter(person => !belongs(person)) };
}

/** @param {object} project Dispatched project. @returns {string} Crew assignment form. */
function renderProjectDispatchForm(project) {
    const { crew, directory } = projectCrewRoster(project);
    const assigned = project.assigned_users || [];
    const list = people => people.map(person => {
        const checked = assigned.includes(person.username) ? 'checked' : '';
        return '<label class="project-check"><input type="checkbox" name="worker" value="'
            +esc(person.username)+'" '+checked+'>'+esc(person.name)+'</label>';
    }).join('');
    const crewList = list(crew);
    const others = list(directory);
    return `<details><summary>Assign / Send to Worker</summary>
        <form data-project-action="assign" data-project-id="${esc(project.id)}">
            <div class="project-work-field"><strong>Crew</strong>${crewList || '<p>No crew matches the directory reporting lines.</p>'}</div>
            <details><summary>Add from Company Directory</summary>
                <label class="project-work-field">Search directory<input name="directoryQuery" autocomplete="off"></label>
                <div data-project-directory>${others}</div>
            </details>
            <label class="project-work-field">Foreman notes<textarea name="notes" maxlength="2000">${esc(project.project_meta?.dispatch?.notes || '')}</textarea></label>
            <p data-project-command-status role="status"></p><button type="submit">Send to Worker</button>
        </form></details>`;
}

function filterProjectDispatchDirectory(input) {
    const query = input.value.toLowerCase().trim();
    for (const label of input.form.querySelectorAll('[data-project-directory] label')) {
        label.hidden = !label.textContent.toLowerCase().includes(query);
    }
}

function renderProjectCompletionWorker(project) {
    const actor = getProjectDispatchUser();
    if (!projectDispatchIsLead(project)) return '';
    const options = project.assigned_users.map(worker => {
        const person = getProjectDispatchDirectory().roster.find(entry => entry.username === worker);
        return `<option value="${esc(worker)}" ${worker === actor ? 'selected' : ''}>${esc(person?.name || worker)}</option>`;
    }).join('');
    return `<label class="project-work-field">Complete on Behalf of Worker
        <select name="performer" required><option value="">Choose worker</option>${options}</select></label>`;
}

function renderProjectCompletionQuestions(project, row) {
    const meta = project.project_meta || {};
    const saved = row.completion_meta || {};
    const photo = meta.parameters?.photo || meta.parameters?.photo_required;
    const marking = row.snapshot_metrics?.marked_with || meta.marked_with || 'N/A';
    return renderInventoryProjectTaskWork(project, row)
        + (meta.parameters?.count ? '<label class="project-work-field">How Many Graded Out<input name="qty_graded_out" type="number" inputmode="numeric" min="0" required></label>' : '')
        + `<label class="project-work-field">Marked with<input name="marked_with" maxlength="200" value="${esc(marking)}"></label>`
        + '<label class="project-work-field">Worker notes<textarea name="notes" maxlength="4000"></textarea></label>'
        + (photo ? `<label class="project-work-field">Completion Photo Proof${meta.parameters.photo_required ? ' (required)' : ' (optional)'}
            <input type="file" name="photo" accept="image/jpeg,image/webp,image/*" ${meta.parameters.photo_required ? 'required' : ''}></label>` : '')
        + getInventoryProjectCustomDefinitions(project).map(def => renderInventoryProjectCustomAnswer(def, saved.custom_variables?.[def.id])).join('');
}

function getInventoryProjectCustomDefinitions(project) {
    const meta=project.project_meta||{};return [...(meta.custom_variables||[]),...(meta.optional_custom_variables||[])];
}
function renderInventoryProjectCustomAnswer(def,value='') {
    const required=def.required!==false?'required':'',name='custom-'+escapeHtml(def.id),v=value??'';
    const control=def.answer_type==='select'?'<select name="'+name+'" '+required+'><option value="">Choose</option>'+(def.choices||[]).map(choice=>'<option value="'+escapeHtml(choice)+'" '+(v===choice?'selected':'')+'>'+escapeHtml(choice)+'</option>').join('')+'</select>':def.type==='boolean'?'<select name="'+name+'" '+required+'><option value="">Choose</option><option value="true" '+(v===true?'selected':'')+'>Yes</option><option value="false" '+(v===false?'selected':'')+'>No</option></select>':'<input name="'+name+'" type="'+(def.type==='number'?'number':'text')+'" '+(def.type==='number'?'step="any" inputmode="decimal"':'maxlength="1000"')+' '+required+' value="'+escapeHtml(v)+'">';
    return '<label class="project-work-field"><span>'+escapeHtml(def.label)+(def.required===false?' (optional)':'')+'</span>'+control+'</label>';
}

const bloomProjectPresets = {
    grading: ['Move to Open Stock Grade', 'Grade the best plants for an Open Stock lot.'],
    discard: ['Cull & Clean Block', 'Record culls and choose how to clear the block.'],
    hauling: ['Haul to Consolidation', 'Move selected inventory to a consolidation location.'],
    maintenance: ['Spacing / Shear TLC', 'Assign spacing, shearing, or other maintenance.'],
    custom: ['Custom Multi-Task', 'Combine tasks and add project-specific questions.']
};

function bloomProjectDefaultName(preset, row) {
    const item = [row.COMMONNAME || row.ITEMCODE, row.CONTSIZE, row.LOCATIONCODE].filter(Boolean).join(' · ');
    return [bloomProjectPresets[preset][0], item].filter(Boolean).join(' — ').slice(0, 160);
}

function renderBloomProjectPresets(preset) {
    const buttons = Object.entries(bloomProjectPresets).map(([id, [label]]) =>
        `<button type="button" data-project-preset="${id}" aria-pressed="${preset === id}">${esc(label)}</button>`).join('');
    return `<div role="group" aria-label="Quick Task Preset" class="project-preset"><strong>Quick Task Preset</strong>
        <div class="project-preset-options">${buttons}</div>
        <p data-project-preset-description aria-live="polite">${esc(bloomProjectPresets[preset][1])}</p></div>`;
}

function selectBloomProjectPreset(modal, preset) {
    const draft = bloomInventoryProjectDraft;
    if (!draft || draft.busy || draft.owner !== getSupabaseReadIdentityScope() || !Object.hasOwn(bloomProjectPresets, preset)) return;
    const name = modal.querySelector('[name="projectName"]');
    const previousDefault = bloomProjectDefaultName(draft.preset, draft.rows[0]);
    if (!name.value.trim() || name.value === previousDefault) name.value = bloomProjectDefaultName(preset, draft.rows[0]);
    if (preset !== 'custom') {
        for (const task of Object.keys(draft.taskTypes)) draft.taskTypes[task] = task === preset;
    } else Object.assign(draft.taskTypes, draft.customTasks);
    draft.preset = preset;
    draft.parameters.count = draft.parameters.spec = !!draft.taskTypes.grading;
    for (const button of modal.querySelectorAll('[data-project-preset]')) {
        button.setAttribute('aria-pressed', String(button.dataset.projectPreset === preset));
    }
    modal.querySelector('[data-project-preset-description]').textContent = bloomProjectPresets[preset][1];
    syncBloomProjectParameters();
}

function syncBloomProjectParameters() {
    const modal = document.getElementById('bloom-inventory-project-modal');
    const draft = bloomInventoryProjectDraft;
    if (!modal || !draft) return;
    for (const card of modal.querySelectorAll('[data-project-question]')) {
        const key = card.dataset.projectQuestion;
        const task = Object.hasOwn(draft.taskTypes, key);
        const enabled = task ? draft.taskTypes[key] : draft.parameters[key];
        const custom = draft.preset === 'custom';
        const toggle = card.querySelector('[data-question-toggle]');
        card.hidden = task && !custom && !enabled;
        if (toggle) {
            toggle.checked = !!enabled;
            toggle.hidden = task && !custom;
            toggle.disabled = toggle.hidden;
        }
        const body = card.querySelector('[data-question-body]');
        body.hidden = !enabled;
        for (const control of body.querySelectorAll('input,select,textarea,button')) control.disabled = !enabled;
    }
}

function renderBloomProjectQuestionCard(key, label, body) {
    const draft = bloomInventoryProjectDraft;
    const enabled = Object.hasOwn(draft.taskTypes, key) ? draft.taskTypes[key] : draft.parameters[key];
    return `<section class="project-question-card" data-project-question="${key}">
        <label class="project-question-heading"><input type="checkbox" data-question-toggle ${enabled ? 'checked' : ''}
            onchange="toggleBloomProjectQuestion(this)"><strong>${label}</strong></label>
        <div class="project-question-body" data-question-body ${enabled ? '' : 'hidden'}>${body}</div>
    </section>`;
}

/** @param {HTMLInputElement} input @returns {boolean} */
function toggleBloomProjectQuestion(input) {
    const draft = bloomInventoryProjectDraft;
    if (!draft || draft.busy) return false;
    const key = input.closest('[data-project-question]').dataset.projectQuestion;
    if (Object.hasOwn(draft.taskTypes, key)) {
        if (draft.preset !== 'custom') return false;
        draft.taskTypes[key] = input.checked;
        draft.customTasks[key] = input.checked;
    } else draft.parameters[key] = input.checked;
    draft.parameters.count = draft.parameters.spec = !!draft.taskTypes.grading;
    syncBloomProjectParameters();
    return false;
}

function bloomProjectInput(label, name, value = '', type = 'text') {
    return `<label class="project-work-field">${label}<input name="${name}" type="${type}" value="${esc(value)}"
        ${type === 'number' ? 'min="1" step="1" required' : ''}></label>`;
}

function bloomProjectSelect(label, name, values, attributes = '') {
    return `<label class="project-work-field">${label}<select name="${name}" ${attributes}>${values.map(([value, text]) =>
        `<option value="${esc(value)}">${esc(text)}</option>`).join('')}</select></label>`;
}

function bloomProjectChecks(name, values) {
    return `<div class="project-checks">${values.map(value =>
        `<label class="project-check"><input type="checkbox" name="${name}" value="${esc(value)}">${esc(value)}</label>`).join('')}</div>`;
}

function renderBloomProjectGrading(rows) {
    const count = rows.reduce((sum, row) => sum + (Number(String(row.PTRONHAND ?? 0).replaceAll(',', '')) || 0), 0);
    const lots = [['27.F1', '27.F1'], ['27.S1', '27.S1'], ['', 'Keep Current Lot / Count Only']];
    return renderBloomProjectQuestionCard('grading', 'Grade for Open Stock',
        bloomProjectInput('Grade Best N count', 'task-grade-count', count || rows.length, 'number')
        + bloomProjectSelect('Destination Open Stock Lot', 'task-target-lot', lots)
        + bloomProjectInput('Target Spec', 'task-spec', rows[0].SPEC || '')
        + bloomProjectInput('Target Caliper (optional)', 'task-caliper', rows[0].CALIPER || ''));
}

function renderBloomProjectHauling(rows) {
    const source = fullInventory?.length ? fullInventory : masterInventory || [];
    const destinations = [...new Set(source.map(row => row.LOCATIONCODE || row.locationcode).filter(Boolean))].sort();
    const from = [...new Set(rows.map(row => row.LOCATIONCODE))].join(', ');
    return renderBloomProjectQuestionCard('hauling', 'Hauling / Location Move',
        bloomProjectInput('From Location', 'task-from-location', from)
        + `<label class="project-work-field">Destination Location<input name="destinationZone" list="project-destinations" required>
           <datalist id="project-destinations">${destinations.map(value => `<option value="${esc(value)}">`).join('')}</datalist></label>`
        + bloomProjectChecks('task-equipment', ['Wingding', 'Forklift', 'Trailer']));
}

function renderBloomProjectTaskConfigurator(rows) {
    return renderBloomProjectGrading(rows)
        + renderBloomProjectQuestionCard('discard', 'Discard / Cull Tracking',
            bloomProjectChecks('task-rejection', ['Under-Spec / Small', 'Rootbound', 'Leaf Quality / Blight', 'Winter Damage', 'Dead / Cull'])
            + bloomProjectSelect('Disposal Method', 'task-disposal', ['Dump Pile', 'Row End', 'Compost'].map(value => [value, value])))
        + renderBloomProjectHauling(rows)
        + renderBloomProjectQuestionCard('maintenance', 'Maintenance / TLC Checklist',
            bloomProjectChecks('task-maintenance', ['Space Cans', 'Shear / Trim', 'Fertilize', 'Weed / Clean Bed', 'Stake / Tie', 'Re-Tag', 'Water'])
            + '<label>Maintenance Instructions<textarea name="task-maintenance-notes" maxlength="4000"></textarea></label>');
}

function renderBloomProjectPicker(name, label, initial = '') {
    return `<label class="bloom-project-field"><span>${esc(label)}</span>
        <input name="${name}" value="${esc(initial)}" readonly autocomplete="off">
        <button type="button" class="bloom-project-picker-trigger" onclick="return toggleBloomProjectPicker(this)">${esc(initial || label)} ▾</button>
        <div class="bloom-project-picker-menu" hidden><input type="search" aria-label="Search options"
            oninput="return filterBloomProjectPicker(this)" onkeydown="handleBloomProjectPickerKey(event,this)">
            <div class="bloom-project-picker-options" data-picker="${name}"></div>
        </div>
    </label>`;
}

function formatBloomProjectDate(date) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function renderBloomProjectSchedule(draft) {
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return `<div class="project-builder-grid">
        <label>Project Name<input name="projectName" required maxlength="160" value="${esc(bloomProjectDefaultName(draft.preset, draft.rows[0]))}"></label>
        ${renderBloomProjectRouting()}
        ${bloomProjectSelect('Priority', 'priority', ['Normal', 'High', 'Critical'].map(value => [value, value]))}
        <div class="project-builder-dates">
            <label>Start Date<input name="startDate" type="date" required value="${formatBloomProjectDate(today)}"></label>
            <label>Finish By Date<input name="finishByDate" type="date" required value="${formatBloomProjectDate(tomorrow)}"></label>
        </div>
    </div>`;
}

function renderBloomProjectOptions() {
    return `<details class="project-builder-section"><summary>Optional project details</summary>
        ${renderBloomProjectQuestionCard('marking', 'What They Are Marked With',
            bloomProjectSelect('Ribbon / Tag / Stake', 'task-ribbon-preset',
                ['N/A', 'Red Ribbon', 'Blue Ribbon', 'White Ribbon', 'Yellow Ribbon', 'Pink Ribbon', 'Orange Ribbon', 'Tag / Stake'].map(value => [value, value]),
                'onchange="this.form.elements[\'task-ribbon\'].value=this.value"')
            + bloomProjectInput('Custom marking', 'task-ribbon', 'N/A'))}
        ${renderBloomProjectQuestionCard('photo', 'Include Photo Proof on Completion', isProductionProjectQueue() ? bloomProjectSelect('Photo proof', 'completionPhoto', [['optional','Optional'],['required','Required']]) : '<p>Worker may upload a photo when completing.</p>')}
        ${renderBloomProjectQuestionCard('sales', 'For a Sales Rep / Customer / Consignee',
            renderBloomProjectPicker('salesrep', 'Sales Rep Name')
            + renderBloomProjectPicker('customername', 'Customer Name', 'N/A')
            + renderBloomProjectPicker('consigneename', 'Consignee Name', 'N/A'))}
        ${renderBloomProjectQuestionCard('notes', 'Project Instructions / Notes for Worker',
            '<label>Instructions / Notes<textarea name="targetNotes" maxlength="2000"></textarea></label>')}
        <div data-project-saved-fields></div><div data-project-custom-fields></div>
        <button type="button" class="project-add-question" onclick="return addBloomProjectCustomVariable()">Add Custom Question / Variable</button>
    </details>`;
}

function renderBloomInventoryProjectForm(draft) {
    return `<form onsubmit="event.preventDefault();return submitBloomInventoryProject(this)">
        <header class="project-builder-header"><div><h2>Create Inventory Project</h2>${buildBloomProjectSummary(draft.rows)}</div>
            <button type="button" aria-label="Close" onclick="this.closest('dialog').close()">×</button></header>
        <div class="project-builder-body">
            ${renderBloomProjectPresets(draft.preset)}
            ${renderBloomProjectTaskConfigurator(draft.rows)}
            ${renderBloomProjectSchedule(draft)}
            ${renderBloomProjectOptions()}
        </div>
        <footer class="project-builder-footer"><p role="status" data-project-status></p><div>
            <button type="button" onclick="this.closest('dialog').close()">Cancel</button>
            <button type="submit" class="bloom-project-submit">✓ Create Project</button></div></footer>
    </form>`;
}

function createBloomProjectDialog(onPartyChange) {
    const modal = document.createElement('dialog');
    modal.id = 'bloom-inventory-project-modal';
    modal.addEventListener('click', event => {
        const trigger = event.target.closest('[data-project-preset]');
        if (trigger) selectBloomProjectPreset(modal, trigger.dataset.projectPreset);
    });
    modal.addEventListener('change', onPartyChange);
    document.body.appendChild(modal);
    return modal;
}

function fillBloomProjectDirectories(draft) {
    if (draft !== bloomInventoryProjectDraft || draft.owner !== getSupabaseReadIdentityScope()) return;
    setBloomProjectPickerOptions('salesrep', getAllRequestModalRepOptions().map(rep => normalizeRepDisplayOrder(rep.label)));
    setBloomProjectPickerOptions('customername', ['N/A']);
    setBloomProjectPickerOptions('consigneename', ['N/A']);
    fillBloomProjectRouting(document.querySelector('#bloom-inventory-project-modal form'));
    setBloomProjectPickerOptions('assignedTo', ['QC Team', 'Eval Team', 'Production Team', ...getAssignableAppUserOptions().map(user => user.username)]);
}

/** @param {Array<object>} items @param {Function} onPartyChange @returns {Promise<boolean>} */
async function openBloomInventoryProject(items, onPartyChange) {
    const rows = (items || []).filter(Boolean);
    if (!rows.length || isRepReadOnlyUser()) return false;
    ensureQueueInventoryProjectsScope();
    const taskTypes = { grading: true, discard: false, hauling: false, maintenance: false };
    const draft = bloomInventoryProjectDraft = {
        id: crypto.randomUUID(), owner: getSupabaseReadIdentityScope(), rows, pairs: [], busy: false,
        displayId: 'PRJ-' + Date.now().toString().slice(-6), taskTypes, customTasks: { ...taskTypes }, preset: 'grading', mode: 'qc',
        parameters: { priority: true, spec: true, dates: true, assignee: true, goal: false, count: true, marking: true, notes: true, photo: false, sales: false },
        customVariables: []
    };
    const modal = document.getElementById('bloom-inventory-project-modal') || createBloomProjectDialog(onPartyChange);
    modal.innerHTML = renderBloomInventoryProjectForm(draft);
    syncBloomProjectParameters();
    if (!modal.open) modal.showModal();
    renderBloomProjectSavedVariables();
    fillBloomProjectDirectories(draft);
    void Promise.all([ensureRequestRepUserOptionsReady(), ensureAssignableAppUsers()]).then(() => fillBloomProjectDirectories(draft)).catch(() => {});
    ensureQueueInventoryProjectsData();
    void queueInventoryProjectsLoad?.then(() => {
        if (draft !== bloomInventoryProjectDraft || draft.owner !== getSupabaseReadIdentityScope()) return;
        renderBloomProjectSavedVariables();
        fillBloomProjectDirectories(draft);
    });
    return false;
}
