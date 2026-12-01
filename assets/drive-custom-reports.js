"use strict";
(() => {
  // src/views/drive/drive-report-browse.js
  function connectDriveReportBrowse(workspace, shell) {
    const evaluate = shell.getDriveEvaluatorReportRows;
    shell.getDriveEvaluatorReportRows = (...args) => workspace.scopeRows(evaluate(...args));
    const signature = shell.getDriveReportSearchSignature;
    shell.getDriveReportSearchSignature = () => {
      const report = workspace.selected();
      const base = signature();
      return report ? base + JSON.stringify([report.id, report.updated_at]) : base;
    };
    const mount = shell.mountDriveSavedReports;
    shell.mountDriveSavedReports = (...args) => {
      mount(...args);
      workspace.mountMode();
    };
    const sortLocation = shell.sortDriveLocationCards;
    shell.sortDriveLocationCards = (rows) => workspace.selected()?.sort_config.length ? workspace.scopeRows(rows) : sortLocation(rows);
    const records = shell.renderDriveRecordResults;
    shell.renderDriveRecordResults = (token, host, crumb, rows, label, key, options = {}) => {
      const report = workspace.selected();
      if (!report) return records(token, host, crumb, rows, label, key, options);
      const render = options.renderRow || ((item) => generateCard(
        item,
        "drive",
        getDriveCardStatusClass(item, options.fallbackStatusClass || "status-green")
      ));
      const renderKey = JSON.stringify([key, report.id, report.updated_at]);
      return records(
        token,
        host,
        crumb,
        rows,
        label,
        renderKey,
        { ...options, reportCards: true, renderRow: workspace.cardRenderer(render, report) }
      );
    };
  }
  function renderAllCards(host, crumb, label, state) {
    const rows = state.visibleItems;
    const title = label + " > All Cards (" + rows.length.toLocaleString() + " items)";
    if (!rows.length) {
      applyDriveRenderMarkup(host, crumb, title, '<p class="p-8">No rows match this report.</p>', "drive:custom:empty");
      return;
    }
    const key = getDriveListSignature(rows, "drive:report:cards", title);
    renderDriveRecordResults("drive-main-card", host, crumb, rows, title, key, { reportCards: true });
  }
  function renderDriveReportBrowse(host, crumb, report) {
    const state = buildDriveVisibleItemsState(false);
    const rows = state.visibleItems;
    if (driveViewLevel) reconcileDriveDrillSelectionWithVisibleItems(rows);
    hideDriveReport2BrowseBar();
    hideDrivePlantFilters();
    renderDriveQuickRequestBar(activeDriveTab === "card" ? rows : []);
    if (activeDriveTab === "name") syncDriveNameCatalogCompleteness(host);
    const draw = { name: renderDriveCommonNameDrill, loc: renderDriveLocationDrill, card: renderAllCards }[activeDriveTab];
    draw(host, crumb, DRIVE_MODE_LABELS[activeDriveMode], { ...state, reportCards: true, reportSort: !!report.sort_config.length });
    scheduleDriveTopControlsRender(state.baseSearchFilteredItems, state.drivePlantFilterState);
    return rows.length;
  }

  // src/views/drive/drive-report-engine.js
  var operators = [
    ["eq", "Equals"],
    ["ne", "Not equals"],
    ["contains", "Contains"],
    ["in", "In list"],
    ["ge", "\u2265"],
    ["le", "\u2264"],
    ["gt", ">"],
    ["lt", "<"],
    ["blank", "Is blank"],
    ["not-blank", "Is not blank"]
  ];
  var driveReportOperators = new Map(operators);
  var driveReportCoreColumns = ["COMMONNAME", "ITEMCODE", "CONTSIZE", "LOCATIONCODE", "LOTCODE", "SEASON", "PTRONHAND", "PTRREVIEWED", "PTRAVAILABLE", "OPENSTOCK"];
  var driveReportScopes = ["core_three", "drive_and_reports_users"];
  var coreAuthors = /* @__PURE__ */ new Set(["dylan_collyge", "megan_kelly", "jd_jones"]);
  var collator = new Intl.Collator(void 0, { numeric: true, sensitivity: "base" });
  var comparisonOperators = /* @__PURE__ */ new Set(["ge", "le", "gt", "lt"]);
  function canAuthorDriveReport(username) {
    return coreAuthors.has(username);
  }
  function driveReportNeedsValue(operator) {
    return operator !== "blank" && operator !== "not-blank";
  }
  function numeric(value) {
    const text = String(value).replace(/,/g, "").replace(/%$/, "").trim();
    return text && Number.isFinite(Number(text)) ? Number(text) : null;
  }
  function compare(left, right, field) {
    if (field.numeric) {
      const a = numeric(left), b = numeric(right);
      if (a !== null && b !== null) return a - b;
    }
    return collator.compare(left, right);
  }
  function match(value, rule, field) {
    const { operator, value: expected } = rule;
    if (operator === "blank") return value === "";
    if (operator === "not-blank") return value !== "";
    if (operator === "contains") return value.toLowerCase().includes(expected.toLowerCase());
    if (operator === "in") return expected.split(/[,\n]/).map((part) => part.trim()).some((part) => part && compare(value, part, field) === 0);
    if (comparisonOperators.has(operator) && (!value || field.numeric && numeric(value) === null)) return false;
    const order = compare(value, expected, field);
    if (operator === "eq") return order === 0;
    if (operator === "ne") return order !== 0;
    if (operator === "ge") return order >= 0;
    if (operator === "le") return order <= 0;
    if (operator === "gt") return order > 0;
    return order < 0;
  }
  function validRule(rule, fields) {
    const field = fields.get(rule?.field);
    if (!field || !driveReportOperators.has(rule.operator) || typeof rule.value !== "string" || rule.value.length > 500) return false;
    if (!driveReportNeedsValue(rule.operator)) return rule.value === "";
    if (rule.operator === "in") return rule.value.split(/[,\n]/).some((part) => part.trim());
    if (field.numeric && comparisonOperators.has(rule.operator)) return numeric(rule.value) !== null;
    return Boolean(rule.value.trim());
  }
  function validDriveReport(report, fields) {
    return typeof report.name === "string" && Boolean(report.name.trim()) && report.name.length <= 100 && driveReportScopes.includes(report.visibility_scope) && Array.isArray(report.filter_rules) && report.filter_rules.length > 0 && report.filter_rules.length <= 32 && report.filter_rules.every((rule) => validRule(rule, fields)) && Array.isArray(report.visible_columns) && report.visible_columns.length > 0 && report.visible_columns.every((key) => fields.has(key)) && Array.isArray(report.sort_config) && report.sort_config.length <= 5 && report.sort_config.every((rule) => fields.has(rule?.column) && ["asc", "desc"].includes(rule.direction));
  }
  function rowValue(row, field) {
    return String(row.value(field) ?? "").trim();
  }
  function filterDriveReport(rows, rules, fields) {
    if (!rules.length || !rules.every((rule) => validRule(rule, fields))) return [];
    return rows.filter((row) => rules.every((rule) => match(rowValue(row, rule.field), rule, fields.get(rule.field))));
  }
  function compareRows(left, right, sorting, fields) {
    for (const { column, direction } of sorting) {
      const a = rowValue(left, column), b = rowValue(right, column);
      if (a === b) continue;
      if (!a || !b) return a ? -1 : 1;
      const result = compare(a, b, fields.get(column));
      if (result) return direction === "desc" ? -result : result;
    }
    return 0;
  }
  function sortDriveReport(rows, sorting, fields) {
    return sorting.length ? rows.toSorted((a, b) => compareRows(a, b, sorting, fields)) : rows;
  }

  // src/views/drive/drive-report-builder.js
  function element(tag, text = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function button(label, command) {
    const node = element("button", label);
    node.type = "button";
    node.onclick = command;
    return node;
  }
  function select(options, selected, label) {
    const node = element("select");
    node.setAttribute("aria-label", label);
    node.append(...options.map(([value, text]) => new Option(text, value)));
    node.value = selected;
    return node;
  }
  function labelControl(text, control) {
    const label = element("label", text);
    label.append(control);
    return label;
  }
  function ruleEditor({ field, operator, value }, ctx) {
    const line = element("div");
    line.className = "drive-custom-rule";
    const fields = select(ctx.fieldOptions, field, "Filter column");
    const operators2 = select([...driveReportOperators], operator, "Filter operator");
    const input = element("input");
    input.setAttribute("aria-label", "Filter value");
    input.maxLength = 500;
    input.value = value;
    const sync = () => {
      input.disabled = !driveReportNeedsValue(operators2.value);
      input.placeholder = operators2.value === "in" ? "Separate values with commas" : "Value";
      ctx.refresh();
    };
    const remove = button("Remove rule", () => {
      line.remove();
      ctx.refresh();
    });
    line.append(fields, operators2, input, remove);
    operators2.onchange = sync;
    input.disabled = !driveReportNeedsValue(operator);
    input.placeholder = operator === "in" ? "Separate values with commas" : "Value";
    line.readRule = () => ({ field: fields.value, operator: operators2.value, value: input.disabled ? "" : input.value.trim() });
    return line;
  }
  function columnPicker(ctx, selected) {
    const fieldset = element("fieldset");
    const grid = element("div");
    grid.className = "drive-custom-columns";
    const entries = ctx.fieldOptions.map(([key, text]) => {
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.value = key;
      checkbox.checked = selected.includes(key);
      grid.append(labelControl(text, checkbox));
      return checkbox;
    });
    const apply = (predicate) => {
      entries.forEach((input) => {
        input.checked = predicate(input.value);
      });
      ctx.refresh();
    };
    fieldset.append(
      element("legend", "Data / Columns to Show"),
      button("Select All", () => apply(() => true)),
      button("Core Columns", () => apply((key) => driveReportCoreColumns.includes(key))),
      grid
    );
    return { fieldset, read: () => entries.filter((input) => input.checked).map((input) => input.value) };
  }
  function visibilityPicker(selected) {
    const fieldset = element("fieldset");
    fieldset.append(element("legend", "Visibility / Sharing"));
    for (const [value, text] of [
      ["core_three", "Only Dylan, Megan, & JD"],
      ["drive_and_reports_users", "All Users with Drive Mode & Reports Access"]
    ]) {
      const input = element("input");
      Object.assign(input, { type: "radio", name: "visibility_scope", value, checked: value === selected });
      fieldset.append(labelControl(text, input));
    }
    return fieldset;
  }
  function reportFormControls(options, report) {
    const form = element("form");
    const name = element("input");
    Object.assign(name, { required: true, maxLength: 100, value: report?.name || "" });
    const rules = element("div");
    const counter = element("output");
    counter.setAttribute("aria-live", "polite");
    const status = element("p");
    status.setAttribute("role", "alert");
    const submit = element("button", "Save & Run Report");
    submit.type = "submit";
    const ctx = { fieldOptions: [...options.fields].map(([key, field]) => [key, field.label]) };
    const columns2 = columnPicker(ctx, report?.visible_columns ?? driveReportCoreColumns);
    const visibility = visibilityPicker(report?.visibility_scope || "core_three");
    return { form, name, rules, counter, status, submit, ctx, columns: columns2, visibility };
  }
  function buildDialogForm(dialog, options, report) {
    const { form, name, rules, counter, status, submit, ctx, columns: columns2, visibility } = reportFormControls(options, report);
    const read = () => ({
      ...report && { id: report.id, updated_at: report.updated_at },
      name: name.value.trim(),
      filter_rules: [...rules.children].map((row) => row.readRule()),
      visible_columns: columns2.read(),
      visibility_scope: form.elements.visibility_scope.value,
      sort_config: report?.sort_config || []
    });
    const add = () => {
      if (rules.children.length >= 32) return;
      rules.append(ruleEditor({ field: "COMMONNAME", operator: "contains", value: "" }, ctx));
      ctx.refresh();
    };
    ctx.refresh = () => {
      const definition = read();
      const count = options.count(definition.filter_rules);
      counter.textContent = count === null ? "Matching Rows: Loading inventory\u2026" : "Matching Rows: " + count.toLocaleString();
      submit.disabled = options.busy() || count === null || !validDriveReport(definition, options.fields);
      addRule.disabled = rules.children.length >= 32;
    };
    const addRule = button("Add Filter Rule", add);
    for (const rule of report?.filter_rules || [{ field: "COMMONNAME", operator: "contains", value: "" }]) rules.append(ruleEditor(rule, ctx));
    form.append(
      element("h2", report ? "Edit Custom Report" : "Build New Report"),
      labelControl("Report Name", name),
      element("h3", "Filter Rules"),
      rules,
      addRule,
      counter,
      columns2.fieldset,
      visibility,
      status,
      button("Cancel", () => {
        if (!options.busy()) dialog.close();
      }),
      submit
    );
    form.oninput = ctx.refresh;
    form.onsubmit = (event) => {
      event.preventDefault();
      void saveDialogReport(options, dialog, read(), status, ctx.refresh);
    };
    dialog.append(form);
    ctx.refresh();
    return ctx.refresh;
  }
  async function saveDialogReport(options, dialog, definition, status, refresh) {
    if (options.busy() || !validDriveReport(definition, options.fields)) return;
    try {
      status.textContent = "";
      const pending = options.save(definition);
      refresh();
      if (await pending && dialog.open) dialog.close();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      if (dialog.open) refresh();
    }
  }
  function openDriveReportBuilder(options, report) {
    const dialog = element("dialog");
    dialog.className = "drive-custom-report-dialog";
    dialog.setAttribute("aria-label", report ? "Edit Custom Report" : "Build New Report");
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.addEventListener("cancel", (event) => {
      if (options.busy()) event.preventDefault();
    });
    document.body.append(dialog);
    dialog.refreshPreview = buildDialogForm(dialog, options, report);
    dialog.showModal();
    return dialog;
  }

  // src/views/drive/drive-report-transport.js
  var columns = "id,name,created_by,updated_by,visibility_scope,filter_rules,visible_columns,sort_config,created_at,updated_at";
  var pageSize = 100;
  async function listReports(requireSession, request) {
    const reports = [];
    const session = await requireSession();
    const deadline = AbortSignal.timeout(8e3);
    for (; ; ) {
      deadline.throwIfAborted();
      const after = reports.at(-1)?.id;
      const page = await request((table) => reportPage(table, after), session, deadline);
      reports.push(...page);
      if (page.length < pageSize) return reports;
    }
  }
  function reportPage(table, after) {
    const query = table.select(columns).order("id").limit(pageSize);
    return after ? query.gt("id", after) : query;
  }
  function createDriveReportTransport(requireSession, requireOwner) {
    async function request(build, session, signal = AbortSignal.timeout(8e3)) {
      const { client, owner } = session ?? await requireSession();
      const response = await build(client.from("custom_drive_reports")).abortSignal(signal);
      await requireOwner(owner);
      if (response.error) throw new Error("Saved reports could not be updated or read. Try again.");
      return response.data;
    }
    async function save(definition, actor) {
      const { id, updated_at, ...input } = definition;
      const target = id || crypto.randomUUID();
      const receipt = await request((table) => (id ? table.update(input).eq("id", id).eq("updated_at", updated_at) : table.insert({ ...input, id: target })).select(columns).maybeSingle());
      if (receipt?.id !== target || receipt.updated_by !== actor || receipt.name !== input.name || receipt.visibility_scope !== input.visibility_scope) throw new Error("The report changed. Refresh the list before saving again.");
      return receipt;
    }
    async function remove(report) {
      const receipt = await request((table) => table.delete().eq("id", report.id).eq("updated_at", report.updated_at).select("id").maybeSingle());
      if (receipt?.id !== report.id) throw new Error("The report changed. Refresh the list before deleting again.");
      return receipt.id;
    }
    return { list: () => listReports(requireSession, request), save, remove };
  }

  // src/views/drive/drive-report-results.js
  var driveReportOptionPrefix = "custom-drive-report:";
  var driveReportBuildOption = driveReportOptionPrefix + "build";
  function groupOptions(label, options) {
    const group = document.createElement("optgroup");
    group.label = label;
    group.dataset.customDriveChoices = "";
    group.append(...options);
    return group;
  }
  function syncDriveReportOptions(select2, state, counts, author, standard) {
    const labels = state.reports.map((report, i) => [
      report.id,
      report.name + (counts[i] === null ? " (\u2026)" : " (" + counts[i].toLocaleString() + ")")
    ]);
    const key = JSON.stringify([author, labels]);
    const missing = (author || labels.length) && !select2.querySelector("[data-custom-drive-choices]");
    if (select2.dataset.customDriveSignature !== key || missing) {
      select2.querySelectorAll("[data-custom-drive-choices]").forEach((group) => group.remove());
      const options = labels.map(([id, label]) => new Option(label, driveReportOptionPrefix + id));
      if (author) options.push(new Option("+ Build New Report", driveReportBuildOption));
      if (options.length) select2.append(groupOptions("Custom Reports", options));
      select2.dataset.customDriveSignature = key;
    }
    select2.value = state.selected ? driveReportOptionPrefix + state.selected : standard;
  }
  function toolbarButton(label, action) {
    const button2 = document.createElement("button");
    Object.assign(button2, { type: "button", textContent: label, onclick: action });
    return button2;
  }
  function mountReportToolbar(host, report, count, commands) {
    let bar = host?.previousElementSibling;
    if (!bar?.hasAttribute("data-drive-custom-toolbar")) bar = null;
    if (!report) return bar?.remove();
    if (!bar) {
      bar = document.createElement("div");
      bar.dataset.driveCustomToolbar = "";
      bar.className = "drive-custom-report-actions";
      host.before(bar);
    }
    const signature = JSON.stringify([report.id, report.updated_at, report.name, count, !!commands.edit]);
    if (bar.dataset.signature === signature) return;
    const title = document.createElement("strong");
    title.textContent = report.name + " \xB7 " + count.toLocaleString() + " rows";
    bar.replaceChildren(title);
    if (commands.edit) bar.append(toolbarButton("Edit", commands.edit), removeReportControl(commands.remove));
    bar.append(toolbarButton("Clear / All Rows", commands.clear));
    bar.dataset.signature = signature;
  }
  function removeReportControl(remove) {
    const actions = document.createElement("span");
    const start = toolbarButton("Delete", () => {
      actions.replaceChildren(
        toolbarButton("Cancel", () => actions.replaceChildren(start)),
        toolbarButton("Confirm Delete", remove)
      );
      actions.firstElementChild.focus();
    });
    actions.append(start);
    return actions;
  }
  function mountDriveReportCatalog(host, reports, open) {
    let bar = host.querySelector("[data-custom-drive-reports-catalog]");
    if (!bar) {
      bar = document.createElement("div");
      bar.dataset.customDriveReportsCatalog = "";
      bar.className = "drive-custom-report-actions";
      host.prepend(bar);
    }
    bar.hidden = !reports.length;
    const signature = JSON.stringify(reports.map(({ id, name }) => [id, name]));
    if (bar.dataset.signature === signature) return;
    const select2 = document.createElement("select");
    select2.setAttribute("aria-label", "Custom Reports");
    select2.append(new Option("Custom Reports", ""), ...reports.map((report) => new Option(report.name, report.id)));
    select2.onchange = () => {
      if (select2.value) open(select2.value);
      select2.value = "";
    };
    bar.replaceChildren(select2);
    bar.dataset.signature = signature;
  }

  // src/views/drive/drive-report-context.js
  var fieldLabels = {
    CONTSIZE: "Cont Size",
    LOCATIONCODE: "Block / Location",
    LOTCODE: "Lot Code",
    PTRAVAILABLE: "Available",
    HOLDSTOPREASON: "Hold / Stop Reason",
    ASSIGNEDTO: "Eval Owner",
    DESIGITEM: "DesigItem",
    LOC_MATCH_QTY: "Loc Photo Match Qty"
  };
  var evaluationFields = [
    { key: "SPEC", label: "Spec" },
    { key: "CALIPER", label: "Caliper" },
    { key: "AV_NOTE", label: "AV Note" },
    { key: "LOC_MATCH_PCT", label: "Loc Match %", numeric: true },
    { key: "HAS_PHOTOS", label: "Has Photos" }
  ];
  var evaluationKeys = new Set(evaluationFields.map((field) => field.key));
  function reportUsername() {
    if (!nativeAuthSessionActive || window.__agdataSessionBoundary || nativeAuthProfile?.username !== currentUser || borrowedHelpPreview()) return "";
    return currentUser;
  }
  function reportIdentity() {
    const username = reportUsername();
    if (!username) return "";
    const views = resolveUserAccessMatrix(username)?.view_permissions;
    return JSON.stringify([getSupabaseReadIdentityScope(), views?.view_drive_mode, views?.view_reports]);
  }
  function projectReportRow(row) {
    const drive = projectDriveReport2Row(row);
    let canonical;
    return { row, value: (key) => {
      if (!evaluationKeys.has(key)) return drive.value(key);
      canonical ||= resolveCanonicalInventoryRow(row) || row;
      if (key === "HAS_PHOTOS") return getLocPhotoEvidenceState(canonical, "drive").photoCount > 0 ? "Yes" : "No";
      if (key === "LOC_MATCH_PCT") return driveReport2Value(canonical.LOC_MATCH_PCT ?? canonical.loc_match_pct ?? canonical.MATCH);
      return driveReport2Value(getItemDisplayValue(canonical, key, "drive"));
    } };
  }
  function authorizedReportRows() {
    const master = getDatasetState("master");
    if (master.rowCompleteness !== "complete" && !master.fullLoaded && productionDisplayMasterReceipt?.rows !== fullInventory) return null;
    const rows = getDriveAuthorizedBrowseRows(getDriveModeItems());
    return getCanonicalDriveProjection(rows, "prod-custom-drive-reports", () => rows.map(projectReportRow));
  }
  function refreshReportView() {
    if (isViewVisible("drive")) renderDrive();
    else if (isViewVisible("reports")) renderReports();
  }
  function openReportDrive() {
    const state = getDriveReport2State(driveReport2Context());
    if (state.scoped) driveReport2ApplySaved(state, "");
    const evaluator = getDriveEvaluatorReportState();
    if (evaluator) evaluator.report = "";
    resetDriveDrillSelectionState();
    if (!isViewVisible("drive")) switchView("drive", { forceRender: true });
    if (!driveReport2BrowseTab(activeDriveTab)) setDriveTab("name", { exitReport: true });
    else refreshReportView();
  }
  function matchPhysicalRows(rows, report, fields) {
    const key = JSON.stringify(["drive-custom-rows", report.id, report.filter_rules, report.sort_config]);
    return getCanonicalDriveProjection(rows, key, () => {
      const projected = getCanonicalDriveProjection(rows, "prod-custom-drive-reports", () => rows.map(projectReportRow));
      const matches = filterDriveReport(projected, report.filter_rules, fields);
      return sortDriveReport(matches, report.sort_config, fields).map((entry) => entry.row);
    });
  }
  function liveDriveReportContext() {
    const fields = [...driveReport2Fields(DRIVE_COLUMN_FILTER_ALLOWED_HEADERS), ...evaluationFields];
    return {
      fields: new Map(fields.map((field) => [field.key, { ...field, label: fieldLabels[field.key] || field.label }])),
      username: reportUsername,
      identity: reportIdentity,
      rows: authorizedReportRows,
      project: projectReportRow,
      match: matchPhysicalRows,
      openDrive: openReportDrive,
      isDrive: () => isViewVisible("drive"),
      refresh: refreshReportView,
      notice: (message) => showToast("Custom Reports", message, true),
      requireSession: requireBloomscapesSession,
      requireOwner: requireBloomscapesOwner,
      browse: () => activeDriveMode === "ok" && driveReport2BrowseTab(activeDriveTab)
    };
  }

  // src/views/drive/drive-report-workspace.js
  var DriveReportWorkspace = class {
    pickers = /* @__PURE__ */ new WeakSet();
    constructor(context) {
      this.context = context;
      this.transport = createDriveReportTransport(context.requireSession, context.requireOwner);
    }
    getState() {
      const key = this.context.identity();
      if (this.state?.key !== key) {
        this.state?.dialog?.close();
        this.state = { key, reports: [], selected: "", readAfter: 0, revision: 0 };
      }
      return this.state;
    }
    current(candidate) {
      return candidate === this.getState() && Boolean(candidate.key);
    }
    canWrite() {
      return canAuthorDriveReport(this.context.username());
    }
    readReports(candidate) {
      if (!candidate.key || candidate.pending || candidate.busy || Date.now() < candidate.readAfter) return;
      const revision = candidate.revision;
      candidate.readAfter = Date.now() + 3e4;
      candidate.pending = this.transport.list().then((reports) => {
        if (!this.current(candidate) || candidate.revision !== revision) return;
        candidate.reports = reports.filter((report) => validDriveReport(report, this.context.fields));
        if (!candidate.reports.some((report) => report.id === candidate.selected)) candidate.selected = "";
        this.context.refresh();
      }).catch(() => {
        if (this.current(candidate)) this.context.notice("Saved reports could not be loaded. Reopen the Report dropdown to retry shortly.");
      }).finally(() => {
        candidate.pending = null;
      });
    }
    selectReport(candidate, id) {
      if (!this.current(candidate) || !candidate.reports.some((report) => report.id === id)) return;
      candidate.selected = id;
      this.context.openDrive();
    }
    async save(candidate, definition) {
      if (!this.current(candidate) || !this.canWrite() || candidate.busy) return false;
      candidate.busy = true;
      candidate.revision += 1;
      try {
        const receipt = await this.transport.save(definition, this.context.username());
        if (!this.current(candidate) || !this.canWrite()) return false;
        candidate.reports = [...candidate.reports.filter((row) => row.id !== receipt.id), receipt];
        if (this.context.isDrive()) this.selectReport(candidate, receipt.id);
        return true;
      } finally {
        candidate.busy = false;
      }
    }
    async remove(candidate, report) {
      if (!this.current(candidate) || !this.canWrite() || candidate.busy) return;
      candidate.busy = true;
      candidate.revision += 1;
      try {
        const id = await this.transport.remove(report);
        if (!this.current(candidate)) return;
        candidate.reports = candidate.reports.filter((row) => row.id !== id);
        candidate.selected = "";
        this.context.refresh();
      } catch (error) {
        if (this.current(candidate)) this.context.notice(error.message);
      } finally {
        candidate.busy = false;
      }
    }
    openEditor(candidate, report) {
      if (!this.current(candidate) || !this.canWrite() || candidate.dialog?.open) return;
      let result;
      candidate.dialog = openDriveReportBuilder({
        fields: this.context.fields,
        count: (rules) => {
          const rows = this.context.rows();
          if (!rows) return null;
          const signature = JSON.stringify(rules);
          if (result?.rows !== rows || result.signature !== signature) {
            result = { rows, signature, count: filterDriveReport(rows, rules, this.context.fields).length };
          }
          return result.count;
        },
        busy: () => candidate.busy,
        save: (definition) => this.save(candidate, definition)
      }, report);
    }
    selected() {
      const candidate = this.getState();
      return candidate.reports.find((report) => report.id === candidate.selected);
    }
    scopeRows(rows) {
      const report = this.selected();
      return report ? this.context.match(rows, report, this.context.fields) : rows;
    }
    cardRenderer(render, report) {
      const extras = report.visible_columns.filter((key) => !driveReportCoreColumns.includes(key));
      if (!extras.length) return render;
      return (item) => {
        const row = this.context.project(item);
        const card = render(item);
        const chips = extras.filter((key) => !card.includes('data-inventory-card-field="' + key.toLowerCase() + '"')).map((key) => '<span class="drive-custom-field">' + esc(this.context.fields.get(key).label) + " \xB7 " + esc(row.value(key) || "\u2014") + "</span>");
        const details = '<div class="app-drive-card-details">';
        return chips.length ? card.replace(details, () => details + "<div>" + chips.join("") + "</div>") : card;
      };
    }
    choose(key, select2, standard) {
      const candidate = this.getState();
      if (!key.startsWith(driveReportOptionPrefix)) {
        candidate.selected = "";
        return false;
      }
      if (key === driveReportBuildOption) {
        select2.value = candidate.selected ? driveReportOptionPrefix + candidate.selected : standard;
        this.openEditor(candidate);
      } else this.selectReport(candidate, key.slice(driveReportOptionPrefix.length));
      return true;
    }
    mountMode() {
      const select2 = document.querySelector("[data-drive-saved-reports]");
      if (!select2 || activeDriveMode !== "ok" || isBloomscapesDriveTour()) return;
      const candidate = this.getState();
      this.readReports(candidate);
      if (select2.hidden && !candidate.reports.length && !this.canWrite()) return;
      if (select2.hidden) {
        select2.hidden = false;
        if (!select2.options.length) select2.add(new Option("Report: All Rows", ""));
      }
      const state = getDriveReport2State(driveReport2Context());
      const standard = activeDriveSavedReport(state, getDriveEvaluatorReportState());
      this.mountOptions(select2, standard);
      if (this.pickers.has(select2)) return;
      this.pickers.add(select2);
      select2.addEventListener("change", (event) => {
        const current = getDriveReport2State(driveReport2Context());
        const previous = activeDriveSavedReport(current, getDriveEvaluatorReportState());
        if (this.choose(select2.value, select2, previous)) event.stopImmediatePropagation();
        else if (!select2.onchange) this.context.openDrive();
      }, true);
      select2.addEventListener("focus", () => this.readReports(this.getState()));
    }
    render(host, crumb) {
      if (!host) return false;
      const report = this.context.browse() && this.selected();
      const count = report ? renderDriveReportBrowse(host, crumb, report) : 0;
      this.toolbar(host, count);
      return Boolean(report);
    }
    mountOptions(select2, standard) {
      const candidate = this.getState();
      const projected = candidate.reports.length && this.context.rows();
      const counts = candidate.reports.map((report) => projected ? getCanonicalDriveProjection(
        projected,
        JSON.stringify(["report-count", report.filter_rules]),
        () => filterDriveReport(projected, report.filter_rules, this.context.fields).length
      ) : null);
      syncDriveReportOptions(select2, candidate, counts, this.canWrite(), standard);
      if (candidate.dialog?.open) candidate.dialog.refreshPreview();
    }
    toolbar(host, count) {
      const candidate = this.getState();
      const report = this.context.browse() && this.selected();
      mountReportToolbar(host, report, count, {
        edit: this.canWrite() ? () => this.openEditor(candidate, report) : null,
        remove: () => void this.remove(candidate, report),
        clear: () => {
          candidate.selected = "";
          this.context.openDrive();
        }
      });
    }
    mountCatalog(host) {
      if (!host) return;
      const candidate = this.getState();
      mountDriveReportCatalog(host, candidate.reports, (id) => this.selectReport(candidate, id));
      this.readReports(candidate);
    }
  };
  var driveReportWorkspace;
  function currentWorkspace() {
    if (!driveReportWorkspace) {
      driveReportWorkspace = new DriveReportWorkspace(liveDriveReportContext());
      connectDriveReportBrowse(driveReportWorkspace, window);
    }
    return driveReportWorkspace;
  }
  if (globalThis.window) window.GncCustomDriveReports = { get: currentWorkspace };
})();
