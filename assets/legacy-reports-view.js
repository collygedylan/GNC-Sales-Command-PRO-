"use strict";
var agMetricCropReports = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/views/reports/crop-reports-view.js
  var crop_reports_view_exports = {};
  __export(crop_reports_view_exports, {
    renderReports: () => renderReports,
    setLegacyReportHeaderSearch: () => setLegacyReportHeaderSearch
  });

  // src/views/reports/crop-report-presets.js
  var shftReportId = "shft-season";
  var shftReportLabel = "SHFT Season F1, S1, X";
  var shftSeasons = /* @__PURE__ */ new Set(["F1", "S1", "X"]);
  var nurseryOrder = ["U1", "U2", "U3", "F1", "S1", "X", "Y", "Z"];
  var staticChoices = [
    ["summer", "All SY U Crop"],
    ["U1", "All SY U1 Crop"],
    ["U2", "All SY U2"],
    ["U3", "All SY U3 Crop"],
    ["X", "All SY X Crop"],
    ["Y", "All SY Y Crop"],
    ["Z", "All SY Z Crop"],
    ["F1", "All SY F1"],
    ["S1", "All SY S1"],
    ["current", "Current Season+SY"],
    ["hold", "Hold/Stop"],
    ["carry", "Carry Over Crop"],
    [shftReportId, shftReportLabel]
  ];
  var prefixed = /^(\d{4}|\d{2})\s*\.\s*([A-Z][A-Z0-9_-]*)$/;
  var text = (value) => String(value ?? "").trim().toUpperCase();
  function inventoryReportSeason(row) {
    const season = text(row.SEASON ?? row.season);
    const lot = text(row.LOTCODE ?? row.lotcode);
    return prefixed.exec(season)?.[2] || season || prefixed.exec(lot)?.[2] || "";
  }
  function matchesShftSeasonReport(row) {
    return shftSeasons.has(inventoryReportSeason(row)) && text(row.DESIGITEM ?? row.desigitem).includes("SHFT");
  }
  function salesYear(value) {
    const raw = text(value);
    const year = prefixed.exec(raw)?.[1] || raw;
    if (/^\d{2}$/.test(year)) return 2e3 + Number(year);
    return /^\d{4}$/.test(year) ? Number(year) : null;
  }
  function cropFacts(row) {
    const raw = text(row.SEASON || row.season);
    const yearField = row.SALEYEAR || row.saleyear || row.SALESYEAR || row.salesyear || row.sales_year;
    const parts = prefixed.exec(raw);
    const encodedYear = prefixed.exec(text(yearField));
    const season = parts?.[2] || raw || encodedYear?.[2] || "";
    return {
      season,
      year: salesYear(yearField) ?? salesYear(parts?.[1]),
      hold: ["H", "S"].includes(text(row.HOLDSTOPCODE || row.holdstopcode))
    };
  }
  function comparePairs(a, b) {
    const rank = (season) => nurseryOrder.includes(season) ? nurseryOrder.indexOf(season) : nurseryOrder.length;
    return a.year - b.year || rank(a.season) - rank(b.season) || a.season.localeCompare(b.season);
  }
  function cropKeys(facts, current2) {
    const { season, year, hold } = facts;
    const keys = [];
    if (nurseryOrder.includes(season)) keys.push(season);
    if (["U1", "U2", "U3"].includes(season)) keys.push("summer");
    if (hold) keys.push("hold");
    if (year !== null && current2.year !== null) {
      if (year < current2.year) keys.push("carry");
      if (season && season === current2.season && year <= current2.year) keys.push("current");
    }
    return keys;
  }
  function cropReportCatalog(rows, settings) {
    const current2 = cropFacts(settings);
    const choices = new Map(staticChoices.map(([id, label]) => [id, { id, label, count: 0 }]));
    const pairs = /* @__PURE__ */ new Map();
    const records = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const id = String(row.UNIQUE_ID ?? row.unique_id ?? "").trim();
      if (!id || records.has(id)) continue;
      const facts = cropFacts(row);
      const keys = cropKeys(facts, current2);
      if (matchesShftSeasonReport(row)) keys.push(shftReportId);
      for (const key of keys) choices.get(key).count++;
      if (facts.year !== null && facts.season) {
        const key = facts.year + "." + facts.season;
        if (!pairs.has(key)) pairs.set(key, { ...facts, id: key, label: "SY " + String(facts.year).slice(-2) + " \xB7 " + facts.season, count: 0 });
        pairs.get(key).count++;
        keys.push(key);
      }
      records.set(id, { row, keys });
    }
    return { choices: [...choices.values(), ...Array.from(pairs.values()).sort(comparePairs)], records };
  }
  function selectedCropRows(catalog, selection) {
    const rows = [];
    for (const { row, keys } of catalog.records.values()) {
      if (!selection.size || keys.some((key) => selection.has(key))) rows.push(row);
    }
    return rows;
  }

  // src/views/reports/crop-report-controls.js
  function presetButton(choice, selected) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "crop-report-pill";
    button.dataset.cropPreset = choice.id;
    button.setAttribute("aria-pressed", String(selected.has(choice.id)));
    button.textContent = choice.label;
    const count = document.createElement("span");
    count.textContent = choice.count.toLocaleString();
    button.append(count);
    return button;
  }
  function fillChoices(panel, catalog, selected) {
    if (panel.catalog !== catalog) {
      panel.replaceChildren(...catalog.choices.map((choice) => presetButton(choice, selected)));
      panel.catalog = catalog;
    } else {
      for (const button of panel.children) button.setAttribute("aria-pressed", String(selected.has(button.dataset.cropPreset)));
    }
  }
  function setEvaluators(select, state) {
    const authorized = state.receipt.evaluators;
    select.hidden = state.access.scope !== "all" || !authorized.length;
    if (select.receipt === state.receipt) return;
    select.replaceChildren(new Option("All evaluators", ""), ...authorized.map((person) => new Option(person.display_name || person.username, person.username)));
    select.receipt = state.receipt;
    select.value = state.evaluator;
  }
  function mount(host, commands) {
    host.innerHTML = '<div class="crop-report-actions"><details data-crop-picker><summary>Reports</summary><div class="crop-report-menu"><div role="group" aria-label="Report presets" data-crop-choices></div></div></details><button type="button" data-crop-clear>Clear</button><button type="button" data-crop-build>Build new report</button></div><div class="crop-report-tools"><select aria-label="Evaluator" data-crop-evaluator></select><select aria-label="Report location" data-report-location></select><button type="button" data-report-export>Export Excel</button></div>' + evalReportBrowseMarkup();
    host.onclick = (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.hasAttribute("data-crop-preset")) return commands.toggle(button.dataset.cropPreset);
      if (button.hasAttribute("data-crop-clear")) return commands.clear();
      if (button.hasAttribute("data-crop-build")) return commands.build();
      if (button.hasAttribute("data-report-export")) return commands.exportRows();
      commands.browse(event);
    };
    host.onchange = (event) => commands.filter(event.target);
  }
  function paintCropControls(host, state, catalog, rows, canBuild, commands) {
    if (!host.querySelector("[data-crop-picker]")) mount(host, commands);
    const picker = host.querySelector("[data-crop-picker]");
    fillChoices(picker.querySelector("[data-crop-choices]"), catalog, state.selected);
    picker.querySelector("summary").textContent = state.selected.size ? "Reports (" + state.selected.size + ")" : "Reports";
    host.querySelector("[data-crop-clear]").disabled = !state.selected.size;
    host.querySelector("[data-crop-build]").hidden = !canBuild;
    setEvaluators(host.querySelector("[data-crop-evaluator]"), state);
    const location = host.querySelector("[data-report-location]");
    const locations = [...new Set(rows.map(evalReportLocation).filter(Boolean))].sort();
    if (!locations.includes(state.location)) state.location = "";
    const signature = JSON.stringify(locations);
    if (location.dataset.signature !== signature) {
      location.replaceChildren(new Option("All locations", ""), ...locations.map((value) => new Option(value, value)));
      location.dataset.signature = signature;
    }
    location.value = state.location;
    syncEvalReportBrowseControls(host, state);
  }

  // src/views/reports/crop-reports-view.js
  var workspace;
  var observer;
  function identity(access) {
    return JSON.stringify([
      getSupabaseReadIdentityScope(),
      getBloomscapesFarm(),
      access.scope,
      access.preview,
      appAccessSnapshotState.snapshot?.dataPermissionVersion
    ]);
  }
  function observeAccess() {
    if (observer) return;
    observer = new MutationObserver(() => {
      if (isViewVisible("reports") && workspace?.key !== identity(getActiveEvalReportsAccess())) renderReports();
    });
    observer.observe(document.getElementById("app-top-chrome"), { childList: true, subtree: true });
    window.addEventListener("bloomscapes-farm-ready", () => {
      if (isViewVisible("reports")) renderReports();
    });
  }
  function current(state) {
    return workspace === state && isViewVisible("reports") && state.key === identity(getActiveEvalReportsAccess());
  }
  async function load(state) {
    state.pending = true;
    const assignment = getDatasetLoadSignature("warehouseAssignedItems");
    try {
      const verifyScope = readEvalReportsScope(state.farm, state.access.preview).then((receipt) => {
        if (receipt.scope !== state.access.scope) throw Error("Report access changed.");
        state.receipt = receipt;
        state.assignment = assignment;
        state.catalog = null;
        if (current(state) && isMasterFullProjectionReady()) renderReports();
      });
      await Promise.all([verifyScope, loadCompleteEvalReportInventory(() => current(state))]);
      if (!isMasterFullProjectionReady()) throw Error("Report inventory is unavailable.");
    } catch (error) {
      state.error = error.message || "Unable to load report inventory.";
    } finally {
      state.pending = false;
      if (current(state)) renderReports();
    }
  }
  function scopedRows(state) {
    const owner = state.evaluator || state.access.scope === "own" && state.receipt.evaluators[0]?.username;
    const restricted = state.access.scope === "own" || Boolean(owner);
    const ids = new Set(state.receipt.evaluators.find((entry) => entry.username === owner)?.row_ids || []);
    return fullInventory.filter((row) => evalReportRowIsInFarm(row, state.farm) && (!restricted || ids.has(String(row.UNIQUE_ID ?? row.unique_id))));
  }
  function catalogFor(state) {
    const season = getConfiguredCurrentSeasonCode();
    const year = getConfiguredCurrentSalesYearCode();
    const version = JSON.stringify([getDatasetLoadSignature("master"), resolvedViewStateEpoch, season, year, state.evaluator]);
    if (!state.catalog || state.source !== fullInventory || state.version !== version) {
      state.catalog = cropReportCatalog(scopedRows(state), { season, saleyear: year });
      state.source = fullInventory;
      state.version = version;
      state.generation++;
      const available = new Set(state.catalog.choices.map((choice) => choice.id));
      state.selected = new Set([...state.selected].filter((id) => available.has(id)));
    }
    return state.catalog;
  }
  function update(state, change) {
    if (!current(state)) return;
    change();
    state.path = [];
    renderReports();
  }
  function reportCommands(state, custom) {
    return {
      toggle: (id) => update(state, () => state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id)),
      clear: () => update(state, () => state.selected.clear()),
      build: () => {
        if (!current(state) || !custom?.canWrite()) return;
        custom.context.openDrive();
        custom.openEditor(custom.getState());
      },
      filter: (input) => update(state, () => {
        if (input.matches("[data-crop-evaluator]")) state.evaluator = input.value;
        if (input.matches("[data-report-location]")) state.location = input.value;
      }),
      browse: (event) => {
        if (current(state)) bindEvalReportBrowseClick(event, state, renderReports);
      },
      exportRows: () => {
        if (!current(state) || !state.visibleRows?.length) return;
        downloadExcelWorkbook(
          getDriveReportExportColumns(),
          state.visibleRows,
          "Crop Reports",
          state.query,
          "crop-reports",
          [["Rows Exported", String(state.visibleRows.length)]],
          DRIVE_MODE_EXCEL_OPTIONS
        );
      }
    };
  }
  function paint(host, content, state) {
    const custom = window.GncCustomDriveReports?.get();
    custom?.mountCatalog(document.getElementById("view-reports"));
    const catalog = catalogFor(state);
    const rows = selectedCropRows(catalog, state.selected);
    const commands = reportCommands(state, custom);
    paintCropControls(host, state, catalog, rows, custom?.canWrite(), commands);
    const matched = filterReportBrowseInventory(rows.filter((row) => !state.location || evalReportLocation(row) === state.location), state);
    const signature = [state.key, state.generation, ...state.selected, state.location, state.query];
    const count = '<p class="report-drive-count" data-crop-count="' + matched.length + '">' + matched.length.toLocaleString() + " rows</p>";
    content.onclick = commands.browse;
    state.visibleRows = paintReportInventoryDrill(content, state, matched, signature, count);
  }
  function newState(key, access, host, content) {
    host.replaceChildren();
    content.replaceChildren();
    delete content.dataset.renderSignature;
    document.querySelector("#view-reports [data-custom-drive-reports-catalog]")?.remove();
    return {
      key,
      access,
      farm: getBloomscapesFarm(),
      selected: /* @__PURE__ */ new Set(),
      evaluator: "",
      location: "",
      generation: 0,
      ...createDriveBrowseState()
    };
  }
  function reportStatus(content, state) {
    const message = state.error || (!["all", "own"].includes(state.access.scope) ? "Choose an evaluator account to preview Reports." : "Loading reports\u2026");
    content.textContent = message;
    if (state.error) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Retry";
      retry.onclick = () => update(state, () => {
        state.error = "";
      });
      content.append(retry);
    }
  }
  function renderReports() {
    const host = document.getElementById("eval-reports-controls");
    const content = document.getElementById("reports-content");
    if (!host || !content || !isViewVisible("reports")) return;
    observeAccess();
    const access = getActiveEvalReportsAccess();
    const key = identity(access);
    if (workspace?.key !== key) workspace = newState(key, access, host, content);
    const state = workspace;
    const eligible = ["all", "own"].includes(access.scope);
    const ready = eligible && state.receipt && (isMasterFullProjectionReady() || state.catalog);
    host.hidden = !ready;
    content.hidden = false;
    if (!ready) reportStatus(content, state);
    else paint(host, content, state);
    if (eligible && !state.pending && !state.error && (!ready || state.assignment !== getDatasetLoadSignature("warehouseAssignedItems"))) void load(state);
  }
  function setLegacyReportHeaderSearch(value) {
    if (workspace) update(workspace, () => {
      workspace.query = value;
    });
  }
  return __toCommonJS(crop_reports_view_exports);
})();

function renderReports() { return agMetricCropReports.renderReports(); }
function setLegacyReportHeaderSearch(value) { agMetricCropReports.setLegacyReportHeaderSearch(value); }
