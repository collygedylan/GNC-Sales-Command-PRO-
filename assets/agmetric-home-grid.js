"use strict";
(() => {
  var __create = Object.create;
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getProtoOf = Object.getPrototypeOf;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
    get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
  }) : x)(function(x) {
    if (typeof require !== "undefined") return require.apply(this, arguments);
    throw Error('Dynamic require of "' + x + '" is not supported');
  });
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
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
  var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
    // If the importer is in node compatibility mode or this is not an ESM
    // file that has been converted to a CommonJS file using a Babel-
    // compatible transform (i.e. "__esModule" has not been set), then set
    // "default" to the CommonJS "module.exports" for node compatibility.
    isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
    mod
  ));

  // src/ui/brain-command.js
  function permits(feature) {
    const access = globalThis.GncUserRosterAccess?.effectiveCapabilities?.();
    return Boolean(access?.canPerformAction("sales." + feature) && !borrowedHelpPreview() && getBloomscapesAllowedFarms().includes(getBloomscapesFarm()) && !globalThis.__agdataAvKioskState?.active);
  }
  function createPanel(title) {
    const panel = document.createElement("dialog");
    panel.className = "gnc-workspace";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", title);
    panel.dataset.fastPressIgnore = "";
    const header3 = document.createElement("header");
    const heading = document.createElement("h2");
    heading.textContent = title;
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.onclick = () => panel.close();
    header3.append(heading, close);
    const body = document.createElement("section");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    status.textContent = "Opening\u2026";
    panel.append(header3, body, status);
    panel.addEventListener("click", (event) => event.stopPropagation());
    panel.addEventListener("submit", (event) => event.preventDefault());
    return { panel, body, status };
  }
  function panelScope(trigger, feature, title) {
    const { panel, body, status } = createPanel(title);
    const controller = new AbortController();
    const { signal } = controller;
    const actor = nativeAuthProfile.id;
    const owner = getSupabaseReadIdentityScope();
    const current = () => panel.open && !signal.aborted && trigger.canOpen() && nativeAuthProfile?.id === actor;
    const close = () => {
      controller.abort();
      if (panel.open) panel.close();
      panel.remove();
      delete trigger.closePanel;
    };
    const refresh2 = () => {
      if (!current()) close();
    };
    window.addEventListener("agmetric-surface-ready", refresh2, { signal });
    trigger.closePanel = close;
    panel.addEventListener("close", close, { signal });
    window.addEventListener("agmetric-roster-policy", refresh2, { signal });
    window.addEventListener("bloomscapes-farm-ready", refresh2, { signal });
    window.addEventListener("pagehide", close, { signal });
    document.body.append(panel);
    panel.showModal();
    const notify = (text) => {
      if (current()) status.textContent = text;
    };
    return { panel, body, notify, actor, owner, signal, current, close, permits, feature };
  }
  async function activate(trigger, feature, title, open) {
    if (!trigger.canOpen() || trigger.closePanel) return;
    const scope = panelScope(trigger, feature, title);
    try {
      await open(scope);
    } catch (error) {
      if (scope.current()) scope.notify(error.message || "Unable to open. Please try again.");
    }
  }
  function mountBrainAction(host, feature, title, open, intent = "show", before = null) {
    const selector = '[data-brain-action="' + feature + '"][data-intent="' + intent + '"]';
    if (!host || !permits(feature)) return;
    const existing = host.querySelector(selector);
    if (existing) return existing;
    const trigger = document.createElement("button");
    const owner = getSupabaseReadIdentityScope();
    trigger.type = "button";
    trigger.dataset.brainAction = feature;
    trigger.dataset.intent = intent;
    trigger.dataset.fastPressIgnore = "";
    trigger.textContent = title;
    trigger.canOpen = () => owner === getSupabaseReadIdentityScope() && permits(feature) && trigger.isConnected && !trigger.closest('[hidden],.hidden,[aria-hidden="true"]');
    trigger.openWorkspace = (key) => activate(trigger, feature, title, (scope) => open(scope, key));
    trigger.onclick = (event) => {
      event.stopPropagation();
      void trigger.openWorkspace();
    };
    host.insertBefore(trigger, before);
    return trigger;
  }
  function reconcileBrainActions(root = document) {
    for (const trigger of root.querySelectorAll("[data-brain-action]")) {
      if (trigger.canOpen?.()) continue;
      trigger.closePanel?.();
      trigger.remove();
    }
  }
  var init_brain_command = __esm({
    "src/ui/brain-command.js"() {
      "use strict";
    }
  });

  // src/ui/workspace-controls.js
  function part(tag, text = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function action(label, command2) {
    const trigger = part("button", label);
    trigger.type = "button";
    trigger.onclick = command2;
    return trigger;
  }
  function field(title, control2) {
    const label = part("label", title);
    label.append(control2);
    return label;
  }
  function row2(...children) {
    const group2 = part("div");
    group2.className = "gnc-row";
    group2.append(...children);
    return group2;
  }
  function selectOptions(pairs) {
    const select2 = part("select");
    for (const [value, label] of pairs) select2.add(new Option(label, String(value)));
    return select2;
  }
  async function runAction(scope, message2, work) {
    if (!scope.current() || scope.body.hasAttribute("aria-busy")) return;
    scope.body.setAttribute("aria-busy", "true");
    scope.body.inert = true;
    scope.notify(message2);
    try {
      await work();
    } catch (error) {
      if (scope.current()) scope.notify(error.message || "Please retry.");
    } finally {
      scope.body.inert = false;
      scope.body.removeAttribute("aria-busy");
    }
  }
  var init_workspace_controls = __esm({
    "src/ui/workspace-controls.js"() {
      "use strict";
    }
  });

  // src/ui/vision-preview.js
  function mountVisionPreview(root, area, review, tools = root) {
    const selector = ':scope > [data-brain-action="ai-vision-photo-grading"]';
    if (!area || !root.contains(area)) {
      const trigger = tools.querySelector(selector);
      trigger?.closePanel?.();
      trigger?.remove();
      return;
    }
    mountBrainAction(tools, "ai-vision-photo-grading", "AI Vision Assist", review);
  }
  function visionEditingAllowed(prefix) {
    if (!["lsn-", "ssn-", "na-"].includes(prefix) || !canEditRowDetails(prefix) || !activeItem) return false;
    const key = getCompletedRowUnlockKey(activeItem);
    if (key && getManagerAssignedColumnState().pendingRowUnlocks?.has(key)) return false;
    return !isProtectedSectionCompleted(prefix, activeItem);
  }
  var init_vision_preview = __esm({
    "src/ui/vision-preview.js"() {
      "use strict";
      init_brain_command();
    }
  });

  // src/services/workspace-rpc.js
  async function signedWorkspaceRpc(scope, name, args) {
    if (!scope.current()) throw Error("Workspace session changed.");
    const { client, owner } = await requireBloomscapesSession();
    if (!scope.current()) throw Error("Workspace session changed.");
    const timeout = AbortSignal.timeout(12e3);
    const signal = scope.signal ? AbortSignal.any([scope.signal, timeout]) : timeout;
    const { data, error } = await client.rpc(name, args).abortSignal(signal);
    await requireBloomscapesOwner(owner);
    if (!scope.current()) throw Error("Workspace session changed.");
    if (error) throw error;
    return data;
  }
  var init_workspace_rpc = __esm({
    "src/services/workspace-rpc.js"() {
      "use strict";
    }
  });

  // src/services/healer-jobs.js
  function captureFrame(stack) {
    const match2 = /\/(assets\/[\w.-]+\.m?js)(?:\?[^:\s)]*)?:(\d+):(\d+)/.exec(stack);
    if (!match2) throw Error("A file and line in this app release are required.");
    return match2.slice(1).join(":");
  }
  function healerBreadcrumb(event = null) {
    const route = String(getCurrentVisibleViewId() || "home");
    const boot = document.querySelector('script[src*="/assets/boot.js?"]');
    const version = boot ? new URL(boot.src).searchParams.get("v") : "";
    const frame = captureFrame(new Error().stack || "");
    if (!/^[\w-]{1,80}$/.test(route) || !/^\d+\.\d+\.\d+$/.test(version)) throw Error("Unknown route or app release.");
    return { job: crypto.randomUUID(), version, route, frame, event };
  }
  async function healerJobs(scope) {
    const result = await signedWorkspaceRpc(scope, "gnc_healer_jobs_v1", { p_command: "list", p_data: {} });
    if (!Array.isArray(result?.jobs) || !Array.isArray(result.incidents) || result.jobs.length > 25 || result.incidents.length > 25) throw Error("Repair list could not be verified.");
    return result;
  }
  async function requestHealerAction(scope, command2, input) {
    const queue = command2 === "flag";
    const data = queue ? input : { job: input.job_id, revision: input.revision, candidate: input.candidate };
    const expected = { flag: "Queued", approve: "Approved", rollback: input.phase === "Approved" ? "Rollback Requested" : "Rolled Back" };
    if (!Object.hasOwn(expected, command2)) throw Error("Unsupported repair action.");
    const row3 = await signedWorkspaceRpc(scope, "gnc_healer_jobs_v1", { p_command: command2, p_data: data });
    if (row3?.job_id !== data.job || row3.phase !== expected[command2] || queue && row3.actor !== scope.actor || !queue && row3.revision !== data.revision + 1 || !queue && row3.candidate !== data.candidate || command2 === "approve" && row3.approver !== scope.actor) {
      throw Error("The repair changed. Refresh before continuing.");
    }
    return row3;
  }
  var init_healer_jobs = __esm({
    "src/services/healer-jobs.js"() {
      "use strict";
      init_workspace_rpc();
    }
  });

  // src/views/autonomous-healer.js
  function jobCard(job, dispatch) {
    const card = part("article");
    const phase = job.guarded_at ? "Guard complete" : job.deployed_at && job.phase === "Approved" ? "Monitoring" : job.phase;
    card.append(part("strong", phase + " \xB7 " + job.route), part("p", "v" + job.version + " \xB7 " + job.frame));
    if (job.event_id) card.append(part("p", "Watchdog #" + job.event_id));
    if (job.source) card.append(part("code", job.source));
    if (job.candidate) card.append(part("p", "Candidate " + job.candidate.slice(0, 10) + " \xB7 Restore " + job.rollback.slice(0, 10)));
    const choices = row2();
    if (job.phase === "Verified Ready") choices.append(action("Approve & Ship", () => dispatch("approve", job)));
    if (!["Rolled Back", "Rollback Requested"].includes(job.phase)) {
      choices.append(action("Rollback", () => dispatch("rollback", job)));
    }
    if (choices.childElementCount) card.append(choices);
    return card;
  }
  function healerPanel(scope, state, dispatch, refresh2) {
    const info = part("p", "Flagging records the current screen and code position. Shipping and recovery require the protected manual workflow.");
    const flags = row2(action("Flag Issue", () => dispatch("flag", null)), action("Refresh", refresh2));
    const jobs = state.jobs.map((job) => jobCard(job, dispatch));
    if (!jobs.length) jobs.push(part("p", "No repair jobs queued."));
    const events = state.incidents.map((event) => {
      const item = part("article");
      item.append(
        part("strong", "#" + event.id + " \xB7 " + event.view_id + " \xB7 " + event.event_type),
        action("Flag this incident", () => dispatch("flag", event.id))
      );
      return item;
    });
    scope.body.replaceChildren(info, flags, ...events, ...jobs);
  }
  async function showHealer(scope, flag = false) {
    const refresh2 = () => runAction(scope, "Reading the repair queue\u2026", () => load());
    const dispatch = (op, data) => runAction(scope, "Recording decision\u2026", async () => {
      const job = await requestHealerAction(scope, op, op === "flag" ? healerBreadcrumb(data) : data);
      await load(job.phase + " \xB7 " + job.job_id.slice(0, 8));
    });
    async function load(message2 = "") {
      const state = await healerJobs(scope);
      if (!scope.current()) return;
      healerPanel(scope, state, dispatch, refresh2);
      scope.notify(message2 || state.jobs.length + " recent jobs \xB7 " + state.incidents.length + " open incidents");
    }
    if (flag) return dispatch("flag", null);
    await refresh2();
  }
  var init_autonomous_healer = __esm({
    "src/views/autonomous-healer.js"() {
      "use strict";
      init_healer_jobs();
      init_workspace_controls();
    }
  });

  // src/engine/deterministic-eval-scorers.js
  function reviewPriorityScore(row3, now) {
    return globalThis.AgMetricReview.priority(row3, now);
  }
  var init_deterministic_eval_scorers = __esm({
    "src/engine/deterministic-eval-scorers.js"() {
      "use strict";
    }
  });

  // src/engine/vision-canopy.js
  function sampleTile(data, width, x, y) {
    const offset = 4 * (y * width + x);
    const r = data[offset], g = data[offset + 1], b = data[offset + 2];
    if (data[offset + 3] < 160 || Math.max(r, g, b) < 18) return 0;
    if (g > r * 1.08 && g > b * 1.12 && g - Math.min(r, b) >= 12) return 1;
    return r > g * 0.95 && r > 85 && g > 70 && g > r * 0.72 && b < g * 0.43 && g - b > 55 ? 2 : 0;
  }
  function potMask({ width, height, data }) {
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < mask.length; i++) {
      const at = i * 4;
      const high = Math.max(data[at], data[at + 1], data[at + 2]);
      const low = Math.min(data[at], data[at + 1], data[at + 2]);
      mask[i] = Number(data[at + 3] >= 160 && high <= 80 && high - low <= 22);
    }
    return mask;
  }
  function potBounds(mask, start, width) {
    const pending = [start];
    let left = width, right = 0, top = start / width | 0, bottom = top, count2 = 0;
    mask[start] = 0;
    while (pending.length) {
      const i = pending.pop();
      const x = i % width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.max(bottom, Math.floor(i / width));
      count2++;
      for (const n of [i - width, i + width, x ? i - 1 : -1, x < width - 1 ? i + 1 : -1]) {
        if (!mask[n]) continue;
        mask[n] = 0;
        pending.push(n);
      }
    }
    return { x: left, y: top, w: right - left + 1, h: bottom - top + 1, count: count2 };
  }
  function bedLayout(frame) {
    const { width, height } = frame;
    const mask = potMask(frame);
    const pots = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const pot = potBounds(mask, i, width);
      const { x, y, w, h, count: count2 } = pot;
      if (w < width * 0.045 || w > width * 0.32 || h < height * 0.035 || h > height * 0.3) continue;
      if (w < h * 0.7 || w > h * 2.6 || count2 < w * h * 0.58) continue;
      pots.push({ x: x + w / 2, y: y + h / 2, w });
    }
    if (pots.length < 5) return false;
    const median = pots.sort((a, b) => a.w - b.w)[Math.floor(pots.length / 2)].w;
    const similar = pots.filter((p) => p.w >= median * 0.65 && p.w <= median * 1.5);
    const aligned = similar.filter((p) => similar.some((q) => Math.abs(q.y - p.y) < median * 0.5 && Math.abs(q.x - p.x) >= median));
    return aligned.length >= 5 && Math.max(...aligned.map((p) => p.x)) - Math.min(...aligned.map((p) => p.x)) >= width * 0.35;
  }
  function emptyEstimate(frame) {
    if (!bedLayout(frame)) return null;
    const { width, height, data } = frame;
    const cells = new Uint32Array(12);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (sampleTile(data, width, x, y)) cells[4 * Math.floor(y * 3 / height) + Math.floor(x * 4 / width)]++;
      }
    }
    return percentage(cells.filter((count2) => count2 < width * height * 0.055 / 12).length, 12);
  }
  function gradeCanopy(frame, wide = false) {
    const { width, height, data } = frame;
    if (width < 12 || height < 12 || width * height > 65536 || data.length !== width * height * 4) throw Error("Select a readable image.");
    let green = 0, amber = 0, top = height, bottom = -1;
    for (let y = 0; y < height; y++) {
      let count2 = 0;
      for (let x = 0; x < width; x++) {
        const signal = sampleTile(data, width, x, y);
        if (!signal) continue;
        count2++;
        green += Number(signal === 1);
        amber += Number(signal === 2);
      }
      if (count2 < width * 0.12) continue;
      top = Math.min(top, y);
      bottom = y;
    }
    const coverage = percentage(green + amber, width * height);
    const yellow = percentage(amber, green + amber);
    const empty = wide === true ? emptyEstimate(frame) : null;
    const span = Math.max(0, bottom - top + 1) / height;
    const condition = !coverage ? "No clear foliage signal. Inspect in person." : yellow > 32 ? "Inspect yellow or brown areas in person." : "Check color and vigor in person.";
    return {
      source: "canvas",
      span,
      coverage,
      yellow,
      empty,
      emptyCansPct: empty,
      note: "Foliage cover " + coverage + "%. " + condition
    };
  }
  function calibratedSpec(grade, scale) {
    if (!(grade.span > 0 && scale > 0 && scale <= 600)) return "";
    const inches = grade.span * scale;
    return Math.floor(inches) + "-" + Math.ceil(inches + 0.01) + '" H';
  }
  function sameAssessment(input, reply, actor) {
    return reply?.saved === true && reply.actor === actor && reply.farm_code === "10-PH" && reply.approved_spec === input.spec && reply.health_note === input.note && ["receipt", "inventory_uid", "itemcode", "locationcode", "lotcode", "empty_can_pct", "source"].every((key) => input[key] === reply[key]);
  }
  var percentage;
  var init_vision_canopy = __esm({
    "src/engine/vision-canopy.js"() {
      "use strict";
      percentage = (part2, total) => Math.round(part2 * 100 / Math.max(1, total));
    }
  });

  // src/engine/device-block-counts.js
  function scanRow(raw) {
    const row3 = Object.fromEntries(fields.map((key) => [key, String(raw?.[key] ?? "").trim()]));
    if (Object.values(row3).includes("") || !["drone", "lidar"].includes(row3.device) || !/^\d{1,7}$/.test(row3.observed) || Number(row3.observed) > 1e6 || !/T.+(?:Z|[+-]\d\d:\d\d)$/i.test(row3.captured_at) || !Number.isFinite(Date.parse(row3.captured_at))) throw Error("Check scan columns, UTC time, source and whole counts.");
    row3.observed = Number(row3.observed);
    return row3;
  }
  function scanBatch(input) {
    const text = String(input).trim();
    if (!text || text.length > 8e4) throw Error("Enter 1\u2013100 scans, up to 80 KB.");
    let rows2;
    if (text.startsWith("[")) rows2 = JSON.parse(text);
    else {
      const [head, ...lines] = text.split(/\r?\n/);
      const keys = head.split(/[,\t]/).map((key) => key.trim().toLowerCase());
      if (new Set(keys).size !== fields.length || keys.length !== fields.length) throw Error("Check the eight scan columns.");
      rows2 = lines.filter((line) => line.trim()).map((line) => scanCells(line, keys));
    }
    if (!Array.isArray(rows2) || !rows2.length || rows2.length > 100) throw Error("Review up to 100 observations at once.");
    const scans = rows2.map(scanRow);
    if (new Set(scans.map(scanKey)).size !== scans.length) throw Error("Duplicate device, scan and lot.");
    return scans;
  }
  function scanCells(line, keys) {
    const cells = line.split(/[,\t]/);
    if (cells.length !== keys.length) throw Error("Use JSON for fields with commas.");
    return Object.fromEntries(keys.map((key, i) => [key, cells[i].trim().replace(/^"(.*)"$/, "$1")]));
  }
  function scanKey(row3) {
    return JSON.stringify([row3.device, row3.scan_id, row3.inventory_uid]);
  }
  function verifyScanBatch(rows2, results2, expected) {
    if (!Array.isArray(results2) || results2.length !== rows2.length) throw Error("Incomplete scan response.");
    const index = new Map(results2.map((row3) => [scanKey(row3), row3]));
    return rows2.map((row3) => {
      const found = index.get(scanKey(row3));
      if (!found || found.farm_code !== "10-PH" || found.actor !== expected.actor || found.saved !== expected.saved || found.observed !== row3.observed || Date.parse(found.captured_at) !== Date.parse(row3.captured_at) || ["itemcode", "locationcode", "lotcode"].some((key) => found[key] !== row3[key]) || !Number.isFinite(found.ptronhand) || found.variance !== row3.observed - found.ptronhand || found.alert !== (found.variance !== 0)) throw Error("Scan receipt does not match this lot.");
      return found;
    });
  }
  var fields;
  var init_device_block_counts = __esm({
    "src/engine/device-block-counts.js"() {
      "use strict";
      fields = ["scan_id", "device", "inventory_uid", "itemcode", "locationcode", "lotcode", "captured_at", "observed"];
    }
  });

  // src/services/vision-commands.js
  async function sendBlockCounts(scope, rows2, save) {
    const results2 = await signedWorkspaceRpc(scope, "ingest_automated_block_counts_v1", { p_scans: rows2, p_preview: !save });
    return verifyScanBatch(rows2, results2, { actor: scope.actor, saved: save });
  }
  async function confirmVision(scope, input) {
    const result = await signedWorkspaceRpc(scope, "confirm_gnc_vision_v1", { p_input: input, p_preview: false });
    if (!sameAssessment(input, result, scope.actor)) throw Error("Check the confirmation before editing this lot.");
    return result;
  }
  var init_vision_commands = __esm({
    "src/services/vision-commands.js"() {
      "use strict";
      init_workspace_rpc();
      init_vision_canopy();
      init_device_block_counts();
    }
  });

  // src/services/eval-feedback-telemetry.js
  function session() {
    const farm = getBloomscapesFarm();
    const owner = getSupabaseReadIdentityScope();
    return { farm, current: () => owner === getSupabaseReadIdentityScope() && farm === getBloomscapesFarm() };
  }
  function record(scope, event) {
    return Promise.resolve().then(() => {
      if (!scope.current() || globalThis.navigator?.onLine === false) return false;
      return signedWorkspaceRpc(scope, "prod_record_ai_human_eval_feedback_v1", { p_input: { ...event, farm: scope.farm } });
    }).catch(() => false);
  }
  function rememberVisionReview(request3, proposal) {
    const scope = session();
    if (request3.farm && request3.farm !== scope.farm) return;
    const until = Date.now() + 18e5;
    globalThis.gncEvalReceipt = (row3, patch) => {
      try {
        capture2(row3, patch);
      } catch {
        delete globalThis.gncEvalReceipt;
      }
    };
    function capture2(row3, patch) {
      if (!scope.current() || Date.now() > until) {
        delete globalThis.gncEvalReceipt;
        return;
      }
      const warehouse = field2(row3, "warehouse_id") || field2(row3, "farm_code");
      if (warehouse && warehouse !== scope.farm) return;
      const saved = field2(patch, "spec");
      if (!saved && (scope.farm === "10-PH" || !field2(patch, "comments"))) return;
      if (String(field2(row3, "unique_id")) !== request3.inventory_uid) return;
      if (!["itemcode", "locationcode", "lotcode"].every((k) => String(field2(row3, k)) === request3[k])) return;
      delete globalThis.gncEvalReceipt;
      const human = {
        spec: short(saved ?? field2(row3, "spec")),
        note: short(field2(patch, "comments") ?? field2(row3, "comments")),
        empty: request3.empty_can_pct
      };
      record(scope, { kind: "vision", id: request3.receipt, inventory_uid: request3.inventory_uid, proposed: proposal, human });
    }
  }
  async function confirmFarmVision(scope, input) {
    if (!scope.current() || scope.farm !== input.farm || scope.farm !== getBloomscapesFarm()) throw Error("Farm changed.");
    if (globalThis.navigator?.onLine === false) throw Error("Offline. Keep this review open and retry when connected.");
    if (scope.farm === "10-PH") return confirmVision(scope, input);
    const reply = await signedWorkspaceRpc(scope, "confirm_gnc_vision_v1", { p_farm: scope.farm, p_input: input, p_preview: false });
    const identity3 = ["receipt", "inventory_uid", "itemcode", "locationcode", "lotcode", "empty_can_pct", "source"];
    if (!scope.current() || scope.farm !== getBloomscapesFarm() || reply?.saved !== true || reply.actor !== scope.actor || reply.farm_code !== scope.farm || reply.approved_spec !== input.spec || reply.health_note !== input.note || !identity3.every((key) => input[key] === reply[key])) throw Error("Assessment did not match this farm, lot and review.");
    return reply;
  }
  var short, field2;
  var init_eval_feedback_telemetry = __esm({
    "src/services/eval-feedback-telemetry.js"() {
      "use strict";
      init_vision_commands();
      init_workspace_rpc();
      short = (value) => String(value ?? "").slice(0, 500);
      field2 = (row3, key) => row3?.[key] ?? row3?.[key.toUpperCase()];
    }
  });

  // src/services/vision-photo-zones.js
  function color(r, g, b) {
    const hi = Math.max(r, g, b);
    const lo = Math.min(r, g, b);
    if (hi < 42 || hi > 247 && lo > 192 || hi - lo < 17 || b > r * 1.25 && b > g * 1.13) return "";
    if (g > r * 1.05 && g > b * 1.09) return "green";
    if (r > 105 && g > r * 0.76 && b < g * 0.71) return "yellow";
    if (r > g * 1.16 && b > g * 0.83) return "bronze";
    if (r > g * 1.16 && g > b * 1.15) return "brown";
    return "";
  }
  function sample(map, w, i) {
    if (map[i] !== "brown") return map[i];
    const near = [i - 2, i + 2, i - w * 2, i + w * 2];
    const neighbors = near.filter((n) => ["green", "yellow", "bronze"].includes(map[n])).length;
    return neighbors > 0 && neighbors < 4 ? "margin" : "";
  }
  function emptyZone() {
    return { green: 0, yellow: 0, bronze: 0, margin: 0, total: 0 };
  }
  function indices(zone) {
    const ratio = (n) => Math.round(n * 1e3 / Math.max(1, zone.total)) / 1e3;
    return { chlorosis: ratio(zone.yellow), necroticMargin: ratio(zone.margin), bronze: ratio(zone.bronze) };
  }
  function foliageZones({ data, width, height }) {
    const map = Array.from({ length: width * height }, (_, i) => color(data[4 * i], data[4 * i + 1], data[4 * i + 2]));
    const zones = [emptyZone(), emptyZone(), emptyZone()];
    const all = emptyZone();
    let edges = 0;
    for (let i = 2 * width; i < map.length - 2 * width; i++) {
      const x = i % width;
      if (x < 2 || x >= width - 2) continue;
      const kind = sample(map, width, i);
      if (!kind) continue;
      const zone = zones[Math.floor(i * 3 / map.length)];
      zone[kind]++;
      zone.total++;
      all[kind]++;
      all.total++;
      if (Math.abs(data[4 * i + 1] - data[4 * i - 3]) > 32) edges++;
    }
    const density = all.total / ((width - 4) * (height - 4));
    const framing = density < 0.24 ? "wide_bed_shot" : density > 0.78 ? "close_macro" : "whole_plant_canopy";
    const [apical, middle, lower] = zones.map(indices);
    return { ...indices(all), apical, middle, lower, density, sharpness: edges / Math.max(1, all.total), framing };
  }
  var init_vision_photo_zones = __esm({
    "src/services/vision-photo-zones.js"() {
      "use strict";
      init_workspace_rpc();
    }
  });

  // src/services/pipeline-alerts.js
  async function pipelineRequest(scope, name, args, max) {
    const data = await signedWorkspaceRpc(scope, name, args);
    if (!Array.isArray(data) || data.length > max) throw Error("Unexpected pipeline response");
    return data;
  }
  async function pipelineAlerts(scope, mode, item = null) {
    const rows2 = await pipelineRequest(scope, "read_gnc_pipeline_v1", { p_mode: mode, p_item: item }, mode === "suspend" ? 1 : 12);
    if (rows2.some((row3) => row3.farm !== "10-PH" || !row3.item || item && item !== row3.item)) {
      throw Error("Forecast item or farm mismatch");
    }
    return rows2;
  }
  async function recordForecastDecision(scope, row3, choice) {
    if (!scope.canDecide() || !["accept", "dismiss"].includes(choice)) throw Error("Decision unavailable");
    const args = { p_item: row3.item, p_week: row3.week, p_forecast_at: row3.at, p_decision: choice };
    const [saved] = await pipelineRequest(scope, "record_gnc_brain_feedback_v1", args, 1);
    if (!scope.canDecide() || !saved || saved.actor !== scope.actor || saved.itemcode !== row3.item || saved.iso_week !== row3.week || saved.farm_code !== row3.farm || saved.forecast_at !== row3.at || saved.decision !== choice) throw Error("Forecast decision was not confirmed");
    return saved.decision;
  }
  async function readPipelineLots(scope, codes) {
    if (!scope.current() || !codes.length || codes.length > 12) return [];
    if (isMasterFullProjectionReady()) return getDriveAuthorizedBrowseRows(getDriveModeItems());
    const rows2 = await fetchDirectMasterInventoryItemRows(codes, { signal: scope.signal });
    if (!scope.current()) return [];
    const formatted = formatFetchedRows(rows2, "ph_master_inventory");
    const allowed = formatted.filter((row3) => bloomscapesFarmRowIsVisible(row3) && isMasterInventoryRowVisibleToCurrentUser(row3));
    return getDriveAuthorizedBrowseRows(rowsInBloomscapesPersonalScope(buildDriveModeRows(allowed)));
  }
  var init_pipeline_alerts = __esm({
    "src/services/pipeline-alerts.js"() {
      "use strict";
      init_workspace_rpc();
    }
  });

  // src/services/vision-photo.js
  function safePhoto(url) {
    const parsed = new URL(url, document.baseURI);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    return parsed.origin === location.origin || parsed.origin === new URL(SUPABASE_URL).origin && parsed.pathname.startsWith("/storage/v1/object/public/");
  }
  function visionContext(row3) {
    const item = resolveCanonicalInventoryRow(row3) || row3;
    const field3 = (key) => String(item[key] ?? item[key.toLowerCase()] ?? "").trim();
    const identity3 = { inventory_uid: field3("UNIQUE_ID"), itemcode: field3("ITEMCODE"), lotcode: field3("LOTCODE"), locationcode: field3("LOCATIONCODE") };
    if (Object.values(identity3).includes("") || !bloomscapesFarmRowIsVisible(item) || !isMasterInventoryRowVisibleToCurrentUser(item)) throw Error("Select one authorized Drive lot.");
    const photos = getDetailPhotoUrls(item, "drive").filter(safePhoto);
    return { identity: identity3, photos, item, spec: field3("SPEC"), name: field3("COMMONNAME") };
  }
  async function inspectFoliage(scope, image, model, wide = false) {
    if (!scope.current()) throw Error("Review expired.");
    await image.decode();
    if (!scope.current()) throw Error("Photo changed.");
    const canvas = document.createElement("canvas");
    canvas.height = canvas.width = 128;
    const c = canvas.getContext("2d", { willReadFrequently: true });
    c.drawImage(image, 0, 0, 128, 128);
    const pixels = c.getImageData(0, 0, 128, 128);
    const estimate = { ...gradeCanopy(pixels, wide), foliage: foliageZones(pixels) };
    if (!model) return estimate;
    const assess = globalThis.GncVisionModel?.assess;
    if (typeof assess !== "function") throw Error("No vision model configured.");
    const suggestion = await assess(pixels, { signal: scope.signal });
    if (!scope.current() || !suggestion || typeof suggestion.note !== "string" || !suggestion.note.trim()) throw Error("Model returned an incomplete assessment.");
    return {
      ...estimate,
      source: "model",
      note: suggestion.note.slice(0, 500),
      spec: typeof suggestion.spec === "string" ? suggestion.spec.slice(0, 80) : ""
    };
  }
  async function recentVisionPhotos(scope) {
    const shortlist = await signedWorkspaceRpc(scope, "read_gnc_vision_lots_v1", {});
    if (!Array.isArray(shortlist) || shortlist.length > 12) throw Error("Unexpected Drive photo list.");
    const codes = [...new Set(shortlist.map((entry) => entry.itemcode))];
    const rows2 = await readPipelineLots(scope, codes);
    const wanted = new Map(shortlist.map((entry) => [entry.inventory_uid, entry.itemcode]));
    const exact = rows2.filter((item) => wanted.get(item.UNIQUE_ID || item.unique_id) === (item.ITEMCODE || item.itemcode) && bloomscapesFarmRowIsVisible(item) && isMasterInventoryRowVisibleToCurrentUser(item));
    const choices = exact.map(visionContext).filter((context) => context.photos.length);
    const byId = new Map(choices.map((context) => [context.identity.inventory_uid, context]));
    return shortlist.map((row3) => byId.get(row3.inventory_uid)).filter(Boolean);
  }
  var init_vision_photo = __esm({
    "src/services/vision-photo.js"() {
      "use strict";
      init_vision_photo_zones();
      init_workspace_rpc();
      init_pipeline_alerts();
      init_vision_canopy();
    }
  });

  // src/views/vision-assist.js
  function liveDraft(initial) {
    const prefix = getDetailTabPrefix(activeDetailTab);
    if (!visionEditingAllowed(prefix)) throw Error("Select an editable evaluation tab.");
    const spec = document.getElementById(prefix + "spec");
    const comments = document.getElementById(prefix + "comments");
    if (!spec || spec.disabled || !comments || comments.disabled || comments.readOnly) throw Error("The evaluation is locked.");
    const id = getDetailEvaluationDraftIdentity(activeItem);
    const current = () => id === getDetailEvaluationDraftIdentity(activeItem) && visionEditingAllowed(prefix) && initial.identity.inventory_uid === visionContext(activeItem).identity.inventory_uid;
    return { spec, comments, current, prefix };
  }
  function controls() {
    const scale = part("input");
    scale.type = "number";
    scale.min = "1";
    scale.max = "600";
    const spec = part("input");
    spec.maxLength = 80;
    const note = part("textarea");
    note.maxLength = 500;
    const empty = part("input");
    empty.type = "number";
    empty.min = "0";
    empty.max = "100";
    return { scale, spec, note, empty };
  }
  function captureGrade(inputs, grade, initial) {
    const { scale, spec, note, empty } = inputs;
    const size = () => {
      spec.value = calibratedSpec(grade, Number(scale.value)) || grade.spec || initial.spec;
    };
    size();
    scale.oninput = size;
    note.value = grade.note;
    empty.disabled = grade.empty === null;
    empty.value = grade.empty ?? "";
  }
  async function applyAssessment(scope, source, inputs, observation) {
    const { grade, photo, receipt: receipt2 } = observation;
    const editor = liveDraft(source);
    const spec = normalizeDetailSpecTextForSave(inputs.spec.value);
    const note = inputs.note.value.trim();
    const empty = grade.empty === null ? null : inputs.empty.valueAsNumber;
    if (!spec || !note || empty !== null && (!Number.isInteger(empty) || !inputs.empty.checkValidity())) throw Error("Check spec, notes and empty-can percentage.");
    if (!editor.current() || !visionContext(activeItem).photos.includes(photo)) throw Error("Reopen the current image.");
    const before = [editor.spec.value, editor.comments.value];
    const request3 = { ...source.identity, farm: scope.farm, receipt: receipt2, source: grade.source, photo, spec, note, empty_can_pct: empty };
    const confirmed = await confirmFarmVision(scope, request3);
    if (!editor.current() || before[0] !== editor.spec.value || before[1] !== editor.comments.value) {
      throw Error("Assessment recorded. Later edits retained.");
    }
    const addition = confirmed.health_note + (empty === null ? "" : " Empty-can estimate " + confirmed.empty_can_pct + "%.");
    rememberVisionReview(request3, observation.proposed);
    setDetailMeasurementFieldPreset(editor.spec, confirmed.approved_spec);
    editor.comments.setRangeText((before[1] ? "\n" : "") + addition, before[1].length, before[1].length, "end");
    dispatchDetailMeasurementKeyboardInput(editor.comments, "insertText", addition);
    scope.close();
  }
  function describeReview(scope, { grade, wide, guidance, summary, accept }) {
    guidance.textContent = grade.empty !== null ? "Estimate from open regions. Verify on site." : wide ? "No multi-can layout detected. Show at least five distinct cans." : "Single-plant photo \u2014 empty-can % only runs on a wide house/bed photo showing multiple cans";
    summary.textContent = grade.coverage + "% foliage cover \xB7 " + grade.yellow + "% yellow-brown pixels in canopy";
    accept.disabled = !visionEditingAllowed(getDetailTabPrefix(activeDetailTab));
    const preview = "Preview only. Open an editable evaluation or use Unlock Row to Edit before confirming.";
    const ready = "Check the suggested measurements. Confirmation records the assessment and fills your review fields.";
    scope.notify(accept.disabled ? preview : ready);
  }
  function reviewFacts(item) {
    const priority = reviewPriorityScore(item, Date.now());
    const { stock, demand, readiness } = priority.facts;
    const { completeness, photo } = readiness.facts;
    const info = part("details");
    info.append(
      part("summary", "Review priority " + priority.score + " \xB7 Sale readiness " + readiness.score),
      part("p", "On hand " + stock + " \xB7 Demand " + demand + " \xB7 Evaluation " + completeness.score + " \xB7 Photo " + photo.score + " (" + (photo.facts.date || "undated") + ") \xB7 Remaining " + photo.facts.remaining + " of " + photo.facts.stock + " available")
    );
    return info;
  }
  function modelBadge(buttons, scope, analyze) {
    const ready = typeof globalThis.GncVisionModel?.assess === "function";
    const online = navigator.onLine !== false;
    const badge = part("strong", !online ? "Vision offline \xB7 local analysis" : ready ? "Vision model ready" : "Model unconfigured \xB7 local analysis");
    if (ready && online) {
      buttons.prepend(action("Ask configured model", () => runAction(scope, "Checking model\u2026", () => analyze(true))));
    }
    return badge;
  }
  function visionEditor(scope, source) {
    const image = part("img");
    image.alt = source.name + " \xB7 published Drive image";
    image.crossOrigin = "anonymous";
    const selector = selectOptions([...source.photos.keys()].map((i) => [i, "Photo " + (i + 1)]));
    const framing = selectOptions([["single", "Single Plant / Specimen"], ["wide", "Wide House / Bed Overview (Multiple Cans)"]]);
    const guidance = part("p");
    const inputs = controls();
    const summary = part("p");
    let reviewed = null;
    const accept = action("Confirm & use in evaluation", () => runAction(scope, "Confirming this assessment\u2026", () => {
      return applyAssessment(scope, source, inputs, reviewed);
    }));
    async function analyze(model = false) {
      accept.disabled = true;
      reviewed = null;
      inputs.empty.value = "";
      inputs.empty.disabled = true;
      const wide = framing.value === "wide";
      const photo = source.photos[selector.selectedIndex];
      image.src = photo;
      const grade = await inspectFoliage(scope, image, model, wide);
      if (!scope.current()) return;
      captureGrade(inputs, grade, source);
      const proposed = { spec: inputs.spec.value, note: inputs.note.value, empty: grade.empty, source: grade.source };
      reviewed = { grade, photo, receipt: crypto.randomUUID(), proposed };
      describeReview(scope, { grade, wide, guidance, summary, accept });
    }
    const analyzeSelected = () => runAction(scope, "Checking canopy\u2026", () => analyze());
    framing.onchange = analyzeSelected;
    selector.onchange = () => {
      framing.value = "single";
      return analyzeSelected();
    };
    const buttons = row2(accept);
    const badge = modelBadge(buttons, scope, analyze);
    scope.body.append(
      part("h3", source.name + " \xB7 " + source.identity.locationcode),
      badge,
      reviewFacts(source.item),
      row2(image, field("Evidence", selector)),
      field("Photo framing", framing),
      summary,
      guidance,
      field("Optional image height at plant depth (inches)", inputs.scale),
      field("Spec", inputs.spec),
      field("Health notes", inputs.note),
      field("Empty cans (%)", inputs.empty),
      buttons
    );
    return analyzeSelected();
  }
  function visionFarmScope(scope) {
    const owner = getSupabaseReadIdentityScope();
    const farm = getBloomscapesFarm();
    const current = () => scope.current() && owner === getSupabaseReadIdentityScope() && farm === getBloomscapesFarm();
    if (!current() || scope.owner && scope.owner !== owner || !getBloomscapesAllowedFarms().includes(farm)) {
      throw Error("Reopen the assessment for the current farm.");
    }
    return { ...scope, farm, current };
  }
  async function showVision(scope) {
    if (!scope.current()) return;
    const source = visionContext(activeItem);
    if (!source.photos.length) throw Error("Select a Drive lot with a published photo.");
    await visionEditor(visionFarmScope(scope), source);
  }
  async function showDriveImages(scope) {
    if (!scope.current()) return;
    scope = visionFarmScope(scope);
    scope.notify("Finding published lot photos\u2026");
    const choices = await recentVisionPhotos(scope);
    if (!scope.current()) return;
    if (!choices.length) throw Error("No published Drive photos are available in this selection.");
    const labels3 = choices.map(({ identity: id, name }, i) => [i, [name, id.itemcode, id.locationcode, id.lotcode].join(" \xB7 ")]);
    const select2 = selectOptions(labels3);
    const image = part("img");
    image.alt = "Selected lot";
    const preview = () => {
      image.src = choices[select2.selectedIndex].photos[0];
    };
    select2.onchange = preview;
    preview();
    const review = action("Open in Item Detail", () => {
      if (!scope.current()) return;
      const { identity: identity3, item } = choices[select2.selectedIndex];
      scope.close();
      openDetail(identity3.inventory_uid, "drive", { __masterDetailRow: item });
      switchDetailTab("location");
    });
    scope.body.append(field("Recent Drive photos", select2), image, review);
    scope.notify("Open the exact lot, then select AI Vision Assist by the photo to confirm your observations.");
  }
  var init_vision_assist = __esm({
    "src/views/vision-assist.js"() {
      "use strict";
      init_deterministic_eval_scorers();
      init_eval_feedback_telemetry();
      init_vision_preview();
      init_vision_canopy();
      init_vision_photo();
      init_workspace_controls();
    }
  });

  // src/views/scan-review.js
  function displayCounts(output, rows2) {
    const fragments = rows2.map((result) => {
      const card = part("article");
      const banner = result.alert ? "Variance alert" : "Matched";
      card.append(
        part("strong", banner + " \xB7 " + result.locationcode + " \xB7 " + result.itemcode + " \xB7 " + result.lotcode),
        part("p", "ERP " + result.ptronhand + " \xB7 Observed " + result.observed + " \xB7 Difference " + result.variance)
      );
      return card;
    });
    output.replaceChildren(...fragments);
  }
  function importFile(scope, file, text, clear) {
    return runAction(scope, "Reading scan file\u2026", async () => {
      clear();
      const input = file.files[0];
      if (!input || input.size > 8e4) throw Error("Choose a file up to 80 KB.");
      const data = await input.text();
      if (!scope.current() || file.files[0] !== input) return;
      text.value = data;
      scope.notify("Review the file and compare it to ERP.");
    });
  }
  function showScans(scope) {
    if (!scope.current()) return;
    const text = part("textarea");
    text.rows = 5;
    text.placeholder = "scan_id,device,inventory_uid,itemcode,locationcode,lotcode,captured_at,observed";
    const file = part("input");
    file.type = "file";
    file.accept = ".csv,.tsv,.json";
    const output = part("section");
    let review = null;
    const clear = () => {
      review = null;
      confirm.disabled = true;
      output.replaceChildren();
    };
    const preview = action("Compare to ERP", () => runAction(scope, "Checking physical lots\u2026", compare2));
    const confirm = action("Record scans", () => runAction(scope, "Recording observations\u2026", save));
    text.oninput = clear;
    file.onchange = () => importFile(scope, file, text, clear);
    async function compare2() {
      clear();
      const raw = text.value;
      const rows2 = scanBatch(raw);
      const report = await sendBlockCounts(scope, rows2, false);
      if (text.value !== raw) return;
      review = { raw, rows: rows2 };
      confirm.disabled = false;
      displayCounts(output, report);
      scope.notify(report.filter((r) => r.alert).length + " differences. Recording observations leaves ERP unchanged.");
    }
    async function save() {
      if (!review || text.value !== review.raw) throw Error("Compare this input again.");
      const report = await sendBlockCounts(scope, review.rows, true);
      clear();
      displayCounts(output, report);
      scope.notify(report.length + " observations recorded. ERP unchanged.");
    }
    clear();
    scope.body.append(
      field("LiDAR or drone file", file),
      part("code", text.placeholder),
      field("CSV, TSV or JSON observations", text),
      row2(preview, confirm),
      output
    );
    scope.notify("Use lidar or drone and an ISO timestamp with timezone. Up to 100 observations.");
  }
  var init_scan_review = __esm({
    "src/views/scan-review.js"() {
      "use strict";
      init_device_block_counts();
      init_vision_commands();
      init_workspace_controls();
    }
  });

  // src/engine/business-brain-normalizer.js
  function normalizeBrainItem({ itemcode, lotcode }) {
    const item = String(itemcode ?? "").trim().replace(/\.+$/, "");
    if (!item) throw new TypeError("An SOC item is required.");
    const lot = String(lotcode ?? "").trim().toUpperCase().replace(/^\d{2}\.(?=F1$)/, "");
    return { itemcode: item, lotcode: lot };
  }
  var brainSocFields, compactBrainHeader, brainSocColumns;
  var init_business_brain_normalizer = __esm({
    "src/engine/business-brain-normalizer.js"() {
      "use strict";
      brainSocFields = [
        "customeridentityid",
        "customername",
        "consigneeidentityid",
        "consigneename",
        "consigneecity",
        "consigneestate",
        "consigneezip",
        "idgroup",
        "nationalaccount",
        "salesrepid",
        "salesrepname",
        "listprice",
        "unitprice",
        "handlingchargeperitem",
        "taggingchargeperitem",
        "combinedprice",
        "freightrateperitem",
        "landed",
        "retailprice",
        "extunitprice",
        "ordertotal",
        "equiv_unit",
        "avg_price_eunit_shipped",
        "customersku",
        "formattedupc",
        "brand",
        "zonecode",
        "wingdingunits",
        "dropweight",
        "generalloadinstr",
        "carrier",
        "itemcode",
        "lotcode"
      ];
      compactBrainHeader = (key) => String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
      brainSocColumns = new Map(brainSocFields.map((field3) => [compactBrainHeader(field3), field3]));
    }
  });

  // src/engine/aura-quote.js
  function columns(text) {
    const quoted = /"((?:[^"]|"")*)"|[^,\t"]+/g;
    const cells = [""];
    let pos = 0;
    for (const token of text.matchAll(quoted)) {
      while (pos < token.index) {
        if (text[pos] === "," || text[pos] === "	") cells.push("");
        pos++;
      }
      cells[cells.length - 1] += token[1]?.replaceAll('""', '"') ?? token[0];
      pos = token.index + token[0].length;
    }
    return cells.map(trim);
  }
  function headings(cells) {
    const fields2 = cells.map((value) => normalized(value).replaceAll(" ", ""));
    const find = (names) => fields2.findIndex((value) => names.includes(value));
    const indexes = {
      item: find(["item", "itemcode", "sku", "product", "code"]),
      qty: find(["qty", "quantity", "units", "orderqty"]),
      name: find(["plant", "commonname", "description", "name"]),
      size: find(["size", "contsize", "container"]),
      spec: find(["spec", "grade"])
    };
    return indexes.qty >= 0 && (indexes.item >= 0 || indexes.name >= 0) ? indexes : null;
  }
  function request2(input, quantity, item = "", size = "", spec = "") {
    const digits = trim(quantity).replace(/^(\d{1,3}),(\d{3})$/, "$1$2");
    if (!/^\d{1,6}$/.test(digits)) return null;
    const qty = Number(digits);
    const label = trim(input).replace(/^(?:please\s+)?(?:quote|send|order|need|of)\s+/i, "").trim();
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 999999 || !(label || item)) return null;
    return { item: trim(item).toUpperCase(), name: label, qty, size: trim(size), spec: trim(spec) };
  }
  function freeText(text) {
    if (text.match(new RegExp(itemPattern.source, "gi"))?.length > 1) return null;
    const code = text.match(itemPattern)?.[0];
    const stripped = text.replace(itemPattern, " ").replace(/(\d),(\d{3})\b/g, "$1$2").replace(/[,;\t]/g, " ").trim();
    if (/\d[.]\d|\d\s*[-/+×]\s*\d/.test(stripped)) return null;
    const head = stripped.match(/^(?:(?:can|you|please|quote|order|send|need|qty|quantity|x|for|we|would|like|me|us)\b\s*[:=-]?\s*)*(\d{1,6})(?!\d)\s*(?:x\b|of\b)?\s*(.*)$/i);
    if (head) return request2(head[2], head[1], code);
    const tail = stripped.match(/^(.*?)\s*(?:qty|x|quantity|[:=-])\s*[:=]?\s*(\d{1,6})\s*$/i);
    return tail ? request2(tail[1], tail[2], code) : null;
  }
  function parseBuyerLines(input) {
    if (input.length > 32e3) throw Error("Paste up to 32,000 characters at a time.");
    const lines = [], unmatched = [];
    let header3 = null;
    for (const source of input.split(/\r?\n|;/).map(trim).filter(Boolean)) {
      const cells = columns(source);
      const titles2 = headings(cells);
      if (titles2) {
        header3 = titles2;
        continue;
      }
      const row3 = header3 ? request2(cells[header3.name], cells[header3.qty], cells[header3.item], cells[header3.size], cells[header3.spec]) : freeText(source);
      if (row3) lines.push(row3);
      else unmatched.push(source);
    }
    if (lines.length > 40) throw Error("Review up to 40 requested lines at once.");
    return { lines, unmatched };
  }
  function compatible(entry, line) {
    if (line.size && normalized(line.size) !== normalized(entry.contsize)) return false;
    return !line.spec || normalized(line.spec) === normalized(entry.spec);
  }
  function rankStock(left, right) {
    return Number(Boolean(right.photo)) - Number(Boolean(left.photo)) || right.available - left.available || left.unique_id.localeCompare(right.unique_id);
  }
  function findCode(line, stock) {
    if (line.item) return normalizeBrainItem({ itemcode: line.item }).itemcode;
    const search = normalized(line.name);
    const matches = stock.filter((row3) => compatible(row3, line) && [
      row3.commonname,
      row3.commonname + " " + row3.contsize,
      row3.contsize + " " + row3.commonname
    ].some((value) => normalized(value) === search));
    const codes = new Set(matches.map((row3) => row3.itemcode));
    return codes.size === 1 ? [...codes][0] : "";
  }
  function quoteChoices(line, stock) {
    const code = findCode(line, stock);
    const exact = stock.filter((row3) => row3.itemcode === code && compatible(row3, line));
    const ready = (row3) => row3.eligible && row3.available >= line.qty;
    const choices = exact.filter(ready).sort(rankStock);
    const seed = exact[0] || stock.find((row3) => row3.itemcode === code);
    if (choices.length || !seed) return { line, code, choices: choices.slice(0, 4), substitute: false };
    const spec = normalized(line.spec || seed.spec);
    const alternatives = stock.filter((row3) => row3.itemcode !== code && ready(row3) && spec && spec === normalized(row3.spec) && normalized(row3.contsize) === normalized(line.size || seed.contsize) && normalized(seed.genus) && normalized(row3.genus) === normalized(seed.genus)).sort(rankStock);
    return { line, code, choices: alternatives.slice(0, 4), substitute: true };
  }
  var itemPattern, trim, normalized;
  var init_aura_quote = __esm({
    "src/engine/aura-quote.js"() {
      "use strict";
      init_business_brain_normalizer();
      itemPattern = /\b\d{3,}\.[A-Z0-9]{1,6}\.[A-Z0-9]{1,6}\b/i;
      trim = (value) => String(value ?? "").trim();
      normalized = (value) => trim(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    }
  });

  // src/engine/landed-pricing.js
  function pricingWeek(now) {
    const day2 = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    day2.setUTCDate(day2.getUTCDate() + 4 - (day2.getUTCDay() || 7));
    return Math.ceil(((day2 - Date.UTC(day2.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  }
  function commercialLine(row3, now = /* @__PURE__ */ new Date()) {
    const unit = row3.last_unit_price, freight = row3.last_freight_per_item, list = row3.last_list_price;
    const charges = Number(row3.last_handling_per_item || 0) + Number(row3.last_tagging_per_item || 0);
    const base = presentPrice(unit) && presentPrice(freight) ? Number(unit) + Number(freight) : null;
    const landed = presentPrice(row3.last_landed_price) ? Number(row3.last_landed_price) : base === null ? null : base + charges;
    const fields2 = [];
    const money2 = (label, n) => {
      if (presentPrice(n)) fields2.push(label + " " + priceUsd.format(n));
    };
    money2("Unit", unit);
    money2("List", list);
    if (list > 0 && presentPrice(unit)) fields2.push(((unit - list) * 100 / list).toFixed(1) + "% vs list");
    money2("Freight", freight);
    if (base !== null && landed !== null && Math.abs(landed - base) > 1e-5) money2("Other charges", landed - base);
    money2("Landed", landed);
    money2("Retail", row3.last_retail_price);
    money2("Avg/Eunit", row3.avg_price_per_eunit);
    if (unit > 0 && presentPrice(row3.unit_cost_ref)) fields2.push("Margin " + ((unit - row3.unit_cost_ref) * 100 / unit).toFixed(1) + "%");
    if (row3.preferred_spec) fields2.push("Pref Spec " + row3.preferred_spec);
    if (presentPrice(row3.typical_order_qty)) fields2.push("Typical Qty " + row3.typical_order_qty);
    if (row3.last_order_date) fields2.push("Last Order " + row3.last_order_date);
    const due = row3.open_soc === false && row3.peak_request_weeks?.includes(pricingWeek(now)) === true;
    if (due) fields2.push("Due for Reorder");
    const party = [row3.customername || row3.customer_key, row3.consigneename || row3.consignee_key].join(" / ");
    return { party, fields: fields2, landed, due };
  }
  var priceUsd, presentPrice;
  var init_landed_pricing = __esm({
    "src/engine/landed-pricing.js"() {
      "use strict";
      priceUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });
      presentPrice = (value) => value != null && value !== "" && Number.isFinite(Number(value));
    }
  });

  // src/engine/aura-quote-approval.js
  function buyerKeys(party) {
    const customer = String(party?.customerIdentityId || "").trim();
    const consignee = String(party?.consigneeIdentityId || "").trim();
    if (!party?.key || !customer || !consignee) throw Error("Select a buyer with customer and consignee IDs.");
    return { customer, consignee };
  }
  function quotePrice(row3) {
    if (!row3) return "No price on file for this consignee";
    const { fields: fields2, landed } = commercialLine(row3);
    const parts = fields2.filter((label) => /^(Unit|Freight|Other charges) /.test(label));
    if (landed == null || parts.length < 2) return "Incomplete consignee pricing";
    return parts.join(" + ") + " = Landed " + priceUsd.format(landed);
  }
  function approvedQuoteLines(selections) {
    const cart = /* @__PURE__ */ new Map();
    for (const { choice, qty } of selections) {
      if (!choice?.eligible || !choice.unique_id || !Number.isSafeInteger(qty) || qty < 1) throw Error("Check lot and quantity.");
      const { unique_id, itemcode, commonname, contsize, locationcode, lotcode, photo } = choice;
      const quantity = (cart.get(unique_id)?.quantity || 0) + qty;
      if (!(quantity <= choice.available) || quantity > 999999) throw Error("Combined quantity exceeds availability for " + itemcode + ".");
      cart.set(unique_id, { unique_id, itemcode, commonname, contsize, locationcode, lotcode, quantity, photo });
    }
    if (!cart.size) throw Error("Approve at least one line.");
    return [...cart.values()];
  }
  function dictatedQuote(speech) {
    const numbers2 = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
    return speech.replace(/\bnew line\b/gi, "\n").split("\n").map((line) => line.trim().replace(/^(\w+)\b/, (word) => numbers2.includes(word.toLowerCase()) ? String(numbers2.indexOf(word.toLowerCase())) : word).replace(/(\d)\s+(?:dot|point)\s+(?=\d)/gi, "$1.")).join("\n");
  }
  var init_aura_quote_approval = __esm({
    "src/engine/aura-quote-approval.js"() {
      "use strict";
      init_landed_pricing();
    }
  });

  // src/services/business-brain-intel.js
  function brainPartyKey(value) {
    const key = String(value ?? "").trim();
    if (!key) throw new TypeError("Customer and consignee IDs are required.");
    return key;
  }
  async function readBrainRow(request3, rpc, args, expected) {
    return request3(async (client, signal) => {
      const { data, error } = await client.rpc(rpc, args).abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data) || data.length > 1) throw new Error("Invalid intelligence response.");
      if (!data.length) return null;
      const row3 = data[0];
      if (Object.entries(expected).some(([key, value]) => row3?.[key] !== value)) {
        throw new Error("Intelligence lookup identity changed.");
      }
      return row3;
    });
  }
  function createBusinessBrainIntel(request3, farm) {
    return {
      buyers: (query) => readBuyerProfiles(request3, farm, query),
      pricing(input) {
        const { itemcode } = normalizeBrainItem(input);
        const customer = brainPartyKey(input.customeridentityid);
        const consignee = brainPartyKey(input.consigneeidentityid);
        return readBrainRow(
          request3,
          "get_gnc_customer_consignee_item_intel",
          { p_farm: farm, p_itemcode: itemcode, p_customer: customer, p_consignee: consignee },
          { farm_code: farm, itemcode, customer_key: customer, consignee_key: consignee }
        );
      },
      forecast(input) {
        const { itemcode } = normalizeBrainItem(input);
        const week = input.iso_week;
        if (!Number.isInteger(week) || week < 1 || week > 53) throw new RangeError("Invalid ISO week.");
        return readBrainRow(
          request3,
          "get_gnc_pipeline_forecast_intel",
          { p_farm: farm, p_itemcode: itemcode, p_iso_week: week },
          { farm_code: farm, itemcode, iso_week: week }
        );
      }
    };
  }
  async function readBuyerProfiles(request3, farm, query) {
    const items = [...new Set((query.items || []).map((itemcode) => normalizeBrainItem({ itemcode }).itemcode))];
    const buyer = String(query.customer || "").trim();
    const ship = String(query.consignee || "").trim();
    const name = String(query.name || "").trim();
    if (!items.length && !buyer && !ship && name.length < 2) return [];
    if (items.length > 40 || name.length > 120) throw new RangeError("Narrow the pricing selection.");
    const args = { p_farm: farm, p_items: items, p_customer: buyer, p_consignee: ship, p_name: name };
    return request3(async (client, signal) => {
      const { data, error } = await client.rpc("get_gnc_customer_consignee_item_intel", args).abortSignal(signal);
      if (error) throw error;
      const matches = (row3) => row3?.farm_code === farm && (!items.length || items.includes(row3.itemcode)) && (!buyer || buyer === row3.customer_key) && (!ship || ship === row3.consignee_key);
      if (!Array.isArray(data) || data.length > 40 || !data.every(matches)) throw Error("Invalid pricing response.");
      return data;
    });
  }
  function pricingGranted() {
    return globalThis.GncUserRosterAccess?.effectiveCapabilities?.()?.canPerformAction?.("sales.view-pricing-intel") === true && !borrowedHelpPreview() && getBloomscapesAllowedFarms().includes(getBloomscapesFarm()) && !window.__agdataAvKioskState?.active;
  }
  async function commercialProfiles(query, signal) {
    if (!pricingGranted()) return [];
    const identity3 = getSupabaseReadIdentityScope();
    const current = () => pricingGranted() && identity3 === getSupabaseReadIdentityScope();
    const request3 = async (operation) => {
      const { client, owner } = await requireBloomscapesSession();
      const deadline = AbortSignal.timeout(12e3);
      const lifetime = signal ? AbortSignal.any([signal, deadline]) : deadline;
      if (!current() || lifetime.aborted) throw staleSupabaseReadScopeError();
      const data = await operation(client, lifetime);
      await requireBloomscapesOwner(owner);
      if (!current() || lifetime.aborted) throw staleSupabaseReadScopeError();
      return data;
    };
    return createBusinessBrainIntel(request3, getBloomscapesFarm()).buyers(query);
  }
  var init_business_brain_intel = __esm({
    "src/services/business-brain-intel.js"() {
      "use strict";
      init_landed_pricing();
      init_business_brain_normalizer();
    }
  });

  // src/services/aura-quote.js
  function confirmScope(scope) {
    if (!scope.current() || !pricingGranted() || !isAuraWidgetAuthorized() || !canAccessView("bloom")) {
      throw Error("Quote drafting needs AURA, pricing, and Bloom Picker access.");
    }
  }
  function partyChoice(party, term, ids) {
    const { customerName, consigneeName, customerIdentityId, consigneeIdentityId } = party;
    if (!customerIdentityId || !consigneeIdentityId || !customerName || !consigneeName) return null;
    if (ids && (ids.customer !== customerIdentityId || ids.consignee !== consigneeIdentityId)) return null;
    if (!ids && ![customerName, consigneeName].some((name) => name.toLowerCase().startsWith(term))) return null;
    const key = buildBloomPickerReservePartyKey(customerName, consigneeName);
    const label = buildRequestCustomerValue(customerName, consigneeName) + " \xB7 " + customerIdentityId + " / " + consigneeIdentityId;
    return { ...party, key, label };
  }
  async function quoteParties(scope, query, expected) {
    confirmScope(scope);
    const ids = expected ? buyerKeys(expected) : null;
    const term = ids ? "" : query.trim().toLowerCase();
    if (!ids && (term.length < 2 || term.length > 120)) throw Error("Enter 2 to 120 characters of the buyer name.");
    const rows2 = await signedWorkspaceRpc(scope, "read_gnc_order_parties_v1", {
      p_query: term,
      p_customer: ids?.customer || "",
      p_consignee: ids?.consignee || ""
    });
    confirmScope(scope);
    if (!Array.isArray(rows2) || rows2.length > (ids ? 1 : 21)) throw Error("Unexpected buyer response.");
    const items = rows2.map((party) => partyChoice(party, term, ids)).filter(Boolean);
    return { items: items.slice(0, 20), hasMore: items.length > 20 };
  }
  async function resolveSalesQuote(scope, seed) {
    confirmScope(scope);
    const { rep, customer, consignee, code, buyer, destination } = seed;
    if (![rep, customer, consignee, buyer, destination].every(Boolean) || !/^[A-Za-z0-9.-]{1,80}$/.test(code)) {
      throw Error("Select one commercial account and item.");
    }
    const port = createSmartSalesIntelligencePort(scope.current, scope.signal);
    const page = await port.decisions({ rep, customer, consignee, filter: code });
    confirmScope(scope);
    const offer = page.actions && page.rows.find((item) => item.code === code);
    if (!offer) throw Error("This sales opportunity is no longer available.");
    const expected = {
      customerIdentityId: customer,
      consigneeIdentityId: consignee,
      key: buildBloomPickerReservePartyKey(buyer, destination)
    };
    const { items } = await quoteParties(scope, "", expected);
    const party = items[0];
    if (!party || party.key !== expected.key) throw Error("Ship-to changed. Refresh Smart Sales.");
    const units = Math.floor(Math.min(offer.typical, offer.stock.ph));
    const ready = Number.isSafeInteger(units) && units > 0;
    return { party, ready, text: "Item Code,Qty\n" + code + "," + (ready ? units : "") };
  }
  function saleLot(source) {
    const row3 = resolveCanonicalInventoryRow(source) || source;
    const value = (name) => String(row3[name] ?? row3[name.toLowerCase()] ?? "").trim();
    const available = Number(getCardPtrAvailableValue(row3));
    const eligible = available > 0 && shouldIncludeMasterItemInAvOpenView(row3) && !itemHasAvHoldCode(row3) && !itemHasAvStopCode(row3);
    return {
      unique_id: value("UNIQUE_ID"),
      itemcode: value("ITEMCODE"),
      commonname: value("COMMONNAME"),
      contsize: value("CONTSIZE"),
      spec: value("SPEC"),
      genus: value("GENUSNAME"),
      locationcode: value("LOCATIONCODE"),
      lotcode: value("LOTCODE"),
      available,
      eligible,
      source: row3
    };
  }
  function attachPhoto(lot) {
    const now = Date.now();
    const photo = currentCanonicalAvPhotoUrls(lot.source).find((url) => {
      const stamp = getPhotoEntryDateMs(url, lot.source);
      return stamp > now - 864e6 && stamp <= now;
    });
    lot.photo = photo || "";
    return lot;
  }
  async function answerLines(scope, lines) {
    const codes = [...new Set(lines.map((line) => line.item).filter(Boolean))];
    let results2 = [];
    if (codes.length && codes.length <= 32 && lines.every((line) => line.item)) {
      const rows2 = await fetchDirectMasterInventoryItemRows(codes, { signal: scope.signal });
      confirmScope(scope);
      const exact = formatFetchedRows(rows2, "ph_master_inventory").filter(allowedLot).map(saleLot).map(attachPhoto);
      results2 = lines.map((line) => quoteChoices(line, exact));
      if (results2.every((entry) => entry.choices.length)) return results2;
    }
    scope.notify("Checking names, stock and substitutes in AV\u2026");
    const loaded = await ensureDatasetLoaded("master", "full", { preserveRequestedMode: true });
    confirmScope(scope);
    if (loaded === false) throw Error("AV is still loading. Try again shortly.");
    const lots = getAvSalesInventorySourceRows().filter(allowedLot).map(saleLot);
    return lines.map((line, index) => {
      if (results2[index]?.choices.length) return results2[index];
      const entry = quoteChoices(line, lots);
      entry.choices.forEach(attachPhoto);
      return entry;
    });
  }
  function allowedLot(row3) {
    return bloomscapesFarmRowIsVisible(row3) && isMasterInventoryRowVisibleToCurrentUser(row3);
  }
  async function draftQuote(scope, text, party) {
    confirmScope(scope);
    const keys = buyerKeys(party);
    const { lines, unmatched } = parseBuyerLines(text);
    if (!lines.length) throw Error("Enter a quantity and item per line, or paste a table with Qty and Item Code.");
    const results2 = await answerLines(scope, lines);
    const codes = [...new Set(results2.flatMap((entry) => entry.choices.map((lot) => lot.itemcode)))];
    const prices = /* @__PURE__ */ new Map();
    for (let i = 0; i < codes.length; i += 40) {
      const rows2 = await commercialProfiles({ ...keys, items: codes.slice(i, i + 40) }, scope.signal);
      confirmScope(scope);
      for (const row3 of rows2) prices.set(row3.itemcode, row3);
    }
    return { party, results: results2, unmatched, prices };
  }
  async function verifyAuraCartLots(lines, options) {
    const ids = new Set(lines.map((line) => line.unique_id));
    if (ids.size !== lines.length || ids.has("")) throw Error("Verify each lot once.");
    if (!document.documentElement.hasAttribute("data-agmetric-shadow")) {
      return requestAuraV2Inventory({ operation: "validate_draft", lines }, options);
    }
    const owner = getSupabaseReadIdentityScope();
    const farm = getBloomscapesFarm();
    const current = () => !options.signal?.aborted && isAuraWidgetAuthorized() && canAccessView("bloom") && owner === getSupabaseReadIdentityScope() && farm === "10-PH" && getBloomscapesFarm() === farm;
    const codes = [...new Set(lines.map((line) => line.itemcode))];
    const rows2 = [];
    for (let offset = 0; offset < codes.length; offset += 32) {
      if (!current()) throw Error("AURA access changed.");
      const batch = await fetchDirectMasterInventoryItemRows(codes.slice(offset, offset + 32), { signal: options.signal });
      if (!current()) throw Error("AURA access changed.");
      rows2.push(...batch.filter((row3) => ids.has(String(row3.unique_id))));
    }
    return { valid: ids.size === rows2.length, complete: true, rows: rows2 };
  }
  function prepareAuraCartLot(line, rows2) {
    const raw = rows2.find((row3) => String(row3.unique_id) === String(line.unique_id));
    const fields2 = ["itemcode", "contsize", "locationcode", "lotcode"];
    const available = raw && parseAppNumber(raw.ptravailable);
    if (!raw || fields2.some((key) => String(raw[key] ?? "").trim() !== String(line[key] ?? "").trim()) || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 999999 || available == null || !(available >= line.quantity)) {
      throw Error("A selected lot changed. No Bloom Picker rows were replaced.");
    }
    const fresh = formatFetchedRows([raw], "ph_master_inventory")[0];
    if (!fresh || !shouldIncludeMasterItemInAvOpenView(fresh)) throw Error("A selected lot is no longer eligible open stock.");
    if (document.documentElement.hasAttribute("data-agmetric-shadow") && (!bloomscapesFarmRowIsVisible(fresh) || !isMasterInventoryRowVisibleToCurrentUser(fresh) || itemHasAvHoldCode(fresh) || itemHasAvStopCode(fresh))) {
      throw Error("Check the selected lot\u2019s status in AV.");
    }
    const existing = masterInventoryById.get(String(raw.unique_id)) || avOpenInventory.find((item) => String(item?.UNIQUE_ID || "") === String(raw.unique_id));
    fresh.DOM_ID = existing?.DOM_ID || "aura_" + raw.unique_id;
    return { fresh, existing, quantity: line.quantity };
  }
  var init_aura_quote2 = __esm({
    "src/services/aura-quote.js"() {
      "use strict";
      init_workspace_rpc();
      init_aura_quote();
      init_aura_quote_approval();
      init_business_brain_intel();
    }
  });

  // src/ui/order-party-picker.js
  function closeOptions(state) {
    clearTimeout(state.timer);
    state.timer = null;
    state.request?.abort();
    state.request = null;
    state.input.removeAttribute("aria-activedescendant");
    state.input.setAttribute("aria-expanded", "false");
    state.list.hidden = true;
    state.list.replaceChildren();
    state.active = -1;
    state.items = [];
  }
  function choose(state, item) {
    if (!item || !state.scope.current() || !state.items.includes(item)) return;
    closeOptions(state);
    state.input.value = item.label;
    state.input.setSelectionRange(0, 0);
    state.changed(item);
    state.scope.notify("Ship-to selected. Review the requested items.");
  }
  function displayOption(state, index) {
    const item = state.items[index];
    const option = part("button", item.label);
    option.type = "button";
    option.tabIndex = -1;
    option.id = state.list.id + "-" + index;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.onmousedown = (event) => event.preventDefault();
    option.onclick = () => choose(state, item);
    return option;
  }
  async function suggest(state, term) {
    if (!state.scope.current()) return;
    const pending = new AbortController();
    state.request = pending;
    const signal = AbortSignal.any([pending.signal, state.scope.signal]);
    const current = () => !signal.aborted && state.scope.current() && state.request === pending;
    try {
      const result = await quoteParties({ ...state.scope, signal, current }, term);
      if (!current()) return;
      state.items = result.items;
      if (!state.items.length) return state.scope.notify("No matching customer or ship-to.");
      state.list.replaceChildren(...state.items.map((_, i) => displayOption(state, i)));
      state.list.hidden = false;
      state.input.setAttribute("aria-expanded", "true");
      state.scope.notify(result.hasMore ? "Showing 20 matches. Type more to narrow them." : "Choose the exact destination.");
    } catch (error) {
      if (current()) state.scope.notify(error.message || "Search unavailable. Try again.");
    }
  }
  function handleKeys(state, event) {
    const { key } = event;
    if (key === "Escape" && (state.timer || state.request || !state.list.hidden)) {
      event.preventDefault();
      event.stopPropagation();
      return closeOptions(state);
    }
    const count2 = state.items.length;
    if (!count2 || event.isComposing) return;
    if (key === "Enter") {
      event.preventDefault();
      if (state.active >= 0 || count2 === 1) choose(state, state.items[Math.max(0, state.active)]);
      return;
    }
    if (!["ArrowUp", "ArrowDown"].includes(key)) return;
    event.preventDefault();
    state.list.children[state.active]?.setAttribute("aria-selected", "false");
    const start = state.active < 0 && key === "ArrowUp" ? 0 : state.active;
    state.active = (start + (key === "ArrowDown" ? 1 : -1) + count2) % count2;
    const option = state.list.children[state.active];
    state.input.setAttribute("aria-activedescendant", option.id);
    option.setAttribute("aria-selected", "true");
    option.scrollIntoView({ block: "nearest" });
  }
  function orderPartyPicker(scope, changed, initial = null) {
    const input = part("input");
    input.type = "text";
    if (initial) input.value = initial.label;
    input.placeholder = "Type a name";
    input.maxLength = 120;
    input.autocomplete = "off";
    const list = part("div");
    list.id = "order-parties-" + crypto.randomUUID();
    list.setAttribute("role", "listbox");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", list.id);
    const state = { scope, changed, input, list };
    closeOptions(state);
    input.onkeydown = (event) => handleKeys(state, event);
    input.oninput = () => {
      closeOptions(state);
      changed(null);
      const term = input.value.trim();
      if (term.length < 2) return scope.notify("Type at least two letters.");
      state.timer = setTimeout(() => suggest(state, term), 100);
    };
    scope.signal.addEventListener("abort", () => closeOptions(state), { once: true });
    const wrapper = part("section");
    wrapper.append(field("Customer / Consignee", input), list);
    return wrapper;
  }
  var init_order_party_picker = __esm({
    "src/ui/order-party-picker.js"() {
      "use strict";
      init_workspace_controls();
      init_aura_quote2();
    }
  });

  // src/ui/aura-bloom-review.js
  function presentAuraBloomReview(party, staged) {
    try {
      for (const entry of staged) {
        if (entry.existing) Object.assign(entry.existing, entry.fresh);
        else avOpenInventory.push(entry.fresh);
        selectedItems.add(entry.fresh.DOM_ID);
        selectedItemSources.set(entry.fresh.DOM_ID, "drive");
      }
      invalidateInventoryDomIdLookup();
      updateGlobalActionBar();
      refreshCartButtons();
      openBloomPickerModal({ freshDraft: true, approvedParty: party });
      const modal = document.getElementById("bloom-picker-modal");
      if (!modal || modal.classList.contains("hidden")) throw new Error("Bloom Picker could not open the review form.");
      applyBloomPickerReservePartyOption(party);
      const inputs = [...document.querySelectorAll(".bp-item-qty-input")];
      for (const entry of staged) {
        const input = inputs.find((node) => node.getAttribute("data-dom-id") === entry.fresh.DOM_ID);
        if (!input) throw new Error("Bloom Picker could not render every requested line.");
        input.value = String(entry.quantity);
      }
      const orderNumber = document.getElementById("bloom-order-number");
      if (orderNumber) orderNumber.value = "";
      syncBloomPickerFolderName(true);
      return { ok: true, message: "Bloom Picker is ready for review. Check the lots and quantities, enter the order number, and submit when ready." };
    } catch (error) {
      selectedItems.clear();
      selectedItemSources.clear();
      closeBloomPickerModal(false);
      updateGlobalActionBar();
      refreshCartButtons();
      throw error;
    }
  }
  async function openAuraBloomPickerDraft(draft, options = {}) {
    const identity3 = getSupabaseReadIdentityScope();
    const assertCurrent = () => {
      if (options.signal?.aborted) throw Object.assign(new Error("AURA draft review cancelled."), { name: "AbortError", code: "REQUEST_ABORTED" });
      if (!isAuraWidgetAuthorized() || identity3 !== getSupabaseReadIdentityScope()) throw Object.assign(new Error("AURA session changed."), { status: 403 });
    };
    assertCurrent();
    const lines = Array.isArray(draft?.lines) ? draft.lines : [];
    if (!draft?.party?.key || !lines.length || lines.length > 50) throw new Error("Choose a customer and between 1 and 50 items before review.");
    if (selectedItems.size) throw new Error("Bloom Picker already contains selected rows. Review or clear that cart before handing over this AURA draft.");
    const parties = options.scope ? await quoteParties(options.scope, "", draft.party) : await resolveAuraOrderParty(draft.party.label || draft.party.customerName, options);
    assertCurrent();
    const party = parties.items.find((candidate) => candidate.key === draft.party.key);
    if (!party) throw new Error("That customer and consignee pair is no longer available. Choose it again.");
    const verifiedLines = lines.map((line) => ({
      unique_id: String(line.unique_id || ""),
      itemcode: String(line.itemcode || ""),
      commonname: String(line.commonname || ""),
      contsize: String(line.contsize || ""),
      locationcode: String(line.locationcode || ""),
      lotcode: String(line.lotcode || ""),
      quantity: line.quantity
    }));
    const validation = await verifyAuraCartLots(verifiedLines, options);
    assertCurrent();
    if (!validation.valid || !validation.complete || !Array.isArray(validation.rows) || validation.rows.length !== lines.length) {
      const failed = (validation.failures || []).map((failure) => `${failure.unique_id || "Lot"}: ${failure.error || "changed"}`).join("; ");
      throw new Error(failed || "Some lots changed or their availability is incomplete. The AURA draft is retained; review those items and try again.");
    }
    const staged = verifiedLines.map((line) => prepareAuraCartLot(line, validation.rows));
    if (!canSubmitBloomPickerOrder(staged.map((entry) => entry.fresh))) throw new Error("These rows are no longer eligible for Bloom Picker.");
    assertCurrent();
    if (selectedItems.size) throw new Error("The Bloom Picker cart changed while AURA verified these lots. Review that cart first.");
    return presentAuraBloomReview(party, staged);
  }
  async function handoffQuote(scope, party, selections) {
    if (!scope.current() || !pricingGranted()) throw Error("Quote access changed.");
    const lines = approvedQuoteLines(selections);
    const result = await openAuraBloomPickerDraft({ party, lines }, { signal: scope.signal, scope });
    if (result?.ok !== true) throw Error("Bloom Picker did not confirm this handoff.");
    scope.close();
  }
  var init_aura_bloom_review = __esm({
    "src/ui/aura-bloom-review.js"() {
      "use strict";
      init_aura_quote_approval();
      init_aura_quote2();
      init_business_brain_intel();
    }
  });

  // src/ui/quote-dictation.js
  function startDictation(scope, Recognition, append, finish) {
    const speech = new Recognition();
    speech.lang = "en-US";
    speech.continuous = false;
    speech.interimResults = false;
    speech.onresult = (event) => {
      const text = Array.from(event.results).filter((result) => result.isFinal).map((result) => result[0].transcript).join(" ");
      if (text.trim()) append(text);
    };
    speech.onend = finish;
    speech.onerror = (event) => scope.notify("Voice unavailable (" + event.error + "). Check microphone access or paste the order.");
    speech.start();
    return () => speech.abort();
  }
  async function reviewAudio(scope, blob, player, append) {
    if (!scope.current() || !blob.size) return;
    if (player.src) URL.revokeObjectURL(player.src);
    player.src = URL.createObjectURL(blob);
    player.hidden = false;
    const convert = globalThis.GncAuraVoice?.transcribe;
    if (typeof convert !== "function") {
      scope.notify("Play back this private recording and type the lines. Automatic dictation is unavailable in this browser.");
      return;
    }
    try {
      append(await convert(blob, { signal: scope.signal }));
    } catch (error) {
      scope.notify(error.message || "Use playback to enter this order.");
    }
  }
  async function recordVoice(scope, mime, player, append, finish) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const release = () => stream.getTracks().forEach((track2) => track2.stop());
    if (!scope.current()) return release();
    try {
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      const chunks = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const stop = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.onerror = () => scope.notify("Recording interrupted. Review the text before loading the cart.");
      recorder.onstop = () => {
        clearTimeout(timer);
        release();
        finish();
        void reviewAudio(scope, new Blob(chunks, { type: mime }), player, append);
      };
      recorder.start();
      const timer = setTimeout(stop, 6e4);
      return stop;
    } catch (error) {
      release();
      throw error;
    }
  }
  function voiceOrderControls(scope, input) {
    const player = part("audio");
    player.controls = true;
    player.hidden = true;
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    const mime = globalThis.MediaRecorder?.isTypeSupported && radioRecordingMime();
    const label = Recognition ? "Dictate order" : "Record order";
    const trigger = action(label, toggle);
    trigger.disabled = !Recognition && !(mime && navigator.mediaDevices?.getUserMedia);
    let stop;
    const finish = () => {
      stop = null;
      trigger.textContent = label;
    };
    const append = (text) => {
      if (!scope.current() || !text) return;
      input.value = [input.value.trim(), dictatedQuote(text)].filter(Boolean).join("\n");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      scope.notify("Review the transcribed quantities and item names.");
    };
    async function toggle() {
      if (stop) return stop();
      if (!scope.current()) return;
      trigger.disabled = true;
      try {
        stop = Recognition ? startDictation(scope, Recognition, append, finish) : await recordVoice(scope, mime, player, append, finish);
        trigger.textContent = "Stop";
        scope.notify("Listening\u2026 Say a quantity, then a plant or item code.");
      } catch (error) {
        scope.notify(error.message || "Check microphone access.");
        finish();
      } finally {
        trigger.disabled = false;
      }
    }
    scope.signal.addEventListener("abort", () => {
      stop?.();
      if (player.src) URL.revokeObjectURL(player.src);
    }, { once: true });
    return row2(trigger, player);
  }
  var init_quote_dictation = __esm({
    "src/ui/quote-dictation.js"() {
      "use strict";
      init_aura_quote_approval();
      init_workspace_controls();
    }
  });

  // src/views/aura-quote.js
  function lineReview(entry, prices) {
    const { line, choices, substitute } = entry;
    const card = part("article");
    card.append(part("h3", line.qty + " \xD7 " + [line.item, line.name, line.size, line.spec].filter(Boolean).join(" \xB7 ")));
    if (!choices.length) {
      card.append(part("p", entry.code ? "No eligible lot or matching substitute." : "Enter an exact item code or clarify the size."));
      return { card, approved: () => null };
    }
    if (substitute) card.append(part("strong", "Requested lot unavailable. Review these matching substitutes."));
    const select2 = selectOptions(choices.map((lot, index) => [index, [
      lot.itemcode,
      lot.commonname,
      lot.contsize,
      lot.spec,
      lot.locationcode,
      lot.lotcode,
      lot.available + " available"
    ].filter(Boolean).join(" \xB7 ")]));
    const confirm = part("input");
    confirm.type = "checkbox";
    const evidence = row2();
    function renderLot() {
      confirm.checked = false;
      const lot = choices[select2.selectedIndex];
      evidence.replaceChildren(part("strong", quotePrice(prices.get(lot.itemcode))));
      if (!lot.photo) return;
      const image = part("img");
      image.loading = "lazy";
      image.alt = lot.commonname + " \xB7 current AV photo";
      image.src = lot.photo;
      evidence.append(image);
    }
    select2.onchange = renderLot;
    renderLot();
    card.append(field("Select AV lot", select2), evidence, field(substitute ? "Approve substitute" : "Approve line", confirm));
    const approved = () => confirm.checked ? { choice: choices[select2.selectedIndex], qty: line.qty } : null;
    return { card, approved };
  }
  function renderDraft(scope, output, draft) {
    const { party, results: results2, prices, unmatched } = draft;
    const reviews = results2.map((entry) => lineReview(entry, prices));
    const open = action("Load approved lines in Bloom Picker", () => {
      const approved = reviews.map((review) => review.approved()).filter(Boolean);
      void runAction(scope, "Verifying lots and cart\u2026", () => handoffQuote(scope, party, approved));
    });
    output.replaceChildren(part("h3", party.label), ...reviews.map((review) => review.card));
    if (unmatched.length) output.append(part("p", "Skipped text \xB7 " + unmatched.join(" / ")));
    output.append(open);
    scope.notify("Approve each line to transfer. Bloom Picker opens for review.");
  }
  function fitOrderEditor(scope) {
    const viewport = window.visualViewport;
    scope.panel.dataset.orderDraft = "";
    if (!viewport) return;
    const resize = () => {
      scope.panel.style.setProperty("--draft-height", Math.floor(viewport.height) + "px");
      scope.panel.style.setProperty("--draft-offset", Math.floor(viewport.offsetTop) + "px");
    };
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (scope.current()) resize();
      });
    };
    const options = { signal: scope.signal, passive: true };
    viewport.addEventListener("resize", schedule, options);
    viewport.addEventListener("scroll", schedule, options);
    scope.signal.addEventListener("abort", () => cancelAnimationFrame(frame), { once: true });
    resize();
  }
  async function showQuote(scope, seed = null) {
    const initial = seed ? await resolveSalesQuote(scope, seed) : null;
    if (!scope.current()) return;
    fitOrderEditor(scope);
    const text = part("textarea");
    text.rows = 3;
    text.value = initial?.text || "";
    text.placeholder = "12 Forest Pansy\nOr paste an email, Excel rows or CSV";
    const output = part("section");
    const match2 = action("Match against live AV", () => runAction(scope, "Checking AV lots and pricing\u2026", matchLines));
    const actions = row2(voiceOrderControls(scope, text), match2);
    actions.dataset.draftActions = "";
    let party = initial?.party || null;
    let revision = 0;
    function invalidate() {
      revision++;
      match2.disabled = !party || !text.value.trim();
      output.replaceChildren();
    }
    const picker = orderPartyPicker(scope, (selection) => {
      party = selection;
      invalidate();
    }, party);
    async function matchLines() {
      const version = revision;
      const draft = await draftQuote(scope, text.value, party);
      if (scope.current() && revision === version) renderDraft(scope, output, draft);
    }
    text.oninput = invalidate;
    invalidate();
    scope.body.append(picker, field("Requested items", text), actions, output);
    if (initial?.ready) return runAction(scope, "Checking AV lots and pricing\u2026", matchLines);
    scope.notify(initial ? "Enter the requested quantity and match against live AV." : "Choose a customer and ship-to, then paste or dictate an order.");
  }
  var init_aura_quote3 = __esm({
    "src/views/aura-quote.js"() {
      "use strict";
      init_order_party_picker();
      init_aura_quote2();
      init_aura_bloom_review();
      init_aura_quote_approval();
      init_workspace_controls();
      init_quote_dictation();
    }
  });

  // src/engine/pipeline-outlook.js
  function positive(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function pipelineBalance(row3) {
    const stock = row3.stock || {};
    const demand = Math.max(positive(row3.velocity), positive(row3.demand));
    const shortage = Math.max(0, Math.ceil(demand - positive(stock.ph) - positive(stock.confirmed)));
    const cpb = positive(stock.cpb);
    const transfer = cpb && stock.hl != null ? Math.min(shortage, Math.floor(positive(stock.hl))) : null;
    const loads = transfer === null ? null : Math.floor(transfer / cpb);
    return { shortage, transfer, loads, remainder: transfer === null ? null : transfer - loads * cpb };
  }
  function swapPriority(location2, friction, now) {
    const [holds, swaps] = friction?.[location2.loc] ?? [];
    const fresh = location2.photo > now - 10 * day && location2.photo <= now;
    return [
      Number(!location2.held && location2.available > 0),
      Number(fresh),
      fresh ? positive(location2.match) : 0,
      -positive(holds) - positive(swaps),
      positive(location2.available)
    ];
  }
  function comparePriority(a, b) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return b[i] - a[i];
    }
    return 0;
  }
  function rankSwapRows(rows2, evidence, friction) {
    const now = Date.now();
    const scores = rows2.map((row3) => ({ row: row3, rank: swapPriority(evidence(row3), friction, now) }));
    return scores.sort((a, b) => comparePriority(a.rank, b.rank)).map((entry) => entry.row);
  }
  function priorityPhotoRoute(rows2, alerts, now) {
    const upcoming = new Map(alerts.map((a) => [a.item, a]));
    return rows2.filter((row3) => {
      const a = upcoming.get(row3.item);
      if (!a || row3.held || !row3.uid || !row3.loc || !(row3.available > 0)) return false;
      const expires = row3.photo > now || !row3.photo || row3.photo + 10 * day <= now + 3 * day;
      return expires && (a.start || positive(a.demand) > 0 || positive(a.velocity) > 0);
    }).sort((a, b) => {
      const first = upcoming.get(a.item), second = upcoming.get(b.item);
      return String(first.start || "9999").localeCompare(second.start || "9999") || (second.demand || 0) - (first.demand || 0) || a.loc.localeCompare(b.loc, void 0, { numeric: true });
    });
  }
  var day;
  var init_pipeline_outlook = __esm({
    "src/engine/pipeline-outlook.js"() {
      "use strict";
      day = 864e5;
    }
  });

  // src/views/pipeline-forecast.js
  function itemCode(row3) {
    return String(row3.ITEMCODE ?? row3.itemcode ?? "").trim();
  }
  function stockEvidence(row3) {
    const item = resolveCanonicalInventoryRow(row3) || row3;
    const links = currentCanonicalAvPhotoUrls(item);
    const times = links.map((url) => getPhotoEntryDateMs(url, item)).filter(Number.isFinite);
    return {
      source: row3,
      uid: row3.UNIQUE_ID ?? row3.unique_id,
      item: itemCode(item),
      loc: String(item.LOCATIONCODE ?? item.locationcode ?? ""),
      photo: times.length ? Math.max(...times) : 0,
      match: getDisplayLocMatchQtyValue(item, "drive"),
      held: Boolean(String(item.HOLDSTOPCODE ?? item.holdstopcode ?? "").trim()),
      available: Number(getCardPtrAvailableValue(item))
    };
  }
  async function priorityLocations(scope, alerts) {
    const codes = new Set(alerts.map((row3) => row3.item));
    const matches = await readPipelineLots(scope, [...codes]);
    if (!scope.current()) return [];
    const rows2 = matches.flatMap((row3) => row3.__physicalInventoryRows || [row3]);
    const stock = rows2.filter((row3) => codes.has(itemCode(row3)) && bloomscapesFarmRowIsVisible(row3)).map(stockEvidence);
    return priorityPhotoRoute(stock, alerts, Date.now());
  }
  function command(label, action4) {
    const button2 = document.createElement("button");
    button2.type = "button";
    button2.textContent = label;
    button2.addEventListener("click", action4);
    return button2;
  }
  function message(host, text) {
    const line = document.createElement("p");
    line.textContent = text;
    host.append(line);
    return line;
  }
  function routeStops(scope, rows2) {
    const { body } = scope;
    message(body, rows2.length + " stops \xB7 Missing, expired or within 72 hours of the 10-day photo limit");
    const visible2 = rows2.slice(0, 30);
    for (const row3 of visible2) {
      body.append(command(row3.loc + " \xB7 " + row3.item, () => {
        if (!scope.current()) return;
        body.closest("#drive-report-menu[open]")?.close();
        scope.close();
        openDetail(row3.uid, "drive", { __masterDetailRow: row3.source });
      }));
    }
    if (rows2.length > visible2.length) {
      body.append(command("Next stops", () => {
        body.replaceChildren();
        routeStops(scope, rows2.slice(visible2.length));
        body.parentElement.scrollTop = 0;
      }));
    }
  }
  function scheduleLine(row3) {
    const { shortage, transfer, loads, remainder } = pipelineBalance(row3);
    const status = shortage ? "Short " + shortage : "Covered";
    const plan = row3.plan?.plant ? " \xB7 Plant " + row3.plan.plant + " \xB7 " + row3.plan.required + " cans" : " \xB7 No matching planting date";
    const stock = transfer === null ? "Check HL availability and CPB" : "60-HL \u2192 10-PH \xB7 " + loads + " full CPB + " + remainder + " units";
    return row3.item + " \xB7 T\u2212" + row3.days + "d \xB7 " + status + " through " + row3.through + plan + (shortage ? " \xB7 " + stock : "");
  }
  async function decide(scope, row3, choice, actions) {
    if (!scope.current() || !scope.canDecide()) return;
    const buttons = actions.querySelectorAll("button");
    for (const node of buttons) node.disabled = true;
    try {
      const decision = await recordForecastDecision(scope, row3, choice);
      if (scope.current()) actions.textContent = decision === "accept" ? "Accepted" : "Dismissed";
    } catch {
      if (!scope.current()) return;
      actions.querySelector("span").textContent = "Decision unconfirmed. Refresh the alert before retrying.";
      for (const node of buttons) node.disabled = false;
    }
  }
  function auraAlert(scope, row3) {
    const risk = row3.risk == null ? "Unknown risk" : Math.round(row3.risk * 100) + "% hold risk";
    const line = message(scope.body, row3.item + " \xB7 " + Math.ceil(Math.max(row3.velocity || 0, row3.demand || 0)) + " units through " + row3.through + " \xB7 " + risk + " \xB7 " + (row3.reason || "No hold reason") + " \xB7 Recovery " + (row3.gdd ?? "unknown") + " GDD \xB7 " + row3.labs + " open lab samples");
    if (row3.decision || !scope.canDecide()) {
      if (row3.decision) line.append(" \xB7 " + row3.decision);
      return;
    }
    const actions = document.createElement("div");
    actions.append(
      command("Accept", () => decide(scope, row3, "accept", actions)),
      command("Dismiss", () => decide(scope, row3, "dismiss", actions)),
      document.createElement("span")
    );
    scope.body.append(actions);
  }
  async function showPipeline(scope) {
    const { mode, body } = scope;
    const rows2 = await pipelineAlerts(scope, mode, scope.item ?? null);
    if (!scope.current()) return;
    const stops = mode === "drive" && rows2.length ? await priorityLocations(scope, rows2) : null;
    if (!scope.current()) return;
    body.replaceChildren();
    if (!rows2.length) return message(body, "No active forecast matches this selection.");
    if (mode === "schedule") {
      message(body, "T\u221298d to T\u22120d \xB7 Weekly pressure after available stock and confirmed inbound");
      for (const row3 of rows2) message(body, scheduleLine(row3));
      return;
    }
    if (stops) return routeStops(scope, stops);
    if (mode === "suspend") {
      scope.order((list) => scope.allowed() ? rankSwapRows(list, stockEvidence, rows2[0].friction) : list);
      message(body, "Available stock first \xB7 Photos under 10 days \xB7 Loc Photo Match \xB7 Fewer holds and swaps");
      return;
    }
    for (const row3 of rows2) auraAlert(scope, row3);
  }
  var init_pipeline_forecast = __esm({
    "src/views/pipeline-forecast.js"() {
      "use strict";
      init_pipeline_alerts();
      init_pipeline_outlook();
    }
  });

  // src/views/reports/crop-report-presets.js
  var shftReportLabel;
  var init_crop_report_presets = __esm({
    "src/views/reports/crop-report-presets.js"() {
      "use strict";
      shftReportLabel = "SHFT Season F1, S1, X";
    }
  });

  // src/views/drive/drive-report-engine.js
  function driveReportAcceptsList(operator) {
    return positiveOperators.has(operator) || operator === "in";
  }
  function operands(value, field3, operator) {
    if (operator === "eq" && field3.numeric && /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?%?$/.test(value.trim())) return [value.trim()];
    return value.split(operator === "in" ? /[,\n]/ : ",").map((part2) => part2.trim()).filter(Boolean);
  }
  function driveReportNeedsValue(operator) {
    return operator !== "blank" && operator !== "not-blank";
  }
  function numeric(value) {
    const text = String(value).replace(/,/g, "").replace(/%$/, "").trim();
    return text && Number.isFinite(Number(text)) ? Number(text) : null;
  }
  function compare(left, right, field3) {
    if (field3.numeric) {
      const a = numeric(left), b = numeric(right);
      if (a !== null && b !== null) return a - b;
    }
    return collator.compare(left, right);
  }
  function match(value, rule, field3) {
    const { operator, value: expected } = rule;
    if (operator === "blank") return value === "";
    if (operator === "not-blank") return value !== "";
    if (operator === "contains") return rule.operands.some((part2) => value.toLowerCase().includes(part2.toLowerCase()));
    if (operator === "in" || operator === "eq") return rule.operands.some((part2) => compare(value, part2, field3) === 0);
    if (comparisonOperators.has(operator) && (!value || field3.numeric && numeric(value) === null)) return false;
    const order = compare(value, expected, field3);
    if (operator === "ne") return order !== 0;
    if (operator === "ge") return order >= 0;
    if (operator === "le") return order <= 0;
    if (operator === "gt") return order > 0;
    return order < 0;
  }
  function validRule(rule, fields2) {
    const field3 = fields2.get(rule?.field);
    if (!field3 || !driveReportOperators.has(rule.operator) || typeof rule.value !== "string" || rule.value.length > 500) return false;
    if (!driveReportNeedsValue(rule.operator)) return rule.value === "";
    if (driveReportAcceptsList(rule.operator)) return operands(rule.value, field3, rule.operator).length > 0;
    if (field3.numeric && comparisonOperators.has(rule.operator)) return numeric(rule.value) !== null;
    return Boolean(rule.value.trim());
  }
  function validDriveReport(report, fields2) {
    return typeof report.name === "string" && Boolean(report.name.trim()) && report.name.length <= 100 && report.name.trim().toLowerCase() !== shftReportLabel.toLowerCase() && driveReportScopes.includes(report.visibility_scope) && Array.isArray(report.filter_rules) && report.filter_rules.length > 0 && report.filter_rules.length <= 32 && report.filter_rules.every((rule) => validRule(rule, fields2)) && Array.isArray(report.visible_columns) && report.visible_columns.length > 0 && report.visible_columns.every((key) => fields2.has(key)) && Array.isArray(report.sort_config) && report.sort_config.length <= 5 && report.sort_config.every((rule) => fields2.has(rule?.column) && ["asc", "desc"].includes(rule.direction));
  }
  function rowValue(row3, field3) {
    return String(row3.value(field3) ?? "").trim();
  }
  function compileRuleGroups(rules, fields2) {
    const positive2 = /* @__PURE__ */ new Map();
    const groups4 = [];
    for (const rule of rules) {
      const field3 = fields2.get(rule.field);
      const compiled = { ...rule, operands: driveReportAcceptsList(rule.operator) ? operands(rule.value, field3, rule.operator) : [] };
      const matches = (row3) => match(rowValue(row3, rule.field), compiled, field3);
      if (!positiveOperators.has(rule.operator)) {
        groups4.push([matches]);
        continue;
      }
      if (!positive2.has(rule.field)) {
        positive2.set(rule.field, []);
        groups4.push(positive2.get(rule.field));
      }
      positive2.get(rule.field).push(matches);
    }
    return groups4;
  }
  function matchesRuleGroup(row3, group2) {
    return group2.some((matches) => matches(row3));
  }
  function filterDriveReport(rows2, rules, fields2) {
    if (!rules.length || !rules.every((rule) => validRule(rule, fields2))) return [];
    const groups4 = compileRuleGroups(rules, fields2);
    return rows2.filter((row3) => groups4.every((group2) => matchesRuleGroup(row3, group2)));
  }
  var operators, driveReportOperators, driveReportCoreColumns, driveReportScopes, collator, comparisonOperators, positiveOperators;
  var init_drive_report_engine = __esm({
    "src/views/drive/drive-report-engine.js"() {
      "use strict";
      init_crop_report_presets();
      operators = [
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
      driveReportOperators = new Map(operators);
      driveReportCoreColumns = ["COMMONNAME", "ITEMCODE", "CONTSIZE", "LOCATIONCODE", "LOTCODE", "SEASON", "PTRONHAND", "PTRREVIEWED", "PTRAVAILABLE", "OPENSTOCK"];
      driveReportScopes = ["core_three", "drive_and_reports_users"];
      collator = new Intl.Collator(void 0, { numeric: true, sensitivity: "base" });
      comparisonOperators = /* @__PURE__ */ new Set(["ge", "le", "gt", "lt"]);
      positiveOperators = /* @__PURE__ */ new Set(["eq", "contains"]);
    }
  });

  // src/views/drive/drive-report-builder.js
  var drive_report_builder_exports = {};
  __export(drive_report_builder_exports, {
    openDriveReportBuilder: () => openDriveReportBuilder,
    showDriveImages: () => showDriveImages,
    showHealer: () => showHealer,
    showPipeline: () => showPipeline,
    showQuote: () => showQuote,
    showScans: () => showScans,
    showVision: () => showVision
  });
  function select(options, selected, label) {
    const node = selectOptions(options);
    node.setAttribute("aria-label", label);
    node.value = selected;
    return node;
  }
  function ruleEditor({ field: field3, operator, value }, ctx) {
    const line = part("div");
    line.className = "drive-custom-rule";
    const fields2 = select(ctx.fieldOptions, field3, "Filter column");
    const operators2 = select([...driveReportOperators], operator, "Filter operator");
    const input = part("input");
    input.setAttribute("aria-label", "Filter value");
    input.maxLength = 500;
    input.value = value;
    const sync = () => {
      input.disabled = !driveReportNeedsValue(operators2.value);
      input.placeholder = driveReportAcceptsList(operators2.value) ? "Separate values with commas" : "Value";
      ctx.refresh();
    };
    const remove = action("Remove rule", () => {
      line.remove();
      ctx.refresh();
    });
    line.append(fields2, operators2, input, remove);
    operators2.onchange = sync;
    input.disabled = !driveReportNeedsValue(operator);
    input.placeholder = driveReportAcceptsList(operator) ? "Separate values with commas" : "Value";
    line.readRule = () => ({ field: fields2.value, operator: operators2.value, value: input.disabled ? "" : input.value.trim() });
    return line;
  }
  function columnPicker(ctx, selected) {
    const fieldset = part("fieldset");
    const grid = part("div");
    grid.className = "drive-custom-columns";
    const entries = ctx.fieldOptions.map(([key, text]) => {
      const checkbox = part("input");
      checkbox.type = "checkbox";
      checkbox.value = key;
      checkbox.checked = selected.includes(key);
      grid.append(field(text, checkbox));
      return checkbox;
    });
    const apply = (predicate) => {
      entries.forEach((input) => {
        input.checked = predicate(input.value);
      });
      ctx.refresh();
    };
    fieldset.append(
      part("legend", "Data / Columns to Show"),
      action("Select All", () => apply(() => true)),
      action("Core Columns", () => apply((key) => driveReportCoreColumns.includes(key))),
      grid
    );
    return { fieldset, read: () => entries.filter((input) => input.checked).map((input) => input.value) };
  }
  function visibilityPicker(selected) {
    const fieldset = part("fieldset");
    fieldset.append(part("legend", "Visibility / Sharing"));
    for (const [value, text] of [
      ["core_three", "Only Dylan, Megan, & JD"],
      ["drive_and_reports_users", "All Users with Drive Mode & Reports Access"]
    ]) {
      const input = part("input");
      Object.assign(input, { type: "radio", name: "visibility_scope", value, checked: value === selected });
      fieldset.append(field(text, input));
    }
    return fieldset;
  }
  function reportFormControls(options, report) {
    const form = part("form");
    const name = part("input");
    Object.assign(name, { required: true, maxLength: 100, value: report?.name || "" });
    const rules = part("div");
    const counter = part("output");
    counter.setAttribute("aria-live", "polite");
    const status = part("p");
    status.setAttribute("role", "alert");
    const submit = part("button", "Save & Run Report");
    submit.type = "submit";
    const ctx = { fieldOptions: [...options.fields].map(([key, field3]) => [key, field3.label]) };
    const columns2 = columnPicker(ctx, report?.visible_columns ?? driveReportCoreColumns);
    const visibility = visibilityPicker(report?.visibility_scope || "core_three");
    return { form, name, rules, counter, status, submit, ctx, columns: columns2, visibility };
  }
  function buildDialogForm(dialog, options, report) {
    const { form, name, rules, counter, status, submit, ctx, columns: columns2, visibility } = reportFormControls(options, report);
    const read = () => ({
      ...report && { id: report.id, updated_at: report.updated_at },
      name: name.value.trim(),
      filter_rules: [...rules.children].map((row3) => row3.readRule()),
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
      const count2 = options.count(definition.filter_rules);
      counter.textContent = count2 === null ? "Matching Rows: Loading inventory\u2026" : "Matching Rows: " + count2.toLocaleString();
      submit.disabled = options.busy() || count2 === null || !validDriveReport(definition, options.fields);
      addRule.disabled = rules.children.length >= 32;
    };
    const addRule = action("Add Filter Rule", add);
    for (const rule of report?.filter_rules || [{ field: "COMMONNAME", operator: "contains", value: "" }]) rules.append(ruleEditor(rule, ctx));
    form.append(
      part("h2", report ? "Edit Custom Report" : "Build New Report"),
      field("Report Name", name),
      part("h3", "Filter Rules"),
      rules,
      addRule,
      part("p", "Equals and Contains use any comma-separated value. Positive rules for the same column match any of those rules."),
      counter,
      columns2.fieldset,
      visibility,
      status,
      action("Cancel", () => {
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
  async function saveDialogReport(options, dialog, definition, status, refresh2) {
    if (options.busy() || !validDriveReport(definition, options.fields)) return;
    try {
      status.textContent = "";
      const pending = options.save(definition);
      refresh2();
      if (await pending && dialog.open) dialog.close();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      if (dialog.open) refresh2();
    }
  }
  function editorOptions(context, candidate, save) {
    let result;
    return {
      fields: context.fields,
      save,
      busy: () => candidate.busy,
      count(rules) {
        const rows2 = context.rows();
        if (!rows2) return null;
        const signature = JSON.stringify(rules);
        if (result?.rows !== rows2 || result.signature !== signature) {
          result = { rows: rows2, signature, count: filterDriveReport(rows2, rules, context.fields).length };
        }
        return result.count;
      }
    };
  }
  function openDriveReportBuilder(context, candidate, save, report) {
    const options = editorOptions(context, candidate, save);
    const dialog = part("dialog");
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
  var init_drive_report_builder = __esm({
    "src/views/drive/drive-report-builder.js"() {
      "use strict";
      init_autonomous_healer();
      init_vision_assist();
      init_scan_review();
      init_aura_quote3();
      init_pipeline_forecast();
      init_drive_report_engine();
      init_workspace_controls();
    }
  });

  // src/core/agmetric-sales-rep.mjs
  var aliases = /* @__PURE__ */ new Map([
    ["jd", "jd_jones"],
    ["chace", "chance_alldredge"],
    ["chance", "chance_alldredge"],
    ["chance_alldredgr", "chance_alldredge"],
    ["chance_alldredge_south_tx", "chance_alldredge"],
    ["chance_south_tx_alldredge", "chance_alldredge"],
    ["alyssa", "alyssa_beitz"],
    ["dylan", "dylan_collyge"],
    ["nally_aguilar", "nelly_aguilar"],
    ["ben_machino", "ben_maschino"]
  ]);
  function normalizeAgMetricUsername(value) {
    if (/[^a-zA-Z0-9_,. '\s-]/.test(value)) return value.trim();
    const parts = value.toLowerCase().trim().split(",");
    const name = parts.length === 2 ? parts[1] + " " + parts[0] : parts.join(" ");
    const key = name.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    return aliases.get(key) || key || value.trim();
  }

  // src/views/request-impact-model.js
  function indexOrders(orders2) {
    const index = /* @__PURE__ */ new Map();
    for (const order of orders2) {
      for (const id of order.request_ids) {
        if (!index.has(id)) index.set(id, /* @__PURE__ */ new Map());
        index.get(id).set(order.id, order);
      }
    }
    return index;
  }
  function identity(id, label) {
    const key = String(id ?? "").trim();
    return key && !/^(n\/a|unknown)$/i.test(key) ? "id:" + key : "label:" + label.toLowerCase().trim();
  }
  function request(row3, index) {
    const rep = normalizeAgMetricUsername(row3.rep_username || row3.request_selected_rep_username || row3.sales_rep || "") || "Unassigned";
    const customer = row3.customer_name || "Unspecified";
    const consignee = row3.consignee_name || "N/A";
    const confirmed = Number(row3.request_qty) > 0;
    const plants = confirmed ? Number(row3.request_qty) : 25;
    const price = Math.max(0, Number(row3.unit_list_price) || 0);
    const repId = row3.rep_username || row3.request_selected_rep_username || row3.salesrepid || row3.request_selected_salesrep_id;
    const status = row3.source_table === "ph_requests_pending" ? "Pending" : "Completed";
    const date = String(row3.requested_at || row3.created_at || "").slice(0, 10);
    const title = [row3.itemcode, row3.commonname, row3.contsize].filter(Boolean).join(" \xB7 ");
    const detail = [row3.locationcode, row3.lotcode, row3.request_folder].filter(Boolean).join(" \xB7 ");
    const search = [repId, row3.customeridentityid, row3.consigneeidentityid, rep, row3.sales_rep, customer, consignee, title, detail, row3.id].join(" ").replaceAll("_", " ").toLowerCase();
    return {
      rep,
      customer,
      consignee,
      confirmed,
      plants,
      price,
      status,
      date,
      title,
      detail,
      search,
      repKey: identity(repId, rep),
      customerKey: identity(row3.customeridentityid, customer),
      consigneeKey: identity(row3.consigneeidentityid, consignee),
      folder: row3.request_folder,
      id: String(row3.id),
      item: row3.itemcode,
      cents: Math.round((plants * price + Number.EPSILON) * 100),
      orders: index.get(String(row3.id)) || /* @__PURE__ */ new Map()
    };
  }
  function requestLedger(payload) {
    const index = indexOrders(payload.soc_open || []);
    return payload.line_items.map((row3) => request(row3, index));
  }
  function group(title) {
    return {
      title,
      count: 0,
      plants: 0,
      cents: 0,
      estimates: 0,
      unpriced: 0,
      orders: /* @__PURE__ */ new Map(),
      orderQty: 0,
      orderCents: 0,
      missingPrice: 0,
      children: /* @__PURE__ */ new Map()
    };
  }
  function include(node, line) {
    node.count++;
    node.plants += line.plants;
    node.cents += line.cents;
    if (!line.confirmed) node.estimates++;
    if (!line.price) node.unpriced++;
    for (const [id, order] of line.orders) {
      if (node.orders.has(id)) continue;
      node.orders.set(id, order);
      node.orderQty += Number(order.qty);
      node.orderCents += Math.round(Number(order.value) * 100);
      if (order.value == null) node.missingPrice++;
    }
    return node;
  }
  function child(parent, key, name, line) {
    if (!parent.children.has(key)) parent.children.set(key, group(name));
    return include(parent.children.get(key), line);
  }
  function impactTree(lines, filters = {}) {
    const confirmed = group("Entered-Qty Request Value ($)");
    const estimated = group("Estimated Default-25 Value ($)");
    const visible2 = group("Requested");
    const query = (filters.search || "").trim().toLowerCase().replaceAll("_", " ");
    for (const line of lines) {
      if (filters.status && filters.status !== line.status) continue;
      if (filters.from && line.date < filters.from) continue;
      if (filters.to && (!line.date || line.date > filters.to)) continue;
      if (query && !line.search.includes(query)) continue;
      include(line.confirmed ? confirmed : estimated, line);
      if (filters.needsQty ? line.confirmed : !line.confirmed && !filters.estimates) continue;
      const rep = child(include(visible2, line), line.repKey, line.rep.replaceAll("_", " "), line);
      const account = child(rep, line.customerKey, line.customer, line);
      const recipient = child(account, line.consigneeKey, line.consignee, line);
      const label = [line.folder, "Request #" + line.id].filter(Boolean).join(" \xB7 ");
      const request3 = child(recipient, line.id, label, line);
      const entry = include(group(line.title), line);
      request3.children.set(line.id, { ...entry, line });
    }
    return { confirmed, estimated, visible: visible2 };
  }
  function impactSheets(tree) {
    const rows2 = [];
    collectRows(tree.visible, rows2);
    const orders2 = Array.from(tree.visible.orders.values());
    return [sheet("Requests", rows2), sheet("Matched SOC", orders2.map(exportOrder))];
  }
  function collectRows(node, rows2) {
    if (node.line) rows2.push(exportLine(node.line));
    for (const child2 of node.children.values()) collectRows(child2, rows2);
  }
  function exportOrder(order) {
    return {
      Order: order.order_no,
      Item: order.itemcode,
      Consignee: order.consignee,
      Stage: order.stage,
      Qty: order.qty,
      Value: order.value,
      "Line ID": order.id
    };
  }
  function exportLine(line) {
    return {
      Rep: line.rep,
      Customer: line.customer,
      Consignee: line.consignee,
      Request: line.id,
      Date: line.date,
      Status: line.status,
      Item: line.title,
      Detail: line.detail,
      Price: line.price,
      "Entered qty": line.confirmed ? line.plants : "",
      "Entered $": line.confirmed ? line.cents / 100 : "",
      "Est. qty": line.confirmed ? "" : 25,
      "Est. $": line.confirmed ? "" : line.cents / 100,
      "SOC orders": Array.from(line.orders.values(), (order) => order.order_no).join(", ")
    };
  }
  function sheet(name, rows2) {
    const columns2 = Object.keys(rows2[0] || {}).map((key) => ({ key, label: key }));
    return { name, title: name, rows: rows2, columns: columns2 };
  }

  // src/views/request-sales-impact.js
  var money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var dollars = (cents) => money.format(cents / 100);
  var count = (n) => n.toLocaleString("en-US");
  var escape = (text) => String(text ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  function header() {
    return `<header class="ri-actions"><h1>Request Sales Impact</h1>
        <button type="button" data-ri="refresh">Refresh</button>
        <button type="button" data-ri="export">Export Excel</button></header>
        <form class="ri-filters">
            <label>Search<input type="search" name="search" placeholder="Rep, customer, item or request"></label>
            <label>Status<select name="status"><option value="">All</option><option>Pending</option><option>Completed</option></select></label>
            <label>From<input name="from" type="date"></label><label>Through<input name="to" type="date"></label>
            <button type="reset">Clear</button>
        </form><div class="ri-result"></div>`;
  }
  function kpi(node, basis) {
    return `<article><span>${node.title}</span><strong>${dollars(node.cents)}</strong>
        <small>${count(node.count)} lines \xB7 ${count(node.plants)} ${basis}</small>
        ${node.unpriced ? "<small>" + node.unpriced + " without a positive list price</small>" : ""}</article>`;
  }
  function orders(node, available) {
    if (!available) return "SOC unavailable";
    if (!node.orders.size) return "No match";
    const amount = node.missingPrice ? "Price incomplete" : dollars(node.orderCents);
    const label = node.orders.size === 1 ? "line" : "lines";
    return `${amount}<small>${count(node.orderQty)} qty \xB7 ${node.orders.size} ${label}</small>`;
  }
  function lineDetail(line) {
    const list = Array.from(line.orders.values(), (order) => `<li>SOC ${escape(order.order_no)} \xB7 ${escape(order.stage)} \xB7 ${escape(order.consignee)}
        \xB7 ${count(order.qty)} qty \xB7 ${order.value == null ? "Unpriced" : dollars(order.value * 100)}
        <button type="button" data-ri="archive" data-order="${escape(order.id)}">Historical SOC Open Orders</button></li>`);
    return `<div class="ri-detail">Request #${escape(line.id)} \xB7 ${escape(line.date)} \xB7 ${line.status}
        <small>${escape(line.detail)}</small>
        <small>${line.confirmed ? "Entered" : "Estimated"} ${line.plants} \xD7 ${line.price ? money.format(line.price) + " list price" : "Unpriced (no positive list price)"}</small>
        ${list.length ? "<ul>" + list.join("") + "</ul>" : "<small>No matched open SOC order</small>"}</div>`;
  }
  function reconciliation(payload) {
    const audit = payload.source_table_audit || payload.source_audit || {};
    const metric = (key) => Number.isFinite(audit[key]) ? count(audit[key]) : "Unavailable";
    return `<details class="ri-audit"><summary>Data Quality &amp; Ledger Reconciliation</summary>
        <div class="ri-detail">${escape(payload.ledgerLabel || "Full ledger")} \xB7 ${metric("active_rows")} active \xB7 ${metric("history_rows")} history
        ${payload.ledgerLabel ? "" : "\xB7 " + metric("canonical_rows") + " canonical lines"} \xB7 ${metric("distinct_unique_ids")} distinct unique IDs
        <p>${metric("missing_qty_lines")} missing quantity \xB7 ${metric("unpriced_lines")} without a positive list price</p>
        <p>${metric("default_flag_lines")} default flags \xB7 ${metric("flag_mismatches")} mismatches
        \xB7 ${metric("flagged_entered")} entered but flagged \xB7 ${metric("missing_without_flag")} missing without a flag.
        Positive entered quantities take precedence.</p></div></details>`;
  }
  function row(node, state) {
    const id = state.nodes.push(node) - 1;
    const basis = node.estimates ? " \xB7 " + node.estimates + " est." : "";
    return `<details data-row="${id}"><summary class="ri-grid">
        <span>${escape(node.title)}<small>${count(node.count)} ${node.count === 1 ? "request" : "requests"}${basis}</small></span>
        <span>${dollars(node.cents)}<small>${count(node.plants)} plants</small></span>
        <span>${orders(node, state.available)}</span>
        </summary></details>`;
  }
  function rows(node, state) {
    if (node.line) return lineDetail(node.line);
    return Array.from(node.children.values()).sort((a, b) => b.cents - a.cents || a.title.localeCompare(b.title)).map((child2) => row(child2, state)).join("") || "<p>No requests match this selection.</p>";
  }
  function results(state) {
    const filters = Object.fromEntries(new FormData(state.host.querySelector("form")));
    state.tree = impactTree(state.lines, { ...filters, estimates: state.mode === "estimates", needsQty: state.mode === "missing" });
    state.nodes = [];
    const { confirmed, estimated, visible: visible2 } = state.tree;
    state.host.querySelector('[data-ri="export"]').disabled = !visible2.count;
    state.host.querySelector(".ri-result").innerHTML = `<section class="ri-kpis">${kpi(confirmed, "entered plants")}${kpi(estimated, "estimated plants")}</section>
        <div class="ri-actions" role="group" aria-label="Quantity basis">
        <button data-ri="confirmed" aria-pressed="${state.mode === "confirmed"}">Entered Qty Only</button>
        <button data-ri="estimates" aria-pressed="${state.mode === "estimates"}">All Lines (Incl. Est. 25)</button>
        <button data-ri="missing" aria-pressed="${state.mode === "missing"}">Needs Qty Entry</button></div>
        <p>10-PH \xB7 ${count(visible2.count)} ranked lines \xB7 Requested at list price. Estimates use 25 plants per missing quantity.
        Open SOC uses booked quantities at order price. Related lines count once per group and may overlap across groups.
        Matches do not establish a sale.</p>
        <div class="ri-grid ri-head"><strong>Rep / Customer / Consignee / Request / Item</strong><strong>Requested</strong><strong>Booked open SOC value</strong></div>
        ${rows(visible2, state)}${state.audit}`;
  }
  function archive(state, order) {
    if (!order?.order_no) return;
    if (!state.bridge.openOrders()) return state.bridge.toast("Historical SOC", "Archive access is required.");
    state.stop?.();
    const root = document.getElementById("historical-requests-content");
    if (!root) return;
    const observer = new MutationObserver(select2);
    const timeout = setTimeout(stop, 8e3);
    function stop() {
      clearTimeout(timeout);
      observer.disconnect();
    }
    function select2() {
      if (!root.getClientRects().length || state.disposed) return stop();
      const tab = root.querySelector('[data-archive-tab="orders"]');
      if (!tab) return;
      if (tab.getAttribute("aria-pressed") !== "true") return tab.click();
      const panel = root.querySelector("[data-impact-orders]");
      if (!panel) return;
      stop();
      panel.dispatchEvent(new CustomEvent("impact-order", { detail: { id: order.id, number: order.order_no } }));
    }
    state.stop = stop;
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed", "data-impact-orders"] });
    select2();
  }
  function notice(state, message2, retry) {
    state.host.querySelector(".ri-notice").innerHTML = `<strong>${message2}</strong>
        ${retry ? '<button data-ri="refresh">Retry</button>' : ""}`;
  }
  async function refresh(state) {
    if (state.loading || state.disposed) return;
    state.loading = true;
    notice(state, "Calculating Request Sales Impact...", false);
    try {
      const response = await state.bridge.transport({ action: "request_sales_impact" });
      if (state.disposed || !state.host.isConnected) return;
      if (response.visible === false || response.enabled === false) return state.bridge.onForbidden();
      if (!response.ok || !Array.isArray(response.line_items)) throw new Error("Missing ledger");
      state.available = Array.isArray(response.soc_open);
      state.lines = requestLedger(response);
      state.audit = reconciliation(response);
      if (!state.host.querySelector("form")) state.host.querySelector(".ri-body").innerHTML = header();
      results(state);
      state.host.querySelector(".ri-notice").replaceChildren();
    } catch {
      if (!state.disposed) notice(state, state.lines ? "Refresh failed. Showing previous results." : "Request Sales Impact could not load.", true);
    } finally {
      state.loading = false;
    }
  }
  function handleClick(state, event) {
    const button2 = event.target.closest("[data-ri]");
    if (!button2) return;
    const action4 = button2.dataset.ri;
    if (action4 === "refresh") return refresh(state);
    if (action4 === "archive") return archive(state, state.tree.visible.orders.get(button2.dataset.order));
    if (action4 === "export") return state.bridge.exportWorkbook(impactSheets(state.tree).filter((sheet2) => sheet2.rows.length));
    state.mode = action4;
    results(state);
  }
  function mountRequestSalesImpact(host, bridge) {
    const state = { host, bridge, mode: "confirmed" };
    const controller = new AbortController();
    const options = { signal: controller.signal };
    host.innerHTML = '<section class="ri-shell"><div class="ri-notice"></div><div class="ri-body"></div></section>';
    host.addEventListener("click", (event) => handleClick(state, event), options);
    host.addEventListener("submit", (event) => event.preventDefault(), options);
    host.addEventListener("input", () => results(state), options);
    host.addEventListener("reset", () => queueMicrotask(() => {
      state.mode = "confirmed";
      if (!state.disposed) results(state);
    }), options);
    host.addEventListener("toggle", (event) => {
      const target = event.target;
      if (!target.open || !target.hasAttribute("data-row") || target.children.length > 1) return;
      target.insertAdjacentHTML("beforeend", rows(state.nodes[target.dataset.row], state));
    }, { ...options, capture: true });
    refresh(state);
    return {
      refresh: () => refresh(state),
      update(next) {
        if (next.scopeKey === bridge.scopeKey) state.bridge = next;
      },
      destroy() {
        state.disposed = true;
        state.stop?.();
        controller.abort();
        host.replaceChildren();
      }
    };
  }

  // src/ui/workforce-access.js
  init_brain_command();
  var workforce = {
    id: "workforce",
    title: "HR, Time & Ag Payroll",
    home: "hr",
    entries: [
      { key: "time-cards", title: "Time Cards", route: true },
      { key: "borrowed-work", title: "Borrowed Help", route: true },
      { key: "hours", title: "Labor Hours", route: true },
      { key: "productivity", title: "Productivity", access: "canViewProductivity" },
      { key: "hr-command", title: "HR & Labor" },
      { key: "hr-ag-h2a-payroll", title: "Ag & H-2A Payroll" }
    ]
  };
  function canRequestLabor() {
    return !borrowedHelpPreview() && isAuraRouterProfileCandidate() && isAuthenticatedExecutiveUser("use_aura_assistant");
  }
  function workforceAccess(entry, manager) {
    const { key } = entry;
    if (entry.route) {
      if (key === "hours") return canAccessView(key) && canDisplayNavigationView(key);
      return canShowBloomscapesHomeTile(key) && canAccessView(key);
    }
    if (!manager || globalThis.GncUserRosterAccess?.rosterSubviewDenied?.("managers", key)) return false;
    if (key === "hr-ag-h2a-payroll") return permits(key);
    if (key === "hr-command") return canRequestLabor();
    return manager[entry.access] && resolveAllowedHomeTab(key) === key;
  }
  async function verifyLabor(open) {
    const owner = getSupabaseReadIdentityScope();
    const view = getCurrentVisibleViewId();
    const visit = navTransitionSeq;
    const current = () => owner === getSupabaseReadIdentityScope() && visit === navTransitionSeq && getCurrentVisibleViewId() === view && canRequestLabor();
    if (!current()) return;
    if (!isAuraWidgetAuthorized()) await syncAuraWidgetForSession(true);
    if (!current()) return;
    if (getManagersToolAccess().canViewHrCommand && resolveAllowedHomeTab("hr-command") === "hr-command") open();
    else showToast("HR & Labor", "Reopen HR after your access has been verified.", true);
  }

  // src/core/roster-module-catalog.js
  var commercialActions = Object.freeze({
    "hr-ag-h2a-payroll": "Ag & H-2A Payroll",
    "edi-pay-by-scan-852": "Pay-by-Scan & Shrink",
    "edi-wholesale-asn-810": "Retail EDI",
    "fin-ar-invoicing": "AR Invoicing",
    "fin-ap-vouchers": "AP Vouchers",
    "fin-bank-recon": "Bank Reconciliation",
    "fin-crop-wip-costing": "Crop WIP & Lot Costing",
    "fin-general-ledger": "General Ledger",
    "wave-pulling-dispatch": "Corridor Wave Mode",
    "manage-contract-releases": "Master contract releases",
    "dock-barcode-cart-scan": "Scan Tag / Rack",
    "consignee-buyer-portal-mode": "Buyer Portal Preview",
    "manage-autonomous-healer": "Autonomous Healer",
    "ai-vision-photo-grading": "AI Vision Photo Grading",
    "ingest-lidar-counts": "Ingest LiDAR Counts",
    "aura-action-order-drafter": "AURA Quote and Order Drafter",
    "view-pipeline-intel": "View Pipeline Intel",
    "approve-brain-feedback": "Approve Brain Feedback"
  });
  var rosterModules = {
    drive: ["sales", "Drive Mode", {
      "item-detail": "Item Detail View",
      "upload-photos": "Upload / Retake Photos",
      "edit-evaluation": "Edit Spec / Caliper / Loc Match % / AV Note",
      "mark-done": "Mark Done & Lock Row",
      "unlock-row": "Unlock Completed Row",
      "reassign-eval": "Reassign EVAL Owner",
      "create-request": "Create Sales Request (Bloom Picker)",
      "stage-reclass": "Stage Reclass / Priority Move",
      "edit-hold-stop": "Edit Hold / Stop",
      "delete-photos": "Delete Photos",
      "edit-spec": "Edit SPEC",
      "edit-caliper": "Edit CALIPER",
      "edit-loc-match": "Edit LOC MATCH %",
      "edit-av-note": "Edit AV NOTE",
      "edit-eval-notes": "Edit Eval Notes",
      "edit-grower-notes": "Edit Grower Notes",
      "edit-pul": "Edit Pul",
      "edit-priority": "Edit Priority",
      "submit-reclass": "Submit Reclass",
      "edit-assigned-rows-only": "Edit Assigned Rows Only",
      "can-edit-assigned-items": "Edit Assigned Items",
      "use-weather-hold-risk-tools": "Weather Hold Risk Tools"
    }],
    av: ["sales", "AV", {
      "photo-gallery": "Photo Gallery View",
      "create-request": "Create Sales Request",
      "flyer-folders": "Flyer Folders"
    }],
    request: ["sales", "Que", {
      requests: "Que \u2192 REQUEST View",
      "complete-claim": "Complete / Claim Request",
      suspend: "Que \u2192 SUSPEND View",
      "approve-alt-pull": "Approve Alternate Pull Location",
      consolidation: "Consolidation Queue View",
      "complete-suspend-tag": "Complete Tag",
      "view-all-suspend": "View All Suspend",
      "approve-suspend-tags": "Approve Suspend Tags",
      "make-request": "Make Request",
      "request-all-reps": "Request for All Reps",
      "can-make-request": "Can Make Request",
      "own-requests": "Default to Own Requests",
      "own-suspend": "Default to Own Suspend Tags"
    }],
    "smart-moves": ["sales", "Smart Sales & Move Intelligence", {
      overview: "Sales & Move Overview",
      "pricing": "Pricing Advisor",
      "view-demand": "View Geo Demand"
    }],
    sales: ["sales", "Sales & Marketing Studio", {
      "view-pricing-intel": "View Pricing Intel",
      ...commercialActions,
      "create-project": "Create Project",
      "can-manage-flyers": "Manage Flyers",
      "sales-office": "Sales Office",
      "view-flyers": "Flyer Folders",
      "edit-flyers": "Design & Manage Flyers"
    }],
    "historical-requests": ["sales", "Historical Requests", {
      archive: "Request Archive",
      "request-evidence": "Completed Request Evidence"
    }],
    inventory: ["inventory", "Inventory", {
      browse: "Inventory Browse",
      "inventory-office": "Inventory Office",
      "export-inventory": "Export Inventory"
    }],
    "field-work-consolidation": ["inventory", "Consolidate Inventory", {
      carryover: "Carryover Pool View",
      current: "Current SY Pool View",
      "accept-queue": "Accept & Send to Queue",
      "change-destination": "Change Destination Block",
      "edit-cpb": "Edit CPB Override"
    }],
    "block-walks": ["inventory", "Block Walks", {
      "walk-toggles": "Priority / Regrade / Shotgun Toggles",
      "house-writing": "House Writing Toggle",
      "finish-block": "Finish Block & Send Reclass PDF"
    }],
    studio: ["inventory", "Field Work Studio", { jobs: "Field Jobs", "edit-work": "Edit Work Cards", "submit-work": "Submit Work" }],
    "hl-order": ["inventory", "PO Management", { orders: "View Purchase Orders", replenishment: "Replenishment", "edit-po": "Edit Purchase Orders" }],
    docks: ["shipping", "Docks", {
      browse: "Dock \u2192 Drop \u2192 Order Rows View",
      "approve-location": "Rep Location Approval",
      "private-photos": "Private Dock Inspection Photos",
      "swap-location": "Swap Invoiced Location",
      checker: "Docks Checker",
      inspector: "Docks Inspector",
      "can-assign-docks": "Assign Docks",
      mistake_guy: "Mistake Guy",
      tagging: "Dock Tagging",
      loading: "Loading Crew",
      supervisor: "Dock Supervisor"
    }],
    shipping: ["shipping", "Shipping", {
      "can-assign-shipping": "Assign Shipping",
      "dock-setup": "Dock Set Up",
      "order-pulling": "Order Pulling",
      loading: "Truck Loading",
      docks: "Docks",
      queue: "Shipping Queue"
    }],
    traffic: ["shipping", "Traffic", { "dock-status": "Dock Status" }],
    tagging: ["shipping", "Tagging", { "can-manage-tag-room": "Manage Tag Room", "tag-room": "Tag Room", "dock-tagging": "Dock Tagging" }],
    "department-field-tagging": ["shipping", "Field Tagging", { browse: "Field Tagging", "mark-tagged": "Mark / Unmark Field Tagged" }],
    "production-schedule": ["production", "Production Schedule", { schedule: "View Production Schedule", "export-schedule": "Export Schedule" }],
    "disease-pest": ["production", "QC", {
      "field-inspections": "Field Ops / QC Inspections",
      "plant-health": "Plant Health & Lab Sample ID"
    }],
    "grower-inspections": ["production", "Grower Inspections", {
      grower: "Grower View",
      pest: "Pest Control View",
      "edit-inspections": "Edit Grower Inspections",
      "view-grower-in-drive": "View Grower in Drive",
      "edit-note-for-grower": "Edit Note for Grower",
      "review-pest-diagnostics": "Review Pest Diagnostics",
      "edit-scout-reports": "Edit Scout Reports"
    }],
    managers: ["management", "Managers", {
      "manage-tables": "Manage Tables",
      "manage-user-access": "Manage User Access",
      "view-nursery-command-tables": "View Nursery Command Tables",
      roster: "User Roster & Access",
      "assigned-items": "Table Management \u2192 Assigned Items",
      "inquiry-coverage": "Manage Inquiry Coverage",
      "customer-assignments": "Table Management \u2192 Customer Assignments",
      watchdog: "Watchdog Monitor",
      "run-script": "Run Script (5-Stage ERP Sync)"
    }],
    "time-cards": ["management", "Time Cards", { view: "View Time Cards", edit: "Edit Time Cards", approve: "Approve Time Cards" }],
    "borrowed-work": ["management", "Borrowed Help", { view: "View Borrowed Help", request: "Request Help", assign: "Assign Help" }],
    messages: ["management", "Messages", { inbox: "Message Inbox", send: "Send Messages" }],
    walkie: ["management", "Push to Talk", { inbox: "Voice Inbox", transmit: "Transmit Voice Messages" }]
  };
  var shiftDestinations = {
    ta_list: ["TA List", "request.ta-list"],
    shear_list: ["Shear List", "request.shear-list"],
    create_request: ["Create Request", "request.make-request"],
    work_projects: ["Work Projects", "request.projects"],
    nursery_map: ["Nursery GPS Map", "block-walks.nursery-map"],
    qc_archive: ["QC Archive", "disease-pest.qc-archive"],
    water: ["Water", "production.water"],
    production: ["Production", "production"],
    scout: ["Scout", "request.scout-radar"],
    ipm: ["IPM", "disease-pest.ipm"],
    lab: ["Lab", "disease-pest.plant-health"],
    eval_reports_2: ["Eval Reports #2", "managers.eval-reports-2"],
    custom_reports: ["Custom Reports", "drive.custom-reports"],
    reclass: ["Reclass", "drive.stage-reclass"],
    flyers: ["Flyers", "sales.view-flyers"]
  };
  function shiftEntries([module, [, label, features]]) {
    const actions = Object.entries(features).map(([feature, name]) => {
      const key = module + "." + feature;
      return [key, [name, key]];
    });
    return [[module, [label, module]], ...actions];
  }
  var shiftCatalog = Object.freeze(Object.fromEntries([
    ...Object.entries(rosterModules).flatMap(shiftEntries),
    ...Object.entries(shiftDestinations)
  ].map(([key, [label, route]]) => [key, Object.freeze({ label, route })])));
  function isOwnerDefaultAction(key) {
    return key.startsWith("sales.") && Object.hasOwn(commercialActions, key.slice(6));
  }

  // src/ui/enterprise-tabs.js
  init_brain_command();
  init_workspace_controls();
  var labels = rosterModules.sales[2];
  function tabState(scope, feature) {
    const body = part("section");
    body.hidden = true;
    body.dataset.enterprisePage = feature;
    const current = () => scope.current() && scope.permits(feature);
    const notify = (text) => {
      if (!current()) return;
      body.dataset.status = text;
      if (!body.hidden) scope.notify(text);
    };
    return { ...scope, body, current, notify, feature };
  }
  async function selectTab(group2, feature) {
    const { scope, tabs, open } = group2;
    const tab = tabs.get(feature);
    if (!tab?.state.current()) return scope.close();
    for (const [id, entry] of tabs) {
      entry.state.body.hidden = id !== feature;
      entry.button.setAttribute("aria-pressed", String(id === feature));
    }
    scope.panel.dataset.enterprise = feature;
    scope.panel.scrollTop = 0;
    tab.button.scrollIntoView({ inline: "nearest", block: "nearest" });
    scope.notify(tab.state.body.dataset.status ?? "Opening\u2026");
    if (tab.started) return;
    tab.started = true;
    try {
      await open(tab.state);
    } catch (error) {
      tab.started = false;
      tab.state.notify(error.message || "Reopen this tab to retry.");
    }
  }
  function renderTabs(scope, features, open, selected) {
    const tabs = /* @__PURE__ */ new Map();
    const group2 = { scope, tabs, open };
    const strip = part("div");
    strip.className = "gnc-enterprise-tabs";
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", scope.panel.getAttribute("aria-label"));
    scope.body.append(strip);
    for (const feature of features.filter(scope.permits)) {
      const state = tabState(scope, feature);
      const button2 = action(labels[feature], () => selectTab(group2, feature));
      tabs.set(feature, { button: button2, state });
      strip.append(button2);
      scope.body.append(state.body);
    }
    const checkAccess = () => {
      if (!canAccessView("managers") || [...tabs.keys()].some((key) => !scope.permits(key))) scope.close();
    };
    window.addEventListener("agmetric-roster-policy", checkAccess, { signal: scope.signal });
    scope.panel.selectEnterpriseTab = (feature) => selectTab(group2, feature);
    return selectTab(group2, selected ?? scope.feature);
  }
  function mountEnterpriseGroup(host, id, title, features, open) {
    const allowed = features.filter(permits);
    const previous = host.querySelector('[data-enterprise-group="' + id + '"]');
    if (previous && previous.dataset.brainAction !== allowed[0]) {
      previous.closePanel?.();
      previous.remove();
    }
    if (!allowed.length) return;
    const display = (scope, selected) => renderTabs(scope, features, open, selected);
    const button2 = mountBrainAction(host, allowed[0], title, display);
    if (!button2) return;
    button2.dataset.enterpriseGroup = id;
    button2.dataset.searchTerms = allowed.map((key) => labels[key]).join(" ");
  }

  // src/ui/enterprise-actions.js
  init_brain_command();
  function prepareWorkspace(scope) {
    scope.panel.dataset.enterprise = scope.feature;
    const close = scope.panel.querySelector("header button:not(#global-header-inline-back)");
    if (!close) return;
    close.remove();
    scope.signal.addEventListener("abort", () => queueMicrotask(updateGlobalBackButton), { once: true });
    updateGlobalBackButton();
  }
  async function openRetail(scope) {
    prepareWorkspace(scope);
    const { showRetailOperations } = await import("./portal-yard-scanning.mjs?v=3.1.325");
    if (scope.current()) await showRetailOperations(scope);
  }
  async function openFinance(scope) {
    prepareWorkspace(scope);
    const { showFinance } = await import("./portal-yard-scanning.mjs?v=3.1.325");
    if (scope.current()) await showFinance(scope);
  }
  var groups = [
    { id: "finance", label: "Finance & Accounting", open: openFinance, features: [
      "fin-general-ledger",
      "fin-crop-wip-costing",
      "fin-ar-invoicing",
      "fin-ap-vouchers",
      "fin-bank-recon"
    ] },
    { id: "retail", label: "Retail EDI & Pay-by-Scan", open: openRetail, features: [
      "edi-wholesale-asn-810",
      "edi-pay-by-scan-852"
    ] }
  ];
  var aliases2 = /* @__PURE__ */ new Map();
  for (const group2 of groups) {
    aliases2.set(group2.id, { group: group2 });
    for (const key of group2.features) {
      aliases2.set(key, { group: group2, key });
      aliases2.set(key.replace(/^fin-/, ""), { group: group2, key });
    }
  }
  var shortLinks = /* @__PURE__ */ new Map([
    ["finance-accounting", "finance"],
    ["bank-reconciliation", "bank-recon"],
    ["lot-costing", "crop-wip-costing"],
    ["retail-edi", "edi-wholesale-asn-810"],
    ["pay-by-scan", "edi-pay-by-scan-852"]
  ]);
  function enterpriseDestination(route) {
    return aliases2.get(shortLinks.get(route) || route);
  }
  function enterpriseRouteNames() {
    return [...aliases2.keys(), ...shortLinks.keys()];
  }
  function enterpriseTrigger(id) {
    const selector = '[data-enterprise-group="' + id + '"]';
    return [...document.querySelectorAll(selector)].find((button2) => button2.canOpen?.());
  }
  function openEnterpriseDestination({ group: group2, key }) {
    if (!canAccessView("managers") || !canShowBloomscapesHomeTile("managers")) return;
    const feature = key || group2.features.find(permits);
    if (!feature || !permits(feature)) return;
    const dialog = document.querySelector("dialog[open][data-enterprise]");
    if (dialog?.selectEnterpriseTab && group2.features.includes(dialog.dataset.enterprise)) {
      dialog.selectEnterpriseTab(feature);
      return;
    }
    if (dialog) dialog.close();
    if (!enterpriseTrigger(group2.id) && getCurrentVisibleViewId() !== "home") switchView("home");
    enterpriseTrigger(group2.id)?.openWorkspace(feature);
  }
  function mountEnterpriseActions(host) {
    if (!host || !canAccessView("managers")) return;
    for (const group2 of groups) mountEnterpriseGroup(host, group2.id, group2.label, group2.features, group2.open);
    if (!host.querySelector('[data-workspace-action="workforce"]')) return mountPayrollAction(host);
    const old = host.querySelector(':scope > [data-brain-action="hr-ag-h2a-payroll"]');
    old?.closePanel?.();
    old?.remove();
  }
  function mountPayrollAction(host) {
    if (!canAccessView("managers")) return;
    return mountBrainAction(host, "hr-ag-h2a-payroll", "Ag & H-2A Payroll", openRetail);
  }
  function mountLotCost(tools) {
    if (!activeItem) return;
    const review = (scope) => openFinance({ ...scope, lotDetail: true });
    mountBrainAction(tools, "fin-crop-wip-costing", "Lot Cost", review, "summary");
  }

  // src/ui/operations-workspaces.js
  init_workspace_controls();
  var analytics = {
    id: "analytics",
    title: "Reports & Analytics",
    home: "reports",
    entries: [
      { key: "eval-reports-2", title: "Eval Reports #2", access: "canViewEvalReports2" },
      { key: "reports", title: "Crop Reports", route: true },
      { key: "historical-report", title: "Historical Report", access: "canViewHistoricalReport" },
      { key: "transactions-keyed", title: "Transactions Keyed", access: "canViewTransactionsKeyed" }
    ]
  };
  var groups2 = [analytics, workforce];
  var destinations = /* @__PURE__ */ new Map([["reports-analytics", analytics], ["hr", workforce], ["hr-labor", workforce]]);
  var surfaces = /* @__PURE__ */ new Map();
  for (const group2 of groups2) {
    destinations.set(group2.id, group2);
    for (const entry of group2.entries) {
      surfaces.set(entry.key, group2);
      if (!entry.route) destinations.set(entry.key, group2);
    }
  }
  destinations.set("manager-eval-reports", analytics);
  var groupOwners = /* @__PURE__ */ Object.create(null);
  function assignGroupOwner(group2, entry) {
    const route = entry?.route ? entry.key : "managers";
    for (const [key, owner] of destinations) {
      if (owner !== group2 || surfaces.has(key) || key === "manager-eval-reports") continue;
      groupOwners[key] = route;
      groupOwners["#view-" + key] = route;
    }
  }
  for (const key of destinations.keys()) {
    groupOwners[key] = "managers";
    groupOwners["#view-" + key] = "managers";
  }
  for (const group2 of groups2) assignGroupOwner(group2, group2.entries[0]);
  function managerGrants() {
    if (!canShowBloomscapesHomeTile("managers") || !canAccessView("managers")) return null;
    return getManagersToolAccess();
  }
  function allowedEntries(group2) {
    if (typeof getManagersToolAccess !== "function" || !nativeAuthSessionActive) return [];
    const access = managerGrants();
    if (group2 === workforce) return group2.entries.filter((entry) => workforceAccess(entry, access));
    return group2.entries.filter((entry) => {
      if (entry.route) {
        return canShowBloomscapesHomeTile(entry.key) && canAccessView(entry.key) && ["all", "own"].includes(getActiveEvalReportsAccess().scope);
      }
      if (!access?.[entry.access] || globalThis.GncUserRosterAccess?.rosterSubviewDenied?.("managers", entry.key)) return false;
      return resolveAllowedHomeTab(entry.key) === entry.key;
    });
  }
  function selectManagerEntry(key) {
    if (!canAccessView("managers") || globalThis.GncUserRosterAccess?.rosterSubviewDenied?.("managers", key)) return;
    if (getCurrentVisibleViewId() !== "managers") {
      switchView("managers", { quickAccessRoute: "managers", quickAccessTab: key, managerSubView: true });
    }
    if (getCurrentVisibleViewId() === "managers") setHomeTab(key);
  }
  function payrollTrigger() {
    return [...document.querySelectorAll('[data-brain-action="hr-ag-h2a-payroll"]')].find((button2) => button2.canOpen?.());
  }
  function selectPayroll() {
    if (!payrollTrigger()) {
      const first = allowedEntries(workforce).find((entry) => entry.route || entry.key === "productivity");
      if (first) selectEntry(workforce, first.key);
      else switchView("home");
      const root = document.getElementById("view-" + getCurrentVisibleViewId());
      if (root) renderOperationsTabs(root);
    }
    payrollTrigger()?.openWorkspace();
  }
  function selectEntry(group2, key) {
    const entry = allowedEntries(group2).find((option) => option.key === key);
    if (!entry) return;
    if (entry.route) return switchView(key);
    if (key === "hr-ag-h2a-payroll") return selectPayroll();
    if (key === "hr-command") return verifyLabor(() => selectManagerEntry(key));
    return selectManagerEntry(key);
  }
  function isOperationsLink(key) {
    return destinations.has(key);
  }
  function openOperationsLink(key) {
    const group2 = destinations.get(key);
    if (!group2) return;
    const target = key === "manager-eval-reports" ? "eval-reports-2" : key;
    const entry = surfaces.has(target) ? target : allowedEntries(group2)[0]?.key;
    if (entry) selectEntry(group2, entry);
  }
  function mountGroup(host, group2) {
    const choices = allowedEntries(group2);
    assignGroupOwner(group2, choices[0]);
    const previous = host.querySelector('[data-workspace-action="' + group2.id + '"]');
    if (!choices.some((entry) => entry.key !== "hr-ag-h2a-payroll")) {
      previous?.remove();
      return;
    }
    const button2 = previous || action(group2.title, () => openOperationsLink(group2.id));
    button2.dataset.workspaceAction = group2.id;
    button2.dataset.fastPressIgnore = "";
    button2.dataset.searchTerms = choices.map((entry) => entry.title).join(" ");
    if (host.id === "home-dashboard-grid") button2.id = "home-tile-" + group2.home;
    if (!previous) host.append(button2);
  }
  function mountOperationsActions(host) {
    if (!host) return;
    for (const group2 of groups2) mountGroup(host, group2);
  }
  function renderOperationsTabs(root) {
    const view = root.id.slice(5);
    const key = view === "managers" && typeof activeHomeTab === "string" ? activeHomeTab : view;
    const group2 = surfaces.get(key);
    const id = "operations-tabs-" + view;
    const previous = document.getElementById(id);
    if (!group2 && !previous) return;
    const choices = group2 ? allowedEntries(group2) : [];
    if (!choices.some((entry) => entry.key === key)) {
      previous?.remove();
      return;
    }
    const identity3 = [key, ...choices.map((entry) => entry.key)].join("|");
    if (previous?.dataset.operationsTabs === identity3) return;
    const tabs = part("nav");
    tabs.id = id;
    tabs.dataset.operationsTabs = identity3;
    tabs.dataset.fastPressIgnore = "";
    tabs.setAttribute("aria-label", group2.title);
    for (const entry of choices) {
      const trigger = entry.key === "hr-ag-h2a-payroll" ? mountPayrollAction(tabs) : action(entry.title, () => selectEntry(group2, entry.key));
      if (!trigger) continue;
      trigger.dataset.workspaceTab = entry.key;
      trigger.setAttribute("aria-pressed", String(entry.key === key));
      tabs.append(trigger);
    }
    if (previous) previous.replaceWith(tabs);
    else root.prepend(tabs);
    if (choices[0].key !== key) requestAnimationFrame(() => revealWorkspaceTab(tabs));
  }
  function revealWorkspaceTab(tabs) {
    if (!tabs.isConnected) return;
    const button2 = tabs.querySelector('[aria-pressed="true"]');
    if (!button2) return;
    const left = button2.getBoundingClientRect().left - tabs.getBoundingClientRect().left;
    const end = left + button2.offsetWidth - tabs.clientWidth;
    if (left < 0 || end > 0) tabs.scrollLeft += left < 0 ? left : end;
  }

  // src/ui/workspace-links.js
  var views = /* @__PURE__ */ new Set([
    "traffic",
    "shipping",
    "hl-order",
    "po-management",
    "docks",
    "drive",
    "av",
    "request",
    "studio",
    "field-work-studio",
    "field-work-consolidation",
    "block-walks",
    "production-schedule",
    "smart-moves",
    "messages",
    "communication",
    "push-to-talk",
    "walkie",
    "reports",
    "time-cards",
    "borrowed-work",
    "hours",
    "inventory",
    "tagging",
    "sales",
    "historical-requests",
    "disease-pest"
  ]);
  function workspaceTargets() {
    const routes = groupOwners;
    for (const key of enterpriseRouteNames()) {
      routes[key] = "managers";
      routes["#view-" + key] = "managers";
    }
    for (const key of views) routes["#view-" + key] = key;
    routes.walkie = "push-to-talk";
    routes["#view-walkie"] = "push-to-talk";
    routes.studio = "production";
    routes["#view-studio"] = "production";
    routes["#view-field-work-studio"] = "production";
    routes["#view-field-work-consolidation"] = "production";
    return routes;
  }
  function linkConversation(id, key, options) {
    const text = canDisplayNavigationView("messages") && canAccessView("messages") && canOpenCommunicationView("messages") && !globalThis.GncUserRosterAccess?.rosterModuleDenied?.("messages");
    const route = text ? "messages" : "push-to-talk";
    if (id === route) return false;
    switchView(route, { ...options, voiceChannels: key !== "communication" || !text });
    return true;
  }
  function forwardWorkspace(id, options) {
    if (typeof id !== "string" || !nativeAuthSessionActive) return false;
    const key = id.replace(/^#view-/, "");
    if (["communication", "push-to-talk", "walkie"].includes(key)) return linkConversation(id, key, options);
    const destination = enterpriseDestination(key);
    if (isOperationsLink(key)) {
      openOperationsLink(key);
      return true;
    }
    if (destination) openEnterpriseDestination(destination);
    else if (key === "studio" || id === "#view-field-work-studio") openBloomscapesFieldWorkStudio();
    else if (key !== id && views.has(key)) switchView(key, options);
    else return false;
    return true;
  }
  var separateFragments = /* @__PURE__ */ new Set(["#view-managers", "#department-managers", "#view-grower-inspections"]);
  function isWorkspaceFragment(hash) {
    if (separateFragments.has(hash)) return true;
    if (!hash.startsWith("#view-")) return false;
    const route = hash.slice(6);
    return views.has(route) || isOperationsLink(route) || !!enterpriseDestination(route);
  }
  function followWorkspaceLink(grid) {
    if (!grid.dataset.agmetricHomeReady || !nativeAuthSessionActive) return;
    if (separateFragments.has(location.hash) || !isWorkspaceFragment(location.hash)) return;
    if (grid.dataset.agmetricHomeReady !== nativeAuthProfile?.id + ":" + getBloomscapesFarm()) return;
    const route = location.hash.slice(6);
    history.replaceState(history.state, "", location.pathname + location.search);
    switchView("#view-" + route, {});
  }

  // src/ui/yard-actions.js
  init_brain_command();
  async function buyerPortal(scope) {
    const { showBuyerPortal } = await import("./portal-yard-scanning.mjs?v=3.1.325");
    if (scope.current()) showBuyerPortal(scope);
  }
  function mountBuyerPortal(host) {
    if (!host || !canAccessView("av") || !canAccessView("bloom")) return;
    mountBrainAction(host, "manage-contract-releases", "Contract releases", supplyPlan);
    mountBrainAction(host, "consignee-buyer-portal-mode", "Buyer Portal Preview", buyerPortal);
  }
  async function supplyPlan(scope) {
    const { openSupplyPlan } = await import("./portal-yard-scanning.mjs?v=3.1.325");
    await openSupplyPlan(scope);
  }
  async function scanYard(scope) {
    const { openScanWorkspace } = await import("./portal-yard-scanning.mjs?v=3.1.325");
    openScanWorkspace(scope);
  }
  function mountYardScan(root) {
    if (root.id === "view-docks" && canAccessView("docks")) {
      const header3 = document.getElementById("docks-search-container");
      return mountBrainAction(header3, "dock-barcode-cart-scan", "\u{1F4F7} Scan", scanYard);
    }
    if (root.id !== "view-shipping" || !canAccessView("shipping")) return;
    const host = root.querySelector("[data-dispatch-tools]");
    if (!host) return;
    if (host.dataset.dispatchTools === "pull") mountBrainAction(host, "wave-pulling-dispatch", "Wave Mode", supplyPlan);
    mountBrainAction(host, "dock-barcode-cart-scan", "Scan Tag / Rack", scanYard);
  }

  // src/ui/brain-surface-host.js
  init_vision_preview();
  init_brain_command();

  // src/ui/pipeline-action.js
  var labels2 = {
    drive: "Priority <10d Expiring Photos",
    schedule: "Pipeline forecast \xB7 T\u221298d to T\u22120d",
    aura: "Pipeline and hold risk",
    suspend: "Rank swap locations"
  };
  function mayUsePipeline() {
    const access = globalThis.GncUserRosterAccess?.effectiveCapabilities?.();
    return access?.canPerformAction("sales.view-pipeline-intel") === true && !borrowedHelpPreview() && getBloomscapesFarm() === "10-PH" && !window.__agdataAvKioskState?.active;
  }
  function canDecide() {
    return mayUsePipeline() && globalThis.GncUserRosterAccess.effectiveCapabilities().canPerformAction("sales.approve-brain-feedback");
  }
  function forecastDialog(trigger, mode) {
    const dialog = document.createElement("dialog");
    dialog.className = "gnc-forecast";
    dialog.setAttribute("aria-label", labels2[mode]);
    const head = document.createElement("header");
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.onclick = () => dialog.close();
    head.append(labels2[mode], close);
    const body = document.createElement("div");
    dialog.append(head, body);
    trigger.after(dialog);
    return { dialog, body };
  }
  function startPipelineScope(trigger, mode, options) {
    const { dialog, body } = forecastDialog(trigger, mode);
    const cancel = new AbortController();
    const signal = cancel.signal;
    const owner = getSupabaseReadIdentityScope();
    const actor = nativeAuthProfile?.id;
    const allowed = () => trigger.isConnected && mayUsePipeline() && owner === getSupabaseReadIdentityScope() && actor === nativeAuthProfile?.id;
    const current = () => !signal.aborted && allowed() && dialog.open;
    trigger.closeForecast = () => dialog.close();
    const stop = () => {
      cancel.abort();
      delete trigger.closeForecast;
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    dialog.addEventListener("close", stop, { signal });
    const approval = canDecide();
    const reconcile = () => {
      if (!allowed() || approval !== canDecide()) stop();
    };
    window.addEventListener("agmetric-roster-policy", reconcile, { signal });
    window.addEventListener("bloomscapes-farm-ready", reconcile, { signal });
    dialog.addEventListener("click", (event) => event.stopPropagation());
    dialog.showModal();
    body.textContent = "Reading current forecast\u2026";
    return { item: options.item, order: options.order, mode, body, actor, signal, current, allowed, canDecide, close: stop };
  }
  async function requestPipeline(trigger, mode, options) {
    if (!mayUsePipeline()) return;
    const scope = startPipelineScope(trigger, mode, options);
    try {
      const { showPipeline: showPipeline2 } = await Promise.resolve().then(() => (init_drive_report_builder(), drive_report_builder_exports));
      if (scope.current()) await showPipeline2(scope);
    } catch {
      if (scope.current()) scope.body.textContent = "Forecast unavailable. Close and try again.";
    }
  }
  function mountPipelineAction(host, mode, options = {}) {
    if (!host || !Object.hasOwn(labels2, mode)) return;
    const previous = host.querySelector('[data-pipeline-mode="' + mode + '"]');
    if (!mayUsePipeline() || options.enabled === false || typeof HTMLDialogElement === "undefined" || typeof HTMLDialogElement.prototype.showModal !== "function") {
      previous?.closeForecast?.();
      previous?.remove();
      return;
    }
    if (previous) return;
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.dataset.pipelineMode = mode;
    const owner = getSupabaseReadIdentityScope();
    trigger.pipelineIsCurrent = () => owner === getSupabaseReadIdentityScope();
    trigger.textContent = mode === "schedule" ? "Pipeline Forecast" : labels2[mode];
    if (mode === "schedule") trigger.title = labels2[mode];
    trigger.onclick = (event) => {
      event.stopPropagation();
      if (trigger.pipelineIsCurrent()) void requestPipeline(trigger, mode, options);
    };
    host.append(trigger);
  }
  function reconcilePipelineAccess() {
    for (const trigger of document.querySelectorAll("[data-pipeline-mode]")) {
      if (mayUsePipeline() && trigger.pipelineIsCurrent?.() && !trigger.closest("[hidden],.hidden")) continue;
      trigger.closeForecast?.();
      trigger.remove();
    }
  }

  // src/ui/brain-surface-host.js
  function active(node) {
    return node && !node.closest('[hidden],.hidden,[aria-hidden="true"]');
  }
  function mountFieldTools(root) {
    if (!canAccessView("drive")) return;
    const menu = root.querySelector("[data-bloomscapes-studio] [data-studio-modules]");
    const rail = root.querySelector(".review-list .review-menu");
    if (active(menu)) mountBrainAction(menu, "ingest-lidar-counts", "LiDAR / Drone Counts", reviewCounts);
    if (active(rail)) mountBrainAction(rail, "ai-vision-photo-grading", "AI Vision Assist", reviewDrivePhotos);
  }
  function onReviewEnter(event) {
    if (event.target.dataset?.productionPanel === "review") mountFieldTools(event.target);
  }
  function styleManagerWorkspaces(host) {
    if (!host?.hasAttribute("data-agmetric-manager-hub")) return;
    for (const button2 of host.querySelectorAll(":scope > [data-workspace-action],:scope > [data-brain-action]")) {
      const key = button2.dataset.workspaceAction || button2.dataset.enterpriseGroup || button2.dataset.brainAction;
      const title = button2.textContent.trim();
      if (!button2.classList.contains("department-hub-tile")) {
        const label = document.createElement("span");
        label.className = "manager-module-title";
        label.textContent = title;
        button2.replaceChildren(label);
        button2.insertAdjacentHTML("afterbegin", departmentHubIcon(key, "managers"));
        button2.classList.add("department-hub-tile", "manager-module-card");
      }
      button2.hidden = !managerTextMatchesSearch([title, key, button2.dataset.searchTerms || ""]);
    }
  }
  function renderRoute(root) {
    if (root.id.startsWith("view-")) renderOperationsTabs(root);
    if (root.id === "view-managers") {
      const host = root.querySelector("[data-agmetric-manager-hub],.manager-module-grid");
      mountOperationsActions(host);
      mountEnterpriseActions(host);
      styleManagerWorkspaces(host);
    }
    if (root.id === "view-production" || root.id === "view-grower-inspections") mountFieldTools(root);
    if (root.id === "view-detail") mountDetailActions(root);
    if (root.id === "view-docks" || root.id === "view-shipping") mountYardScan(root);
    if (root.id === "view-av") mountBuyerPortal(root.querySelector(".av-secondary-controls"));
    if (root.id === "global-action-bar") mountBloomActions(root);
  }
  async function reviewDrivePhotos(scope) {
    const { showDriveImages: showDriveImages2 } = await Promise.resolve().then(() => (init_drive_report_builder(), drive_report_builder_exports));
    await showDriveImages2(scope);
  }
  async function reviewCounts(scope) {
    const { showScans: showScans2 } = await Promise.resolve().then(() => (init_drive_report_builder(), drive_report_builder_exports));
    showScans2(scope);
  }
  async function reviewCanopy(scope) {
    const { showVision: showVision2 } = await Promise.resolve().then(() => (init_drive_report_builder(), drive_report_builder_exports));
    await showVision2(scope);
  }
  function detailMetadata(root) {
    const title = root.querySelector("#det-title-row");
    if (!title) return null;
    let tools = title.querySelector("[data-lot-tools]");
    if (!tools) {
      tools = document.createElement("div");
      tools.dataset.lotTools = "";
      tools.append(document.createElement("span"));
      title.append(tools);
    }
    const row3 = activeDetailSourceView === "drive" && activeItem ? resolveCanonicalInventoryRow(activeItem) : null;
    tools.firstElementChild.textContent = row3?.ITEMCODE || row3?.itemcode || "";
    return tools;
  }
  function mountDetailActions(root) {
    const tools = detailMetadata(root);
    if (!tools) return;
    const panels = ["item-detail-photos", "ssn-photo-preview", "na-photo-preview"];
    const allowed = activeDetailSourceView === "drive" && activeItem;
    const area = allowed && panels.map((id) => root.querySelector("#" + id)).find(active);
    mountLotCost(tools);
    mountVisionPreview(root, area, reviewCanopy, tools);
  }
  function mountOrderDraft(host, seed = null) {
    if (!active(host) || !canAccessView("bloom")) return;
    if (!isAuraWidgetAuthorized() && !(globalThis.isAuraRouterProfileCandidate?.() && isAuthenticatedExecutiveUser("use_aura_assistant"))) return;
    const title = seed ? "Load Quote to Bloom" : "Paste / Dictate Order";
    mountBrainAction(host, "aura-action-order-drafter", title, (scope) => draftOrder(scope, seed));
  }
  function mountSalesQuotes({ detail }) {
    const { host, selections } = detail;
    if (!host?.isConnected || !active(host) || !host.closest("#view-smart-moves")) return;
    host.querySelectorAll("[data-sales-quote-target]").forEach((target, index) => {
      if (selections[index]) mountOrderDraft(target, selections[index]);
    });
  }
  function mountBloomActions(root) {
    const tools = root.querySelector("[data-bloom-picker-tools]");
    mountOrderDraft(tools);
    mountBuyerPortal(tools);
  }
  async function draftOrder(scope, seed) {
    if (!isAuraWidgetAuthorized()) await syncAuraWidgetForSession(true);
    if (!scope.current()) return;
    if (!isAuraWidgetAuthorized() || !canAccessView("bloom")) throw Error("Quote drafting needs signed AURA and Bloom access.");
    const { showQuote: showQuote2 } = await Promise.resolve().then(() => (init_drive_report_builder(), drive_report_builder_exports));
    if (scope.current()) await showQuote2(scope, seed);
  }
  async function openRepair(scope, flag = false) {
    const { showHealer: showHealer2 } = await Promise.resolve().then(() => (init_drive_report_builder(), drive_report_builder_exports));
    await showHealer2(scope, flag);
  }
  function renderAura() {
    const content = document.querySelector(".aura-panel .aura-content");
    if (content) mountPipelineAction(content, "aura", { enabled: Boolean(active(content)) });
    if (active(content) && isAuraWidgetAuthorized()) {
      mountBrainAction(content, "manage-autonomous-healer", "Flag Issue", (scope) => openRepair(scope, true), "flag");
      mountAuraCommands(content);
      mountOrderDraft(content);
    }
  }
  function renderActive() {
    const view = document.body.dataset.currentView;
    const root = document.getElementById("view-" + view);
    const bar = document.getElementById("global-action-bar");
    if (active(root)) renderRoute(root);
    if (active(bar)) renderRoute(bar);
  }
  function refreshActiveGrants() {
    reconcilePipelineAccess();
    reconcileBrainActions();
    renderActive();
    renderAura();
  }
  function subscribeBrainSurfaces() {
    let frame = 0;
    function schedule() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        renderActive();
      });
    }
    window.addEventListener("pagehide", (event) => {
      if (event.persisted) return;
      cancelAnimationFrame(frame);
    });
    window.addEventListener("agmetric-surface-ready", schedule);
    document.addEventListener("production-panel-enter", onReviewEnter, true);
    window.addEventListener("agmetric-aura-panel", renderAura);
    window.addEventListener("agmetric-sales-quotes", mountSalesQuotes);
    window.addEventListener("agmetric-bloom-picker", () => {
      const root = document.getElementById("global-action-bar");
      if (active(root)) mountBloomActions(root);
    });
    window.addEventListener("agmetric-roster-policy", refreshActiveGrants);
    window.addEventListener("bloomscapes-farm-ready", refreshActiveGrants);
    schedule();
  }
  function mountAuraCommands(host) {
    mountBrainAction(host, "manage-autonomous-healer", "Autonomous Healer", openRepair);
  }
  function clearShortcuts(host) {
    for (const node of host.querySelectorAll(":scope > [data-brain-action],:scope > [data-workspace-action]")) {
      node.closePanel?.();
      node.remove();
    }
  }
  var homeParents = /* @__PURE__ */ new WeakMap();
  function mountHomeShortcuts(grid, grants) {
    const ready = active(grid) && typeof canAccessView === "function" && typeof getSupabaseReadIdentityScope === "function";
    const key = ready ? [getSupabaseReadIdentityScope(), ...[...grants].sort()].join("|") : "";
    if (homeParents.get(grid) !== key) clearShortcuts(grid);
    else reconcileBrainActions(grid);
    homeParents.set(grid, key);
    if (!ready) return;
    mountOperationsActions(grid);
    if (grants.has("managers")) mountEnterpriseActions(grid);
  }

  // src/ui/granted-controls.js
  function parkControl(node, name, replacement) {
    if (!node?.parentNode) return;
    const slot = node.ownerDocument.createElement("template");
    slot.dataset.permissionSlot = name;
    node.replaceWith(slot);
    slot.content.append(node);
    if (replacement) {
      slot.after(replacement);
      slot.summary = replacement;
    }
  }
  function restoreControls(root, name) {
    for (const slot of root?.querySelectorAll('template[data-permission-slot="' + name + '"]') ?? []) {
      slot.summary?.remove();
      slot.replaceWith(slot.content);
    }
  }
  function renderGrantedShell(doc, access, baseline) {
    restoreControls(doc, "shell");
    if (!access) return;
    const bloom = access.canAccessView("bloom", baseline.bloom) ?? baseline.bloom;
    const sync = access.canPerformAction("managers.run-script", baseline.sync);
    const reports = access.canPerformAction("drive.reassign-eval", baseline.reports);
    const choices = [
      ["footer-cart-btn", bloom],
      ["drawer-bloom-picker-btn", bloom],
      ["drawer-manual-sync", sync],
      ["drawer-force-sync-btn", sync],
      ["docks-filter-controls", baseline.operator],
      ["drive-report-filter", reports],
      ["drive-report-assigned", reports]
    ];
    for (const [id, allowed] of choices) {
      const node = doc.getElementById(id);
      if (!allowed) parkControl(node, "shell");
      else if (node && id === "footer-cart-btn") node.classList.remove("hidden");
    }
  }
  var captions = { spec: "Spec", caliper: "Caliper", match: "Loc match", pick: "Pick note", "av-note": "AV note", comments: "Comments" };
  function fieldSummary(input, field3) {
    const value = input.value.trim();
    if (!value) return null;
    const summary = input.ownerDocument.createElement("p");
    summary.textContent = captions[field3] + " \xB7 " + value;
    summary.style.cssText = "margin:8px 0;overflow-wrap:anywhere;white-space:pre-wrap";
    return summary;
  }
  function fieldGroup(input, field3) {
    const group2 = input.closest('[id$="-wrap"],[id$="-container-caliper"]');
    if (group2 && group2.querySelectorAll("input,textarea").length === 1) return group2;
    if (field3 === "av-note" && input.parentElement.parentElement.querySelectorAll("input,textarea").length === 1) return input.parentElement.parentElement;
    return input.parentElement;
  }
  function prepareGrantedDetail(root) {
    restoreControls(root, "detail");
  }
  function renderGrantedDetail(root, access, source, prefix, editable) {
    if (!root || !access) return;
    for (const bar of root.querySelectorAll(".protected-edit-bar")) {
      if (!bar.querySelector("button,.completed-row-badge")) bar.remove();
    }
    if (!prefix) return;
    const module = source === "av" ? "av" : prefix === "req-" ? "request" : prefix === "dock-" ? "docks" : "drive";
    for (const field3 of Object.keys(captions)) {
      const input = root.querySelector("#" + prefix + field3);
      if (!input || editable && access.canEditField(module, field3, true)) continue;
      parkControl(fieldGroup(input, field3), "detail", fieldSummary(input, field3));
    }
    const camera = root.querySelector("#camera-btn-" + prefix.slice(0, -1));
    if (!editable || !access.canPerformAction(module + ".upload-photos", true)) {
      parkControl(camera?.parentElement?.children.length === 1 ? camera.parentElement : camera, "detail");
    }
    const action4 = module === "request" ? "complete-claim" : "mark-done";
    if (!editable || !access.canPerformAction(module + "." + action4, true)) {
      parkControl(root.querySelector("#" + prefix + "btn-save-complete"), "detail");
    }
    if (!access.canPerformAction(module + ".upload-photos", editable)) parkControl(root.querySelector("#task-detail-camera-quick"), "detail");
    if (!access.canPerformAction(module + ".edit-evaluation", editable)) parkControl(root.querySelector("#global-inputs-container"), "detail");
  }

  // src/core/request-rep-access-guard.js
  function rosterRequestRepDecision(policy, actor, rep, creation = false) {
    if (!policy || typeof policy !== "object") return void 0;
    if (!creation && policy.view_all === true || creation && !Object.hasOwn(policy, "reps")) return true;
    const normalize = (value) => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const name = normalize(rep);
    if (!name) return void 0;
    const reps = policy.reps || {};
    if (Object.hasOwn(reps, name)) return reps[name] === true;
    return name === normalize(actor);
  }
  function currentRosterRequestPolicy(username) {
    return globalThis.GncUserRosterAccess?.rosterRequestRepPolicy?.(username) || null;
  }
  function pendingRequestRepVisible(row3, policy, username) {
    const rep = row3.request_selected_rep_username || row3.request_selected_rep_display || row3.requested_by;
    return rosterRequestRepDecision(policy, username, rep) !== false;
  }
  function signedRosterRequestPolicy(row3, username) {
    if (row3?.username !== username || !row3.is_active || ["super-admin", "admin", "administrator", "manager"].includes(row3.role) || ["dylan_collyge", "megan_kelly"].includes(username)) return null;
    return row3.request_rep_policy ? { view_all: row3.request_rep_default_view_all === true, ...row3.request_rep_policy } : null;
  }
  function currentPendingRequestRepVisible(row3, actor) {
    return pendingRequestRepVisible(row3, currentRosterRequestPolicy(actor), actor);
  }
  function currentRequestCreationRepAllowed(rep, actor) {
    return rosterRequestRepDecision(currentRosterRequestPolicy(actor), actor, rep, true) !== false;
  }

  // src/ui/virtual-card-window.js
  var maxCards = 36;
  var routeModules = /* @__PURE__ */ new Map([
    ["historical-requests", "historical-requests.js"],
    ["request-history", "historical-requests.js"],
    ["assigned-items", "assigned-items-table.js"],
    ["assigned-items-export", "assigned-items-table.js"],
    ["eval-reports-2", "bundles/shared-A4OA1p7t.js"],
    ["grower-inspections", "grower-workspace.mjs"]
  ]);
  var displayRoutes = /* @__PURE__ */ new Set(["drive", "av", "request", "docks", "inventory", "access-control"]);
  var boundDocuments = /* @__PURE__ */ new WeakSet();
  function warmModule(doc, file, prefetched) {
    const env = doc.defaultView;
    if (!file || prefetched.has(file) || env.navigator.connection?.saveData) return;
    const version = env.__APP_SHELL_VERSION__ || doc.querySelector('script[src*="agmetric-home-grid.js?"]')?.src;
    if (!version) return;
    const release = version.includes("?") ? new URL(version).searchParams.get("v") : version;
    if (!/^\d+\.\d+\.\d+$/.test(release)) return;
    const url = new URL("./assets/" + file, doc.baseURI);
    if (url.origin !== doc.location.origin) return;
    if (file !== "bundles/shared-A4OA1p7t.js") url.searchParams.set("v", release);
    if (file === "grower-workspace.mjs") {
      const owner = doc.querySelector('script[src*="/prod-shadow-transport.js"]');
      if (!owner) return;
      url.search = new URL(owner.src).search;
    }
    const link = doc.createElement("link");
    link.rel = "modulepreload";
    link.referrerPolicy = "no-referrer";
    link.href = url.href;
    link.addEventListener("error", () => {
      prefetched.delete(file);
      link.remove();
    }, { once: true });
    prefetched.add(file);
    doc.head.append(link);
  }
  function prewarmLogin(doc) {
    const link = doc.querySelector('link[rel="preconnect"][crossorigin][href$=".supabase.co"]');
    if (!link || link.dataset.loginWarm) return;
    link.dataset.loginWarm = "true";
    doc.head.append(link);
  }
  function installCardIntent(doc) {
    if (!doc?.documentElement?.hasAttribute("data-agmetric-shadow") || boundDocuments.has(doc)) return;
    boundDocuments.add(doc);
    const prefetched = /* @__PURE__ */ new Set();
    let lastRoute = "";
    let at = -Infinity;
    function anticipate(event) {
      if (doc.hidden || event.button > 0 || event.isPrimary === false) return;
      if (event.target.id === "username-input") return prewarmLogin(doc);
      const tile = event.target.closest?.("[data-home-module-view],[data-manager-module],[data-manager-table-card],[data-table-select]");
      if (!tile || tile.closest('[hidden],[disabled],[aria-disabled="true"],[aria-hidden="true"],.hidden')) return;
      const route = tile.dataset.homeModuleView || tile.dataset.managerModule || tile.dataset.managerTableCard || tile.dataset.tableSelect;
      if (route === lastRoute && event.timeStamp - at < 400) return;
      lastRoute = route;
      at = event.timeStamp;
      if (displayRoutes.has(route)) doc.defaultView.GncEnterpriseShellPoll?.prime?.();
      warmModule(doc, routeModules.get(route), prefetched);
    }
    for (const type of ["pointerdown", "touchstart", "focusin"]) {
      doc.addEventListener(type, anticipate, { passive: true, capture: true });
    }
  }
  var rosterSearchIndex = /* @__PURE__ */ new WeakMap();
  function rosterSearchToken(user, roleLabel) {
    const { cell_phone, work_phone, home_phone, extension, email, department: department2, job_title, salesrepid, fax } = user.contact || {};
    const phones = [cell_phone, work_phone, home_phone].map((value) => String(value || "").replace(/[^\d]/g, ""));
    const token = [
      user.username,
      user.display_name,
      roleLabel(user.role),
      ...user.effective_farms,
      cell_phone,
      work_phone,
      home_phone,
      extension,
      email,
      department2,
      user.contact?.department_number,
      user.reports_to,
      job_title,
      salesrepid,
      fax,
      ...phones
    ].join(" ").toLowerCase();
    rosterSearchIndex.set(user, token);
    return token;
  }
  function indexRosterSearch(users, roleLabel) {
    const byId = /* @__PURE__ */ new Map();
    for (const user of users) {
      const prior = byId.get(user.roster_id);
      if (prior && prior.username !== user.username) throw Error("Roster identity changed. Refresh the roster.");
      if (!prior || Number(user.revision) >= Number(prior.revision)) byId.set(user.roster_id, user);
    }
    const names = /* @__PURE__ */ new Set();
    for (const user of byId.values()) {
      const name = user.username.trim().toLowerCase();
      if (!name || names.has(name)) throw Error("Ambiguous roster account. Refresh the roster.");
      names.add(name);
      rosterSearchToken(user, roleLabel);
    }
    if (byId.size !== users.length) users.splice(0, users.length, ...byId.values());
  }
  function visibleRosterUsers(state, roleLabel) {
    const { search, roles, farms, statuses } = state.filters;
    const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const words = terms.map((term) => term.replace(/^@/, ""));
    return state.users.filter((user) => (!roles.value || roles.value === user.role) && (!farms.value || user.effective_farms.includes(farms.value)) && (!statuses.value || user.is_active === (statuses.value === "active")) && words.every((term) => (rosterSearchIndex.get(user) ?? rosterSearchToken(user, roleLabel)).includes(term)));
  }
  function rosterRange(layout2, limit) {
    const { heights, scrollRoot, columns: columns2, rows: rows2, baseOffset, stickBottom } = layout2;
    const restore = layout2.options.restoreIndex;
    if (restore >= 0) {
      const band = Math.floor(restore / columns2);
      const distance = heights.sum(band) + baseOffset;
      const offset = layout2.options.origin;
      const outside = offset > distance + scrollRoot.clientHeight || offset + scrollRoot.clientHeight <= distance;
      layout2.setScroll(outside ? distance : offset);
      layout2.options.restoreIndex = -1;
    }
    const capacity = Math.max(1, Math.floor((maxCards - Number(limit < 50)) / columns2));
    const top = Math.max(0, scrollRoot.scrollTop - baseOffset);
    const anchor = heights.at(top);
    const bottom = stickBottom ? heights.count - 1 : heights.at(top + scrollRoot.clientHeight);
    const first = Math.max(0, Math.min(heights.count - capacity, Math.max(anchor - 3, bottom - capacity + 1)));
    return { start: first * columns2, end: Math.min(rows2.length, (first + capacity) * columns2) };
  }
  function placeRosterEntry(state, node, row3, index, count2, render) {
    node.append(...render(row3).childNodes);
    node.setAttribute("aria-posinset", String(index + 1));
    node.setAttribute("aria-setsize", String(count2));
    node.style.setProperty("contain-intrinsic-size", "auto 84px", "important");
    if (state.restoreId !== row3.roster_id) return;
    node.querySelector("button")?.focus({ preventScroll: true });
    state.restoreId = null;
  }
  function renderRosterWindow(state, rows2, render) {
    const { list, doc, current } = state;
    const cards = doc.defaultView?.GncCardWindow;
    if (rows2.length <= maxCards || !cards) {
      cards?.destroy(list);
      state.restoreId = null;
      list.replaceChildren(...rows2.map(render));
      list.dataset.rosterTotal = String(rows2.length);
      return;
    }
    list.dataset.rosterTotal = String(rows2.length);
    const restoreIndex = state.restoreId == null ? -1 : rows2.findIndex((row3) => row3.roster_id === state.restoreId);
    if (restoreIndex < 0) state.restoreId = null;
    cards.mount(list, {
      restoreIndex,
      origin: state.listOrigin,
      rows: rows2,
      scope: state.username,
      estimatedHeight: 275,
      initialRows: 4,
      readRange: rosterRange,
      isCurrent: () => current() && !list.hidden,
      renderRow: () => "<li></li>",
      onMount: (node, row3, index) => placeRosterEntry(state, node, row3, index, rows2.length, render)
    });
  }

  // src/ui/module-permission-taxonomy.js
  var ROSTER_FARMS = Object.freeze({
    "10-PH": "Park Hill, OK",
    "20-TX": "El Campo, TX",
    "40-NC": "Tarboro, NC",
    "60-HL": "HL, OK (Farm 60)"
  });
  var ROSTER_MODULES = Object.freeze(Object.fromEntries(Object.entries(rosterModules).map(([key, [section, label, features]]) => [key, Object.freeze({ section, label, features: Object.freeze(features) })])));
  var repModules = Object.freeze(Object.fromEntries(Object.keys(ROSTER_MODULES).map((key) => [key, ["drive", "av", "historical-requests", "docks"].includes(key)])));
  var repGrants = /* @__PURE__ */ new Set([
    "drive.item-detail",
    "drive.create-request",
    "av.photo-gallery",
    "av.flyer-folders",
    "av.create-request",
    "historical-requests.archive",
    "historical-requests.request-evidence",
    "docks.browse",
    "docks.approve-location"
  ]);
  var repFeatures = Object.freeze(Object.fromEntries(Object.entries(ROSTER_MODULES).flatMap(([module, definition]) => Object.keys(definition.features).map((feature) => module + "." + feature)).map((key) => [key, repGrants.has(key)])));
  var orgRoleGrants = Object.freeze({
    vp: [
      "drive.item-detail",
      "av.photo-gallery",
      "historical-requests.archive",
      "sales.sales-office",
      "smart-moves.overview",
      "messages.inbox",
      "messages.send",
      "walkie.inbox",
      "walkie.transmit"
    ],
    foreman: [
      "studio.jobs",
      "studio.submit-work",
      "block-walks.walk-toggles",
      "department-field-tagging.browse",
      "department-field-tagging.mark-tagged",
      "time-cards.view",
      "time-cards.edit",
      "borrowed-work.view",
      "borrowed-work.request"
    ],
    "crew-lead": ["studio.jobs", "studio.submit-work", "time-cards.view", "time-cards.edit", "walkie.inbox", "walkie.transmit"],
    crew: ["studio.jobs", "time-cards.view", "time-cards.edit"]
  });
  function rosterRoleTier(role) {
    const tiers = { "super-admin": 0, vp: 1, admin: 1, administrator: 1, manager: 2, foreman: 4, "crew-lead": 5, crew: 6 };
    return Object.hasOwn(tiers, role) ? tiers[role] : 3;
  }
  function newRosterRole(role, farm) {
    const grants = Object.hasOwn(orgRoleGrants, role) ? orgRoleGrants[role] : [];
    const active3 = new Set(grants.map((key) => key.split(".")[0]));
    return {
      role,
      revision: null,
      farm_toggles: { [farm]: true },
      module_toggles: Object.fromEntries(Object.keys(ROSTER_MODULES).map((key) => [key, active3.has(key)])),
      sub_feature_toggles: Object.fromEntries(grants.map((key) => [key, true]))
    };
  }
  function rosterRoleKey(role) {
    return /^(?:rep|sales(?:[-_ ]?rep)?)$/i.test(String(role).trim()) ? "rep" : role;
  }
  function rosterRoleLabel(role) {
    const labels3 = { rep: "Sales Rep (rep)", vp: "VP", foreman: "Foreman", "crew-lead": "Crew Lead", crew: "Crew" };
    const key = rosterRoleKey(role);
    return Object.hasOwn(labels3, key) ? labels3[key] : role;
  }
  function rosterRoleDefaults(row3) {
    if (rosterRoleKey(row3.role) !== "rep") return row3;
    return {
      ...row3,
      role: "rep",
      module_toggles: row3.module_toggles ?? repModules,
      sub_feature_toggles: row3.sub_feature_toggles ?? repFeatures
    };
  }
  function rosterUserPolicy(row3) {
    if (rosterRoleKey(row3.role) !== "rep") return row3;
    if (Number.isSafeInteger(row3.roster_id)) return { ...row3, role: "rep" };
    return {
      ...row3,
      role: "rep",
      effective_modules: restrictRosterFlags(repModules, row3.effective_modules),
      effective_sub_features: restrictRosterFlags(repFeatures, row3.effective_sub_features),
      request_rep_default_view_all: false,
      request_rep_policy: { ...row3.request_rep_policy, view_all: false }
    };
  }
  function restrictRosterFlags(defaults, grants) {
    return Object.fromEntries(Object.entries(defaults).map(([key, allowed]) => [key, allowed && grants?.[key] === true]));
  }
  function rosterModuleKey(route) {
    const aliases3 = {
      "push-to-talk": "walkie",
      "communication": "walkie",
      "field-work-studio": "studio",
      "sales-office": "sales",
      "request-history": "historical-requests",
      "queue-pending": "request",
      "queue-suspend": "request"
    };
    return Object.hasOwn(aliases3, route) ? aliases3[route] : route;
  }
  function pickRosterPolicy(row3) {
    const {
      record_type,
      roster_id,
      username,
      role,
      is_active,
      effective_farms,
      effective_modules,
      effective_sub_features,
      tier_level,
      reports_to,
      manage_roster,
      request_rep_policy,
      request_rep_default_view_all
    } = row3;
    return rosterUserPolicy({
      record_type,
      roster_id,
      username,
      role,
      is_active,
      effective_farms,
      effective_modules,
      effective_sub_features,
      tier_level,
      reports_to,
      manage_roster,
      request_rep_policy,
      request_rep_default_view_all
    });
  }
  function isActiveRosterUser(row3) {
    return row3?.record_type === "USER" && row3.is_active === true;
  }
  function hasGrantedFlag(flags, key) {
    return !!flags && Object.hasOwn(flags, key) && flags[key] === true;
  }
  function canAccessFarm(row3, code) {
    return isActiveRosterUser(row3) && Object.hasOwn(ROSTER_FARMS, code) && Array.isArray(row3.effective_farms) && row3.effective_farms.includes(code);
  }
  function canAccessModule(row3, module) {
    return isActiveRosterUser(row3) && Object.hasOwn(ROSTER_MODULES, module) && hasGrantedFlag(row3.effective_modules, module);
  }
  function canAccessSubFeature(row3, module, feature) {
    return canAccessModule(row3, module) && Object.hasOwn(ROSTER_MODULES[module].features, feature) && hasGrantedFlag(row3.effective_sub_features, module + "." + feature);
  }
  var rosterSubviewKeys = {
    request: { "suspend-tag": "suspend", request: "requests", requests: "requests", consolidation: "consolidation" },
    managers: { "access-control": "roster", "user-role-access": "roster", "runtime-watchdog": "watchdog" },
    shipping: { "drill-dock-setup": "dock-setup", "drill-order-pulling": "order-pulling", truckLoading: "loading" },
    tagging: { "Tag Room": "tag-room", "Dock Tagging": "dock-tagging" },
    traffic: { "Dock Status": "dock-status" }
  };
  function getRosterSubviewFeature(view, key) {
    const choices = rosterSubviewKeys[view];
    return choices && Object.hasOwn(choices, key) ? choices[key] : key;
  }

  // src/views/user-module-toggle-inspector.js
  function rosterElement(doc, tag, text = "") {
    const element2 = doc.createElement(tag);
    if (text) element2.textContent = text;
    return element2;
  }
  function rosterButton(doc, title, action4) {
    const button2 = rosterElement(doc, "button", title);
    button2.type = "button";
    button2.addEventListener("click", action4);
    return button2;
  }
  function rosterToggle(doc, label, checked, mode, onChange) {
    const control2 = rosterElement(doc, "label");
    control2.className = "roster-switch";
    const input = rosterElement(doc, "input");
    input.type = "checkbox";
    input.setAttribute("role", "switch");
    input.setAttribute("aria-label", label);
    input.checked = checked;
    input.addEventListener("change", () => onChange(input.checked));
    const track2 = rosterElement(doc, "span");
    track2.className = "roster-switch-track";
    track2.setAttribute("aria-hidden", "true");
    control2.append(input, track2, rosterElement(doc, "span", label));
    if (mode) control2.append(rosterElement(doc, "small", mode));
    return control2;
  }
  function inspectorGrant(fields2, key) {
    const local = fields2.overrides;
    return Object.hasOwn(local, key) ? local[key] === true : fields2.baseline[key] === true;
  }
  function inspectorMode(fields2, key) {
    if (fields2.roleMode) return "";
    if (!Object.hasOwn(fields2.overrides, key)) return "Role Default";
    return fields2.overrides[key] ? "+ Extra Grant" : "\u2212 Turned Off";
  }
  function changeRosterFlag(context, field3, key, value) {
    context.save({ [field3]: { ...context.values[field3], [key]: value } });
  }
  function farmOptions(doc, farms, current) {
    const chooser = rosterElement(doc, "select");
    chooser.setAttribute("aria-label", "Primary farm");
    for (const farm of farms) {
      const option = rosterElement(doc, "option", farm);
      option.value = farm;
      chooser.append(option);
    }
    chooser.value = current;
    return chooser;
  }
  function renderRosterFarmInspector(context) {
    const { doc, values, fields: fields2, save, roleMode } = context;
    const group2 = rosterElement(doc, "section");
    group2.className = "roster-farm-toggles";
    group2.append(rosterElement(doc, "h3", "Farm access"));
    const farms = Object.keys(ROSTER_FARMS);
    for (const key of farms) {
      const change = (value) => save(rosterFarmChange(context, key, value));
      group2.append(rosterToggle(
        doc,
        key + " \xB7 " + ROSTER_FARMS[key],
        inspectorGrant(fields2.farms, key),
        inspectorMode(fields2.farms, key),
        change
      ));
    }
    if (roleMode) return group2;
    const label = rosterElement(doc, "label", "Primary farm");
    const chooser = farmOptions(doc, farms.filter((farm) => inspectorGrant(fields2.farms, farm)), values.primary_farm);
    chooser.addEventListener("change", () => save({ primary_farm: chooser.value }));
    label.append(chooser);
    group2.append(label);
    return group2;
  }
  function rosterFarmChange({ values, fields: fields2, roleMode }, key, value) {
    const farms = { ...fields2.farms.overrides, [key]: value };
    if (roleMode) return { farm_toggles: farms };
    const effective = { ...fields2.farms.baseline, ...farms };
    const primary = effective[values.primary_farm] ? values.primary_farm : Object.keys(ROSTER_FARMS).find((farm) => effective[farm]);
    return { user_farm_overrides: farms, primary_farm: primary };
  }
  var globalTools = {
    "managers.aura": "AURA (Voice & Analytics Assistant)",
    "managers.bloom-picker": "Bloom Picker",
    walkie: "Push to Talk",
    "request.view-all-requests": "View All Requests",
    "drive.edit-any-row": "Edit Any Row"
  };
  function renderShellTools(context) {
    const { doc, fields: fields2, roleMode, values, scope } = context;
    const group2 = rosterElement(doc, "section");
    group2.className = "roster-global-tools";
    group2.append(rosterElement(doc, "h3", "Global Shell & Assistant Access"));
    for (const [key, label] of Object.entries(globalTools)) {
      const module = key === "walkie";
      const field3 = module ? fields2.modules : fields2.features;
      const name = module ? "module" : "sub_feature";
      const patch = roleMode ? name + "_toggles" : "user_" + name + "_overrides";
      const forced = key === "managers.aura" && ["super-admin", "admin"].includes(values.role);
      const explicit = key === "request.view-all-requests" && !roleMode ? values.request_rep_policy?.view_all : void 0;
      const enabled = forced || (explicit ?? inspectorGrant(field3, key));
      const change = (value) => changeRosterFlag(context, patch, key, value);
      const control2 = rosterToggle(doc, label, enabled, forced ? "Admin" : inspectorMode(field3, key), change);
      control2.querySelector("input").disabled = forced || !scope.canToggle(module ? "module" : "feature", key);
      group2.append(control2);
    }
    return group2;
  }
  function expansionActions(doc, host) {
    const actions = rosterElement(doc, "div");
    actions.className = "roster-actions";
    const expand = (open) => {
      for (const item of host.closest("fieldset").querySelectorAll("details:not([hidden])")) item.open = open;
    };
    actions.append(rosterButton(doc, "Expand All", () => expand(true)), rosterButton(doc, "Collapse All", () => expand(false)));
    return actions;
  }
  function renderRosterModuleDetails(context, key, module) {
    const { doc, fields: fields2, roleMode, openModules } = context;
    const details = rosterElement(doc, "details");
    details.open = openModules.has(key);
    details.addEventListener("toggle", () => details.open ? openModules.add(key) : openModules.delete(key));
    details.append(rosterElement(doc, "summary", "Views and actions \xB7 " + module.label));
    for (const [feature, label] of Object.entries(module.features)) {
      const subkey = key + "." + feature;
      const chief = !roleMode && context.values.username === "dylan_collyge" && ["sales.view-pricing-intel", "managers.inquiry-coverage"].includes(subkey);
      const defaultOn = !roleMode && context.values.username === "dylan_collyge" && isOwnerDefaultAction(subkey) && !Object.hasOwn(fields2.features.overrides, subkey) && !Object.hasOwn(fields2.features.baseline, subkey);
      const enabled = chief || defaultOn || inspectorGrant(fields2.features, subkey);
      const control2 = rosterToggle(
        doc,
        label,
        enabled,
        chief ? "Super-Admin" : inspectorMode(fields2.features, subkey),
        (value) => changeRosterFlag(context, roleMode ? "sub_feature_toggles" : "user_sub_feature_overrides", subkey, value)
      );
      control2.querySelector("input").disabled = chief || !context.scope.canToggle("feature", subkey);
      details.append(control2);
    }
    return details;
  }
  function renderRosterPermissionInspector(doc, model) {
    const { baseline, values, roleMode } = model;
    const field3 = (key, roleKey) => ({
      roleMode,
      baseline: baseline?.[roleKey] || {},
      overrides: values[roleMode ? roleKey : key] || {}
    });
    const fields2 = {
      farms: field3("user_farm_overrides", "farm_toggles"),
      modules: field3("user_module_overrides", "module_toggles"),
      features: field3("user_sub_feature_overrides", "sub_feature_toggles")
    };
    const context = { doc, ...model, fields: fields2 };
    const host = rosterElement(doc, "div");
    host.className = "roster-permission-inspector";
    host.append(renderShellTools(context), renderRosterFarmInspector(context), rosterElement(doc, "h3", "Modules"), expansionActions(doc, host));
    for (const [key, module] of Object.entries(ROSTER_MODULES)) {
      const row3 = rosterElement(doc, "section");
      row3.className = "roster-module";
      const change = (value) => changeRosterFlag(context, roleMode ? "module_toggles" : "user_module_overrides", key, value);
      if (key !== "walkie") row3.append(rosterToggle(
        doc,
        module.label,
        inspectorGrant(fields2.modules, key),
        inspectorMode(fields2.modules, key),
        change
      ));
      row3.append(renderRosterModuleDetails(context, key, module));
      host.append(row3);
    }
    return host;
  }

  // src/core/org-tree-access-ceiling.js
  var titles = ["Super-Admin", "VP", "Manager", "Supervisor", "Foreman", "Crew Lead", "Crew"];
  function rosterTierTitle(user) {
    const tier = user.tier_level ?? rosterRoleTier(user.role);
    return "Tier " + tier + " " + titles[tier];
  }
  function rosterPerson(row3) {
    if (!Object.hasOwn(row3, "farm")) return rosterUserPolicy(row3);
    const {
      name,
      farm,
      farm_number,
      phone,
      record_type,
      roster_id,
      username,
      role,
      is_active,
      tier_level,
      reports_to,
      assigned_item_count,
      manage_roster,
      effective_farms,
      effective_modules,
      effective_sub_features,
      user_farm_overrides,
      user_module_overrides,
      user_sub_feature_overrides,
      revision,
      request_rep_policy,
      request_rep_default_view_all,
      ...fields2
    } = row3;
    return rosterUserPolicy({
      record_type,
      roster_id,
      username,
      role,
      is_active,
      display_name: name,
      primary_farm: farm,
      farm_number,
      tier_level,
      reports_to,
      assigned_item_count,
      manage_roster,
      effective_farms,
      effective_modules,
      effective_sub_features,
      user_farm_overrides,
      user_module_overrides,
      user_sub_feature_overrides,
      revision,
      request_rep_policy,
      request_rep_default_view_all,
      contact: { ...fields2, work_phone: phone }
    });
  }
  function isChief(actor) {
    return actor?.is_active === true && actor.username === "dylan_collyge" && actor.role === "super-admin" && actor.roster_id === 1 && actor.tier_level === 0;
  }
  function isReport(actor, target, people) {
    if (!actor?.is_active || !actor.manage_roster || actor.tier_level < 1) return false;
    let member = target;
    for (let level = 6; level > 0 && member?.reports_to; level--) {
      const parent = people.get(member.reports_to);
      if (!parent || !(member.tier_level > parent.tier_level)) return false;
      if (parent === actor) return true;
      member = parent;
    }
    return false;
  }
  function hasToggle(actor, kind, key) {
    if (kind === "farm") return canAccessFarm(actor, key);
    if (kind === "module") return canAccessModule(actor, key);
    const [module, feature] = key.split(".");
    return kind === "feature" && canAccessSubFeature(actor, module, feature);
  }
  function rosterCeiling(users, username) {
    const people = new Map(users.map((row3) => [row3.username, row3]));
    const actor = people.get(username);
    const chief = isChief(actor);
    const authorized = actor?.is_active && actor.manage_roster && actor.tier_level > 0;
    const manages = (target) => !!target && (chief || isReport(actor, people.get(target.username), people));
    const canEdit = (target) => manages(target) && actor.username !== target.username && people.get(target.username)?.roster_id === target.roster_id && !["dylan_collyge", "megan_kelly"].includes(target.username);
    const canRole = (role) => role !== "super-admin" && (chief || Boolean(authorized && rosterRoleTier(role) > actor.tier_level));
    const canToggle = (kind, key) => chief || Boolean(authorized && hasToggle(actor, kind, key));
    const canLead = (target, boss) => canEdit(target) && !!boss && boss.username !== target.username && (boss.username === actor.username || manages(boss)) && boss.tier_level < target.tier_level;
    return { actor, chief, canEdit, canRole, canToggle, canLead, manages };
  }
  function rosterCommandContext(policy, user) {
    if (!policy?.previewReady) throw Error("Reopen the roster to verify your account.");
    const users = [...policy.users.values()];
    const scope = rosterCeiling(users, policy.username);
    if (user && !scope.canEdit(user)) throw Error("This account is outside your reporting chain.");
    return { users, roles: [...policy.roles.values()], username: policy.username, scope };
  }
  function enabledAboveCeiling(kind, before, after, scope) {
    return Object.keys(after).some((key) => after[key] === true && before[key] !== true && !scope.canToggle(kind, key));
  }
  function checkGrantChanges(user, draft, base, scope) {
    const changed = base.role !== user.role;
    const farms = Object.fromEntries(user.effective_farms.map((farm) => [farm, true]));
    const effective = { ...base.farm_toggles, ...draft.user_farm_overrides };
    const rep = rosterRoleKey(draft.role) === "rep";
    const modules = rep ? base.module_toggles : { ...base.module_toggles, ...draft.user_module_overrides };
    const features = rep ? base.sub_feature_toggles : { ...base.sub_feature_toggles, ...draft.user_sub_feature_overrides };
    const before = Object.fromEntries(Object.entries(user.effective_sub_features).filter(([key]) => {
      const [module] = key.split(".");
      return !modules[module] || user.effective_modules[module] === true;
    }));
    if (!Object.hasOwn(ROSTER_FARMS, draft.primary_farm) || !effective[draft.primary_farm] || user.primary_farm !== draft.primary_farm && !scope.canToggle("farm", draft.primary_farm) || enabledAboveCeiling("farm", changed ? {} : farms, effective, scope) || enabledAboveCeiling("module", changed ? {} : user.effective_modules, modules, scope) || enabledAboveCeiling("feature", changed ? {} : before, features, scope)) {
      throw Error("Choose only farms, modules and subviews you can grant.");
    }
  }
  function rosterEditContact(context, user, draft) {
    const { users, roles, scope } = context;
    const base = roles.find((row3) => row3.role === rosterRoleKey(draft.role));
    if (!base || !scope.canEdit(user) || draft.role !== user.role && !scope.canRole(draft.role)) {
      throw Error("This user or role is outside your reporting chain.");
    }
    const { department: department2, ...contact } = draft.contact || {};
    if (department2 !== void 0) contact.department_name = department2;
    if (["10", "20", "40", "60"].includes(contact.department_number?.trim())) throw Error("Enter a department number separate from Farm.");
    const nextTier = base.role === user.role ? user.tier_level : rosterRoleTier(base.role);
    const leader = Object.hasOwn(contact, "reports_to") ? contact.reports_to || null : user.reports_to;
    if (leader !== user.reports_to || leader && nextTier !== user.tier_level) {
      const boss = users.find((row3) => row3.username === leader);
      if (!(scope.chief && !leader) && !scope.canLead({ ...user, tier_level: nextTier }, boss)) {
        throw Error("Choose a higher-tier supervisor in your team.");
      }
    }
    if (!scope.chief) checkGrantChanges(user, draft, base, scope);
    return contact;
  }

  // src/views/user-roster-org-tree-view.js
  var unassigned = "Unassigned Reports-To";
  function rosterViewTabs(state) {
    const tabs = rosterElement(state.doc, "div");
    tabs.className = "roster-tabs";
    tabs.setAttribute("aria-label", "Roster views");
    const modes = [["users", "Individual Users"], ["tree", "Org Tree"], ["roles", "Role Auto-Config"]];
    state.tabs = modes.map(([mode, label]) => {
      const tab = rosterButton(state.doc, label, () => {
        state.mode = mode;
        state.treePath = [];
        state.openModules.clear();
        state.paint();
        state.list.scrollTop = 0;
        globalThis.updateGlobalBackButton?.();
      });
      if (mode !== "tree") {
        tab.setAttribute("aria-label", label);
        tab.textContent = mode === "users" ? "Change By User" : "Change By Role";
      }
      tabs.append(tab);
      return [mode, tab];
    });
    return tabs;
  }
  function rosterBackButton(doc, label, action4) {
    const button2 = rosterButton(doc, label, action4);
    button2.dataset.secondaryBack = "true";
    button2.dataset.rosterBack = "true";
    if (doc.documentElement.hasAttribute("data-agmetric-shadow")) {
      button2.tabIndex = -1;
      button2.setAttribute("aria-hidden", "true");
    }
    return button2;
  }
  function rosterLeaderField(doc, { users, scope, entry }, choose3) {
    const field3 = rosterElement(doc, "label", "Reports To");
    const select2 = rosterElement(doc, "select");
    select2.name = "reports_to";
    select2.setAttribute("aria-label", "Reports To");
    const leaders = users.filter((person) => scope.canLead(entry, person)).map((person) => person.username).sort();
    const current = entry.reports_to || "";
    if (current && !leaders.includes(current)) leaders.unshift(current);
    if (scope.chief || !current) leaders.unshift("");
    for (const name of leaders) {
      const option = rosterElement(doc, "option", name || "Unassigned");
      option.value = name;
      select2.append(option);
    }
    select2.value = current;
    select2.disabled = !scope.canEdit(entry) || leaders.length < 2;
    if (choose3) select2.addEventListener("change", () => choose3(select2.value));
    field3.append(select2);
    return field3;
  }
  function openBranch(state, key) {
    state.treePath.push({ key, scroll: state.list.scrollTop });
    state.paint();
    state.list.scrollTop = 0;
    state.list.querySelector("h3")?.focus({ preventScroll: true });
    globalThis.updateGlobalBackButton?.();
  }
  function previousBranch(state) {
    const { key, scroll } = state.treePath.pop();
    state.paint();
    state.list.scrollTop = scroll;
    const buttons = state.list.querySelectorAll("[data-reports]");
    [...buttons].find((button2) => button2.dataset.reports === key)?.focus({ preventScroll: true });
    globalThis.updateGlobalBackButton?.();
  }
  function treeHeading(state, leader, pick) {
    const { doc, treePath } = state;
    const row3 = rosterElement(doc, "li");
    row3.className = "roster-tree-heading";
    const title = rosterElement(doc, "h3", leader ? "Reports to " + leader.username : unassigned);
    title.tabIndex = -1;
    if (treePath.length) row3.append(rosterBackButton(doc, "\u2039 Previous level", () => previousBranch(state)));
    row3.append(title);
    if (leader) {
      const open = rosterButton(doc, rosterTierTitle(leader), () => pick(leader.roster_id));
      open.dataset.rosterEntry = String(leader.roster_id);
      row3.append(open);
    }
    return row3;
  }
  function reportBranch(state, key, label) {
    const button2 = rosterButton(state.doc, label, () => openBranch(state, key));
    button2.className = "roster-badge roster-report-count";
    button2.dataset.reports = key;
    return button2;
  }
  function orgCard(state, user, pick, count2) {
    const { doc, users, scope } = state;
    const item = rosterElement(doc, "li");
    item.className = "roster-org-card";
    const card = rosterButton(doc, "", () => pick(user.roster_id));
    card.className = "roster-org-person";
    card.dataset.rosterEntry = String(user.roster_id);
    card.setAttribute("aria-label", user.username);
    const role = rosterRoleLabel(user.role) + " \xB7 " + user.primary_farm + (user.is_active ? "" : " \xB7 Deactivated");
    card.append(
      rosterElement(doc, "strong", user.username),
      rosterElement(doc, "span", rosterTierTitle(user)),
      rosterElement(doc, "span", role)
    );
    const label = count2 + " direct report" + (count2 === 1 ? "" : "s");
    const reports = reportBranch(state, user.username, label + (count2 ? " \u203A" : ""));
    reports.disabled = !count2;
    reports.setAttribute("aria-label", user.username + " \xB7 " + label);
    item.append(card, reports);
    if (!user.reports_to && scope.canEdit(user)) {
      item.append(rosterLeaderField(doc, { users, scope, entry: user }, (name) => state.assign(user, name)));
    }
    return item;
  }
  function groupReports(users) {
    const groups4 = /* @__PURE__ */ new Map();
    for (const user of users) {
      const key = user.reports_to || unassigned;
      if (!groups4.has(key)) groups4.set(key, []);
      groups4.get(key).push(user);
    }
    return groups4;
  }
  function rosterTreeRows(state, visible2, pick) {
    const { users, treePath, scope, doc } = state;
    if (!scope.actor) return [];
    const key = treePath.at(-1)?.key || scope.actor.username;
    const leader = users.find((user) => user.username === key);
    const groups4 = groupReports(users);
    const eligible = new Set(visible2);
    const branches = (groups4.get(key) || []).filter((user) => eligible.has(user) && user !== scope.actor);
    const rows2 = [treeHeading(state, leader, pick)];
    const missing = (groups4.get(unassigned) || []).filter((user) => eligible.has(user) && user !== scope.actor);
    if (!treePath.length && missing.length) {
      const item = rosterElement(doc, "li");
      item.className = "roster-tree-bucket";
      item.append(reportBranch(state, unassigned, unassigned + " \xB7 " + missing.length + " \u203A"));
      rows2.push(item);
    }
    branches.sort((a, b) => a.tier_level - b.tier_level || a.username.localeCompare(b.username));
    for (const user of branches) rows2.push(orgCard(state, user, pick, groups4.get(user.username)?.length || 0));
    if (!branches.length) rows2.push(rosterElement(doc, "li", key === unassigned ? "No unassigned matches" : "No matching direct reports"));
    return rows2;
  }

  // src/views/user-roster-profile-modal.js
  var contactFields = {
    username: "Username",
    tier_level: "Tier",
    display_name: "Full name",
    first_name: "First name",
    last_name: "Last name",
    initials: "Initials / Eval code",
    department: "Department",
    department_number: "Department #",
    reports_to: "Reports To",
    salesrepid: "Sales Rep ID (SPD)",
    job_title: "Job title",
    fax: "Fax",
    cell_phone: "Cell phone",
    work_phone: "Phone",
    home_phone: "Home phone",
    extension: "Extension",
    email: "Email",
    street_address: "Street address",
    address_line_2: "Address line 2",
    city: "City",
    state: "State",
    postal_code: "Postal code",
    spouse_name: "Spouse name",
    spouse_phone: "Spouse phone",
    emergency_contact_name: "Emergency contact",
    emergency_contact_phone: "Emergency contact phone",
    emergency_contact_relation: "Emergency contact relationship",
    notes: "Notes"
  };
  function rosterFormField(doc, name, caption, value, required = false) {
    const label = rosterElement(doc, "label", caption);
    const input = rosterElement(doc, "input");
    input.name = name;
    input.value = value || "";
    input.required = required;
    input.maxLength = name === "notes" ? 800 : name === "department" ? 80 : 200;
    if (name === "email") input.type = "email";
    label.append(input);
    return label;
  }
  function rosterFormOptionField(doc, name, caption, optionValues, value) {
    const label = rosterElement(doc, "label", caption);
    const input = rosterElement(doc, "select");
    input.name = name;
    input.required = true;
    for (const key of optionValues) {
      const item = rosterElement(doc, "option", name === "role" ? rosterRoleLabel(key) : key);
      item.value = key;
      input.append(item);
    }
    if (value) input.value = value;
    label.append(input);
    return label;
  }
  function createRosterProfileForm(doc, model) {
    const form = rosterElement(doc, "form");
    form.className = "roster-profile-form";
    const validRoles = model.roles.filter((row3) => row3.role !== "super-admin").map((row3) => row3.role);
    form.append(
      rosterFormField(doc, "display_name", "Full name", "", true),
      rosterFormField(doc, "username", "Username", "", true),
      rosterFormField(doc, "email", "Email", ""),
      rosterFormOptionField(doc, "default_farm", "Primary farm", Object.keys(ROSTER_FARMS), "10-PH"),
      rosterFormOptionField(doc, "role", "Role", validRoles)
    );
    const role = form.elements.namedItem("role");
    const tier = rosterFormOptionField(doc, "tier_level", "Tier", [1, 2, 3, 4, 5, 6], rosterRoleTier(role.value));
    const leaders = ["", ...(model.users || []).filter((row3) => row3.is_active).map((row3) => row3.username).sort()];
    const leader = rosterFormOptionField(doc, "reports_to", "Reports To", leaders);
    leader.lastChild.required = false;
    leader.lastChild.firstChild.textContent = "Unassigned";
    const active3 = rosterFormOptionField(doc, "active", "Account Active", ["Yes", "No"], "Yes");
    const defaults = () => {
      tier.lastChild.value = rosterRoleTier(role.value);
      active3.lastChild.value = role.value === "crew" ? "No" : "Yes";
    };
    role.addEventListener("change", defaults);
    defaults();
    form.append(tier, leader, active3);
    for (const key of ["job_title", "work_phone", "extension", "cell_phone", "department_number", "salesrepid"]) {
      form.append(rosterFormField(doc, key, contactFields[key], ""));
    }
    for (const code of Object.keys(ROSTER_FARMS)) {
      form.append(rosterFormOptionField(doc, code, code, ["Off", "On"], "Off"));
    }
    return form;
  }
  function openRosterProfileModal(root, model) {
    const doc = root.ownerDocument;
    const dialog = rosterElement(doc, "dialog");
    dialog.className = "roster-profile-dialog";
    const form = createRosterProfileForm(doc, model);
    const actions = rosterElement(doc, "div");
    actions.className = "roster-actions";
    const save = rosterElement(doc, "button", "Create and get welcome link");
    save.type = "submit";
    const role = form.elements.namedItem("role");
    const label = () => {
      save.textContent = role.value === "crew" ? "Create inactive crew member" : "Create and get welcome link";
    };
    role.addEventListener("change", label);
    label();
    const status = rosterElement(doc, "p");
    status.setAttribute("role", "status");
    actions.append(rosterButton(doc, "Cancel", () => dialog.close()), save);
    form.append(actions, status);
    const title = rosterElement(doc, "h2", "Add User");
    title.id = "user-roster-dialog-title";
    dialog.setAttribute("aria-labelledby", title.id);
    dialog.append(title, form);
    root.append(dialog);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void runRosterProfileDialog(form, dialog, model, save, status);
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }
  async function runRosterProfileDialog(form, dialog, model, save, status) {
    if (save.disabled) return;
    save.disabled = true;
    const fields2 = Object.fromEntries(new FormData(form));
    fields2.farms = Object.keys(ROSTER_FARMS).filter((code) => fields2[code] === "On" || code === fields2.default_farm);
    for (const code of Object.keys(ROSTER_FARMS)) delete fields2[code];
    try {
      if (await model.save(fields2, save)) dialog.close();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  }
  function settleRosterCommand(state, fieldset, wasDisabled, repaint) {
    state.busy = false;
    if (!state.current()) return;
    state.detail.removeAttribute("aria-busy");
    if (repaint) state.paint();
    else if (fieldset) fieldset.disabled = wasDisabled;
  }
  async function runRosterPanelCommand(state, command2, apply, repaintOnFailure = true) {
    if (!state.current() || state.busy) return false;
    state.busy = true;
    state.detail.setAttribute("aria-busy", "true");
    const fieldset = state.detail.querySelector("fieldset");
    const wasDisabled = fieldset?.disabled;
    if (fieldset) fieldset.disabled = true;
    let saved = false;
    try {
      const result = await command2();
      if (!state.current()) return false;
      apply(result);
      if (result) state.status.textContent = result.is_active === false && !result.record_type ? "Inactive crew member created." : "Saved.";
      saved = Boolean(result);
      return saved;
    } catch (error) {
      if (state.current()) state.status.textContent = error.message;
      return false;
    } finally {
      settleRosterCommand(state, fieldset, wasDisabled, saved || repaintOnFailure);
    }
  }
  var profileGroups = [
    ["Phones, Extension & Email", ["work_phone", "extension", "fax", "cell_phone", "home_phone", "email"]],
    ["Home Address", ["street_address", "address_line_2", "city", "state", "postal_code"]],
    ["Family & Emergency Contact", [
      "spouse_name",
      "spouse_phone",
      "emergency_contact_name",
      "emergency_contact_phone",
      "emergency_contact_relation",
      "notes"
    ]]
  ];
  function profileSection(doc, title, fields2) {
    const section = rosterElement(doc, "section");
    section.className = "roster-profile-section";
    const grid = rosterElement(doc, "div");
    grid.className = "roster-profile-form";
    grid.append(...fields2);
    section.append(rosterElement(doc, "h3", title), grid);
    return section;
  }
  function profileIdentity(doc, model) {
    const user = model.entry;
    const fields2 = ["display_name", "first_name", "last_name", "initials", "department", "department_number", "salesrepid", "job_title"].map((key) => rosterFormField(doc, key, contactFields[key], key === "display_name" ? user.display_name : user.contact?.[key]));
    if (model.scope.chief) {
      fields2.push(
        rosterFormField(doc, "username", "Username", user.username, true),
        rosterFormOptionField(doc, "tier_level", "Tier", [1, 2, 3, 4, 5, 6], user.tier_level)
      );
    }
    fields2.push(rosterLeaderField(doc, model));
    return profileSection(doc, "Identity & Role", fields2);
  }
  function changedProfileFields(form, initial) {
    const entries = Object.entries(Object.fromEntries(new form.ownerDocument.defaultView.FormData(form)));
    return Object.fromEntries(entries.filter(([key, value]) => Object.hasOwn(contactFields, key) && value !== (initial[key] || "")));
  }
  function renderRosterProfileEditor(doc, model) {
    const { entry: user, locked, commands } = model;
    const form = rosterElement(doc, "form");
    form.className = "roster-profile-editor";
    const fields2 = rosterElement(doc, "fieldset");
    fields2.disabled = locked;
    fields2.append(profileIdentity(doc, model));
    const contact = {
      ...user.contact,
      username: user.username,
      tier_level: String(user.tier_level),
      display_name: user.display_name,
      reports_to: user.reports_to
    };
    for (const [title, keys] of profileGroups) {
      fields2.append(profileSection(doc, title, keys.map((key) => rosterFormField(doc, key, contactFields[key], contact[key]))));
    }
    const submit = rosterElement(doc, "button", "Save User Info");
    submit.type = "submit";
    fields2.append(submit);
    form.append(fields2);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const patch = changedProfileFields(form, contact);
      if (Object.keys(patch).length) void commands.saveProfile(patch);
    });
    return form;
  }
  function rosterTableItems(items, selected) {
    return items.filter((item) => item.id === selected || !["user-controls", "company-directory", "user-role-access"].includes(item.id)).map((item) => item.id === "user-role-access" ? { ...item, label: "User Roster & Access" } : item);
  }
  function offerDeviceSignIn({ detail }) {
    const shell = document.getElementById("app-wrapper");
    if (!shell || nativeAuthSessionUserId !== detail.owner || currentUser !== detail.username) return;
    shell.querySelector(".device-signin-offer")?.remove();
    const prompt = rosterElement(document, "aside");
    prompt.className = "device-signin-offer";
    prompt.setAttribute("aria-label", "Faster sign-in");
    const enable = rosterButton(document, "Enable Face ID / Fingerprint", (event) => {
      prompt.remove();
      if (nativeAuthSessionUserId === detail.owner && currentUser === detail.username) void registerAppPasskey(event);
    });
    prompt.append(enable, rosterButton(document, "Not now", () => prompt.remove()));
    shell.append(prompt);
    setTimeout(() => prompt.remove(), 15e3);
  }
  function showPlatformAvailability() {
    const button2 = document.getElementById("login-passkey-button");
    if (!button2 || !window.GncPlatformPasskey) return;
    void window.GncPlatformPasskey.available().then((available) => {
      button2.disabled = !available;
      button2.title = available ? "Use a passkey on this device" : "A device screen lock with passkey support is required.";
    });
  }
  if (typeof window !== "undefined" && typeof document !== "undefined" && window.addEventListener) {
    window.addEventListener("agmetric-offer-passkey", offerDeviceSignIn);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showPlatformAvailability, { once: true });
    else showPlatformAvailability();
  }

  // src/core/roster-account-commands.js
  async function rosterRead(client, relation, order) {
    const result = await client.from(relation).select("*").order(order);
    if (result.error) throw result.error;
    return result.data;
  }
  async function runRosterCommand(command2, inputs) {
    const { client, owner } = await requireBloomscapesSession();
    const receipt2 = await client.rpc(command2, inputs);
    await requireBloomscapesOwner(owner);
    if (receipt2.error) throw receipt2.error;
    return receipt2.data;
  }
  function accountReceipt(users, status) {
    if (status?.exempt_user !== "dylan_collyge" || typeof status.is_locked !== "boolean" || !Number.isSafeInteger(status.paused_count) || status.paused_count < 0) throw Error("Account status unavailable.");
    const rows2 = users.map((row3) => {
      const pair = status.accounts?.[row3.roster_id];
      if (typeof pair?.[0] !== "boolean" || !Number.isSafeInteger(pair[1])) throw Error("Reopen the roster to refresh accounts.");
      return { ...row3, is_active: pair[0], revision: pair[1] };
    });
    if (rows2.filter((row3) => row3.is_active).length !== status.active_count || Object.keys(status.accounts).length !== rows2.length) {
      throw Error("Roster changed. Reopen to confirm account status.");
    }
    return { users: rows2, lockdown: status };
  }
  async function masterRosterView(data, username, owner) {
    const view = { ...data, username, lockdown: null };
    if (rosterCeiling(data.users, username).chief) {
      try {
        const status = await runRosterCommand("account_lockdown_status_v1", {});
        Object.assign(view, accountReceipt(data.users, status));
      } catch (error) {
        await requireBloomscapesOwner(owner);
        view.masterError = error.message;
      }
    }
    return view;
  }
  function checkRosterUser(row3) {
    return row3?.record_type === "USER" && Number.isSafeInteger(row3.roster_id) && typeof row3.username === "string" && typeof row3.is_active === "boolean" && Array.isArray(row3.effective_farms) && row3.effective_modules;
  }
  function checkRosterRole(row3) {
    return typeof row3?.role === "string" && row3.farm_toggles && row3.module_toggles;
  }

  // src/core/effective-capabilities.js
  var destinations2 = {
    "inventory-office": "inventory.inventory-office",
    "sales-inventory": "inventory",
    "sales-office": "sales.sales-office",
    "queue-pending": "request.requests",
    "queue-suspend": "request.suspend",
    "suspend-tag": "request.suspend",
    queue: "request",
    que: "request",
    requests: "request.requests",
    suspend: "request.suspend",
    "request-history": "historical-requests.archive",
    "po-management": "hl-order",
    "production-workflow": "studio",
    "department-managers": "managers",
    "table-management": "managers.manage-tables",
    "assigned-items": "managers.assigned-items",
    "access-control": "managers.manage-user-access",
    "user-role-access": "managers.roster",
    reports: "managers.eval-reports-2",
    eval_reports_2: "managers.eval-reports-2",
    "manager-eval-reports": "managers.eval-reports-2",
    "runtime-watchdog": "managers.watchdog",
    chat: "messages",
    tasks: "studio.jobs",
    "weather-hold": "drive.use-weather-hold-risk-tools",
    "move-up": "drive.stage-reclass",
    reclass: "drive.stage-reclass",
    "av-photo": "av.photo-gallery"
  };
  var laneNames = {
    request: { pending: "requests", "inventory-consolidation": "consolidation" },
    shipping: { "truck-loading": "loading", "drill-truck-loading": "loading", "shipping-queue": "queue" },
    managers: { "table-management": "manage-tables", "user-controls": "manage-user-access" },
    "historical-requests": { requests: "archive" }
  };
  var fieldNames = { match: "loc-match", pick: "pick-note" };
  var requestActions = ["drive.create-request", "av.create-request", "request.make-request", "request.can-make-request"];
  function on(row3, module, feature, baseline) {
    if (!canAccessModule(row3, module)) return false;
    const flags = row3.effective_sub_features ?? {};
    const key = module + "." + feature;
    if (Object.hasOwn(flags, key)) return flags[key] === true;
    if (module === "request" && flags["request.requests"] === true) {
      const shared2 = { "edit-evaluation": "edit-evaluation", "upload-photos": "upload-photos", "complete-claim": "mark-done" };
      if (Object.hasOwn(shared2, feature)) return on(row3, "drive", shared2[feature], baseline);
    }
    return row3.defaults?.[key] ?? baseline;
  }
  function visible(row3, route, baseline) {
    if (route === "home" || route === "menu") return true;
    if (row3?.is_active !== true) return false;
    if (route === "aura") return row3?.effective_sub_features?.["managers.aura"] ?? row3?.auraEnabled ?? null;
    if (route === "bloom") return requestActions.some((key) => action2(row3, key, baseline));
    const destination = Object.hasOwn(destinations2, route) ? destinations2[route] : rosterModuleKey(route);
    const [module, feature] = String(destination ?? "").split(".");
    if (!Object.hasOwn(ROSTER_MODULES, module)) return null;
    if (module === "request" && !feature && ["requests", "suspend", "consolidation", "moves"].every((key) => !on(row3, module, key, true))) return false;
    if (module === "docks" && !feature) return on(row3, module, "browse", true);
    return feature ? on(row3, module, feature, baseline) : canAccessModule(row3, module);
  }
  function allowedAction(row3, key, unrestricted, baseline) {
    if (!isOwnerDefaultAction(key)) return unrestricted || action2(row3, key, baseline);
    if (!row3?.is_active || !unrestricted && !canAccessModule(row3, "sales")) return false;
    const flags = row3.effective_sub_features ?? {};
    return Object.hasOwn(flags, key) ? flags[key] === true : row3.username === "dylan_collyge";
  }
  function action2(row3, key, baseline) {
    const [module, feature] = key.split(".");
    return on(row3, module, feature, baseline);
  }
  function lane(row3, view, key, baseline) {
    const module = rosterModuleKey(view);
    if (!Object.hasOwn(ROSTER_MODULES, module)) return baseline;
    const feature = laneNames[module]?.[key] ?? getRosterSubviewFeature(module, key);
    if (module === "request" && (key === "projects" || key?.startsWith("work-")) && !canAccessModule(row3, "studio")) return false;
    if (module === "historical-requests" && key === "docks" && !canAccessModule(row3, "docks")) return false;
    if (module === "shipping" && key === "docks" && !canAccessModule(row3, "docks")) return false;
    if (module === "request" && key === "moves" && !canAccessModule(row3, "studio")) return false;
    const lanes = { shipping: ["queue", "dock-setup", "order-pulling", "loading", "docks"], request: ["requests", "suspend", "consolidation", "moves"] };
    const scoped = lanes[module]?.includes(feature) && lanes[module].some((name) => row3.effective_sub_features?.[module + "." + name] === true);
    return on(row3, module, feature, !scoped && baseline);
  }
  function resolveCapabilities(row3, selfAdmin = false) {
    const unrestricted = selfAdmin && row3?.is_active !== false;
    const sparse = !Object.keys(row3?.effective_sub_features ?? {}).length;
    return {
      canAccessModule: (module) => unrestricted || canAccessModule(row3, module),
      canAccessView: (route, baseline = sparse) => unrestricted ? null : visible(row3, route, baseline),
      canAccessSubview: (view, key, baseline = true) => unrestricted || lane(row3, view, key, baseline),
      canPerformAction: (key, baseline = false) => allowedAction(row3, key, unrestricted, sparse && baseline),
      canEditField: (module, field3, baseline = false) => {
        const group2 = on(row3, module, "edit-evaluation", sparse && baseline);
        return unrestricted || on(row3, module, "edit-" + (fieldNames[field3] ?? field3), group2);
      },
      getPermittedFarms: (farms) => farms.filter((farm) => unrestricted || canAccessFarm(row3, farm))
    };
  }
  var noRosterAccess = Object.freeze({ record_type: "USER", is_active: false });
  function signedActionDefaults(row3) {
    const request3 = row3.can_make_request === "Y";
    const edit = row3.can_edit_all_rows === "Y" || row3.can_edit_assigned_items === "Y";
    return {
      "drive.create-request": request3,
      "av.create-request": request3,
      "request.make-request": request3,
      "request.can-make-request": request3,
      "drive.edit-evaluation": edit,
      "av.edit-evaluation": edit,
      "drive.upload-photos": edit,
      "drive.mark-done": edit,
      "drive.stage-reclass": row3.submit_reclass === "Y",
      "request.complete-suspend-tag": row3.complete_suspend_tag === "Y",
      "request.approve-suspend-tags": row3.approve_suspend_tags === "Y",
      "docks.can-assign-docks": row3.can_assign_docks === "Y",
      "sales.create-project": row3.create_project === "Y",
      "grower-inspections.edit-inspections": row3.edit_grower_inspections === "Y"
    };
  }
  function boundRosterPolicy(effective, username, profile) {
    const access = globalThis.GncUserAccessControl?.state?.userAccess;
    const row3 = access?.find((entry) => entry.username === username && entry.profile_id === profile);
    if (!effective || !row3?.roster_effective_modules || row3.__pendingAccessWrite) return effective;
    if (row3.roster_is_active === false) return noRosterAccess;
    return { ...effective, auraEnabled: row3.use_aura_assistant === "Y", defaults: signedActionDefaults(row3) };
  }

  // src/engine/effective-user-access.js
  var queueTasks = {
    pending: "request.requests",
    "suspend-tag": "request.suspend",
    "ta-list": "request.ta-list",
    "shear-list": "request.shear-list",
    "inventory-consolidation": "field-work-consolidation",
    projects: "request.projects",
    "scout-radar": "request.scout-radar"
  };
  var destinations3 = {
    "consolidate-inventory": "field-work-consolidation",
    "inventory-consolidation": "field-work-consolidation",
    "queue-pending": "request.requests",
    "queue-suspend": "request.suspend",
    suspend: "request.suspend",
    requests: "request.requests",
    "ta-list": "request.ta-list",
    "shear-list": "request.shear-list",
    "nursery-map": "block-walks.nursery-map",
    "work-projects": "request.projects",
    "order-pulling": "shipping.order-pulling",
    "qc-archive": "disease-pest.qc-archive",
    "manager-eval-reports": "managers.eval-reports-2",
    reports: "managers.eval-reports-2",
    "custom-reports": "drive.custom-reports",
    "field-work-studio": "studio",
    tasks: "studio.jobs",
    bloom: "request.make-request",
    que: "request",
    queue: "request"
  };
  var requestKeys = /* @__PURE__ */ new Set(["drive.create-request", "av.create-request", "request.make-request", "request.can-make-request"]);
  var queueRoutes = /* @__PURE__ */ new Set(["field-work-consolidation", "studio", "studio.jobs", "request.projects"]);
  var rowEdits = /^av\.(?:edit|upload|delete|mark-done|unlock|reassign|can-edit)/;
  function activeLevels(grants, now) {
    const levels = /* @__PURE__ */ new Map();
    for (const { task, level, expires_at: expires } of grants) {
      if (!Object.hasOwn(shiftCatalog, task) || !["FULL_EDIT", "VIEW_ONLY"].includes(level)) continue;
      if (expires !== null && !(Date.parse(expires) > now)) continue;
      const key = shiftCatalog[task].route;
      if (levels.get(key) !== "FULL_EDIT") levels.set(key, level);
    }
    return levels;
  }
  function shiftViews(levels) {
    const views2 = /* @__PURE__ */ new Set();
    for (const key of levels.keys()) {
      views2.add(key);
      views2.add(key.split(".")[0]);
      if (queueRoutes.has(key)) views2.add("request");
      if (key === "request.projects") views2.add("studio");
      if (key === "disease-pest.qc-archive") views2.add("docks");
      if (key === "request.make-request") views2.add("av");
    }
    return views2;
  }
  function shiftLane(view, key) {
    if (view === "request" && Object.hasOwn(queueTasks, key)) return queueTasks[key];
    if (view === "production" && ["bloomscapes-consolidation", "consolidate", "consolidate-inventory"].includes(key)) {
      return "field-work-consolidation";
    }
    if (view === "shipping" && key === "drill-order-pulling") return "shipping.order-pulling";
    return view + "." + key;
  }
  function effectiveUserAccess(base, grants = [], now = Date.now()) {
    const levels = activeLevels(grants, now);
    const views2 = shiftViews(levels);
    const full = (key) => levels.get(key) === "FULL_EDIT";
    const create = Array.from(requestKeys).some(full);
    return {
      ...base,
      shiftLevel: (key) => levels.get(shiftCatalog[key]?.route ?? key) ?? null,
      canAccessModule: (key) => views2.has(key) || base.canAccessModule(key),
      canAccessView: (route, ...args) => {
        const key = Object.hasOwn(destinations3, route) ? destinations3[route] : shiftCatalog[route]?.route ?? route;
        if (route === "bloom" && create) return true;
        return views2.has(key) || base.canAccessView(route, ...args);
      },
      canAccessSubview: (view, key, ...args) => views2.has(shiftLane(view, key)) || base.canAccessSubview(view, key, ...args),
      canPerformAction: (key, ...args) => {
        if (rowEdits.test(key)) return false;
        if (key === "consolidate-inventory" || key === "field_work_consolidation") {
          return full("field-work-consolidation") || base.canPerformAction(key, ...args);
        }
        if (requestKeys.has(key) && create) return true;
        return full(shiftCatalog[key]?.route ?? key) || base.canPerformAction(key, ...args);
      },
      canEditField: (module, field3, ...args) => module !== "av" && (full(module + ".edit-" + field3) || base.canEditField(module, field3, ...args))
    };
  }

  // src/core/quick-view-grants-service.js
  var shiftDurations = Object.freeze(["15m", "30m", "45m", "1h", "2h", "4h", "End of Shift", "Until Moved"]);
  function shiftInput({ users, task, level, duration, shiftEnd = null }) {
    if (!Array.isArray(users) || !users.length || users.length > 250 || new Set(users).size !== users.length || users.some((name) => typeof name !== "string" || !name.trim())) throw Error("Select distinct crew members.");
    if (!Object.hasOwn(shiftCatalog, task) || !["VIEW_ONLY", "FULL_EDIT"].includes(level) || !shiftDurations.includes(duration)) throw Error("Invalid shift assignment.");
    if (duration === "End of Shift" && !Number.isFinite(Date.parse(shiftEnd))) throw Error("Specify the shift end.");
    return {
      p_users: [...users],
      p_task: task,
      p_level: level,
      p_duration: duration,
      p_shift_end: duration === "End of Shift" ? new Date(shiftEnd).toISOString() : null
    };
  }
  var grantIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  function activeCrewRow(row3, now) {
    return grantIdPattern.test(row3?.grant_id) && typeof row3.username === "string" && !!row3.username && Object.hasOwn(shiftCatalog, row3.task) && ["VIEW_ONLY", "FULL_EDIT"].includes(row3.level) && typeof row3.can_manage === "boolean" && !row3.revoked_at && (row3.expires_at === null || Date.parse(row3.expires_at) > now);
  }
  function crewControls(refresh2, command2) {
    async function listActiveCrewTaskGrants(farm) {
      if (!["10-PH", "20-TX", "40-NC", "60-HL"].includes(farm)) throw Error("Invalid farm.");
      const result = await command2("list_active_crew_task_grants_v1", { p_farm: farm });
      const now = Date.parse(result?.as_of);
      if (result?.farm !== farm || !Number.isFinite(now) || !Array.isArray(result.grants) || !result.grants.every((row3) => activeCrewRow(row3, now)) || new Set(result.grants.map((row3) => row3.grant_id)).size !== result.grants.length) {
        throw Error("Invalid crew assignment list.");
      }
      return result;
    }
    async function change(action4, id, minutes) {
      const extend = action4 === "extend";
      if (!grantIdPattern.test(id) || extend && minutes !== 30) throw Error("Invalid grant command.");
      const args = { p_grant_id: id };
      if (extend) args.p_add_minutes = minutes;
      const result = await command2(extend ? "extend_user_task_grant_v1" : "revoke_user_task_grant_v1", args);
      const now = Date.parse(result?.as_of);
      const valid = extend ? result?.revoked_at === null && Date.parse(result.expires_at) > now : Date.parse(result?.revoked_at) === now;
      if (result?.grant_id !== id || result.action !== action4 || !Number.isFinite(now) || !valid) {
        throw Error("Unconfirmed grant change.");
      }
      await refresh2();
      return result;
    }
    return {
      listActiveCrewTaskGrants,
      extendTaskGrant: (id, minutes = 30) => change("extend", id, minutes),
      revokeTaskGrant: (id) => change("revoke", id)
    };
  }
  function quickViewCommands(refresh2, command2 = runRosterCommand) {
    async function dispatch(mode, input) {
      const args = shiftInput(input);
      const receipt2 = await command2("prod_save_roster_access_v1", { ...args, p_shift_mode: mode });
      if (receipt2?.mode !== mode || receipt2.task !== args.p_task || receipt2.level !== args.p_level || receipt2.count !== args.p_users.length || !receipt2.batch_id) throw Error("Unconfirmed crew assignment.");
      await refresh2();
      return receipt2;
    }
    return Object.freeze({
      catalog: shiftCatalog,
      durations: shiftDurations,
      ...crewControls(refresh2, command2),
      moveUsersToTask: (input) => dispatch("move", input),
      stackUserTaskGrants: (input) => dispatch("stack", input)
    });
  }
  async function readQuickViews(username) {
    const { client, owner } = await requireBloomscapesSession();
    const { data, error } = await client.from("v_user_roster_access").select("username,quick_view_grants").eq("username", username).abortSignal(AbortSignal.timeout(8e3)).single();
    await requireBloomscapesOwner(owner);
    if (error) throw error;
    if (data?.username !== username) throw Error("Unexpected shift owner.");
    return data.quick_view_grants;
  }
  function nextRead(grants, now) {
    const expiries = grants.map((row3) => Date.parse(row3.expires_at) - now).filter((ms) => ms > 0);
    return Math.max(1e3, Math.min(6e4, ...expiries));
  }
  function grantSnapshot(notify) {
    return {
      grants: [],
      offset: 0,
      now() {
        return Date.now() + this.offset;
      },
      apply(receipt2) {
        const time = Date.parse(receipt2?.as_of);
        if (!Array.isArray(receipt2?.grants) || !Number.isFinite(time)) throw Error("Missing shift receipt.");
        this.offset = time - Date.now();
        const changed = JSON.stringify(this.grants) !== JSON.stringify(receipt2.grants);
        this.grants = receipt2.grants;
        if (changed) notify();
      },
      expire() {
        const active3 = this.grants.filter((row3) => row3.expires_at === null || Date.parse(row3.expires_at) > this.now());
        if (active3.length === this.grants.length) return;
        this.grants = active3;
        notify();
      }
    };
  }
  function signedCommands(refresh2, current, signal) {
    function assertCurrent() {
      if (signal.aborted || !current() || typeof borrowedHelpPreview === "function" && borrowedHelpPreview()) {
        throw Error("The roster session changed.");
      }
    }
    return quickViewCommands(refresh2, async (name, args) => {
      assertCurrent();
      const result = await runRosterCommand(name, args);
      assertCurrent();
      return result;
    });
  }
  function watchQuickViews({ username, current, notify, report, read = readQuickViews }) {
    const controller = new AbortController();
    const { signal } = controller;
    const state = grantSnapshot(notify);
    let failures = 0, timer, flight;
    function dispose() {
      clearTimeout(timer);
      controller.abort();
    }
    function schedule() {
      clearTimeout(timer);
      if (!current() || signal.aborted) return dispose();
      if (document.hidden) return;
      const wait = failures ? Math.min(3e5, 3e4 * 2 ** failures) : nextRead(state.grants, state.now());
      timer = setTimeout(refresh2, wait);
    }
    async function update() {
      try {
        const receipt2 = await read(username);
        if (!current() || signal.aborted) return;
        state.apply(receipt2);
        failures = 0;
      } catch (error) {
        if (current() && !signal.aborted && ++failures === 1) report(error);
      }
    }
    function refresh2() {
      if (!current() || signal.aborted) return dispose();
      if (flight) return flight;
      clearTimeout(timer);
      if (document.hidden) return;
      state.expire();
      flight = update().finally(() => {
        flight = null;
        schedule();
      });
      return flight;
    }
    document.addEventListener("visibilitychange", refresh2, { signal });
    window.addEventListener("online", refresh2, { signal });
    window.addEventListener("pageshow", refresh2, { signal });
    const commands = signedCommands(refresh2, current, signal);
    return { refresh: refresh2, dispose, commands, snapshot: () => ({ grants: state.grants, now: state.now() }) };
  }
  function bindQuickViews(policy, ownRosterPolicyState2, notifyRosterNavigation2) {
    if (policy.shifts || !policy.self?.is_active) return;
    policy.shifts = watchQuickViews({
      username: policy.username,
      current: () => policy === ownRosterPolicyState2() && policy.self?.is_active === true,
      report: (error) => window.GncRuntimeWatchdog?.capture?.(error, "quickViewGrants"),
      notify: () => {
        void window.GncUserAccessControl?.loadSelf?.({ force: true });
        notifyRosterNavigation2();
        window.dispatchEvent(new Event("agmetric-roster-policy"));
        if (typeof syncRequestRenderChrome === "function" && getCurrentVisibleViewId() === "request") syncRequestRenderChrome();
        if (typeof scheduleDocksRender === "function" && getCurrentVisibleViewId() === "docks") scheduleDocksRender(0);
      }
    });
    void policy.shifts.refresh();
  }
  function withQuickViews(base, shifts) {
    const snapshot = shifts ? shifts.snapshot() : null;
    const access = effectiveUserAccess(base, snapshot?.grants, snapshot?.now);
    return shifts ? { ...access, quickViews: shifts.commands } : access;
  }

  // src/core/user-roster-access-service.js
  async function loadUserRosterAccess() {
    const { client, owner } = await requireBloomscapesSession();
    const [users, roles] = await Promise.all([
      rosterRead(client, "v_user_roster_access", "username"),
      rosterRead(client, "v_role_auto_configs", "role")
    ]);
    await requireBloomscapesOwner(owner);
    if (!Array.isArray(users) || !users.every(checkRosterUser) || !Array.isArray(roles) || !roles.every(checkRosterRole)) {
      throw new Error("Roster response could not be verified.");
    }
    const data = { users: users.map(rosterPerson), roles: roles.map(rosterRoleDefaults) };
    const username = ownRosterPolicyState()?.username;
    const view = await masterRosterView(data, username, owner);
    rememberRosterPolicies(view.users, data.roles);
    return view;
  }
  async function setMasterAccounts(users, lock) {
    if (!rosterCommandContext(ownRosterPolicyState()).scope.chief) throw Error("Master account access denied.");
    const status = await runRosterCommand("set_global_account_lockdown_v1", { p_lock_all: lock });
    if (status?.is_locked !== lock) throw Error("Account change could not be confirmed.");
    const result = accountReceipt(users, status);
    result.users.forEach(publishRosterUserPolicy);
    return result;
  }
  async function saveUserRosterAccess(user, draft, patch = {}) {
    const scoped = Object.hasOwn(patch, "request_rep_policy");
    const context = rosterCommandContext(ownRosterPolicyState(), user);
    if (scoped && !context.scope.chief) throw Error("Super-Admin access required.");
    const saved = scoped ? await runRosterCommand("prod_set_request_rep_access_v158", {
      p_id: user.roster_id,
      p_revision: user.revision,
      p_policy: patch.request_rep_policy
    }) : await runRosterCommand("upsert_user_roster_access_v1", {
      p_id: user.roster_id,
      p_revision: user.revision,
      p_role: rosterRoleKey(draft.role),
      p_primary_farm: draft.primary_farm,
      p_farms: draft.user_farm_overrides,
      p_modules: draft.user_module_overrides,
      p_features: draft.user_sub_feature_overrides,
      p_contact: rosterEditContact(context, user, draft)
    });
    if (!checkRosterUser(saved) || saved.roster_id !== user.roster_id) throw new Error("User save could not be confirmed.");
    if (saved.username !== user.username) ownRosterPolicyState().users.delete(user.username);
    return publishRosterUserPolicy(rosterPerson(saved));
  }
  async function saveUserRosterRole(role) {
    if (!rosterCommandContext(ownRosterPolicyState()).scope.chief) throw Error("Super-Admin access required.");
    const saved = await runRosterCommand("prod_save_roster_role_v1", {
      p_role: rosterRoleKey(role.role),
      p_revision: role.revision,
      p_farms: role.farm_toggles,
      p_modules: role.module_toggles,
      p_features: role.sub_feature_toggles
    });
    if (!checkRosterRole(saved) || saved.role !== rosterRoleKey(role.role)) throw new Error("Role save could not be confirmed.");
    return saved;
  }
  async function setUserRosterAccountStatus(user, active3, locked = false) {
    const policy = ownRosterPolicyState();
    const exception = locked && user.username === "megan_kelly" && rosterCommandContext(policy).scope.chief;
    if (!exception) rosterCommandContext(policy, user);
    const saved = await runRosterCommand("prod_set_roster_account_status_v1", {
      p_id: user.roster_id,
      p_revision: user.revision,
      p_active: active3
    });
    if (!checkRosterUser(saved) || saved.roster_id !== user.roster_id || saved.is_active !== active3) {
      throw new Error("Account status could not be confirmed.");
    }
    const { lockdown, ...row3 } = saved;
    return { ...publishRosterUserPolicy(rosterPerson(row3)), lockdown };
  }
  async function issueRosterEnrollmentLink(user, fields2) {
    if (!rosterCommandContext(ownRosterPolicyState(), user).scope.chief) throw Error("Super-Admin access required.");
    const saved = user ? await runRosterCommand("issue_super_admin_password_reset_link_v1", { p_username: user.username }) : await runRosterCommand("create_user_enrollment_link_v1", { p_fields: fields2, p_command: crypto.randomUUID() });
    if (!user && (fields2?.role === "crew" || fields2?.active === "No") && saved?.is_active === false && !saved.token && saved.username === fields2.username && Number.isSafeInteger(saved.roster_id)) return saved;
    if (!/^[a-f0-9]{64}$/.test(saved?.token || "") || saved.username !== (user?.username || fields2?.username) || !Number.isSafeInteger(saved.roster_id) || user && saved.roster_id !== user.roster_id) {
      throw new Error("Enrollment link issuance could not be verified.");
    }
    return saved;
  }
  async function administerRosterCredential(user, { password, clearVersion = null } = {}) {
    const { scope } = rosterCommandContext(ownRosterPolicyState(), user);
    if (!user.is_active || !(scope.chief || scope.actor?.role === "admin")) throw Error("Administrator access required.");
    const target = { p_target_username: user.username };
    const receipt2 = password === void 0 ? await runRosterCommand("admin_roster_passkeys_v1", { ...target, p_clear_version: clearVersion }) : await runRosterCommand("admin_direct_reset_user_password_v1", { ...target, p_custom_password: password, p_use_company_default: false });
    const verified2 = password === void 0 ? Number.isSafeInteger(receipt2?.passkeys) && receipt2.passkeys >= 0 && (clearVersion === null || receipt2.cleared > 0 && receipt2.passkeys === 0) : receipt2?.reset === true && Number.isSafeInteger(receipt2.revision);
    if (!verified2 || receipt2.username !== user.username || receipt2.roster_id !== user.roster_id) {
      throw Error("The account change could not be confirmed. Refresh the roster.");
    }
    return receipt2;
  }
  var rosterPolicyColumns = "record_type,roster_id,username,role,is_active,tier_level,reports_to,manage_roster,effective_farms,effective_modules,effective_sub_features,request_rep_policy,request_rep_default_view_all";
  var signedRosterPolicy;
  function rosterSessionIdentity() {
    if (typeof nativeAuthRecoveryEpoch === "undefined" || typeof nativeAuthSessionActive === "undefined" || !nativeAuthSessionActive || !nativeAuthProfile?.id || window.__agdataSessionBoundary === true || typeof currentUser !== "string") return null;
    return { scope: JSON.stringify([nativeAuthProfile.id, nativeAuthRecoveryEpoch, currentRole]), username: currentUser };
  }
  function ownRosterPolicyState() {
    const identity3 = rosterSessionIdentity();
    if (!identity3) {
      signedRosterPolicy?.shifts?.dispose();
      signedRosterPolicy = null;
      return null;
    }
    if (signedRosterPolicy?.scope !== identity3.scope || signedRosterPolicy?.username !== identity3.username) {
      signedRosterPolicy?.shifts?.dispose();
      signedRosterPolicy = { ...identity3, users: /* @__PURE__ */ new Map(), roles: /* @__PURE__ */ new Map(), self: null, previewReady: false };
    }
    return signedRosterPolicy;
  }
  function publishRosterUserPolicy(saved) {
    const policy = ownRosterPolicyState();
    if (!policy) return saved;
    const row3 = pickRosterPolicy(saved);
    if (policy.previewReady) policy.users.set(row3.username, row3);
    if (row3.username === policy.username) policy.self = row3;
    return saved;
  }
  function rememberRosterPolicies(users, roles) {
    const policy = ownRosterPolicyState();
    if (!policy) return;
    policy.users = new Map(users.map((row3) => [row3.username, pickRosterPolicy(row3)]));
    policy.roles = new Map(roles.map((row3) => [rosterRoleKey(row3.role), rosterRoleDefaults(row3)]));
    policy.self = policy.users.get(policy.username) ?? noRosterAccess;
    policy.previewReady = true;
  }
  function notifyRosterNavigation() {
    if (typeof syncRoleAccessUi === "function") syncRoleAccessUi();
    if (typeof mountSuperAdminViewAs === "function") mountSuperAdminViewAs();
    if (typeof updateFooterNavState === "function") updateFooterNavState();
    if (typeof getCurrentVisibleViewId === "function" && rosterModuleDenied(getCurrentVisibleViewId())) switchView("home");
  }
  function rosterPolicyReadyForHome() {
    const policy = ownRosterPolicyState();
    if (policy && !policy.requested) {
      policy.requested = true;
      void loadRosterNavigationPolicy(policy, false);
    }
    return !policy || policy.settled === true || !!policy.self;
  }
  function warmRosterPreviewPolicy() {
    const policy = ownRosterPolicyState();
    if (!policy || policy.previewReady) return Promise.resolve();
    if (!policy.preview) policy.preview = loadRosterNavigationPolicy(policy, true);
    return policy.preview;
  }
  async function readRosterNavigationPolicy(client, policy, preview) {
    let read = client.from("v_user_roster_access").select(rosterPolicyColumns);
    if (!preview) read = read.eq("username", policy.username);
    if (!preview) return [await read, null];
    return Promise.all([read, client.from("v_role_auto_configs").select("*").order("role")]);
  }
  async function loadRosterNavigationPolicy(policy, preview) {
    try {
      const { client, owner } = await requireBloomscapesSession();
      const [users, roles] = await readRosterNavigationPolicy(client, policy, preview);
      await requireBloomscapesOwner(owner);
      if (policy !== ownRosterPolicyState()) return;
      if (users.error || roles?.error || !Array.isArray(users.data) || !users.data.every(checkRosterUser)) {
        throw new Error("Roster navigation response could not be verified.");
      }
      if (preview && Array.isArray(roles.data) && roles.data.every(checkRosterRole)) rememberRosterPolicies(users.data, roles.data);
      else policy.self = users.data.map(pickRosterPolicy).find((row3) => row3.username === policy.username) ?? noRosterAccess;
      bindQuickViews(policy, ownRosterPolicyState, notifyRosterNavigation);
      notifyRosterNavigation();
    } catch (error) {
      if (policy === ownRosterPolicyState()) window.GncRuntimeWatchdog?.capture?.(error, "rosterPolicy");
    } finally {
      if (preview) policy.preview = null;
      else policy.settled = true;
      window.dispatchEvent(new Event("agmetric-roster-policy"));
    }
  }
  function effectiveRosterPolicy() {
    const policy = ownRosterPolicyState();
    if (!policy) return null;
    const preview = typeof borrowedHelpPreview === "function" ? borrowedHelpPreview() : null;
    if (!preview) return boundRosterPolicy(policy.self, policy.username, nativeAuthProfile.id);
    if (preview.username) return policy.users.get(preview.username) ?? null;
    const role = policy.roles.get(rosterRoleKey(preview.role));
    if (!role) return null;
    return {
      record_type: "USER",
      is_active: true,
      effective_modules: role.module_toggles,
      effective_sub_features: role.sub_feature_toggles,
      effective_farms: Object.keys(role.farm_toggles).filter((key) => role.farm_toggles[key] === true)
    };
  }
  function rosterPreviewOptions(options) {
    const roles = ownRosterPolicyState()?.roles;
    if (!roles?.size) return options;
    const existing = new Map(options.map((entry) => [entry[0], entry]));
    return [...roles.keys()].map((role) => existing.get(role) || [role, role, [], false]);
  }
  function rosterPreviewPeople(users) {
    const policy = ownRosterPolicyState();
    if (!policy?.previewReady) return users;
    const existing = new Map(users.map((row3) => [row3.username, row3]));
    return [...policy.users.values()].map((row3) => ({
      id: "user:" + row3.roster_id,
      username: row3.username,
      label: row3.username,
      role: row3.role,
      ...existing.get(row3.username),
      farm_scopes: row3.effective_farms,
      inactive: !row3.is_active
    }));
  }
  function effectiveCapabilities() {
    const state = ownRosterPolicyState();
    if (!state) return null;
    const preview = typeof borrowedHelpPreview === "function" && borrowedHelpPreview();
    const selfAdmin = !preview && nativeAuthProfile.role === "super-admin" && nativeAuthProfile.username === state.username;
    const row3 = effectiveRosterPolicy();
    const base = resolveCapabilities(row3 ?? (selfAdmin ? null : noRosterAccess), selfAdmin);
    return withQuickViews(base, !preview && row3?.is_active && state.shifts);
  }
  function rosterModuleDenied(route) {
    return effectiveCapabilities()?.canAccessView(route) === false;
  }
  function filterRosterFarms(farms) {
    if (!effectiveRosterPolicy() && !(typeof borrowedHelpPreview === "function" && borrowedHelpPreview())) return [...farms];
    return effectiveCapabilities()?.getPermittedFarms(farms) ?? [...farms];
  }
  function rosterSubviewDenied(view, key) {
    return effectiveCapabilities()?.canAccessSubview(view, key) === false;
  }
  function rosterRequestRepPolicy(username) {
    return signedRosterRequestPolicy(ownRosterPolicyState()?.self, username);
  }

  // src/ui/master-account-access.js
  function describeAccounts({ is_locked, active_count, paused_count }) {
    if (!is_locked) return {
      title: "Accounts Active (" + active_count + " enabled)",
      hint: "Toggle OFF to disable all accounts except dylan_collyge",
      prompt: "Disable all active accounts except dylan_collyge now? You can still manually re-enable specific accounts afterward, or flip this toggle back ON to restore everyone."
    };
    const active3 = active_count === 1 ? "Only dylan_collyge" : "dylan_collyge + " + (active_count - 1);
    return {
      title: "LOCKDOWN ACTIVE \u2014 " + active3 + " active (" + paused_count + " paused)",
      hint: "You can still enable individual accounts below. Toggle ON to restore all " + paused_count + " remaining paused accounts.",
      prompt: "Re-enable all " + paused_count + " remaining paused accounts now? Permanently disabled roster accounts will remain disabled."
    };
  }
  function paintMasterAccounts(state, dispatch) {
    const { doc, master, lockdown, scope } = state;
    master.replaceChildren();
    master.hidden = !scope.chief || !lockdown;
    if (master.hidden) return;
    const text = describeAccounts(lockdown);
    const control2 = rosterElement(doc, "label");
    control2.className = "roster-switch";
    const input = rosterElement(doc, "input");
    input.type = "checkbox";
    input.checked = !lockdown.is_locked;
    input.setAttribute("role", "switch");
    input.setAttribute("aria-label", "Master Account Access");
    const track2 = rosterElement(doc, "span");
    track2.className = "roster-switch-track";
    const copy = rosterElement(doc, "span");
    copy.append(rosterElement(doc, "strong", text.title), rosterElement(doc, "small", text.hint));
    control2.append(input, track2, copy);
    master.dataset.locked = String(lockdown.is_locked);
    master.append(control2);
    input.addEventListener("change", async () => {
      input.checked = !lockdown.is_locked;
      if (state.busy || !state.current()) return;
      input.disabled = true;
      const confirmed = await showAppConfirm(text.prompt, {
        title: "Master Account Access",
        confirmLabel: lockdown.is_locked ? "Restore accounts" : "Disable accounts",
        tone: lockdown.is_locked ? "normal" : "danger"
      });
      if (confirmed && state.current() && state.lockdown === lockdown) await dispatch(!lockdown.is_locked);
      input.disabled = false;
    });
  }
  function rosterFilterSelect(doc, label, values) {
    const control2 = rosterElement(doc, "select");
    control2.setAttribute("aria-label", label);
    for (const [value, title] of values) {
      const option = rosterElement(doc, "option", title);
      option.value = value;
      control2.append(option);
    }
    return control2;
  }
  function applyRosterUser(state, saved) {
    state.users = state.users.map((row3) => row3.roster_id === saved.roster_id ? saved : row3);
  }
  function rosterChangeAccountStatus(state, user, active3) {
    return runRosterPanelCommand(
      state,
      () => setUserRosterAccountStatus(user, active3, state.lockdown?.is_locked),
      ({ lockdown, ...saved }) => {
        applyRosterUser(state, saved);
        if (!state.lockdown) return;
        const active_count = state.users.filter((row3) => row3.is_active).length;
        state.lockdown = lockdown || { ...state.lockdown, active_count };
        indexRosterSearch(state.users, rosterRoleLabel);
        state.doc.defaultView?.GncEnterpriseShellPoll?.rememberRoster?.(state.users);
      }
    );
  }

  // src/ui/account-enrollment-handoff.js
  function emailEnrollmentLink(view, receipt2, url, title) {
    const address = typeof receipt2.email === "string" ? receipt2.email.trim() : "";
    const recipient = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? encodeURIComponent(address) : "";
    const body = "Open this link to choose a password for @" + receipt2.username + ". It expires in 72 hours.\n\n" + url;
    view.location.href = "mailto:" + recipient + "?subject=" + encodeURIComponent(title) + "&body=" + encodeURIComponent(body);
  }
  async function shareEnrollmentLink(navigator2, title, url, status) {
    try {
      await navigator2.share({ title, url });
    } catch (error) {
      if (error.name !== "AbortError") status.textContent = "Sharing unavailable. Copy or email the link.";
    }
  }
  function enrollmentLinkActions(doc, receipt2, url, title, status) {
    const view = doc.defaultView;
    const actions = rosterElement(doc, "div");
    actions.className = "roster-actions";
    const copy = rosterButton(doc, "Copy Link", async () => {
      try {
        await view.navigator.clipboard.writeText(url);
        status.textContent = "Link copied.";
      } catch {
        status.textContent = "Select the link and copy it.";
      }
    });
    actions.append(copy, rosterButton(doc, "Email Link", () => emailEnrollmentLink(view, receipt2, url, title)));
    if (typeof view.navigator.share === "function") {
      actions.append(rosterButton(doc, "Share", () => shareEnrollmentLink(view.navigator, title, url, status)));
    }
    return actions;
  }
  function openEnrollmentHandoff(root, receipt2, reset) {
    const doc = root.ownerDocument;
    const location2 = doc.defaultView.location;
    const url = new URL("/", location2.origin);
    url.hash = "enroll=" + receipt2.token;
    const title = reset ? "Password reset link" : "Welcome link";
    const dialog = rosterElement(doc, "dialog");
    dialog.className = "roster-profile-dialog";
    dialog.setAttribute("aria-label", title);
    const label = rosterElement(doc, "label", "Link for @" + receipt2.username);
    const field3 = rosterElement(doc, "input");
    field3.type = "text";
    field3.readOnly = true;
    field3.value = url.href;
    label.append(field3);
    const status = rosterElement(doc, "p");
    status.setAttribute("role", "status");
    const actions = enrollmentLinkActions(doc, receipt2, url.href, title, status);
    actions.append(rosterButton(doc, "Done", () => dialog.close()));
    dialog.append(
      rosterElement(doc, "h2", title),
      label,
      rosterElement(doc, "p", "Expires in 72 hours and can be used once."),
      actions,
      status
    );
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    root.append(dialog);
    dialog.showModal();
  }

  // src/core/user-access-guard.js
  var explicitAgMetricAccessFlags = Object.freeze([
    "manage_tables",
    "manage_user_access",
    "can_assign_shipping",
    "can_assign_docks",
    "can_access_tagging",
    "can_manage_tag_room",
    "view_all_requests"
  ]);
  function normalizeSignedAppUsername(value) {
    return String(value ?? "").trim().toLowerCase().replace(/\s+/g, "_");
  }

  // src/ui/quick-view-grant-drawer.js
  var groups3 = ["All", "Field & TA", "Inventory", "Docks & Shipping", "Health & Sales", "Reports"];
  var managers = /* @__PURE__ */ new Set(["super-admin", "admin", "administrator"]);
  var dispatchers = /* @__PURE__ */ new Set([...managers, "foreman", "supervisor", "qc-foreman", "qc-supervisor", "data-entry-supervisor"]);
  function department(key, route) {
    if (/report|archive|historical|watchdog|intel/.test(key)) return groups3[5];
    if (/^(docks|shipping|traffic|tagging|department-field-tagging)/.test(route)) return groups3[3];
    if (/^(drive|av|inventory|field-work-consolidation|hl-order)/.test(route)) return groups3[2];
    if (/^(sales|smart-moves|grower|disease|request\.scout)/.test(route) || key === "create_request") return groups3[4];
    return groups3[1];
  }
  var tasks = Object.entries(shiftCatalog).map(([key, { label, route }]) => {
    const module = rosterModules[route.split(".")[0]]?.[1] || "Field";
    const title = key.includes(".") ? module + " \u203A " + label : label;
    return { key, title, group: department(key, route), search: (title + " " + key + " " + route).toLowerCase().replace(/[-_.]/g, " ") };
  });
  function button(doc, action4, key, label, selected) {
    const node = Object.assign(doc.createElement("button"), { type: "button", textContent: label });
    node.dataset[action4] = key;
    if (selected !== void 0) node.setAttribute("aria-pressed", String(selected));
    return node;
  }
  function rosterChoices(actor, users) {
    const eligible = (user) => !managers.has(user.role) && user.effective_farms?.length && user.effective_farms.every((farm) => actor.effective_farms?.includes(farm)) && (managers.has(actor.role) || user.reports_to === actor.username && user.tier_level > actor.tier_level);
    return users.filter((user) => user.is_active && user.username && (actor.role === "super-admin" || eligible(user)));
  }
  function crewList(s) {
    const term = s.get("person").value.trim().toLowerCase();
    const rows2 = s.people.filter((user) => (user.display_name + " " + user.username).toLowerCase().includes(term));
    const buttons = rows2.map((user) => button(s.doc, "worker", user.username, user.display_name || user.username, s.names.has(user.username)));
    s.get("people").replaceChildren(...buttons);
    if (!rows2.length) s.get("people").textContent = term ? "No matching crew." : "No eligible crew in your roster.";
    s.get("count").textContent = s.names.size + " selected";
  }
  function preferences(s, write = false) {
    const key = "agmetric.shift.tasks." + s.actor.username;
    try {
      if (write) return s.doc.defaultView.localStorage.setItem(key, JSON.stringify(s.prefs));
      const saved = JSON.parse(s.doc.defaultView.localStorage.getItem(key) || "{}");
      const known = (id) => Object.hasOwn(shiftCatalog, id);
      for (const name of ["recent", "pins"])
        s.prefs[name] = Array.isArray(saved[name]) ? saved[name].filter(known).slice(0, 5) : [];
    } catch {
      s.get("memory").textContent = "Recent tasks and pins are available in this drawer only.";
    }
  }
  function taskList(s) {
    const words = s.get("search").value.trim().toLowerCase().split(/\s+/);
    const visible2 = tasks.filter((item) => (s.group === "All" || item.group === s.group) && words.every((word) => item.search.includes(word)));
    const title = (key) => tasks.find((task) => task.key === key).title;
    const option = (key) => button(s.doc, "task", key, title(key), key === s.task);
    const favorites = [.../* @__PURE__ */ new Set([...s.prefs.pins, ...s.prefs.recent])];
    s.get("recent").replaceChildren(...favorites.map(option));
    s.get("recent").parentElement.hidden = !favorites.length;
    s.get("groups").replaceChildren(...groups3.map((name) => button(s.doc, "group", name, name, s.group === name)));
    s.get("tasks").replaceChildren(...visible2.map((item) => option(item.key)));
    if (!visible2.length) s.get("tasks").textContent = "No matching views.";
    s.get("picked").textContent = s.task ? title(s.task) : "Choose a view";
    s.get("pin").disabled = !s.task;
    s.get("pin").setAttribute("aria-pressed", String(s.prefs.pins.includes(s.task)));
  }
  function controls2(s) {
    const ready = s.names.size > 0 && s.task && !s.busy;
    s.get("edit").disabled = s.task === "av";
    if (s.task === "av") s.level = "VIEW_ONLY";
    for (const el of s.dialog.querySelectorAll("[data-level]")) el.setAttribute("aria-pressed", String(el.dataset.level === s.level));
    const options = shiftDurations.map((name) => button(s.doc, "duration", name, name, s.duration === name));
    s.get("times").replaceChildren(...options);
    s.get("end").hidden = s.duration !== "End of Shift";
    s.get("move").disabled = s.get("stack").disabled = !ready;
    s.get("permanent").hidden = !managers.has(s.actor.role) || !s.permanent;
    s.get("permanent").disabled = s.busy || s.names.size !== 1;
  }
  function choose2(s, data) {
    if (data.worker) {
      if (s.names.has(data.worker)) s.names.delete(data.worker);
      else s.names.add(data.worker);
      crewList(s);
    }
    for (const field3 of ["task", "group", "level", "duration"]) if (data[field3]) s[field3] = data[field3];
    if (data.qv === "pin" && s.task) {
      const pins = s.prefs.pins;
      s.prefs.pins = pins.includes(s.task) ? pins.filter((id) => id !== s.task) : [s.task, ...pins].slice(0, 5);
      preferences(s, true);
    }
    if (data.task || data.group || data.qv === "pin") taskList(s);
    controls2(s);
  }
  function grantRow(s, row3, now) {
    const line = s.doc.createElement("div");
    line.className = "qv-choice";
    const time = row3.expires_at ? Math.ceil((Date.parse(row3.expires_at) - now) / 6e4) + "m left" : "Until moved";
    const title = tasks.find((item) => item.key === row3.task).title;
    line.append([row3.display_name || row3.username, title, row3.level === "FULL_EDIT" ? "Edit" : "See", time].join(" \xB7 "));
    if (row3.can_manage && row3.expires_at) line.append(button(s.doc, "extend", row3.grant_id, "+30m"));
    if (row3.can_manage) line.append(button(s.doc, "revoke", row3.grant_id, "End"));
    return line;
  }
  async function activeShifts(s) {
    const list = s.get("active"), sequence = ++s.sequence;
    try {
      const { grants, as_of } = await s.commands.listActiveCrewTaskGrants(s.farm);
      if (!s.current()) return s.dialog.close();
      if (sequence !== s.sequence) return;
      const stamp = Date.parse(as_of);
      list.replaceChildren(...grants.length ? grants.map((row3) => grantRow(s, row3, stamp)) : ["No active shifts."]);
      s.get("refresh").textContent = "Refresh shifts \xB7 " + s.farm + " \xB7 " + new Date(stamp).toLocaleTimeString();
    } catch {
      if (sequence === s.sequence) list.textContent = "Active shifts unavailable. Refresh to retry.";
    }
  }
  async function assign(s, stack) {
    const end = s.duration === "End of Shift" ? Date.parse(s.get("until").value) : null;
    if (end !== null && !(end > Date.now() && end <= Date.now() + 864e5)) return "Choose a future shift end within 24 hours.";
    const input = { users: [...s.names], task: s.task, level: s.level, duration: s.duration, shiftEnd: end && new Date(end).toISOString() };
    const saved = await (stack ? s.commands.stackUserTaskGrants(input) : s.commands.moveUsersToTask(input));
    if (!s.current()) return;
    s.prefs.recent = [s.task, ...s.prefs.recent.filter((id) => id !== s.task)].slice(0, 5);
    preferences(s, true);
    taskList(s);
    s.get("move").textContent = "Move Now";
    const until = saved.expires_at ? "until " + new Date(saved.expires_at).toLocaleTimeString() : "until moved";
    return (stack ? "Stacked" : "Moved") + " \xB7 " + saved.count + " \xB7 " + s.get("picked").textContent + " \xB7 " + until;
  }
  async function send(s, { extend, revoke, qv }) {
    const note = s.get("result");
    s.busy = s.get("fields").disabled = true;
    controls2(s);
    note.textContent = "Checking shifts\u2026";
    try {
      let message2 = "";
      if (extend || revoke) {
        const receipt2 = await (extend ? s.commands.extendTaskGrant(extend, 30) : s.commands.revokeTaskGrant(revoke));
        message2 = receipt2.action === "extend" ? "Extended by 30 minutes." : "Shift ended.";
      } else if (qv !== "refresh") message2 = await assign(s, qv === "stack");
      if (!s.current()) return s.dialog.close();
      note.textContent = message2;
      await activeShifts(s);
    } catch {
      note.textContent = "Assignment unconfirmed. Refresh shifts before retrying.";
      s.get("active").replaceChildren();
    } finally {
      s.busy = s.get("fields").disabled = false;
      controls2(s);
    }
  }
  function bindDrawer(s) {
    const { dialog } = s;
    dialog.addEventListener("click", (event) => {
      const target = event.target.closest("button");
      if (!target || target.disabled || s.busy) return;
      const key = target.dataset.qv;
      if (!s.current() || key === "close") return dialog.close();
      if (target.dataset.extend || target.dataset.revoke || ["move", "stack", "refresh"].includes(key)) return void send(s, target.dataset);
      if (key === "permanent") {
        dialog.close();
        return s.permanent(s.people.find((user) => s.names.has(user.username)));
      }
      choose2(s, target.dataset);
    });
    dialog.addEventListener("input", (event) => {
      if (event.target === s.get("search")) taskList(s);
      if (event.target === s.get("person")) crewList(s);
    });
    const life = new AbortController();
    const options = { signal: life.signal };
    s.doc.defaultView.addEventListener("agmetric:logout", () => dialog.close(), options);
    s.doc.defaultView.addEventListener("agmetric-roster-policy", () => {
      if (!s.current()) dialog.close();
    }, options);
    dialog.addEventListener("cancel", (event) => {
      if (s.busy) event.preventDefault();
    });
    dialog.addEventListener("close", () => life.abort(), { once: true });
    life.signal.addEventListener("abort", () => dialog.remove(), { once: true });
  }
  var markup = `<header><strong>Move Crew / Quick View</strong><button type="button" data-qv="close" aria-label="Close">\xD7</button></header>
<fieldset data-qv="fields"><section><button type="button" data-qv="refresh">Active crew shifts</button><div data-qv="active" aria-live="polite"></div></section>
<section><b>Crew</b> <small data-qv="count"></small><input data-qv="person" type="search" placeholder="Find crew\u2026" aria-label="Find crew"><div class="qv-strip" data-qv="people"></div></section>
<section><div hidden><b>Recent / Pinned Tasks</b><div class="qv-strip" data-qv="recent"></div></div><input data-qv="search" type="search" placeholder="Search Views\u2026" aria-label="Search Views"><div class="qv-strip" data-qv="groups"></div><div data-qv="tasks"></div>
<div class="qv-choice"><strong data-qv="picked"></strong><button type="button" data-qv="pin">Pin</button></div><small data-qv="memory"></small></section>
<section><div class="qv-pair"><button type="button" data-level="VIEW_ONLY">Work / See</button><button type="button" data-level="FULL_EDIT" data-qv="edit">Build / Edit</button></div>
<div data-qv="times"></div><label data-qv="end" hidden>Shift end \xB7 device time<input data-qv="until" type="datetime-local"></label><button type="button" data-qv="permanent" hidden>Permanent \xB7 Change By User \u2197</button></section></fieldset>
<footer><output role="status" data-qv="result">Move replaces temporary tasks. Stack keeps them.</output>
<div class="qv-pair"><button type="button" data-qv="move">Move To Task</button><button type="button" data-qv="stack">+ Stack Extra View</button></div></footer>`;
  function openCrewDrawer(doc, options) {
    const { actor, users, commands, current } = options;
    if (!actor?.is_active || !dispatchers.has(actor.role) || !commands || !current()) return null;
    const existing = doc.querySelector("dialog.qv-drawer[open]");
    if (existing) return existing;
    const dialog = Object.assign(doc.createElement("dialog"), { className: "qv-drawer", innerHTML: markup });
    dialog.setAttribute("aria-label", "Move Crew / Quick View");
    const get = (name) => dialog.querySelector('[data-qv="' + name + '"]');
    const s = {
      ...options,
      doc,
      dialog,
      get,
      people: rosterChoices(actor, users),
      names: /* @__PURE__ */ new Set(),
      group: "All",
      prefs: { pins: [], recent: [] },
      level: "VIEW_ONLY",
      duration: "30m",
      task: "",
      busy: false,
      sequence: 0
    };
    get("pin").insertAdjacentHTML("afterbegin", doc.defaultView.AgMetricActionIcons?.pin || "");
    preferences(s);
    crewList(s);
    taskList(s);
    controls2(s);
    bindDrawer(s);
    doc.body.append(dialog);
    dialog.showModal();
    void activeShifts(s);
    return dialog;
  }
  function mountCrewLauncher(host, source, permanent) {
    const doc = host.ownerDocument;
    if (host.querySelector("[data-qv-launch]")) return;
    const trigger = button(doc, "qvLaunch", "crew", "Move Crew / Quick View");
    trigger.insertAdjacentHTML("afterbegin", doc.defaultView.AgMetricActionIcons?.zap || "");
    trigger.setAttribute("aria-haspopup", "dialog");
    const status = Object.assign(doc.createElement("span"), { role: "status" });
    trigger.addEventListener("click", async () => {
      const access = () => doc.defaultView.GncUserRosterAccess?.effectiveCapabilities()?.quickViews;
      const commands = access();
      const farm = getBloomscapesFarm();
      const current = () => !!commands && commands === access() && host.isConnected && farm === getBloomscapesFarm();
      trigger.disabled = true;
      status.textContent = "Loading crew\u2026";
      try {
        const { users, username } = await source();
        const dialog = openCrewDrawer(doc, { actor: users.find((row3) => row3.username === username), users, commands, current, permanent, farm });
        status.textContent = dialog ? "" : "Signed dispatch access required.";
      } catch {
        status.textContent = "Crew unavailable. Reopen after the roster loads.";
      } finally {
        trigger.disabled = false;
      }
    });
    host.append(trigger, status);
  }

  // src/views/user-controls-toggle-panel.js
  function renderRosterStatusSwitch(doc, entry, changeStatus) {
    const label = rosterElement(doc, "label");
    label.className = "roster-switch";
    const input = rosterElement(doc, "input");
    input.type = "checkbox";
    input.checked = entry.is_active;
    input.setAttribute("role", "switch");
    input.setAttribute("aria-label", "Account Active");
    const track2 = rosterElement(doc, "span");
    track2.className = "roster-switch-track";
    track2.setAttribute("aria-hidden", "true");
    input.addEventListener("change", async () => {
      if (!await changeStatus(input.checked)) input.checked = entry.is_active;
    });
    label.append(input, track2, rosterElement(doc, "span", "Account Active"));
    return label;
  }
  function rosterRoleDraft(user, role) {
    const farms = Object.keys(ROSTER_FARMS).filter((key) => role.farm_toggles[key]);
    const assigned = ["vp", "foreman", "crew-lead", "crew"].includes(role.role);
    const primary_farm = assigned || farms.includes(user.primary_farm) ? user.primary_farm : farms[0];
    const overrides = assigned ? Object.fromEntries(Object.keys(ROSTER_FARMS).map((key) => [key, key === primary_farm])) : {};
    return { role: role.role, primary_farm, user_farm_overrides: overrides, user_module_overrides: {}, user_sub_feature_overrides: {} };
  }
  function roleDenial(model, role) {
    const { entry, scope, users } = model;
    if (!role || !scope.canEdit(entry)) return "This member is protected.";
    const changed = role.role !== entry.role;
    const tier = changed ? rosterRoleTier(role.role) : entry.tier_level;
    if (changed && !scope.canRole(role.role)) return "This role is above your authority.";
    if (users.some((row3) => row3.reports_to === entry.username && row3.tier_level <= tier)) return "Reassign direct reports first.";
    try {
      rosterEditContact(model, entry, rosterRoleDraft(entry, role));
      return "";
    } catch (error) {
      if (!(error instanceof Error) || error instanceof TypeError) throw error;
      return error.message;
    }
  }
  function renderRosterRoleChoice(doc, model) {
    const { entry, roles, commands } = model;
    const label = rosterElement(doc, "label", "Role");
    const select2 = rosterElement(doc, "select");
    for (const role of roles) {
      if (role.role === "super-admin" && role.role !== entry.role) continue;
      const option = rosterElement(doc, "option", rosterRoleLabel(role.role));
      option.value = role.role;
      option.title = role.role === entry.role ? "" : roleDenial(model, role);
      option.disabled = Boolean(option.title);
      select2.append(option);
    }
    select2.value = entry.role;
    select2.addEventListener("change", () => {
      const role = roles.find((candidate) => candidate.role === select2.value);
      if (role) void commands.changeRole(role);
    });
    label.append(select2);
    return label;
  }
  function renderRosterAccountControls(doc, model) {
    const { entry, commands, baseline } = model;
    const controls3 = rosterElement(doc, "div");
    controls3.className = "roster-actions roster-quick-controls";
    const reset = rosterButton(doc, "Reset Toggles to Role Default", commands.reset);
    if (!model.statusOnly) controls3.append(renderRosterStatusSwitch(doc, entry, commands.changeStatus));
    reset.title = roleDenial(model, baseline);
    reset.disabled = Boolean(reset.title);
    controls3.append(
      renderRosterRoleChoice(doc, model),
      rosterLeaderField(doc, model, (reports_to) => model.save({ contact: { reports_to } }))
    );
    controls3.append(reset);
    return controls3;
  }
  function restrictAccessFields(panel, { scope }) {
    const farms = Object.keys(ROSTER_FARMS);
    const modules = Object.entries(ROSTER_MODULES);
    const farmGroup = panel.querySelector(".roster-farm-toggles");
    farmGroup.querySelectorAll("input").forEach((input, i) => {
      input.disabled = !scope.canToggle("farm", farms[i]);
    });
    for (const option of farmGroup.querySelectorAll("option")) {
      option.disabled = !scope.canToggle("farm", option.value);
    }
    panel.querySelectorAll(".roster-module").forEach((row3, index) => {
      const [module, config] = modules[index];
      const features = Object.keys(config.features);
      if (module !== "walkie") row3.querySelector("input").disabled = !scope.canToggle("module", module);
      row3.querySelectorAll("details input").forEach((input, i) => {
        input.disabled = !scope.canToggle("feature", module + "." + features[i]);
      });
    });
  }
  function renderRosterControls(doc, model) {
    const fields2 = rosterElement(doc, "fieldset");
    fields2.className = "roster-control-panel";
    fields2.disabled = model.locked;
    if (!model.roleMode) fields2.append(renderRosterAccountControls(doc, model));
    const permissionPanel = renderRosterPermissionInspector(doc, { ...model, values: model.entry });
    restrictAccessFields(permissionPanel, model);
    permissionPanel.querySelector(".roster-farm-toggles h3")?.replaceChildren("Farm Access Toggles");
    const heading = [...permissionPanel.children].find((child2) => child2.tagName === "H3");
    heading?.replaceChildren("Module & View Access Toggles");
    fields2.append(permissionPanel);
    if (!model.roleMode && model.scope.chief && !["super-admin", "admin", "administrator", "manager"].includes(model.entry.role)) {
      fields2.append(renderRosterRepAccess(doc, model));
    }
    if (!model.statusOnly) return fields2;
    const group2 = rosterElement(doc, "section");
    group2.append(renderRosterStatusSwitch(doc, model.entry, model.commands.changeStatus), fields2);
    return group2;
  }
  function renderRosterRepAccess(doc, { entry, users, save, openModules }) {
    const policy = entry.request_rep_policy || {};
    const reps = policy.reps || {};
    const section = rosterElement(doc, "details");
    section.className = "roster-module";
    section.open = openModules.has("request-reps");
    section.addEventListener("toggle", () => section.open ? openModules.add("request-reps") : openModules.delete("request-reps"));
    section.append(rosterElement(doc, "summary", "Sales Rep Request Access"));
    const apply = (next) => save({ request_rep_policy: { ...policy, ...next } });
    for (const rep of users.filter((user) => user.is_active && rosterRoleKey(user.role) === "rep")) {
      const label = "Rep: " + rep.display_name;
      const granted = reps[rep.username] ?? rep.username === entry.username;
      section.append(rosterToggle(doc, label, granted, "", (enabled) => {
        apply({ reps: { ...reps, [rep.username]: enabled } });
      }));
    }
    return section;
  }

  // src/views/user-roster-card-drilldown.js
  function rosterBadge(doc, value, className = "") {
    const badge = rosterElement(doc, "span", value);
    badge.className = "roster-badge " + className;
    return badge;
  }
  function accountBadge(doc, active3) {
    return rosterBadge(doc, active3 ? "Active" : "Deactivated", active3 ? "roster-active" : "roster-inactive");
  }
  function rosterMetric(doc, title, values) {
    const tile = rosterElement(doc, "span");
    tile.className = "roster-card-metric";
    const caption = rosterElement(doc, "span", title);
    caption.className = "roster-metric-label";
    tile.append(caption, ...values.length ? values : [rosterElement(doc, "span", "\u2014")]);
    return tile;
  }
  function contactMetric(doc, contact) {
    const fields2 = [["work_phone", "Phone"], ["home_phone", "Home"], ["extension", "Ext"], ["cell_phone", "Cell"]];
    const values = fields2.filter(([key]) => contact[key]).map(([key, label]) => rosterElement(doc, "span", label + " " + contact[key]));
    return rosterMetric(doc, "Phone / Ext / Cell", values);
  }
  function departmentMetric(doc, contact) {
    const values = [];
    if (contact.department) values.push(rosterElement(doc, "span", contact.department));
    if (contact.department_number) values.push(rosterElement(doc, "span", "Dept # " + contact.department_number));
    if (contact.salesrepid) values.push(rosterElement(doc, "span", "SPD " + contact.salesrepid));
    return rosterMetric(doc, "Dept # / SPD", values);
  }
  function accessMetric(doc, user) {
    const moduleKeys = Object.keys(ROSTER_MODULES);
    const count2 = moduleKeys.filter((key) => user.effective_modules[key] === true).length;
    const custom = [user.user_module_overrides, user.user_sub_feature_overrides].some((toggles) => Object.keys(toggles || {}).length > 0);
    return rosterMetric(doc, "Access", [
      rosterElement(doc, "span", count2 + "/" + moduleKeys.length + " Modules ON"),
      rosterBadge(doc, custom ? "+ Custom Toggles" : "Role Default")
    ]);
  }
  function rosterCard(doc, id, title, pick) {
    const item = rosterElement(doc, "li");
    const card = rosterButton(doc, "", () => pick(id));
    card.className = "roster-card";
    card.dataset.rosterEntry = String(id);
    card.setAttribute("aria-label", title);
    const heading = rosterElement(doc, "span");
    heading.className = "roster-card-heading";
    heading.append(rosterElement(doc, "strong", title));
    const tiles = rosterElement(doc, "span");
    tiles.className = "roster-card-metrics";
    tiles.id = "roster-card-metrics-" + id;
    card.setAttribute("aria-describedby", tiles.id);
    const open = rosterElement(doc, "span", "Open Controls \u203A");
    open.className = "roster-card-open";
    card.append(heading, tiles, open);
    item.append(card);
    return { item, heading, tiles };
  }
  function renderRosterUserCard(doc, user, pick) {
    const { item, heading, tiles } = rosterCard(doc, user.roster_id, user.username.toLowerCase(), pick);
    const contact = user.contact || {};
    if (user.display_name && user.display_name !== user.username) heading.append(rosterElement(doc, "span", user.display_name));
    heading.append(rosterBadge(doc, rosterRoleLabel(user.role)), rosterBadge(doc, rosterTierTitle(user)), accountBadge(doc, user.is_active));
    tiles.append(
      rosterMetric(doc, "Farms", user.effective_farms.map((farm) => rosterBadge(doc, farm))),
      contactMetric(doc, contact),
      departmentMetric(doc, contact),
      accessMetric(doc, user),
      rosterMetric(doc, "Email", contact.email ? [rosterElement(doc, "span", contact.email)] : [])
    );
    return item;
  }
  function renderRosterRoleCard(doc, role, count2, pick) {
    const { item, tiles } = rosterCard(doc, role.role, rosterRoleLabel(role.role), pick);
    const enabled = Object.values(ROSTER_MODULES).length;
    const active3 = Object.keys(ROSTER_MODULES).filter((key) => role.module_toggles[key] === true).length;
    const farms = Object.keys(role.farm_toggles).filter((key) => role.farm_toggles[key] === true);
    tiles.append(
      rosterMetric(doc, "Users", [rosterElement(doc, "span", String(count2))]),
      rosterMetric(doc, "Farms", farms.map((farm) => rosterBadge(doc, farm))),
      rosterMetric(doc, "Access", [rosterElement(doc, "span", active3 + "/" + enabled + " Modules ON")])
    );
    return item;
  }
  function assignedItemsNotice(doc, { entry, commands }) {
    const notice2 = rosterElement(doc, "aside");
    notice2.className = "roster-owner-notice";
    const text = "Owns " + entry.assigned_item_count + " Assigned Items \u2014 kept intact. Reassign anytime in Table Management -> Assigned Items.";
    notice2.append(rosterElement(doc, "span", text), rosterButton(doc, "Assigned Items", commands.assignedItems));
    return notice2;
  }
  function rosterRoleEntries(state, pick) {
    const counts = Object.groupBy(state.users, (user) => user.role);
    const term = String(state.controlQuery || "").trim().toLowerCase();
    const matching = state.roles.filter(({ role }) => rosterRoleLabel(role).toLowerCase().includes(term));
    const roles = matching.length ? matching : state.roles;
    const templates = roles.filter((row3) => !counts[row3.role]);
    state.templates.hidden = !templates.length;
    state.templates.replaceChildren(rosterElement(state.doc, "strong", "Unassigned role templates"));
    for (const { role } of templates) {
      const button2 = rosterButton(state.doc, rosterRoleLabel(role), () => pick(role));
      button2.dataset.rosterEntry = role;
      state.templates.append(button2);
    }
    return roles.filter((row3) => counts[row3.role]).map((row3) => renderRosterRoleCard(state.doc, row3, counts[row3.role].length, pick));
  }
  function rosterDetailTabs(doc, model) {
    const tabs = rosterElement(doc, "div");
    tabs.className = "roster-tabs roster-detail-tabs";
    tabs.setAttribute("aria-label", "User card panels");
    for (const [key, label] of [["controls", "Edit User Role"], ["profile", "Edit Personal Info"]]) {
      const tab = rosterButton(doc, label, () => model.changeTab(key));
      tab.dataset.rosterTab = key;
      tab.setAttribute("aria-pressed", String(model.activeTab === key));
      tabs.append(tab);
    }
    return tabs;
  }
  function renderRosterCardDetail(doc, model) {
    const { entry, roleMode, activeTab } = model;
    const frame = rosterElement(doc, "section");
    const header3 = rosterElement(doc, "header");
    header3.className = "roster-detail-header";
    const back = rosterBackButton(doc, roleMode ? "\u2039 Back to Roles" : "\u2039 Back to User Roster", model.back);
    const title = rosterElement(doc, "h2", roleMode ? rosterRoleLabel(entry.role) : entry.username.toLowerCase());
    title.tabIndex = -1;
    const actions = rosterElement(doc, "div");
    actions.className = "roster-actions roster-credentials";
    actions.append(back);
    if (!roleMode && entry.is_active && model.scope?.canEdit(entry) && (model.scope.chief || model.scope.actor?.role === "admin")) {
      actions.append(credentialControls(doc, entry));
    }
    header3.append(actions, title);
    if (!roleMode) {
      const meta = rosterElement(doc, "div");
      meta.className = "roster-detail-meta";
      if (entry.display_name !== entry.username) meta.append(rosterElement(doc, "span", entry.display_name));
      meta.append(rosterBadge(doc, rosterRoleLabel(entry.role)), rosterBadge(doc, rosterTierTitle(entry)), accountBadge(doc, entry.is_active));
      header3.append(meta, rosterDetailTabs(doc, model));
    }
    frame.append(header3);
    if (!roleMode && entry.assigned_item_count > 0) frame.append(assignedItemsNotice(doc, model));
    frame.append(roleMode || activeTab === "controls" ? renderRosterControls(doc, model) : renderRosterProfileEditor(doc, model));
    return frame;
  }
  function credentialControls(doc, entry) {
    const dialog = rosterElement(doc, "dialog");
    dialog.className = "roster-credential-dialog";
    dialog.setAttribute("aria-label", "Account security for " + entry.username);
    const open = rosterButton(doc, "Reset Password", () => {
      if (!dialog.open) dialog.showModal();
      void loadCredentialControls(doc, entry, dialog);
    });
    dialog.addEventListener("close", () => {
      dialog.replaceChildren();
      open.focus();
    });
    const fragment = doc.createDocumentFragment();
    fragment.append(open, dialog);
    return fragment;
  }
  async function loadCredentialControls(doc, entry, dialog) {
    const status = rosterElement(doc, "p", "Checking passkeys\u2026");
    status.setAttribute("role", "status");
    const fields2 = rosterElement(doc, "fieldset");
    const close = rosterButton(doc, "Close", () => dialog.close());
    const form = rosterElement(doc, "form");
    const label = rosterElement(doc, "label", "Custom Password");
    const password = rosterElement(doc, "input");
    password.type = "password";
    password.autocomplete = "new-password";
    password.minLength = 15;
    password.placeholder = "Leave blank for a unique password";
    label.append(password);
    const reset = rosterElement(doc, "button", "Reset Password");
    reset.type = "submit";
    fields2.append(label, reset);
    form.append(fields2);
    dialog.replaceChildren(rosterElement(doc, "strong", entry.username), status, form, close);
    const controls3 = { dialog, fields: fields2, status, entry, password };
    const revoke = (version) => {
      if (doc.defaultView.confirm("Revoke all passkeys and sessions for " + entry.username + "?")) {
        void changeCredentials(controls3, version);
      }
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void changeCredentials(controls3, null);
    });
    try {
      const keys = await administerRosterCredential(entry);
      if (!status.isConnected || fields2.disabled) return;
      status.textContent = "Face ID / Fingerprint \xB7 " + keys.passkeys + " registered";
      if (keys.passkeys && keys.version) fields2.append(rosterButton(doc, "Clear lost-device passkeys", () => revoke(keys.version)));
    } catch {
      if (!fields2.disabled) status.textContent = "Passkey status unavailable.";
    }
  }
  async function changeCredentials({ dialog, fields: fields2, status, entry, password }, clearVersion) {
    if (fields2.disabled || !dialog.open || !fields2.isConnected) return;
    fields2.disabled = true;
    const generated = !password.value && !clearVersion;
    const chosen = generated ? crypto.randomUUID() : password.value;
    password.value = "";
    status.textContent = clearVersion ? "Revoking passkeys\u2026" : "Resetting password\u2026";
    try {
      const command2 = clearVersion ? { clearVersion } : { password: chosen };
      const receipt2 = await administerRosterCredential(entry, command2);
      if (!dialog.open || !fields2.isConnected) return;
      status.textContent = clearVersion ? receipt2.cleared + " passkeys revoked. Sessions ended." : "Password reset for " + entry.username + " \u2014 ready to log in now.";
      entry.revision = receipt2.revision ?? entry.revision;
      fields2.replaceChildren();
      if (generated) {
        const label = rosterElement(dialog.ownerDocument, "label", "Share privately. Shown only once.");
        password.readOnly = true;
        password.type = "text";
        password.value = chosen;
        label.append(password);
        fields2.append(label);
        fields2.disabled = false;
        password.select();
      }
    } catch {
      status.textContent = "Change unconfirmed. Check the account and use a unique password of 15\u201372 bytes.";
      fields2.disabled = false;
    }
  }

  // src/views/user-roster-access-view.js
  function findRosterEntry(state) {
    return state.mode !== "roles" ? state.users.find((row3) => row3.roster_id === state.selected) : state.roles.find((row3) => row3.role === state.selected);
  }
  function renderRosterToolbar(state) {
    const { doc, host } = state;
    const tabs = rosterViewTabs(state);
    const tools = rosterElement(doc, "div");
    tools.className = "roster-filters";
    const roles = rosterFilterSelect(doc, "Filter role", [["", "All roles"]]);
    const farms = rosterFilterSelect(doc, "Filter farm", [["", "All farms"], ...Object.keys(ROSTER_FARMS).map((key) => [key, key])]);
    const statuses = rosterFilterSelect(doc, "Filter status", [["", "All statuses"], ["active", "Active"], ["inactive", "Deactivated"]]);
    state.filters = { search: { value: "" }, roles, farms, statuses };
    for (const control2 of [roles, farms, statuses]) {
      control2.addEventListener("change", () => paintRosterList(state));
      tools.append(control2);
    }
    state.add = rosterButton(doc, "Add user", () => rosterAddAction(state));
    state.add.hidden = true;
    tools.append(state.add);
    state.crew = rosterElement(doc, "div");
    tools.append(state.crew);
    mountCrewLauncher(state.crew, () => state, (user) => {
      if (!state.current() || !state.scope.canEdit(user)) {
        state.status.textContent = "Permanent access requires edit rights for this user.";
        return;
      }
      state.mode = "users";
      selectRosterEntry(state, user.roster_id);
    });
    state.toolbar = rosterElement(doc, "div");
    state.templates = rosterElement(doc, "section");
    state.templates.className = "roster-actions roster-templates";
    state.toolbar.append(tabs, tools, state.templates);
    state.master = rosterElement(doc, "div");
    state.master.className = "roster-master";
    state.master.setAttribute("aria-live", "polite");
    host.append(state.master, state.toolbar);
  }
  function selectRosterEntry(state, id) {
    state.listOrigin = state.list.scrollTop;
    state.selected = id;
    state.activeTab = "controls";
    state.openModules.clear();
    paintRosterWorkspace(state);
    state.detail.querySelector("h2")?.focus({ preventScroll: true });
    globalThis.updateGlobalBackButton?.();
  }
  function returnToRosterList(state) {
    const id = state.selected;
    state.selected = null;
    state.controlQuery = "";
    state.restoreId = id;
    paintRosterWorkspace(state);
    state.list.scrollTop = state.listOrigin;
    state.host.querySelectorAll("button[data-roster-entry]").forEach((button2) => {
      if (button2.dataset.rosterEntry !== String(id)) return;
      state.restoreId = null;
      button2.focus({ preventScroll: true });
    });
    globalThis.updateGlobalBackButton?.();
  }
  function paintRosterList(state) {
    const { list, mode, filters } = state;
    const userMode = mode !== "roles";
    state.add.hidden = !state.scope.chief;
    for (const element2 of [filters.roles, filters.farms, filters.statuses]) element2.hidden = !userMode;
    state.add.textContent = userMode ? "+ Add User" : "Add role";
    state.templates.hidden = true;
    const pick = (id) => selectRosterEntry(state, id);
    if (state.restoreId == null) list.scrollTop = 0;
    if (mode === "users") {
      const users = visibleRosterUsers(state, rosterRoleLabel);
      renderRosterWindow(state, users, (user) => renderRosterUserCard(state.doc, user, pick));
      if (!users.length) list.append(rosterElement(state.doc, "li", "No matches"));
      return;
    }
    state.doc.defaultView?.GncCardWindow?.destroy(list);
    delete list.dataset.rosterTotal;
    const entries = mode === "tree" ? rosterTreeRows(state, visibleRosterUsers(state, rosterRoleLabel), pick) : rosterRoleEntries(state, pick);
    list.replaceChildren(...entries);
    if (!entries.length && state.templates.hidden) list.append(rosterElement(state.doc, "li", "No matches"));
  }
  function issueRosterLink(state, user, fields2) {
    return runRosterPanelCommand(state, () => issueRosterEnrollmentLink(user, fields2), (receipt2) => {
      if (receipt2.is_active !== false) openEnrollmentHandoff(state.host, receipt2, Boolean(user));
      void refreshRosterWorkspace(state);
    });
  }
  function rosterUserCommands(state, user, baseline) {
    return {
      changeRole: (role) => submitRosterUser(state, user, rosterRoleDraft(user, role)),
      reset: () => submitRosterUser(state, user, rosterRoleDraft(user, baseline)),
      issue: state.scope.chief && state.scope.canEdit(user) && user.is_active ? () => issueRosterLink(state, user, null) : null,
      changeStatus: (active3) => rosterChangeAccountStatus(state, user, active3),
      assignedItems: () => openManagerTableManagement("assigned-items"),
      saveProfile: (contact) => submitRosterUser(state, user, { contact }, false)
    };
  }
  function paintRosterInspector(state, entry) {
    const roleMode = state.mode === "roles";
    const baseline = roleMode ? null : state.roles.find((role) => role.role === entry.role);
    const save = (patch) => roleMode ? submitRosterRole(state, { ...entry, ...patch }) : submitRosterUser(state, entry, patch);
    const commands = roleMode ? {} : rosterUserCommands(state, entry, baseline);
    const scope = state.scope;
    const locked = roleMode ? !scope.chief || entry.role === "super-admin" : !scope.canEdit(entry);
    state.detail.replaceChildren(renderRosterCardDetail(state.doc, {
      entry,
      roleMode,
      scope,
      baseline,
      roles: state.roles,
      users: state.users,
      openModules: state.openModules,
      locked,
      save,
      commands,
      statusOnly: scope.chief && state.lockdown?.is_locked && entry.username === "megan_kelly",
      activeTab: state.activeTab,
      back: () => returnToRosterList(state),
      changeTab: (tab) => changeRosterTab(state, entry, tab)
    }));
    globalThis.filterRosterInspector?.(state.detail, state.controlQuery);
  }
  function changeRosterTab(state, entry, tab) {
    state.activeTab = tab;
    paintRosterInspector(state, entry);
    state.detail.querySelector('[data-roster-tab][aria-pressed="true"]')?.focus();
  }
  function paintRosterWorkspace(state) {
    state.scope = rosterCeiling(state.users, state.username);
    state.crew.hidden = !state.scope.actor || state.busy || state.mode === "roles";
    paintMasterAccounts(state, (lock) => runRosterPanelCommand(state, () => setMasterAccounts(state.users, lock), (result) => {
      Object.assign(state, result);
      indexRosterSearch(state.users, rosterRoleLabel);
      state.doc.defaultView?.GncEnterpriseShellPoll?.rememberRoster?.(state.users);
    }));
    for (const [key, button2] of state.tabs) button2.hidden = key === "roles" && !state.scope.chief;
    if (state.mode === "roles" && !state.scope.chief) state.mode = "users";
    const entry = findRosterEntry(state);
    state.sync?.();
    state.toolbar.hidden = Boolean(entry);
    state.list.hidden = Boolean(entry);
    state.detail.hidden = !entry;
    if (entry) {
      state.doc.defaultView?.GncCardWindow?.destroy(state.list);
      state.list.replaceChildren();
      paintRosterInspector(state, entry);
      return;
    }
    state.detail.replaceChildren();
    state.tabs.forEach(([key, button2]) => button2.setAttribute("aria-pressed", String(state.mode === key)));
    paintRosterList(state);
  }
  function submitRosterUser(state, user, patch, repaintOnFailure = true) {
    return runRosterPanelCommand(
      state,
      () => saveUserRosterAccess(user, { ...user, contact: {}, ...patch }, patch),
      (saved) => applyRosterUser(state, saved),
      repaintOnFailure
    );
  }
  function submitRosterRole(state, role) {
    return runRosterPanelCommand(state, () => saveUserRosterRole(role), (saved) => {
      state.roles = [...state.roles.filter((row3) => row3.role !== saved.role), saved].sort((a, b) => a.role.localeCompare(b.role));
      state.selected = saved.role;
      void refreshRosterWorkspace(state);
    });
  }
  function rosterAddAction(state) {
    if (state.mode === "roles") {
      const role = state.doc.defaultView.prompt("Role name");
      if (role?.trim()) void submitRosterRole(state, newRosterRole(rosterRoleKey(role.trim().toLowerCase()), "10-PH"));
      return;
    }
    openRosterProfileModal(state.host, { roles: state.roles, users: state.users, save: (fields2) => {
      const selected = { ...fields2, username: normalizeSignedAppUsername(fields2.username), division: fields2.default_farm };
      return issueRosterLink(state, null, selected);
    } });
  }
  async function refreshRosterWorkspace(state) {
    const read = ++state.read;
    try {
      const data = await loadUserRosterAccess();
      if (!state.current() || state.read !== read) return;
      indexRosterSearch(data.users, rosterRoleLabel);
      Object.assign(state, data);
      state.doc.defaultView?.GncEnterpriseShellPoll?.rememberRoster?.(data.users);
      const roleFilter = state.filters.roles;
      const selection = roleFilter.value;
      const roles = rosterFilterSelect(state.doc, "Filter role", [["", "All roles"], ...data.roles.map(({ role }) => [role, rosterRoleLabel(role)])]);
      roleFilter.replaceChildren(...roles.children);
      roleFilter.value = data.roles.some(({ role }) => role === selection) ? selection : "";
      state.status.textContent = data.masterError || "";
      paintRosterWorkspace(state);
    } catch (error) {
      if (state.current() && state.read === read) state.status.textContent = error.message;
    }
  }
  function mountUserRosterAccessView(root) {
    const owner = getSupabaseReadIdentityScope();
    const doc = root.ownerDocument;
    const host = rosterElement(doc, "section");
    host.className = "user-roster-access";
    root.replaceChildren(host);
    const current = () => host.isConnected && owner === getSupabaseReadIdentityScope();
    const state = {
      doc,
      host,
      current,
      paint: () => paintRosterWorkspace(state),
      mode: "users",
      selected: null,
      controlQuery: "",
      treePath: [],
      assign: (user, reports_to) => submitRosterUser(state, user, { contact: { reports_to } }),
      users: [],
      roles: [],
      read: 0,
      busy: false,
      openModules: /* @__PURE__ */ new Set()
    };
    renderRosterToolbar(state);
    state.status = rosterElement(doc, "p", "Loading roster\u2026");
    state.status.setAttribute("role", "status");
    const body = rosterElement(doc, "div");
    body.className = "roster-body";
    state.list = rosterElement(doc, "ul");
    state.list.setAttribute("aria-label", "Roster results");
    state.list.className = "roster-card-list";
    state.detail = rosterElement(doc, "div");
    state.detail.className = "roster-detail";
    body.append(state.list, state.detail);
    host.append(state.status, body);
    paintRosterWorkspace(state);
    void refreshRosterWorkspace(state);
    const controls3 = () => state.selected != null || state.mode === "roles";
    return {
      controls: controls3,
      onRender: (sync) => {
        state.sync = sync;
      },
      query: () => controls3() ? state.controlQuery : state.filters.search.value,
      search: (value) => {
        if (controls3()) state.controlQuery = value;
        else state.filters.search.value = value;
        if (state.selected != null) globalThis.filterRosterInspector(state.detail, value);
        else paintRosterList(state);
      },
      destroy: () => {
        doc.defaultView?.GncCardWindow?.destroy(state.list);
        host.remove();
      }
    };
  }

  // src/core/rep-dock-snapshots.js
  function nurseryDay(now = /* @__PURE__ */ new Date()) {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Chicago" }).format(now);
  }
  function dockIdentity(history2) {
    return {
      owner: getSupabaseReadIdentityScope(),
      farm: getBloomscapesFarm(),
      user: effectiveSalesRepUsername(),
      preview: Boolean(borrowedHelpPreview()),
      history: history2,
      day: nurseryDay(),
      navigation: navTransitionSeq
    };
  }
  function dockCurrent(scope) {
    const view = getCurrentVisibleViewId();
    return (scope.history ? ["historical-requests", "request-history"].includes(view) : view === "docks") && isBloomscapesDriveTour() && JSON.stringify(scope) === JSON.stringify(dockIdentity(scope.history));
  }
  function dockLines(scope, receipt2) {
    if (receipt2?.username !== scope.user || receipt2.farm_code !== scope.farm || receipt2.historical !== scope.history || receipt2.today !== scope.day || typeof receipt2.hasMore !== "boolean" || !Array.isArray(receipt2.rows) || receipt2.rows.length > 100 || receipt2.hasMore && receipt2.rows.length !== 100) throw Error("Dock selection changed.");
    const lines = /* @__PURE__ */ new Map();
    for (const row3 of receipt2.rows) {
      if (!row3.line_key || row3.warehouseid !== scope.farm || !/^\d{4}-\d\d-\d\d$/.test(row3.planstart) || !scope.history && (row3.planstart < scope.day || row3.shipped)) throw Error("Invalid Dock snapshot.");
      const first = lines.get(row3.line_key);
      if (!first) lines.set(row3.line_key, { ...row3 });
      else {
        first.photo_urls = [...first.photo_urls, ...row3.photo_urls];
        first.archive_photo_urls = { ...first.archive_photo_urls, ...row3.archive_photo_urls };
      }
    }
    return [...lines.values()];
  }
  async function readDockSnapshots({ scope, offset, search, signal }) {
    const { client, owner } = await requireBloomscapesSession();
    if (!scope.user || !dockCurrent(scope) || signal.aborted) throw Error("Dock identity changed.");
    const result = await client.rpc("prod_rep_dock_snapshots_v226", {
      p_farm: scope.farm,
      p_preview_username: scope.preview ? scope.user : null,
      p_history: scope.history,
      p_search: search,
      p_offset: offset
    }).abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8e3)]));
    await requireBloomscapesOwner(owner);
    if (!dockCurrent(scope) || signal.aborted) throw Error("Dock identity changed.");
    if (result.error) throw result.error;
    return { rows: dockLines(scope, result.data), more: result.data.hasMore, count: result.data.rows.length };
  }

  // src/core/line-gallery.js
  function driveCandidates(id) {
    if (!/^[\w-]{10,200}$/.test(id || "")) return [];
    return [
      "https://lh3.googleusercontent.com/d/" + id + "=s2048",
      "https://drive.google.com/thumbnail?id=" + id + "&sz=w2048",
      "https://drive.google.com/uc?export=view&id=" + id
    ];
  }
  function galleryPhoto(raw, copies, digest) {
    const url = raw.trim();
    if (url.includes("/storage/v1/") && !url.includes("/storage/v1/object/")) return null;
    if (!/^https:\/\/[^\s]+$/i.test(url)) return null;
    const drive = url.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|[^#]*[?&]id=)([\w-]+)/)?.[1];
    const file = drive || copies[url];
    const thumbnail = globalThis.getSupabaseStaticV2ThumbnailUrl;
    const sizes = thumbnail && !drive ? [thumbnail(url, 320), thumbnail(url, 144)].filter(Boolean) : [];
    const sources = drive ? driveCandidates(file) : [url, ...driveCandidates(file), ...sizes];
    if (!sources.length) return null;
    const hash = typeof digest === "string" && digest || url.match(/\/([a-f0-9]{64})\./i)?.[1];
    const key = hash?.toLowerCase() || file || url.split(/[?#]/)[0];
    return { key, sources, url: sources[0] };
  }
  function photoValues(value) {
    if (Array.isArray(value)) return value.flatMap(photoValues);
    if (typeof value === "string" && value.trim().startsWith("[")) {
      try {
        return photoValues(JSON.parse(value));
      } catch {
        return [];
      }
    }
    const urls = String(value?.url || value?.photo_url || value?.publicUrl || value || "");
    return urls.split(/[,\s]+(?=https:\/\/)|,\s+/).map((url) => ({ url, digest: value?.sha256 }));
  }
  function galleryEntries(values, copies = {}) {
    const entries = /* @__PURE__ */ new Map();
    const seen = /* @__PURE__ */ new Map();
    for (const { url, digest } of photoValues(values)) {
      const photo = galleryPhoto(url, copies, digest);
      if (!photo) continue;
      const prior = seen.get(photo.key) || photo.sources.map((src) => seen.get(src)).find(Boolean);
      const entry = prior || photo;
      if (prior) entry.sources = [.../* @__PURE__ */ new Set([...prior.sources, ...photo.sources])];
      else entries.set(photo.key, photo);
      seen.set(photo.key, entry);
      for (const src of entry.sources) seen.set(src, entry);
    }
    return [...entries.values()];
  }
  function retryGalleryPhoto(image, photo) {
    const index = photo?.sources.indexOf(image.getAttribute("src"));
    if (!(index >= 0) || !photo.sources[index + 1]) return false;
    image.referrerPolicy = "no-referrer";
    image.src = photo.sources[index + 1];
    return true;
  }
  function lineField(row3, name) {
    return String(row3[name] ?? row3[name.toUpperCase()] ?? "").trim().toUpperCase();
  }
  function requestLineKey(row3) {
    const id = lineField(row3, "request_id") || lineField(row3, "unique_id");
    if (!id) return row3;
    return JSON.stringify([id, ...["itemcode", "locationcode", "lotcode"].map((name) => lineField(row3, name))]);
  }
  function requestLines(rows2) {
    const lines = /* @__PURE__ */ new Map();
    for (const row3 of rows2) {
      const key = requestLineKey(row3);
      const current = lines.get(key);
      const photos = [row3.PHOTOS, row3.photos, row3.REQ_PHOTO_LINK, row3.req_photo_link, row3.PHOTO_LINK, row3.photo_link, row3.photo_url];
      const gallery = galleryEntries([current?.gallery, photos], row3.archive_photo_urls);
      if (!current) lines.set(key, { ...row3, gallery });
      else current.gallery = gallery;
    }
    return [...lines.values()];
  }

  // src/views/rep-order-list.js
  var activeDockList;
  function orderCover(card, photos) {
    const cover = document.createElement("span");
    cover.className = "order-photo-cover";
    card.append(cover);
    if (!photos.length) {
      cover.textContent = "No photo";
      return;
    }
    const image = document.createElement("img");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.loading = "lazy";
    image.onerror = () => {
      if (!retryGalleryPhoto(image, photos[0])) image.hidden = true;
    };
    image.src = photos[0].url;
    cover.append(image);
    cover.appendChild(document.createElement("small")).textContent = "1/" + photos.length;
  }
  function orderButton(row3) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "rep-order-line";
    card.dataset.orderLine = row3.line_key;
    card.dataset.fastPressIgnore = "";
    const photos = galleryEntries(row3.photo_urls, row3.archive_photo_urls);
    orderCover(card, photos);
    const title = [row3.commonname, row3.contsize].filter(Boolean).join(" ");
    const fields2 = [
      title,
      [row3.itemcode, row3.locationcode, row3.lotcode, "Qty " + row3.quantityordered].filter(Boolean).join(" \xB7 "),
      [...new Set([row3.customername, row3.consigneename].filter(Boolean))].join(" / "),
      ["Dock " + String(row3.dock || "\u2014").replace(/^dock\s*/i, ""), "Drop " + (row3.stopnumber || "\u2014"), "Trip " + (row3.tripnumber || "\u2014"), row3.planstart].join(" \xB7 "),
      [row3.spec, row3.av_note].filter(Boolean).join(" \xB7 ")
    ];
    for (const field3 of fields2.filter(Boolean)) card.appendChild(document.createElement("span")).textContent = field3;
    if (photos.length) card.onclick = () => openAvPhotoViewer(photos, title, 0, card);
    else card.setAttribute("aria-disabled", "true");
    return card;
  }
  function paintOrders(list) {
    const { host, rows: rows2, error, pending, more, scope } = list;
    const nodes = Array.from(rows2.values(), orderButton);
    if (!scope.user || !nodes.length || pending || error) {
      const message2 = document.createElement("p");
      message2.setAttribute("role", "status");
      message2.textContent = error || (pending ? "Loading orders\u2026" : "No matching orders.");
      nodes.push(message2);
    }
    if (!pending && more && scope.user) {
      const next = document.createElement("button");
      next.type = "button";
      next.className = "rep-order-more";
      next.textContent = error ? "Retry" : "Load more";
      next.onclick = () => void loadOrders(list);
      nodes.push(next);
    }
    host.replaceChildren(...nodes);
  }
  async function loadOrders(list) {
    const current = () => !list.signal.aborted && list.host.isConnected && dockCurrent(list.scope);
    if (!current() || list.pending || !list.scope.user || !list.more) return;
    list.pending = true;
    list.error = "";
    paintOrders(list);
    try {
      const page = await readDockSnapshots(list);
      if (!current()) return;
      for (const row3 of page.rows) list.rows.set(row3.line_key, row3);
      list.offset += page.count;
      list.more = page.more;
    } catch (error) {
      if (current()) list.error = error.message || "Orders could not refresh.";
    } finally {
      list.pending = false;
      if (current()) paintOrders(list);
    }
  }
  function mountOrders(host, scope, search) {
    const controller = new AbortController();
    const list = { scope, host, search, rows: /* @__PURE__ */ new Map(), offset: 0, pending: false, error: "", more: true, signal: controller.signal };
    host.classList.add("rep-order-list");
    if (scope.user) void loadOrders(list);
    else paintOrders(list);
    return { scope, list, dispose: () => {
      controller.abort();
      host.classList.remove("rep-order-list");
      host.replaceChildren();
    } };
  }
  function showLiveSearch(active3, input) {
    const { list } = active3;
    const term = input.value.trim();
    if (list.search === term && !active3.filtered) return;
    const filtered = new Map([...list.rows].filter(([, row3]) => matchesBloomscapesModuleSearch(
      term,
      [row3.commonname, row3.customername, row3.consigneename, row3.itemcode, "Dock", row3.dock, "Trip", row3.tripnumber, row3.locationcode]
    )));
    if (!list.more && !list.search && !list.pending) {
      active3.filtered = Boolean(term);
      paintOrders({ ...list, rows: filtered });
      return;
    }
    active3.dispose();
    activeDockList = { ...mountOrders(list.host, list.scope, term), restore: active3.restore };
  }
  function liveOrders(host, crumb) {
    const input = document.getElementById("docks-search");
    if (activeDockList && dockCurrent(activeDockList.scope) && activeDockList.list.host === host) {
      showLiveSearch(activeDockList, input);
      return;
    }
    clearLiveOrders();
    cancelChunkRenderWorkForView("docks");
    const panel = crumb.parentElement;
    panel.setAttribute("data-rep-docks", "");
    const previous = input.oninput;
    const clear = document.getElementById("docks-search-clear");
    const reset = clear?.onclick;
    if (clear) clear.onclick = () => {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    input.oninput = () => {
      document.getElementById("docks-search-clear")?.classList.toggle("hidden", !input.value);
      liveOrders(host, crumb);
    };
    activeDockList = mountOrders(host, dockIdentity(false), input.value.trim());
    activeDockList.restore = () => {
      input.oninput = previous;
      if (clear) clear.onclick = reset;
      panel.removeAttribute("data-rep-docks");
    };
  }
  function clearLiveOrders() {
    activeDockList?.restore();
    activeDockList?.dispose();
    activeDockList = null;
  }
  function historicalOrders(host, search) {
    return mountOrders(host, dockIdentity(true), search).dispose;
  }

  // src/ui/request-line-gallery.js
  function requestGalleryMarkup(row3, evidence, detail) {
    const photos = row3.gallery?.length ? row3.gallery : galleryEntries([
      row3.PHOTOS,
      row3.REQ_PHOTO_LINK,
      row3.PHOTO_LINK,
      evidence?.PHOTO_LINK,
      evidence?.photo_link
    ]);
    if (!photos.length) return null;
    const urls = escapeHtml(JSON.stringify(photos.map((photo) => photo.url)));
    const handler = "return AgMetricLineGallery.activateRequestGallery(event,this)";
    const activation = 'role="button" tabindex="0" aria-label="View request photos" data-fast-press-ignore data-request-gallery="' + urls + '" onclick="' + handler + '" onkeydown="' + handler + '"';
    const cover = '<span class="app-drive-card-photo order-photo-cover"><img referrerpolicy="no-referrer" alt="" loading="lazy" decoding="async" src="' + escapeHtml(photos[0].url) + '"><small>1/' + photos.length + "</small></span>";
    return { activation, cover, edit: '<button type="button" class="request-open-detail" ' + detail + ">Item Details</button>" };
  }
  function activateRequestGallery(event, card) {
    if (event.type === "keydown" && (event.repeat || !["Enter", " "].includes(event.key))) return true;
    if (shouldIgnoreFastPressTarget(event)) return true;
    event.preventDefault();
    event.stopPropagation();
    const photos = galleryEntries(JSON.parse(card.dataset.requestGallery));
    return openAvPhotoViewer(photos, card.querySelector(".app-drive-card-title")?.textContent.trim(), 0, card);
  }

  // src/ui/home-grid-layout.js
  function homeTileColumns(width, height) {
    return width >= 768 && width > height ? 5 : 2;
  }

  // src/ui/launcher-gestures.js
  function edgeDirection(x, width) {
    if (x >= 24 && x <= 64) return -1;
    if (width - x >= 24 && width - x <= 64) return 1;
    return 0;
  }
  function point(event) {
    return { x: event.clientX, y: event.clientY };
  }
  function stopDwell(press) {
    clearTimeout(press.dwell);
    press.edge = 0;
  }
  function dragBadge(press, grid) {
    const badge = grid.ownerDocument.createElement("div");
    badge.dataset.dragBadge = "";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = press.tile.getAttribute("aria-label")?.replace(/^Open /, "") || press.tile.textContent;
    grid.ownerDocument.body.append(badge);
    return badge;
  }
  function markSlot(grid, api, press) {
    const { x, y } = press;
    const bounds = grid.getBoundingClientRect();
    const valid = y >= bounds.top && y <= bounds.bottom && x >= bounds.left && x <= bounds.right;
    const cols = api.columns();
    const col = Math.floor((x - bounds.left) * cols / bounds.width);
    const row3 = Math.floor((y - bounds.top) * (10 / cols) / bounds.height);
    press.target?.removeAttribute("data-move-target");
    press.target = valid ? api.slot(Math.min(9, row3 * cols + col)) : null;
    press.target?.setAttribute("data-move-target", "");
    return valid;
  }
  function aim(grid, api, press) {
    const valid = markSlot(grid, api, press);
    const edge = valid ? edgeDirection(press.x, grid.ownerDocument.defaultView.innerWidth) : 0;
    if (edge === press.edge) return;
    stopDwell(press);
    if (!edge) return;
    press.edge = edge;
    press.dwell = setTimeout(() => {
      if (press.edge !== edge || !press.tile.isConnected) return;
      api.page(edge);
      markSlot(grid, api, press);
    }, 420);
  }
  function capture(grid, press) {
    if (!grid.hasPointerCapture(press.id)) grid.setPointerCapture(press.id);
  }
  function startHold(grid, api, press) {
    if (api.editing()) lift(grid, api, press);
    else if (api.canEdit()) press.hold = setTimeout(() => lift(grid, api, press), 400);
  }
  function lift(grid, api, press) {
    if (!press.tile.isConnected || !grid.getClientRects().length || !grid.contains(press.tile)) return;
    capture(grid, press);
    api.edit(true);
    press.tile.dataset.moving = "";
    press.badge = dragBadge(press, grid);
    drag(grid, api, press);
  }
  function drag(grid, api, press) {
    press.badge.style.transform = "translate3d(" + press.x + "px," + press.y + "px,0) translate(-50%,-110%)";
    aim(grid, api, press);
  }
  function track(grid, api, press, event) {
    Object.assign(press, point(event));
    if (press.badge) return drag(grid, api, press);
    const dx = press.start.x - press.x;
    const dy = press.start.y - press.y;
    if (!press.moved && Math.hypot(dx, dy) < 9) return;
    clearTimeout(press.hold);
    if (!press.moved) {
      press.moved = true;
      press.swipe = Math.abs(dx) > Math.abs(dy);
      capture(grid, press);
    }
    if (!press.swipe) return;
    grid.dataset.swiping = "";
    const width = grid.clientWidth;
    grid.scrollLeft = press.left + Math.min(width, Math.max(-width, dx));
  }
  function finishLauncherGesture(grid, api, press, commit) {
    clearTimeout(press.hold);
    stopDwell(press);
    press.badge?.remove();
    delete press.tile.dataset.moving;
    delete grid.dataset.swiping;
    press.target?.removeAttribute("data-move-target");
    if (grid.hasPointerCapture(press.id)) grid.releasePointerCapture(press.id);
    if (commit && press.target && press.badge) api.drop(press.tile, press.target);
    if (!press.swipe) return;
    const distance = press.start.x - press.x;
    const step = commit && Math.abs(distance) >= Math.min(48, grid.clientWidth * 0.13) ? Math.sign(distance) : 0;
    api.go(press.page + step, true);
  }
  function bindLauncherGestures(grid, api) {
    let press = null;
    let blockClick = false;
    const end = (event, commit = false) => {
      if (!press || event && event.pointerId !== press.id) return;
      const active3 = press;
      press = null;
      blockClick = !!active3.badge || active3.moved;
      finishLauncherGesture(grid, api, active3, commit);
    };
    const start = (event) => {
      if (event.isPrimary === false) return end();
      if (event.button !== 0) return;
      blockClick = false;
      const tile = event.target.closest("[data-launcher-app]");
      if (!tile || event.clientX < 20 || event.clientX > innerWidth - 20) return;
      event.stopPropagation();
      end();
      press = { tile, id: event.pointerId, start: point(event), ...point(event), left: grid.scrollLeft, page: api.index() };
      startHold(grid, api, press);
    };
    grid.addEventListener("pointerdown", start, true);
    grid.addEventListener("pointerleave", (event) => {
      if (press && !grid.hasPointerCapture(event.pointerId)) end(event);
    });
    grid.addEventListener("pointermove", (event) => {
      if (press?.id === event.pointerId) track(grid, api, press, event);
    }, true);
    grid.addEventListener("pointerup", (event) => end(event, true), true);
    grid.addEventListener("pointercancel", (event) => end(event));
    grid.addEventListener("lostpointercapture", (event) => {
      if (event.target === grid) end(event);
    });
    suppressActivation(grid, api, () => blockClick);
    const cancel = () => end();
    window.addEventListener("blur", cancel);
    window.addEventListener("pagehide", cancel);
    return cancel;
  }
  function suppressActivation(grid, api, blocked) {
    grid.addEventListener("contextmenu", (event) => {
      if (event.target.closest("[data-launcher-app]")) event.preventDefault();
    });
    grid.addEventListener("touchstart", (event) => {
      if (event.target.closest("[data-launcher-app]")) event.stopPropagation();
    }, { capture: true, passive: true });
    grid.addEventListener("click", (event) => {
      if (!api.editing() && !(event.detail && blocked())) return;
      if (!event.target.closest("[data-launcher-app]")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }

  // version.json
  var version_default = {
    version: "3.1.325",
    release: "AgData v3.1.325",
    displayRelease: "AgMetric v3.1.325",
    autoApply: true
  };

  // src/ui/ops-pilot-state.js
  var RELEASE = version_default.release;
  var LIST_ROOT_IDS = Object.freeze({
    drive: "drive-content",
    docks: "docks-content",
    request: "request-content",
    tasks: "task-content",
    av: "av-content",
    "sales-inventory": "sales-inventory-hub-grid",
    office: "sales-office-content",
    managers: "managers-content",
    communication: "view-communication",
    review: "review-content",
    "low-stock": "view-low-stock",
    "po-management": "po-management-content"
  });
  var DEFAULT_FLAGS = Object.freeze({ skin: false, preferences: false, card_grid: false, monitoring: false });
  var DEFAULT_PREFERENCES = Object.freeze({ themeMode: "dark", displayMode: "cards", updatedAt: "" });
  var PREMIUM_ICON_PATHS = Object.freeze({
    "arrow-left": '<path d="m15 18-6-6 6-6"/><path d="M9 12h10"/>',
    "arrows-clockwise": '<path d="M20 7h-5V2"/><path d="M20 7a8 8 0 0 0-13.7-2.7L4 7"/><path d="M4 17h5v5"/><path d="M4 17a8 8 0 0 0 13.7 2.7L20 17"/>',
    "bell-ringing": '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
    "buildings": '<path d="M6 22V4h8v18"/><path d="M14 9h4l2 2v11"/><path d="M2 22h20"/><path d="M9 8h2M9 12h2M9 16h2M17 14h1M17 18h1"/>',
    "calendar-check": '<path d="M8 2v4M16 2v4M3 10h18"/><rect x="3" y="4" width="18" height="17" rx="2"/><path d="m9 16 2 2 4-5"/>',
    "car": '<path d="M5 17H3v-5l2-5h14l2 5v5h-2"/><path d="M5 12h14"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
    "chart-bar": '<path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7M2 20h20"/>',
    "chat-circle-dots": '<path d="M21 12a8 8 0 0 1-9 8 9 9 0 0 1-4-.9L3 21l1.9-5A8 8 0 1 1 21 12Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>',
    "chats-circle": '<path d="M15 5a7 7 0 0 0-11 8.6L3 18l4.4-1A7 7 0 0 0 18 11"/><path d="M17 3a5 5 0 0 1 4 8l1 3-3-1a5 5 0 0 1-5-1"/>',
    "clipboard-text": '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h4"/>',
    "database": '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    "envelope": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    "hammer": '<path d="m14 5 5 5"/><path d="m12 7 3-3 5 5-3 3"/><path d="m14 10-9 9-2-2 9-9"/>',
    "handbag": '<path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    "handshake": '<path d="m8 12 3 3a2 2 0 0 0 3 0l4-4"/><path d="m12 8-2-2-6 5 3 3"/><path d="m12 8 2-2 6 5-2 2"/><path d="m7 14 4 4a2 2 0 0 0 3 0l3-3"/>',
    "house": '<path d="m3 11 9-8 9 8"/><path d="M5 10v11h14V10"/><path d="M9 21v-7h6v7"/>',
    "list": '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    "list-checks": '<path d="m3 6 2 2 3-4M3 12l2 2 3-4M3 18l2 2 3-4"/><path d="M11 6h10M11 12h10M11 18h10"/>',
    "map-pin-line": '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/>',
    "moon": '<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>',
    "notebook": '<path d="M5 3h14v18H5zM9 3v18M12 8h4M12 12h4"/>',
    "palette": '<path d="M12 3a9 9 0 1 0 0 18h1.5a1.5 1.5 0 0 0 0-3H12a2 2 0 0 1 0-4h3a6 6 0 0 0 0-12h-3Z"/><circle cx="7" cy="10" r="1"/><circle cx="9" cy="6" r="1"/><circle cx="14" cy="6" r="1"/>',
    "plant": '<path d="M12 22V10"/><path d="M12 14C7 14 4 11 4 6c5 0 8 3 8 8Z"/><path d="M12 11c0-5 3-8 8-8 0 5-3 8-8 8Z"/>',
    "shield-check": '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-5"/>',
    "sign-out": '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M14 3h6v18h-6"/>',
    "storefront": '<path d="M4 10v10h16V10"/><path d="M3 4h18l-2 6H5L3 4Z"/><path d="M8 20v-6h8v6"/>',
    "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    "truck": '<path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
    "users-three": '<circle cx="12" cy="8" r="3"/><circle cx="5" cy="10" r="2"/><circle cx="19" cy="10" r="2"/><path d="M6 20a6 6 0 0 1 12 0M1 19a4 4 0 0 1 5-4M23 19a4 4 0 0 0-5-4"/>'
  });
  var PREMIUM_ICON_SELECTOR = [
    "#home-dashboard-grid > :is(div, button) > i",
    "#home-rep-dashboard-grid > button > i",
    "#bottom-nav .footer-nav-btn > i",
    "#side-drawer .drawer-item > i",
    "#side-drawer .ops-pilot-settings__eyebrow > i",
    "#view-communication .communication-hub-card i",
    "#global-header-inline-back > i",
    ".nav-outdoor-toggle > i"
  ].join(",");
  var BROWSE_RAIL_SELECTOR = [
    "#drive-plant-filters.drive-top-inline .drive-top-controls-row",
    "#review-plant-filters.drive-top-inline .drive-top-controls-row",
    "#move-up-plant-filters.drive-top-inline .drive-top-controls-row",
    "#docks-filter-controls.docks-top-inline .docks-filter-row",
    "#task-tabs-container.task-top-inline",
    "#request-dylan-filter-panel.compact-filter-rail",
    "#view-request .request-view-filters",
    ".manager-eval2-drive-controls",
    ".workflow-control-rail:not(:has(.docks-filter-row))"
  ].join(",");
  function createSessionId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
      if (window.crypto && typeof window.crypto.getRandomValues === "function") {
        const values = new Uint32Array(4);
        window.crypto.getRandomValues(values);
        return Array.from(values, (value) => value.toString(16).padStart(8, "0")).join("-");
      }
    } catch {
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  }
  var shared = {
    bridge: null,
    state: {
      eligible: false,
      userKey: "",
      monitoringEligible: false,
      flags: { ...DEFAULT_FLAGS },
      preferences: { ...DEFAULT_PREFERENCES },
      sessionId: createSessionId(),
      activeView: "home",
      initialized: false,
      provisional: false
    },
    initializeSerial: 0,
    preferenceSaveInFlight: null,
    preferenceRetryTimer: null,
    preferenceRetryAttempt: 0,
    decorateFrame: 0,
    mutationObserver: null,
    monitoringReady: false,
    monitoringLoadPromise: null,
    longTaskCount: 0,
    premiumDecorateFrame: 0,
    layoutHealthTimer: 0,
    healthRetryInFlight: false,
    viewportResizeObserver: null,
    compactBrowseRailFrame: 0,
    hasCompactBrowseRails: false
  };

  // src/ui/ops-pilot-decoration.js
  var actionPaths = {
    pin: '<path d="m14 3 7 7-4 1-4 5v4l-9-9h4l5-4zM9 15l-6 6"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    save: '<path d="M4 3h13l4 4v14H3V3zM8 3v6h8V3M7 21v-8h10v8"/>',
    ruler: '<path d="m3 15 12-12 6 6L9 21zM7 11l3 3m0-6 2 2m1-5 3 3"/>',
    missing: '<path d="m4 7 8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4m-8 4v10M2 2l20 20"/>',
    reject: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
    file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4"/>',
    location: PREMIUM_ICON_PATHS["map-pin-line"],
    home: PREMIUM_ICON_PATHS.house,
    plant: PREMIUM_ICON_PATHS.plant,
    link: PREMIUM_ICON_PATHS.handshake,
    cards: '<rect x="3" y="3" width="14" height="14" rx="2"/><path d="M7 7h6m-6 5h4m10-5v12a2 2 0 0 1-2 2H7"/>',
    substitute: '<path d="M3 7h17m-4-4 4 4-4 4m5 6H4m4-4-4 4 4 4"/>',
    hold: '<circle cx="12" cy="12" r="9.5"/><path d="M9 8.5v7m6-7v7"/>',
    tag: '<path d="M3 3h9l9 9-9 9-9-9z"/><circle cx="8" cy="8" r="1.5"/>',
    clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 6v6l4 2"/>',
    truck: PREMIUM_ICON_PATHS.truck,
    "map-pin": PREMIUM_ICON_PATHS["map-pin-line"],
    mail: PREMIUM_ICON_PATHS.envelope,
    droplet: '<path d="M12 2C10 6 5 10 5 15a7 7 0 0 0 14 0c0-5-5-9-7-13ZM9 15a3 3 0 0 0 3 3"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    package: '<path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M8 4l9 5"/>',
    fuel: '<path d="M3 21h12M5 21V3h8v18M5 10h8m0 3h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V8l-4-4m1 1v5h3"/>',
    note: PREMIUM_ICON_PATHS["clipboard-text"],
    "shield-check": PREMIUM_ICON_PATHS["shield-check"],
    "bar-chart": '<path d="M3 3v17a1 1 0 0 0 1 1h17M8 16v-5m5 5V5m5 11V8"/>',
    zap: '<path d="M13.5 2 3.8 13.5h7.1L10 22l10.2-12h-7.4z"/>',
    printer: '<path d="M6 8V3h12v5m-12 9H3V9a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v8h-3M6 14h12v7H6zM17 11h1"/>',
    camera: '<path d="M3 6.5h4L9 4h6l2 2.5h4a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
    "refresh-cw": '<path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4M3 14l3 4a8.5 8.5 0 0 0 14-3"/>',
    "check-circle": '<circle cx="12" cy="12" r="9.5"/><path d="m7.5 12 3 3 6-6"/>',
    sliders: '<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
    alert: '<path d="M12 3 2 21h20ZM12 9v5m0 3v.2"/>'
  };
  function spatialMotionAvailable(doc) {
    if (!doc?.startViewTransition || doc.hidden || globalThis.GncCameraState?.cameraCaptureInFlight || globalThis.state?.cameraCaptureInFlight || globalThis.isCameraCaptureProtected?.()) return false;
    let focus = doc.activeElement;
    while (focus?.shadowRoot?.activeElement) focus = focus.shadowRoot.activeElement;
    if (focus?.closest?.(".launcher-pages")) return false;
    if (focus?.matches?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return false;
    return globalThis.matchMedia?.("(prefers-reduced-motion: no-preference)").matches === true;
  }
  function releaseOnInteraction(doc, transition) {
    const events = ["pointermove", "pointerdown", "keydown"];
    const release = () => transition.skipTransition?.();
    for (const type of events) doc.addEventListener(type, release, { passive: true, capture: true, once: true });
    return () => {
      for (const type of events) doc.removeEventListener(type, release, true);
    };
  }
  var activeMotion;
  function runSpatialViewTransition(direction, domUpdateFn) {
    const doc = globalThis.document;
    if (!spatialMotionAvailable(doc)) return domUpdateFn();
    const root = doc.documentElement;
    const visit = {};
    activeMotion = visit;
    root.dataset.spatialDirection = direction === "pop" ? "pop" : "push";
    function clear() {
      visit.remove?.();
      if (activeMotion !== visit) return;
      delete root.dataset.spatialDirection;
      activeMotion = null;
    }
    let started = false;
    function update() {
      if (started) return;
      started = true;
      return domUpdateFn();
    }
    try {
      const transition = doc.startViewTransition(update);
      if (!transition?.finished) {
        clear();
        return update();
      }
      visit.remove = releaseOnInteraction(doc, transition);
      transition.ready?.catch(() => transition.skipTransition?.());
      transition.finished.then(clear, clear);
      return transition.updateCallbackDone;
    } catch (error) {
      clear();
      if (started) throw error;
      return update();
    }
  }

  // src/core/pwa-update.js
  var fieldSelector = "input,textarea,select,[contenteditable]:not([contenteditable=false])";
  var modalSelector = '[role=alertdialog],[aria-modal=true],[id$="-modal"],dialog[open]';
  function dirtyField(node, original) {
    if (!node.isConnected || !node.getClientRects().length) return false;
    if (node.isContentEditable) return node.textContent !== original;
    if (node.tagName === "SELECT") return [...node.options].some((option) => option.selected !== option.defaultSelected);
    if (["checkbox", "radio"].includes(node.type)) return node.checked !== node.defaultChecked;
    return node.value !== node.defaultValue;
  }
  function protectEditors(env) {
    const doc = env.document;
    const edits = /* @__PURE__ */ new Map();
    doc.addEventListener("beforeinput", (event) => {
      const field3 = event.target.closest?.(fieldSelector);
      if (field3?.isContentEditable && !edits.has(field3)) edits.set(field3, field3.textContent);
    }, true);
    function record3(event) {
      const field3 = event.target.closest?.(fieldSelector);
      for (const node of edits.keys()) {
        if (!node.isConnected) edits.delete(node);
      }
      if (field3 && !edits.has(field3)) edits.set(field3, null);
    }
    doc.addEventListener("input", record3, true);
    doc.addEventListener("change", record3, true);
    return () => {
      if (env.state?.cameraCaptureInFlight || doc.activeElement?.closest(fieldSelector)) return true;
      if ([...doc.querySelectorAll(modalSelector)].some((node) => node.getClientRects().length)) return true;
      for (const [node, value] of edits) {
        if (dirtyField(node, value)) return true;
        edits.delete(node);
      }
      return false;
    };
  }
  function watchIdle(env, resume) {
    const doc = env.document;
    let timer;
    function schedule() {
      env.clearTimeout(timer);
      timer = env.setTimeout(resume, 180);
    }
    const observer = new env.MutationObserver(schedule);
    function watch() {
      for (const node of doc.querySelectorAll(modalSelector + ", [role=dialog],#view-detail")) {
        observer.observe(node, { attributes: true, attributeFilter: ["class", "hidden", "open", "style", "aria-modal"] });
      }
    }
    doc.addEventListener("focusout", schedule);
    doc.addEventListener("reset", schedule);
    doc.addEventListener("close", schedule, true);
    env.addEventListener("agdata:camera-settled", schedule);
    env.GncLiveUpdateNetwork?.subscribe(schedule);
    return watch;
  }
  function homeIdentity(env) {
    const owner = env.getAppUpdateWorkOwner?.();
    const runtime = env.__agdataUpdateWorkRuntime;
    const view = env.getCurrentVisibleViewId?.();
    if (view !== "view-home" || runtime?.editedControls?.size) return null;
    return JSON.stringify([owner, view, runtime?.revision, env.getAppUpdateInteractionKey?.()]);
  }
  function boundedSnapshot(env, work, remaining) {
    const identity3 = homeIdentity(env);
    const previous = env.__agdataUpdateWorkRuntime?.receipt;
    let timer;
    const timeout = new Promise((resolve) => {
      timer = env.setTimeout(() => {
        const receipt2 = env.__agdataUpdateWorkRuntime?.receipt;
        if (receipt2 && receipt2 !== previous) return resolve(receipt2);
        resolve(identity3 && { idleTimeout: () => identity3 === homeIdentity(env) });
      }, remaining);
    });
    return Promise.race([work, timeout]).finally(() => env.clearTimeout(timer));
  }
  function attempted(env, target) {
    try {
      return !!env.sessionStorage.getItem("agdata_sw_reload_once_" + target);
    } catch {
      return true;
    }
  }
  async function installRequestedWorker(env, registration, ready) {
    const worker = registration?.waiting || registration?.installing;
    if (worker) return ready(worker);
    const updated = await env.GncLiveAppUpdate.ensureRegistration(true);
    ready(updated?.waiting || updated?.installing);
  }
  function drainOutbox(env) {
    if (!env.openDB) return Promise.resolve();
    return env.openDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(Array.from(db.objectStoreNames), "readonly");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      db.close();
    }));
  }
  function beginManualSave(env) {
    const busy = env.getAppUpdateBusyState?.(true);
    const { pending, photos, persist } = busy?.writeState || { pending: [], photos: [] };
    const network = env.GncLiveUpdateNetwork;
    const flush = env.__agdataUpdateWorkRuntime?.pendingFlush;
    const saving = Boolean(pending.length || photos.length || flush || busy?.pendingWrites || busy?.pendingPhotos);
    const persisted = Promise.all([persist?.(photos), drainOutbox(env)]).then(() => true, (error) => {
      env.GncRuntimeWatchdog?.capture?.(error, "persistAppUpdateWrites");
      return false;
    });
    return { saving, wait: saving || network?.pendingWrites, persisted, writes: Promise.allSettled([...pending, flush]), started: Date.now() };
  }
  async function waitForManualWrites(env, job, limit) {
    let timer, unsubscribe, expired = false;
    const network = env.GncLiveUpdateNetwork;
    const deadline = new Promise((resolve) => {
      timer = env.setTimeout(resolve, limit);
    });
    const settled = job.writes.then(() => {
      if (expired || !network?.pendingWrites) return;
      return new Promise((resolve) => {
        unsubscribe = network.subscribe(() => !network.pendingWrites && resolve());
      });
    });
    try {
      await Promise.race([settled, deadline]);
    } finally {
      expired = true;
      unsubscribe?.();
      env.clearTimeout(timer);
    }
  }
  async function manualCheckpoint(env, target, job, limit) {
    let timer;
    const deadline = new Promise((resolve) => {
      timer = env.setTimeout(resolve, limit);
    });
    const snapshot = env.saveWorkStateBeforeAppUpdate({ targetVersion: target, manual: true, deadlineMs: limit });
    const ready = Promise.all([snapshot, job.persisted]);
    try {
      const result = await Promise.race([ready, deadline]);
      if (!result && !job.wait && homeIdentity(env)) return { snapshotId: "manual-" + Date.now() };
      if (!result?.[1]) return null;
      const receipt2 = result[0];
      if (!receipt2?.ok) return !job.wait && !receipt2?.reason ? { snapshotId: "manual-" + Date.now() } : null;
      return receipt2;
    } finally {
      env.clearTimeout(timer);
    }
  }
  async function applyMenuUpdate(env, view, pending, received, remaining, job) {
    const owner = env.GncLiveAppUpdate;
    if (!pending) {
      const version = owner.getState().currentVersion;
      return view.notify(received === version ? "Up to date \xB7 v" + version : "Couldn\u2019t check for updates. Check again when online.");
    }
    const budget = () => Math.max(0, 2500 - (Date.now() - job.started));
    const limit = job.wait ? budget() : Math.min(400, remaining());
    const receipt2 = await manualCheckpoint(env, pending, job, limit);
    if (job.wait && receipt2) await waitForManualWrites(env, job, budget());
    if (!receipt2 || receipt2.ok && (!env.isAppUpdateSnapshotCurrent(receipt2) || !env.commitAppUpdateSnapshotForReload(receipt2))) {
      return view.notify("Couldn\u2019t preserve your changes. Your work is still open.");
    }
    return owner.forceImmediate(pending, { ...receipt2, forceImmediate: true });
  }
  function installUpdateHooks(env, checked, remaining, checks) {
    env.AgMetricUpdateControls = {
      ...checks,
      checked,
      remaining,
      busy: protectEditors(env),
      install: (registration, ready) => installRequestedWorker(env, registration, ready),
      snapshot: (work) => boundedSnapshot(env, work, remaining())
    };
  }
  function connectUpdateControls(env, view) {
    const owner = env.GncLiveAppUpdate;
    let pending = "", dismissed = "", received = "", manual = false;
    let started = 0, saving = false;
    const remaining = () => manual ? Math.max(0, 900 - (Date.now() - started)) : 900;
    const watch = watchIdle(env, () => pending && owner.scheduleApply());
    function checked(version) {
      received = version;
      if (!version || env.compareAgDataVersions(version, owner.getState().currentVersion) <= 0) return;
      pending = version;
      if (dismissed !== version) view.present(version, manual, saving);
      watch();
    }
    async function check() {
      if (manual || owner.getState().reloading) return;
      manual = true;
      started = Date.now();
      dismissed = "";
      received = "";
      try {
        const job = beginManualSave(env);
        saving = job.saving;
        view.present(pending, true, saving);
        if (!pending) await owner.check("menu", { force: true });
        await applyMenuUpdate(env, view, pending, received, remaining, job);
      } catch (error) {
        env.GncRuntimeWatchdog?.capture?.(error, "manualCheckpoint");
        view.notify("Couldn\u2019t save the update checkpoint. Your work is still open.");
      } finally {
        manual = false;
        if (!owner.getState().reloading) view.present(pending);
      }
    }
    installUpdateHooks(env, checked, remaining, {
      blocked: (target) => manual || target !== received || attempted(env, target),
      retrying: (target) => manual && target === pending
    });
    function dismiss() {
      dismissed = pending;
      view.present("");
    }
    return { check, dismiss };
  }

  // src/ui/pwa-update.js
  function action3(doc, label) {
    const button2 = doc.createElement("button");
    button2.type = "button";
    button2.textContent = label;
    button2.style.cssText = "min-height:44px;padding:0 14px;color:inherit;background:transparent;border:none;font:inherit";
    return button2;
  }
  function updateBanner(doc) {
    const banner = doc.createElement("aside");
    banner.setAttribute("aria-label", "App update");
    banner.style.cssText = [
      "position:fixed;left:50%;transform:translateX(-50%);z-index:1050",
      "background:var(--ops-paper,#043d31);color:var(--ops-ink,#f2fff8);border:1px solid var(--ops-line,#40ae86);border-radius:24px",
      "box-shadow:0 4px 16px #032f2540;font:600 14px system-ui;white-space:nowrap"
    ].join(";");
    const apply = action3(doc, "");
    apply.id = "live-app-update-btn";
    const dismiss = action3(doc, "\xD7");
    dismiss.setAttribute("aria-label", "Dismiss update");
    dismiss.style.borderLeft = "1px solid var(--ops-line,#478575)";
    dismiss.style.fontSize = "20px";
    banner.append(apply, dismiss);
    banner.hidden = true;
    doc.body.append(banner);
    return { banner, apply, dismiss };
  }
  function positionBanner(doc, banner) {
    const nav = doc.getElementById("bottom-nav")?.getBoundingClientRect();
    const header3 = doc.getElementById("app-top-chrome")?.getBoundingClientRect();
    const height = doc.documentElement.clientHeight;
    const bottom = nav?.height ? Math.min(height, nav.top) : height;
    banner.style.bottom = Math.max(12, height - bottom + 10) + "px";
    banner.style.visibility = bottom - (header3?.bottom || 0) < 66 ? "hidden" : "visible";
  }
  function mountUpdateMenu(doc, utilities) {
    const env = doc.defaultView;
    const owner = env.GncLiveAppUpdate;
    if (!owner || doc.getElementById("menu-check-update")) return;
    const check = doc.createElement("button");
    check.id = "menu-check-update";
    check.type = "button";
    check.className = "drawer-action-tile";
    const showCheck = () => check.replaceChildren("Check for Update", doc.createElement("br"), "v" + owner.getState().currentVersion);
    showCheck();
    utilities.append(check);
    const { banner, apply, dismiss } = updateBanner(doc);
    const position = () => positionBanner(doc, banner);
    const controls3 = connectUpdateControls(env, {
      present(target, updating, saving) {
        const label = saving ? "Saving & Updating\u2026" : "Updating\u2026";
        if (updating) check.textContent = label;
        else if (target) check.textContent = "Update Now to v" + target;
        else showCheck();
        banner.hidden = !target;
        if (!target) return;
        apply.textContent = updating ? label : "Update to v" + target;
        position();
      },
      notify: (message2) => env.showToast(message2, "")
    });
    check.addEventListener("click", controls3.check);
    dismiss.addEventListener("click", controls3.dismiss);
    apply.addEventListener("click", controls3.check);
    env.addEventListener("resize", position, { passive: true });
    const observer = new env.ResizeObserver(position);
    for (const id of ["bottom-nav", "app-top-chrome"]) {
      const node = doc.getElementById(id);
      if (node) observer.observe(node);
    }
  }

  // src/core/network-lifecycle-guard.js
  function backgroundReadSignal(signal) {
    const governor = window.BloomscapesBatteryGovernor;
    if (governor ? !governor.visible() : document.hidden || navigator.onLine === false) return AbortSignal.abort();
    if (!governor) return signal ?? new AbortController().signal;
    const foreground = governor.signal();
    return signal ? AbortSignal.any([foreground, signal]) : foreground;
  }

  // src/core/prod-shadow-transport-dispatch.js
  var dispatchId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  function hasSignedDispatchGrant() {
    if (typeof phShippingGrant !== "function") return false;
    const grant = phShippingGrant();
    return grant?.profile_id === nativeAuthProfile.id && ["FULL_EDIT", "VIEW_ONLY"].includes(grant.view_shipping);
  }
  function dispatchCallScope() {
    if (typeof nativeAuthProfile === "undefined" || typeof nativeAuthSessionActive === "undefined" || typeof borrowedHelpPreview !== "function" || typeof getAppAccessSnapshot !== "function" || typeof canAccessView !== "function" || typeof getSupabaseReadIdentityScope !== "function" || typeof getBloomscapesFarm !== "function" || !nativeAuthSessionActive || !nativeAuthProfile || window.__agdataSessionBoundary || borrowedHelpPreview() || !["10-PH", "20-TX", "40-NC", "60-HL"].includes(getBloomscapesFarm()) || !getAppAccessSnapshot() || !canAccessView("shipping") || !hasSignedDispatchGrant()) return null;
    const owner = nativeAuthProfile.id, username = nativeAuthProfile.username, farm = getBloomscapesFarm();
    const key = JSON.stringify([getSupabaseReadIdentityScope(), owner, username, farm]);
    return { owner, username, farm, key, current: () => key === dispatchCallScope()?.key };
  }
  function validDispatchCall(row3, scope) {
    return row3 && dispatchId.test(row3.id) && dispatchId.test(row3.batchId) && row3.farm === scope.farm && row3.recipient === scope.username && ["ringing", "answered", "declined", "cancelled"].includes(row3.status) && typeof row3.briefing === "string" && row3.briefing.length <= 2e3 && Array.isArray(row3.route) && row3.route.length <= 50 && row3.route.every((stop) => stop && [stop.location, stop.dock, stop.quantity].every((value) => value === null || typeof value === "string")) && Number.isSafeInteger(row3.routeCount) && row3.routeCount >= row3.route.length && Number.isFinite(Date.parse(row3.expiresAt));
  }
  async function dispatchRpc(scope, name, input, signal) {
    const session2 = await requireBloomscapesSession();
    if (!scope.current() || session2.owner !== scope.owner) throw Error("Dispatch account changed.");
    signal.throwIfAborted();
    const result = await session2.client.rpc(name, { ...input, p_farm: scope.farm }).abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8e3)]));
    await requireBloomscapesOwner(session2.owner);
    if (!scope.current()) throw Error("Dispatch account changed.");
    if (result.error) throw result.error;
    return result.data;
  }
  async function readScopedDispatchCalls(scope, id, signal) {
    if (id !== null && !dispatchId.test(id)) throw Error("Invalid dispatch call.");
    const data = await dispatchRpc(scope, "prod_list_aura_dispatch_calls_v1", { p_call_id: id }, backgroundReadSignal(signal));
    if (data?.farm !== scope.farm || data.recipient !== scope.username || !Array.isArray(data.calls) || data.calls.length > 30 || data.calls.some((row3) => !validDispatchCall(row3, scope) || id && row3.id !== id)) {
      throw Error("Dispatch call receipt did not match this account.");
    }
    return data.calls;
  }
  async function readDispatchCalls(scope, id, signal) {
    const rows2 = await readScopedDispatchCalls(scope, id, signal);
    return id && !rows2.some((row3) => ["ringing", "answered"].includes(row3.status)) ? readScopedDispatchCalls(scope, null, signal) : rows2;
  }
  async function respondDispatchCall(scope, id, response, signal) {
    if (!dispatchId.test(id) || !["answered", "declined"].includes(response)) throw Error("Invalid dispatch response.");
    const row3 = await dispatchRpc(scope, "prod_respond_aura_dispatch_call_v1", { p_call_id: id, p_response: response }, signal);
    if (!validDispatchCall(row3, scope) || row3.id !== id || row3.status !== response) throw Error("Dispatch response was not confirmed.");
    return row3;
  }
  function watchDispatchCalls(changed) {
    return subscribeBatteryRealtime("aura-dispatch", (events) => {
      if (events.some((event) => ["connected", "aura_dispatch_calls"].includes(event.kind))) changed();
    });
  }
  async function readDispatchPushConfiguration(scope) {
    const session2 = await requireBloomscapesSession();
    if (!scope.current() || session2.owner !== scope.owner) throw Error("Dispatch account changed.");
    const headers = getPassiveNativeAuthRequestHeaders();
    if (!headers) throw Error("Sign in to enable dispatch alerts.");
    const response = await fetchWithTimeout(APP_API_FUNCTION_URL.replace(/\/$/, "") + "/dispatch-push", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: '{"operation":"configuration"}'
    }, 8e3, "Dispatch push configuration");
    await requireBloomscapesOwner(session2.owner);
    if (!scope.current()) throw Error("Dispatch account changed.");
    const value = await response.json();
    if (!response.ok || value?.configured !== true || !/^[A-Za-z0-9_-]{87}$/.test(value.publicKey || "")) {
      throw Error("Dispatch alerts are temporarily unavailable.");
    }
    return value;
  }
  async function writeDispatchPushSubscription(scope, subscription, revision, enabled) {
    if (!Number.isSafeInteger(revision) || revision <= 0) throw Error("Invalid device intent.");
    const input = {
      p_endpoint: subscription.endpoint,
      p_p256dh: subscription.keys?.p256dh,
      p_auth: subscription.keys?.auth,
      p_revision: revision,
      p_expected_owner: scope.owner
    };
    const name = enabled ? "prod_upsert_web_push_subscription_v1" : "prod_remove_web_push_subscription_v1";
    const value = await dispatchRpc(scope, name, input, new AbortController().signal);
    if (value?.owner !== scope.owner || value.farm !== scope.farm || typeof value.enabled !== "boolean" || (value.superseded ? !Number.isSafeInteger(value.requiredRevision) || value.requiredRevision <= revision : value.revision !== revision || value.enabled !== enabled)) throw Error("Device intent was not confirmed.");
    return value;
  }

  // src/services/aura-dispatch-push-client.js
  var callId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  var revisionKey = "gnc_dispatch_device_revision_v1";
  var wantedKey = (scope) => "gnc_dispatch_alerts_v1:" + scope.owner + ":" + scope.farm;
  function bounded(promise, ms, env) {
    let timer;
    const deadline = new Promise((_resolve, reject) => {
      timer = env.setTimeout(() => reject(Error("Dispatch alerts timed out. Please try again.")), ms);
    });
    return Promise.race([promise, deadline]).finally(() => env.clearTimeout(timer));
  }
  function ownerMessage(worker, owner, revision, env) {
    if (!worker) return Promise.resolve(false);
    const channel = new env.MessageChannel();
    const response = new Promise((resolve) => {
      channel.port1.onmessage = (event) => resolve(event.data?.ok === true && event.data.owner === owner && event.data.revision === revision);
    });
    try {
      worker.postMessage({ type: "GNC_DISPATCH_OWNER", owner, revision }, [channel.port2]);
    } catch (error) {
      channel.port1.close();
      return Promise.reject(error);
    }
    return bounded(response, 2e3, env).finally(() => channel.port1.close());
  }
  function keyBytes(value, env) {
    const raw = env.atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4));
    return Uint8Array.from(raw, (char) => char.charCodeAt(0));
  }
  var DispatchPushClient = class {
    constructor(ports) {
      this.env = ports.env || window;
      this.scopeFor = ports.scopeFor || dispatchCallScope;
      this.configuration = ports.configuration || readDispatchPushConfiguration;
      this.write = ports.write || writeDispatchPushSubscription;
      this.render = ports.render;
      this.openCall = ports.openCall || ((id) => this.env.GncAuraDispatch?.open(id));
      this.scope = null;
      this.enabled = false;
      this.flight = null;
      this.message = "";
      this.retryAt = 0;
      this.pendingCall = new URL(this.env.location.href).searchParams.get("dispatchCall") || "";
      this.sync = this.sync.bind(this);
      this.receive = this.receive.bind(this);
      this.dispose = this.dispose.bind(this);
      for (const type of ["gnc-user-access-change", "bloomscapes-farm-ready", "online", "focus"]) this.env.addEventListener(type, this.sync);
      this.env.document.addEventListener("visibilitychange", this.sync);
      this.env.navigator.serviceWorker?.addEventListener("message", this.receive);
      this.env.addEventListener("pagehide", this.dispose, { once: true });
      this.releaseLifecycle = this.env.AgMetricLifecycle?.subscribe((event) => {
        if (["session", "view"].includes(event.type)) this.sync();
      });
      this.sync();
    }
    supported() {
      return this.env.isSecureContext && Boolean(this.env.Notification && this.env.PushManager && this.env.navigator.serviceWorker);
    }
    current(scope) {
      return !this.disposed && this.scope?.key === scope.key && scope.current();
    }
    wanted(scope) {
      return this.env.localStorage.getItem(wantedKey(scope)) === "true";
    }
    revision(minimum = 0) {
      const previous = Number(this.env.localStorage.getItem(revisionKey)) || 0;
      const next = Math.max(previous + 1, Date.now() * 1e3, minimum);
      if (!Number.isSafeInteger(next)) throw Error("Device settings need attention.");
      this.env.localStorage.setItem(revisionKey, String(next));
      return next;
    }
    paint() {
      const model = {
        visible: Boolean(this.scope),
        enabled: this.enabled,
        busy: Boolean(this.flight),
        message: this.message || "Receive dispatch calls when AgMetric is closed."
      };
      const key = JSON.stringify([this.scope?.key, model]);
      if (key === this.renderKey) return;
      const previous = this.renderKey;
      this.renderKey = key;
      try {
        this.render(model);
      } catch (error) {
        if (this.renderKey === key) this.renderKey = previous;
        throw error;
      }
    }
    clearOwner() {
      const worker = this.env.navigator.serviceWorker?.controller;
      if (!worker) return;
      try {
        void ownerMessage(worker, "", this.revision(), this.env).catch(() => {
          if (!this.disposed) {
            this.message = "Dispatch alert privacy settings could not update. Please retry.";
            this.paint();
          }
        });
      } catch {
        this.message = "Browser storage is unavailable for alerts.";
      }
    }
    sync() {
      if (this.disposed) return;
      const next = this.scopeFor();
      if (next?.key !== this.scope?.key) {
        this.clearOwner();
        this.scope = next;
        this.enabled = false;
        this.flight = null;
        this.message = "";
        this.retryAt = 0;
      }
      this.paint();
      if (!next || this.env.document.hidden) return;
      void this.resumeCall();
      if (!this.supported()) {
        this.message = "Dispatch alerts are unavailable in this browser.";
        return this.paint();
      }
      try {
        if (this.wanted(next) && this.env.Notification.permission === "granted" && !this.enabled && !this.flight && Date.now() >= this.retryAt) void this.run(next, true, false);
      } catch {
        this.message = "Browser storage is unavailable for alerts.";
        this.paint();
      }
    }
    toggle() {
      const scope = this.scope;
      if (!scope || !this.current(scope) || this.flight || !this.supported()) return;
      return this.run(scope, !this.enabled, true);
    }
    run(scope, enabled, interactive) {
      if (this.flight) return this.flight;
      const permission = enabled && interactive && this.env.Notification.permission === "default" ? this.env.Notification.requestPermission() : Promise.resolve(this.env.Notification.permission);
      const work = this.change(scope, enabled, permission).catch((error) => {
        if (!this.current(scope)) return;
        this.enabled = false;
        this.message = error.message || "Dispatch alerts could not be changed.";
        this.retryAt = Date.now() + 6e4;
        this.clearOwner();
      }).finally(() => {
        if (this.flight === work) this.flight = null;
        if (this.current(scope)) this.paint();
      });
      this.flight = work;
      this.paint();
      return work;
    }
    async subscription(registration, configuration) {
      const expected = keyBytes(configuration.publicKey, this.env);
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        const actual = new Uint8Array(existing.options.applicationServerKey || []);
        if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
          throw Error("Existing browser alerts need to be updated before dispatch alerts can be enabled.");
        }
        return existing;
      }
      return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: expected });
    }
    async save(scope, subscription, enabled, worker) {
      let revision = this.revision();
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!this.current(scope)) return false;
        if (enabled && !await ownerMessage(worker, scope.owner, revision, this.env)) throw Error("Finish updating AgMetric, then enable alerts again.");
        const result = await this.write(scope, subscription.toJSON(), revision, enabled);
        if (!this.current(scope)) return false;
        if (!result.superseded) return result.enabled;
        revision = this.revision(result.requiredRevision);
      }
      throw Error("Another sign-in changed this device. Please try again.");
    }
    async change(scope, enabled, permission) {
      this.env.localStorage.setItem(wantedKey(scope), String(enabled));
      if (!enabled) this.clearOwner();
      if (enabled && await permission !== "granted") throw Error("Allow notifications in browser settings to enable dispatch alerts.");
      if (!this.current(scope)) return;
      const registration = await bounded(this.env.navigator.serviceWorker.ready, 6500, this.env);
      if (!this.current(scope)) return;
      const configuration = enabled ? await this.configuration(scope) : null;
      if (!this.current(scope)) return;
      const subscription = enabled ? await this.subscription(registration, configuration) : await registration.pushManager.getSubscription();
      if (!this.current(scope)) return;
      const confirmed = subscription ? await this.save(scope, subscription, enabled, registration.active) : false;
      if (!this.current(scope)) return;
      this.enabled = confirmed;
      this.message = confirmed ? "Dispatch alerts enabled." : "Dispatch alerts disabled.";
    }
    receive(event) {
      if (event.source && event.source !== this.env.navigator.serviceWorker.controller) return;
      if (event.data?.type === "GNC_OPEN_DISPATCH_CALL" && callId.test(event.data.dispatchCall || "")) {
        if (event.data.recipient && event.data.recipient !== this.scope?.owner) return;
        this.pendingCall = event.data.dispatchCall;
        void this.resumeCall();
      }
      if (event.data?.type === "GNC_DISPATCH_CAPTURE_RELEASED") void this.resumeCall();
      if (event.data?.type === "GNC_RESUBSCRIBE_PUSH") {
        this.enabled = false;
        this.retryAt = 0;
        this.sync();
      }
    }
    async resumeCall() {
      const scope = this.scope, id = this.pendingCall;
      if (!scope || !this.current(scope) || !callId.test(id) || this.env.document.hidden || this.env.isCameraCaptureProtected?.()) return;
      if (this.resuming?.id === id && this.resuming.key === scope.key) return;
      const task = { id, key: scope.key };
      this.resuming = task;
      try {
        const receipt2 = await this.openCall(id);
        if (!receipt2 || !this.current(scope) || this.resuming !== task || this.pendingCall !== id || this.env.isCameraCaptureProtected?.()) return;
        this.pendingCall = "";
        const url = new URL(this.env.location.href);
        if (url.searchParams.get("dispatchCall") === id) {
          url.searchParams.delete("dispatchCall");
          this.env.history.replaceState(this.env.history.state, "", url.href);
        }
      } catch {
        if (this.current(scope)) this.message = "Your dispatch call could not open. Please try again.";
      } finally {
        if (this.resuming === task) this.resuming = null;
      }
    }
    dispose() {
      this.disposed = true;
      for (const type of ["gnc-user-access-change", "bloomscapes-farm-ready", "online", "focus"]) this.env.removeEventListener(type, this.sync);
      this.env.document.removeEventListener("visibilitychange", this.sync);
      this.env.navigator.serviceWorker?.removeEventListener("message", this.receive);
      this.releaseLifecycle?.();
    }
  };
  function createDispatchPushClient(ports) {
    return new DispatchPushClient(ports);
  }

  // src/ui/menu-drawer-layout.js
  function operationsIdentity() {
    if (typeof nativeAuthSessionActive === "undefined" || !nativeAuthSessionActive || !nativeAuthProfile?.id || nativeAuthProfile.username !== currentUser || borrowedHelpPreview() || !canAccessView("managers")) return "";
    const level = nativeAuthProfile.area_access?.managers ?? nativeAuthProfile.module_access?.managers;
    if (level != null && !["VIEW_ONLY", "FULL_EDIT"].includes(level)) return "";
    const farm = getBloomscapesFarm();
    if (!getBloomscapesAllowedFarms().includes(farm)) return "";
    if (globalThis.GncUserRosterAccess?.effectiveCapabilities()?.canAccessView("managers") === false) return "";
    const identity3 = getSupabaseReadIdentityScope();
    return identity3 ? JSON.stringify([identity3, farm, level, nativeAuthRecoveryEpoch]) : "";
  }
  function mountMenuDrawerLayout(doc) {
    if (typeof mountBloomscapesStaticBody === "function") mountBloomscapesStaticBody("side-drawer");
    mountDeviceAppearance(doc);
    mountDispatchAlertsToggle(doc);
    const status = doc.getElementById("drawer-device-status");
    const utilities = doc.getElementById("drawer-quick-actions");
    const details = doc.getElementById("dashboard-sync-accordion");
    if (!status || !utilities || !details || status.contains(details)) return;
    const heading = doc.createElement("h2");
    heading.textContent = "Sync Status";
    status.prepend(heading);
    status.append(details);
    utilities.before(status);
    if (!doc.documentElement.hasAttribute("data-agmetric-shadow")) return;
    const print = doc.createElement("button");
    print.type = "button";
    print.id = "dashboard-print-btn";
    print.className = "drawer-action-tile";
    print.textContent = "Print";
    print.onclick = () => doc.defaultView.print();
    utilities.append(print);
    mountOperations(doc, utilities);
    mountUpdateMenu(doc, utilities);
    const manual = doc.getElementById("drawer-manual-sync");
    if (manual) {
      manual.setAttribute("aria-label", "Manual Sync");
      manual.setAttribute("role", "group");
      status.before(manual);
    }
    mountSyncPill(doc);
  }
  function operationsButton(doc) {
    const tile = doc.createElement("button");
    tile.type = "button";
    tile.className = "drawer-action-tile";
    tile.id = "vp-operations-entry";
    tile.setAttribute("aria-haspopup", "dialog");
    tile.textContent = "VP Operations";
    tile.classList.add("hidden");
    return tile;
  }
  async function launchOperations(tile, show) {
    tile.disabled = true;
    try {
      const {openOperations}=await globalThis.AgMetricRoutes.workspace("vp-operations",()=>import("./vp-operations.mjs?v=3.1.325"));if(!openOperations)return;
      await runSpatialViewTransition("push", () => show(openOperations));
    } catch {
      tile.textContent = "VP Operations \xB7 Retry";
    } finally {
      tile.disabled = false;
    }
  }
  function mountOperations(doc, host) {
    const drawer = doc.getElementById("side-drawer");
    if (!drawer || doc.getElementById("vp-operations-entry")) return;
    const tile = operationsButton(doc);
    host.append(tile);
    let active3;
    let generation = 0;
    function update(event) {
      const key = operationsIdentity();
      if (event?.detail?.previous && event.detail.previous !== event.detail.view) {
        generation++;
        active3?.dialog.close();
      }
      tile.classList.toggle("hidden", !key);
      if (active3 && active3.key !== key) active3.dialog.close();
    }
    function launch() {
      const key = operationsIdentity();
      if (!key || active3 || tile.disabled) return;
      const ticket = generation;
      void launchOperations(tile, (openOperations) => {
        if (generation !== ticket || key !== operationsIdentity() || !tile.isConnected) return;
        const dialog = openOperations(doc);
        if (!dialog) return;
        active3 = { dialog, key };
        dialog.addEventListener("close", clear, { once: true });
      });
    }
    function clear() {
      active3 = null;
    }
    tile.addEventListener("click", launch);
    new MutationObserver(update).observe(drawer, { attributes: true, attributeFilter: ["class"] });
    for (const name of ["agmetric-roster-policy", "bloomscapes-farm-ready", "agmetric-surface-ready", "gnc-user-access-change"]) {
      doc.defaultView.addEventListener(name, update);
    }
    doc.defaultView.addEventListener("agmetric:logout", () => {
      generation++;
      tile.classList.add("hidden");
      active3?.dialog.close();
    });
  }
  function mountSyncPill(doc) {
    const host = doc.querySelector("#view-home [data-home-weather]");
    const stamp = doc.getElementById("dashboard-sync-stamp");
    if (!host || !stamp) return;
    const pill = doc.createElement("span");
    pill.className = "home-sync-time";
    function refresh2() {
      const line = stamp.querySelector('[data-sync-timestamp-line="2"]');
      const time = line?.textContent.replace(/:(\d\d)(?=\s*[AP]M)/, "");
      const label = time ? "Synced " + time : "Sync pending";
      if (pill.textContent !== label) pill.textContent = label;
      pill.title = stamp.textContent;
      if (!host.contains(pill)) host.append(pill);
    }
    refresh2();
    const observer = new MutationObserver(refresh2);
    observer.observe(stamp, { childList: true, subtree: true });
    observer.observe(host, { childList: true });
  }
  function mountDispatchAlertsToggle(doc) {
    const footer = doc.getElementById("drawer-footer");
    if (!footer || doc.getElementById("menu-dispatch-alerts")) return;
    const wrapper = doc.createElement("div"), button2 = doc.createElement("button"), status = doc.createElement("p");
    button2.id = "menu-dispatch-alerts";
    button2.type = "button";
    button2.setAttribute("role", "switch");
    button2.style.cssText = "width:100%;min-height:44px;border:1px solid #84ad91;border-radius:12px;padding:8px;background:var(--bg-surface-muted,#123526);color:var(--text-primary,#f1faf4)";
    status.style.cssText = "font-size:.75rem;margin:3px 0 8px;line-height:1.2;overflow-wrap:anywhere";
    status.setAttribute("role", "status");
    wrapper.append(button2, status);
    footer.prepend(wrapper);
    const client = createDispatchPushClient({ env: doc.defaultView, render: (model) => {
      wrapper.hidden = !model.visible;
      wrapper.style.display = model.visible ? "block" : "none";
      button2.textContent = model.enabled ? "Disable Dispatch Alerts" : "Enable Dispatch Alerts";
      button2.disabled = model.busy;
      button2.setAttribute("aria-checked", String(model.enabled));
      status.textContent = model.message;
    } });
    button2.onclick = () => {
      void client.toggle();
    };
  }
  function mountDeviceAppearance(doc) {
    const dark = doc.querySelector('#drawer-footer button[data-ops-theme-mode="dark"]');
    const group2 = dark?.parentElement;
    if (!group2 || group2.querySelector('[data-ops-theme-mode="auto"]')) return;
    const auto = doc.createElement("button");
    auto.type = "button";
    auto.dataset.opsThemeMode = "auto";
    auto.textContent = "Auto";
    group2.insertBefore(dark, group2.querySelector("button"));
    group2.append(auto);
    for (const button2 of group2.querySelectorAll("button[data-ops-theme-mode]")) {
      button2.setAttribute("aria-pressed", String(button2.dataset.opsThemeMode === doc.body.dataset.opsThemeMode));
    }
  }

  // src/ui/launcher-bar.js
  function layoutStatus(entry, stored, error) {
    if (entry.pending) return stored ? "Sync pending" : "In this tab";
    if (error) return "Layout offline";
    return stored ? "" : "Device storage full";
  }
  function control(doc, text, label = text) {
    const button2 = doc.createElement("button");
    button2.type = "button";
    button2.textContent = text;
    button2.setAttribute("aria-label", label);
    return button2;
  }
  function borrowPanel(node, panel) {
    const doc = panel.ownerDocument;
    const anchor = doc.createComment("Menu control");
    const holder = doc.createElement("div");
    const expanded = node.open;
    node.replaceWith(anchor);
    holder.append(node);
    panel.append(holder);
    if (node.tagName === "DETAILS") node.open = true;
    return () => {
      if (node.tagName === "DETAILS") node.open = expanded;
      anchor.replaceWith(...holder.childNodes);
      holder.remove();
    };
  }
  function widgetPanel(bar, trigger) {
    const doc = bar.ownerDocument;
    const drawer = doc.getElementById("side-drawer");
    const panel = doc.createElement("div");
    panel.id = "launcher-utilities";
    panel.hidden = true;
    bar.append(panel);
    trigger.setAttribute("aria-controls", panel.id);
    trigger.setAttribute("aria-expanded", "false");
    let restore = [];
    function close() {
      if (panel.hidden) return;
      for (const putBack of restore.splice(0)) putBack();
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
    }
    function show() {
      if (!panel.hidden) return close();
      mountMenuDrawerLayout(doc);
      const ids = ["dashboard-print-btn", "dashboard-sync-accordion"];
      const nodes = ids.map((id) => doc.getElementById(id)).filter(Boolean);
      restore = nodes.map((node) => borrowPanel(node, panel));
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
    }
    trigger.addEventListener("click", show);
    doc.addEventListener("pointerdown", (event) => {
      if (!panel.hidden && !bar.contains(event.target)) close();
    }, { capture: true, passive: true });
    if (drawer) new MutationObserver(close).observe(drawer, { attributes: true, attributeFilter: ["class"] });
    return close;
  }
  function lastErpRevision(grid) {
    if (typeof getBloomscapesWarmFarm !== "function" || typeof hasVerifiedBloomscapesFarmPermission !== "function" || typeof nativeAuthSessionActive === "undefined" || !nativeAuthSessionActive || !nativeAuthProfile?.id || nativeAuthSessionUserId !== nativeAuthProfile.id || !hasVerifiedBloomscapesFarmPermission()) return null;
    const farm = getBloomscapesFarm();
    if (grid.dataset.agmetricHomeReady !== nativeAuthProfile.id + ":" + farm || !getBloomscapesAllowedFarms().includes(farm)) return null;
    const pulse = getBloomscapesWarmFarm(farm)?.lastSyncRevisionAt;
    const micros = pulse?.erp_sync_max_updated_at;
    return Number.isSafeInteger(micros) && micros > 0 ? Math.floor(micros / 1e3) : null;
  }
  function syncAge(minutes) {
    if (minutes < 1) return "Just now";
    if (minutes < 60) return minutes + "m ago";
    if (minutes < 1440) return Math.floor(minutes / 60) + "h ago";
    return Math.floor(minutes / 1440) + "d ago";
  }
  function taskPill(grid, badge) {
    const pill = grid.ownerDocument.createElement("span");
    pill.className = "qv-on-task";
    pill.hidden = true;
    badge.append(pill);
    let current = [];
    let offset = 0;
    function paint() {
      const now = Date.now() + offset;
      const active3 = current.filter((task) => task.expires_at === null || Date.parse(task.expires_at) > now);
      pill.hidden = !active3.length;
      const labels3 = active3.map((task) => {
        const minutes = Math.ceil((Date.parse(task.expires_at) - now) / 6e4);
        return task.label + " \xB7 " + (task.expires_at === null ? "Until Moved" : minutes + "m left");
      });
      pill.textContent = active3.length ? "On Task \xB7 " + labels3[0] + (active3.length > 1 ? " +" + (active3.length - 1) : "") : "";
      pill.title = labels3.join(" / ");
    }
    grid.addEventListener("agmetric-active-task", ({ detail }) => {
      const catalog2 = globalThis.GncUserRosterAccess?.effectiveCapabilities?.()?.quickViews?.catalog;
      offset = (Date.parse(detail?.as_of) || Date.now()) - Date.now();
      current = (detail?.grants || []).filter((item) => catalog2?.[item.task]).map((item) => ({ ...item, label: catalog2[item.task].label }));
      paint();
    });
    return paint;
  }
  function freshnessBadge(grid) {
    const doc = grid.ownerDocument;
    const badge = doc.createElement("span");
    badge.className = "launcher-freshness";
    badge.setAttribute("role", "status");
    badge.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><use href="#ops-icon-clock"></use></svg><span>Cloud Auto-Sync</span><time></time>';
    const time = badge.querySelector("time");
    const updateTask = taskPill(grid, badge);
    function paint() {
      updateTask();
      const stamp = lastErpRevision(grid);
      const minutes = Math.floor((Date.now() - stamp) / 6e4);
      const ready = stamp !== null && minutes >= 0;
      const label = ready ? syncAge(minutes) : "Pending";
      if (time.textContent !== label) time.textContent = label;
      if (ready) time.dateTime = new Date(stamp).toISOString();
      else time.removeAttribute("datetime");
      badge.title = ready ? "Last ERP update " + new Date(stamp).toLocaleString() : "Awaiting ERP revision";
      return ready || !badge.querySelector(".qv-on-task").hidden;
    }
    bindFreshnessClock(grid, paint);
    return badge;
  }
  function bindFreshnessClock(grid, paint) {
    const doc = grid.ownerDocument;
    const env = doc.defaultView;
    let inFlight;
    function refresh2() {
      env.clearTimeout(inFlight);
      if (doc.hidden || !grid.isConnected || grid.closest(".hidden,[hidden]")) return;
      const ready = paint();
      const pendingBackoff = 12e4;
      inFlight = ready ? env.setTimeout(refresh2, 6e4) : env.setTimeout(refresh2, pendingBackoff);
    }
    const observer = new MutationObserver(refresh2);
    observer.observe(grid, { attributes: true, attributeFilter: ["data-agmetric-home-ready"] });
    const home = grid.closest("#view-home");
    if (home) observer.observe(home, { attributes: true, attributeFilter: ["class", "hidden"] });
    for (const event of ["bloomscapes-farm-ready", "gnc-user-access-change", "agmetric:logout", "pageshow"]) {
      env.addEventListener(event, refresh2);
    }
    doc.addEventListener("visibilitychange", refresh2);
    refresh2();
  }
  function header2(grid) {
    const doc = grid.ownerDocument;
    const bar = doc.createElement("div");
    bar.className = "launcher-tools";
    const toggle = control(doc, "Files & print \u25BE", "Files and print");
    const edit = control(doc, "Edit", "Edit app order");
    const done = control(doc, "Done");
    const reset = control(doc, "Reset", "Reset app order");
    const status = doc.createElement("span");
    status.setAttribute("role", "status");
    const badge = freshnessBadge(grid);
    bar.append(badge, status, toggle, edit, reset, done);
    grid.before(bar);
    const close = widgetPanel(bar, toggle);
    return { edit, reset, done, status, close };
  }
  function indicators(grid, go) {
    const doc = grid.ownerDocument;
    const nav = doc.createElement("div");
    nav.className = "launcher-pages";
    nav.setAttribute("role", "group");
    nav.setAttribute("aria-label", "App pages");
    const prev = control(doc, "\u2039", "Previous app page");
    const next = control(doc, "\u203A", "Next app page");
    const dots = doc.createElement("div");
    nav.append(prev, dots, next);
    grid.after(nav);
    let current = 0;
    function navigate(index) {
      if (index === current) return;
      runSpatialViewTransition(index < current ? "pop" : "push", () => {
        if (grid.isConnected) go(index, false);
      });
    }
    prev.onclick = () => navigate(current - 1);
    next.onclick = () => navigate(current + 1);
    return (index, pages2) => {
      current = index;
      if (dots.childElementCount !== pages2) rebuildDots(dots, pages2, navigate);
      for (const [i, dot] of [...dots.children].entries()) {
        dot.setAttribute("aria-current", i === index ? "page" : "false");
      }
      prev.disabled = index === 0;
      next.disabled = index === pages2 - 1;
      nav.hidden = pages2 === 1;
    };
  }
  function rebuildDots(dots, pages2, go) {
    dots.replaceChildren();
    for (let i = 0; i < pages2; i++) {
      const dot = control(dots.ownerDocument, "", "App page " + (i + 1) + " of " + pages2);
      dot.onclick = () => go(i);
      dots.append(dot);
    }
  }
  function launcherBar(grid, actions) {
    const { edit, done, reset, status, close } = header2(grid);
    edit.onclick = () => actions.edit(true);
    done.onclick = () => actions.edit(false);
    reset.onclick = actions.reset;
    const update = indicators(grid, actions.go);
    function mode(editing, allowed) {
      close();
      grid.toggleAttribute("data-editing", editing);
      edit.hidden = !allowed || editing;
      done.hidden = reset.hidden = !editing;
      if (!allowed) status.textContent = "";
    }
    function notice2(entry, stored, error) {
      status.textContent = layoutStatus(entry, stored, error);
    }
    return { update, mode, notice: notice2 };
  }

  // src/core/home-preferences.js
  init_workspace_rpc();
  var validId = /^[a-z][a-z0-9-]{0,62}$/;
  function validOrder(order) {
    return Array.isArray(order) && order.length <= 96 && new Set(order).size === order.length && order.every((id) => typeof id === "string" && validId.test(id));
  }
  function orderedApps(ids, preferred) {
    const allowed = new Set(ids);
    const selected = validOrder(preferred) ? preferred.filter((id) => allowed.delete(id)) : [];
    return [...selected, ...allowed];
  }
  function moveHomeApp(ids, id, index) {
    if (!ids.includes(id) || !Number.isInteger(index)) return ids;
    const rest = ids.filter((item) => item !== id);
    rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id);
    return rest;
  }
  function verified(value) {
    return validOrder(value?.order) && Number.isSafeInteger(value.revision) && value.revision >= 0;
  }
  function revive(key, env) {
    try {
      const cached = JSON.parse(env.localStorage.getItem(key));
      if (verified(cached)) return { ...cached, pending: cached.pending === true };
    } catch {
      return { order: [], revision: 0, pending: false, unavailable: true };
    }
    return { order: [], revision: 0, pending: false };
  }
  function record2(key, env, entry) {
    try {
      env.localStorage.setItem(key, JSON.stringify(entry));
      return true;
    } catch {
      return false;
    }
  }
  function receipt(sent, value) {
    if (!verified(value) || sent.pending && JSON.stringify(value.order) !== JSON.stringify(sent.order)) {
      throw Error("Home order could not be confirmed.");
    }
    if (!sent.pending && value.revision < sent.revision) return sent;
    return { order: value.order, revision: value.revision, pending: false };
  }
  async function synchronize({ get, exchange, current, save, notify }) {
    let sent;
    do {
      sent = get();
      try {
        const result = await exchange(sent.pending ? sent.order : null);
        if (current() && sent === get()) save(receipt(sent, result));
      } catch {
        if (current() && sent === get()) notify(get(), !get().unavailable, true);
      }
    } while (current() && sent !== get() && get().pending);
  }
  function homePreferences(context) {
    const { profile, env, current, notify } = context;
    const exchange = context.exchange ?? ((order) => signedWorkspaceRpc(context, "gnc_home_layout_v1", {
      p_profile: profile,
      p_order: order,
      p_preview: order === null
    }));
    const key = "agmetric.home.v1." + profile;
    let entry = revive(key, env);
    let running = null;
    function save(next) {
      entry = next;
      const stored = record2(key, env, entry);
      if (!stored) entry.unavailable = true;
      notify(entry, stored);
    }
    function refresh2() {
      if (!running && current() && env.navigator.onLine !== false) {
        const get = () => entry;
        running = synchronize({ get, exchange, current, save, notify }).finally(() => {
          running = null;
        });
      }
      return running;
    }
    function change(order) {
      if (!current() || !validOrder(order)) return null;
      const next = order.length ? orderedApps([...order, ...entry.order], order).slice(0, 96) : [];
      save({ order: next, revision: entry.revision, pending: true });
      return refresh2();
    }
    return { change, refresh: refresh2, order: () => entry.order };
  }

  // src/ui/launcher-session.js
  function signedProfile(grid) {
    if (!grid.isConnected || typeof nativeAuthProfile === "undefined" || !nativeAuthProfile?.id) return "";
    if (typeof nativeAuthSessionActive === "undefined" || !nativeAuthSessionActive || nativeAuthSessionUserId !== nativeAuthProfile.id) return "";
    if (typeof borrowedHelpPreview === "function" && borrowedHelpPreview()) return "";
    const key = nativeAuthProfile.id + ":" + getBloomscapesFarm();
    return grid.dataset.agmetricHomeReady === key ? nativeAuthProfile.id : "";
  }
  function identity2(grid) {
    const profile = signedProfile(grid);
    if (!profile) return "";
    return [profile, getBloomscapesFarm(), productionLiveSyncReadAuthEpoch].join(":");
  }
  function launcherSession(grid, notify) {
    const env = grid.ownerDocument.defaultView;
    let owner = "";
    let controller;
    let preferences2;
    function bind() {
      const next = identity2(grid);
      if (owner === next) return false;
      controller?.abort();
      owner = next;
      preferences2 = null;
      if (!owner) return true;
      controller = new AbortController();
      const { signal } = controller;
      const profile = signedProfile(grid);
      const current = () => !signal.aborted && identity2(grid) === next;
      preferences2 = homePreferences({ profile, env, signal, current, notify });
      env.addEventListener("online", preferences2.refresh, { signal });
      env.requestAnimationFrame(() => {
        if (current()) void preferences2.refresh();
      });
      return true;
    }
    return { bind, allowed: () => !!preferences2, order: () => preferences2?.order() ?? [], change: (ids) => preferences2?.change(ids) };
  }

  // src/ui/home-module-catalog.js
  var sections = [
    ["sales", "Sales & Eval", "Sales & Inventory Evaluation"],
    ["inventory", "Inventory & Field", "Inventory, Field & Consolidation"],
    ["shipping", "Shipping & Docks", "Docks, Shipping, Traffic & Tagging"],
    ["production", "Production & QC", "Production & Plant Health"],
    ["management", "Management & Comms", "Management, Workforce & Comms"]
  ];
  function routesInHomeSection(id) {
    return Object.keys(ROSTER_MODULES).filter((route) => ROSTER_MODULES[route].section === id);
  }
  var HOME_SECTIONS = Object.freeze(sections.map(([id, filter, title]) => Object.freeze({ id, filter, title, routes: Object.freeze(routesInHomeSection(id)) })));

  // src/ui/launcher-apps.js
  var icons = {
    analytics: "chart-bar",
    workforce: "clock",
    "fin-general-ledger": "notebook",
    "fin-crop-wip-costing": "chart-bar",
    "fin-ar-invoicing": "list-checks",
    "fin-ap-vouchers": "shield-check",
    "fin-bank-recon": "buildings",
    "edi-wholesale-asn-810": "storefront",
    "edi-pay-by-scan-852": "arrows-clockwise",
    "hr-ag-h2a-payroll": "users-three"
  };
  var catalog = [...HOME_SECTIONS.flatMap((section) => section.routes), ...Object.keys(icons)];
  function decorate(button2, id) {
    if (!button2.dataset.homeModuleView && !button2.dataset.launcherApp) {
      const caption = button2.ownerDocument.createElement("span");
      const icon = button2.ownerDocument.createElement("i");
      caption.textContent = button2.textContent;
      icon.className = "ph ph-" + icons[id];
      icon.setAttribute("aria-hidden", "true");
      button2.replaceChildren(icon, caption);
    }
    if (button2.dataset.launcherApp !== id) button2.dataset.launcherApp = id;
  }
  function visibleButtons(grid, filter) {
    const nodes = grid.querySelectorAll(filter);
    return [...nodes].filter((node) => !node.matches('[hidden],.hidden,[aria-hidden="true"]'));
  }
  function launcherApps(grid, order) {
    const base = visibleButtons(grid, ":scope > button[data-home-module-view]");
    const visible2 = new Set(base);
    for (const button2 of grid.querySelectorAll(":scope > [data-launcher-app][data-home-module-view]")) {
      if (!visible2.has(button2)) delete button2.dataset.launcherApp;
    }
    const apps = new Map(base.map((button2) => [button2.dataset.homeModuleView, button2]));
    mountHomeShortcuts(grid, new Set(apps.keys()));
    const commands = visibleButtons(grid, ":scope > button[data-brain-action],:scope > button[data-workspace-action]");
    for (const node of commands) apps.set(node.dataset.workspaceAction || node.dataset.brainAction, node);
    const ids = orderedApps(orderedApps([...apps.keys()], catalog), order);
    return ids.map((id) => {
      const tile = apps.get(id);
      decorate(tile, id);
      return tile;
    });
  }
  function arrange(grid, buttons) {
    let cursor = grid.firstElementChild;
    for (const entry of buttons) {
      if (entry === cursor) cursor = cursor.nextElementSibling;
      else if (grid.moveBefore && entry.parentElement === grid) grid.moveBefore(entry, cursor);
      else grid.insertBefore(entry, cursor);
    }
  }
  function positionApps(grid, buttons, columns2) {
    arrange(grid, buttons);
    grid.dataset.launcherColumns = String(columns2);
    grid.style.setProperty("--launcher-cols", String(columns2));
    grid.style.setProperty("--launcher-rows", String(10 / columns2));
    grid.style.setProperty("--launcher-tracks", String(Math.max(1, Math.ceil(buttons.length / 10)) * columns2));
    for (const [i, tile] of buttons.entries()) {
      const page = Math.floor(i / 10);
      tile.dataset.launcherPage = String(page);
      tile.toggleAttribute("data-page-start", i % 10 === 0);
      tile.style.setProperty("--app-column", String(1 + page * columns2 + i % columns2));
      tile.style.setProperty("--app-row", String(1 + Math.floor(i % 10 / columns2)));
    }
  }

  // src/ui/home-organized-layout.js
  function bindCollapsedMenuExit(grid) {
    const doc = grid.ownerDocument;
    const env = doc.defaultView;
    if (!env?.AgMetricLifecycle?.subscribe || !doc.documentElement.hasAttribute("data-agmetric-shadow")) return;
    const release = env.AgMetricLifecycle.subscribe(({ type }) => {
      if (!grid.isConnected) {
        release?.();
        return;
      }
      if (type !== "view") return;
      const drawer = doc.getElementById("side-drawer");
      if (!drawer?.firstElementChild || drawer.classList.contains("open") || drawer.contains(doc.activeElement)) return;
      env.detachBloomscapesStaticBody?.("side-drawer");
    });
  }
  function active2(grid) {
    return !grid.closest('.hidden,[hidden],[aria-hidden="true"]');
  }
  function readyForKeys(grid, event) {
    const target = event.target;
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !active2(grid)) return false;
    if (target.closest?.('input,textarea,select,[contenteditable="true"]')) return false;
    return !grid.ownerDocument.querySelector('dialog[open],#side-drawer.open,[aria-modal="true"]:not(.hidden,[hidden])');
  }
  function bindKeyboard(grid, api) {
    grid.ownerDocument.addEventListener("keydown", (event) => {
      if (!readyForKeys(grid, event)) return;
      if (event.key === "Escape") return api.edit(false);
      const app = event.target.closest?.("[data-launcher-app]");
      if (api.editing() && app && ["Enter", " "].includes(event.key)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return api.edit(false);
      }
      const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -api.columns(), ArrowDown: api.columns() }[event.key];
      if (!offset) return;
      const move = api.editing() && app;
      if (!move && Math.abs(offset) !== 1) return;
      event.preventDefault();
      if (move) api.shift(app, offset);
      else api.page(offset, true);
    }, true);
  }
  function pages(grid, state) {
    const update = () => state.bar.update(state.index, state.pages);
    function go(number, smooth = false) {
      state.index = Math.min(Math.max(0, number), state.pages - 1);
      const animate = smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      grid.scrollTo({ left: grid.clientWidth * state.index, behavior: animate ? "smooth" : "instant" });
      update();
    }
    let frame = 0;
    grid.addEventListener("scroll", () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!grid.clientWidth || grid.hasAttribute("data-swiping")) return;
        const index = Math.min(state.pages - 1, Math.max(0, Math.round(grid.scrollLeft / grid.clientWidth)));
        if (index === state.index) return;
        state.index = index;
        update();
      });
    }, { passive: true });
    return { go, page: (step, smooth) => go(state.index + step, smooth), index: () => state.index };
  }
  function movements(state, api) {
    function drop(tile, target) {
      const index = state.tiles.indexOf(target);
      if (index < 0 || tile === target || !state.tiles.includes(tile)) return;
      const ids = state.tiles.map((node) => node.dataset.launcherApp);
      void state.session.change(moveHomeApp(ids, tile.dataset.launcherApp, index));
      state.refresh();
      api.go(Math.floor(index / 10));
    }
    function shift(app, amount) {
      const target = state.tiles[state.tiles.indexOf(app) + amount];
      if (!target) return;
      drop(app, target);
      app.focus({ preventScroll: true });
    }
    function edit(enable) {
      if (!enable) state.cancel();
      state.editing = !!enable && state.session.allowed();
      state.bar.mode(state.editing, state.session.allowed());
      if (!enable) state.refresh();
    }
    function reset() {
      state.cancel();
      void state.session.change([]);
      state.refresh();
      api.go(0);
    }
    const slot = (i) => state.tiles[Math.min(state.tiles.length - 1, state.index * 10 + i)];
    const canEdit = () => state.session.allowed();
    return { shift, drop, edit, reset, slot, canEdit, editing: () => state.editing, columns: () => state.columns };
  }
  function refreshGrid(grid, state, api) {
    if (state.session.bind()) {
      state.cancel();
      state.editing = false;
      state.index = 0;
      state.bar.mode(false, state.session.allowed());
    }
    if (!active2(grid)) {
      state.cancel();
      state.editing = false;
      state.bar.mode(false, state.session.allowed());
      return;
    }
    const next = launcherApps(grid, state.session.order());
    const columns2 = homeTileColumns(innerWidth, innerHeight);
    const width = grid.clientWidth;
    if (state.width === width && state.columns === columns2 && next.length === state.tiles.length && next.every((tile, i) => tile === state.tiles[i])) return;
    state.cancel();
    state.tiles = next;
    state.columns = columns2;
    state.width = width;
    state.pages = Math.max(1, Math.ceil(next.length / 10));
    positionApps(grid, next, columns2);
    api.go(state.index);
  }
  function mountHomeOrganizedLayout(grid) {
    bindCollapsedMenuExit(grid);
    installCardIntent(grid.ownerDocument);
    const state = { tiles: [], index: 0, editing: false, pages: 1, columns: 2 };
    const paging = pages(grid, state);
    const api = { ...paging, ...movements(state, paging) };
    state.refresh = () => refreshGrid(grid, state, api);
    state.session = launcherSession(grid, (...args) => {
      state.bar.notice(...args);
      if (!state.editing) state.refresh();
    });
    state.bar = launcherBar(grid, api);
    state.bar.mode(false, false);
    state.cancel = bindLauncherGestures(grid, api);
    bindKeyboard(grid, api);
    grid.dataset.homeOrganized = "";
    return state.refresh;
  }

  // src/services/aura-dispatch-call-service.js
  var DispatchCallService = class {
    constructor(ports) {
      Object.assign(this, ports);
      const governor = globalThis.window?.BloomscapesBatteryGovernor;
      this.visible = ports.visible || (() => governor?.visible() ?? !document.hidden);
      this.scope = null;
      this.release = null;
      this.reading = null;
      this.readAbort = null;
      this.revision = 0;
      this.intent = null;
      this.identityKey = "";
      this.error = "";
      this.calls = [];
      this.pending = null;
      this.disposed = false;
      this.answer = this.answer.bind(this);
      this.close = this.close.bind(this);
      this.releaseLifecycle = governor?.register("aura-dispatch-calls", {
        pause: () => this.pause(),
        resume: () => this.sync()
      });
    }
    current(owner) {
      return !this.disposed && this.scope === owner && owner.current();
    }
    paint(announce = false) {
      const call = this.visible() && this.scope ? this.calls.find((row3) => row3.id === this.intent) || this.calls.find((row3) => row3.status === "ringing") : null;
      const idle = !call && !this.pending && !this.error;
      if (idle && this.idlePainted) return;
      const previous = this.idlePainted;
      this.idlePainted = idle;
      try {
        this.render({ call: call || null, busy: Boolean(this.pending), error: this.error, announce, respond: this.answer, close: this.close });
      } catch (error) {
        this.idlePainted = previous;
        throw error;
      }
    }
    pause(clearIntent = false) {
      this.release?.();
      this.release = null;
      this.readAbort?.abort();
      this.readAbort = null;
      this.reading = null;
      this.scope = null;
      this.calls = [];
      this.error = "";
      this.pending = null;
      this.revision++;
      if (clearIntent) this.intent = null;
      this.paint();
    }
    async refresh() {
      const owner = this.scope;
      if (!owner || !this.current(owner) || !this.visible()) return;
      if (this.reading) return this.reading;
      const controller = new AbortController(), version = this.revision;
      this.readAbort = controller;
      const work = this.read(owner, this.intent, controller.signal).then((rows2) => {
        if (!this.current(owner) || this.revision !== version || controller.signal.aborted) return;
        this.calls = rows2;
        if (this.intent && !rows2.some((row3) => row3.id === this.intent)) this.intent = null;
        this.error = "";
        this.paint();
      }).catch((failure) => {
        if (!this.current(owner) || controller.signal.aborted || this.revision !== version || failure?.name === "AbortError" || failure?.code === "REQUEST_ABORTED") return;
        this.error = failure.message || "Dispatch calls could not refresh.";
        this.paint();
      }).finally(() => {
        if (this.reading === work) this.reading = null;
        if (this.readAbort === controller) this.readAbort = null;
      });
      this.reading = work;
      return work;
    }
    sync() {
      if (this.disposed) return;
      const next = this.scopeFor();
      const changed = Boolean(this.identityKey && this.identityKey !== next?.key);
      if (changed) this.intent = null;
      this.identityKey = next?.key || "";
      if (!next || !this.visible()) return this.pause(!next || changed);
      if (this.scope?.key === next.key && this.release) return this.paint();
      this.pause(changed);
      this.scope = next;
      this.release = this.watch(() => {
        void this.refresh();
      });
      void this.refresh();
    }
    async answer(id, response) {
      if (this.pending) return this.pending;
      const owner = this.scope;
      if (!owner || !this.current(owner) || !this.calls.some((row3) => row3.id === id)) return;
      this.readAbort?.abort();
      this.revision++;
      this.error = "";
      const work = this.respond(owner, id, response, new AbortController().signal).then((row3) => {
        if (!this.current(owner)) return;
        this.calls = this.calls.filter((call) => call.id !== id);
        if (row3.status === "answered") {
          this.calls.unshift(row3);
          this.intent = id;
        } else if (this.intent === id) this.intent = null;
        this.pending = null;
        this.paint(row3.status === "answered" && this.visible());
      }).catch((failure) => {
        if (!this.current(owner)) return;
        this.error = failure.message || "Your response was not confirmed.";
      }).finally(() => {
        if (this.pending === work) this.pending = null;
        if (this.current(owner)) this.paint();
      });
      this.pending = work;
      this.paint();
      return work;
    }
    close() {
      if (this.pending) return;
      const call = this.calls.find((row3) => row3.id === this.intent) || this.calls.find((row3) => row3.status === "ringing");
      if (call?.status === "ringing") return this.answer(call.id, "declined");
      this.calls = this.calls.filter((row3) => row3.id !== call?.id);
      this.intent = null;
      this.paint();
      void this.refresh();
    }
    open(id) {
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return;
      const next = this.scopeFor();
      if (this.identityKey && this.identityKey !== next?.key) this.pause(true);
      this.identityKey = next?.key || "";
      this.intent = id;
      this.readAbort?.abort();
      this.reading = null;
      this.revision++;
      if (this.scope) return this.refresh().then(() => this.calls.find((row3) => row3.id === id) || null);
      this.sync();
      return Promise.resolve(null);
    }
    dispose() {
      this.releaseLifecycle?.();
      this.pause(true);
      this.disposed = true;
    }
  };
  function createAuraDispatchCallService(ports) {
    return new DispatchCallService(ports);
  }

  // src/ui/aura-dispatch-call-modal.js
  function element(tag, text = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  var DispatchCallModal = class {
    constructor() {
      this.root = element("dialog");
      this.root.id = "aura-dispatch-call-modal";
      this.root.setAttribute("aria-labelledby", "aura-dispatch-call-title");
      this.root.style.cssText = "box-sizing:border-box;width:min(94vw,30rem);max-height:calc(100dvh - 48px);overflow:auto;border:1px solid var(--ops-line,#84ad91);border-radius:20px;padding:20px;background:var(--ops-paper,#102b1d);color:var(--ops-ink,#f1faf4);overflow-wrap:anywhere";
      this.title = element("h2", "Incoming dispatch call");
      this.title.id = "aura-dispatch-call-title";
      this.briefing = element("p");
      this.route = element("ol");
      this.status = element("p");
      this.status.setAttribute("role", "status");
      this.answer = this.button("Answer", () => {
        const call = this.model?.call;
        if (call && !this.model.busy) return this.model.respond(call.id, "answered");
      });
      this.back = this.button("Decline", () => this.model.close());
      this.back.dataset.secondaryBack = "";
      this.play = this.button("Play briefing", () => this.speak());
      this.link = element("a", "Open Order Pulling route");
      this.link.href = "#view-shipping";
      this.link.style.cssText = "display:block;margin-top:12px;color:var(--ops-link,#b9f8d2);text-decoration:underline";
      this.link.onclick = (event) => this.openRoute(event);
      this.root.append(this.title, this.briefing, this.route, this.answer, this.back, this.play, this.link, this.status);
      this.root.addEventListener("cancel", (event) => {
        event.preventDefault();
        this.model?.close();
      });
      document.body.append(this.root);
    }
    button(label, command2) {
      const node = element("button", label);
      node.type = "button";
      node.style.cssText = "min-height:44px;padding:10px 14px;margin:4px;border:1px solid var(--ops-line,#84ad91);border-radius:12px;background:var(--ops-raised,#274c3e);color:var(--ops-ink,#f1faf4)";
      node.onclick = () => {
        void command2();
      };
      return node;
    }
    update(model) {
      const previous = this.model?.call;
      this.model = model;
      if (!model.call || globalThis.isCameraCaptureProtected?.()) return this.hide();
      const call = model.call, ringing = call.status === "ringing";
      if (!ringing && call.status !== "answered") return this.hide();
      if (previous?.id !== call.id || previous?.status !== call.status) this.stopAudio();
      this.title.textContent = ringing ? "Incoming dispatch call" : "Order Pulling briefing";
      this.briefing.textContent = call.briefing;
      this.route.replaceChildren(...call.route.map((stop) => element(
        "li",
        [stop.location, stop.dock && "Dock " + stop.dock, stop.quantity && "Qty " + stop.quantity].filter(Boolean).join(" \xB7 ")
      )));
      this.answer.hidden = !ringing;
      this.answer.disabled = model.busy;
      this.back.textContent = ringing ? "Decline" : "Close";
      this.back.disabled = model.busy;
      this.play.hidden = ringing;
      this.play.disabled = model.busy;
      this.link.hidden = ringing || model.busy;
      this.status.textContent = model.error || (model.busy ? "Confirming your response\u2026" : "");
      if (!this.root.open) this.root.showModal();
      if (ringing && previous?.id !== call.id) this.ring();
      if (model.announce) this.speak();
      globalThis.updateGlobalBackButton?.();
    }
    claimAudio(interactive = false) {
      if (interactive) globalThis.stopLeafVoiceActivity?.(true);
      globalThis.syncLeafAuraAudioOwnership?.();
      this.releaseAudio = window.GncAuraAudio?.claim("dispatch:" + this.model.call.id);
    }
    ring() {
      if (/Listening|Speaking|Searching/.test(globalThis.getLeafAssistantStatusText?.() || "")) return;
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      this.claimAudio();
      try {
        const audio = new Audio(), oscillator = audio.createOscillator(), gain = audio.createGain();
        this.audio = audio;
        oscillator.frequency.value = 440;
        gain.gain.value = 0;
        for (let pulse = 0; pulse < 12; pulse++) {
          const time = audio.currentTime + pulse * 0.8;
          gain.gain.setValueAtTime(0, time);
          gain.gain.linearRampToValueAtTime(0.045, time + 0.03);
          gain.gain.setValueAtTime(0.045, time + 0.2);
          gain.gain.linearRampToValueAtTime(0, time + 0.25);
        }
        oscillator.connect(gain).connect(audio.destination);
        oscillator.onended = () => {
          if (this.audio === audio) this.stopAudio();
        };
        oscillator.start();
        oscillator.stop(audio.currentTime + 10);
        this.ringTimer = setTimeout(() => {
          if (this.audio === audio) this.stopAudio();
        }, 1e4);
        void audio.resume().catch(() => this.audioUnavailable());
      } catch {
        this.stopAudio();
        this.audioUnavailable();
      }
    }
    audioUnavailable() {
      if (this.root.open) this.status.textContent = "Audio unavailable. You can still answer and read the route.";
    }
    speak() {
      if (this.model?.call?.status !== "answered" || document.hidden) return;
      this.stopAudio();
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return this.audioUnavailable();
      this.claimAudio(true);
      const speech = new SpeechSynthesisUtterance(this.model.call.briefing);
      this.speech = speech;
      speech.onend = () => {
        if (this.speech === speech) this.stopAudio();
      };
      speech.onerror = () => {
        if (this.speech === speech) {
          this.stopAudio();
          this.audioUnavailable();
        }
      };
      this.speechTimer = setTimeout(() => {
        if (this.speech === speech) this.stopAudio();
      }, 12e4);
      window.speechSynthesis.speak(speech);
    }
    stopAudio() {
      clearTimeout(this.ringTimer);
      clearTimeout(this.speechTimer);
      const audio = this.audio;
      this.audio = null;
      if (audio && audio.state !== "closed") void audio.close().catch(() => this.audioUnavailable());
      if (this.speech) {
        this.speech = null;
        window.speechSynthesis?.cancel();
      }
      this.releaseAudio?.();
      this.releaseAudio = null;
    }
    hide() {
      this.stopAudio();
      this.briefing.textContent = "";
      this.route.replaceChildren();
      this.status.textContent = "";
      if (this.root.open) this.root.close();
      globalThis.updateGlobalBackButton?.();
    }
    openRoute(event) {
      event.preventDefault();
      if (this.model.busy || this.model.call?.status !== "answered" || !canAccessView("shipping")) return;
      this.model.close();
      switchView("shipping");
    }
    dispose() {
      this.hide();
      this.root.remove();
    }
  };
  function createDispatchCallModal() {
    return new DispatchCallModal();
  }
  function mountDispatchCalls() {
    if (!document.documentElement.hasAttribute("data-agmetric-shadow") || window.GncAuraDispatch) return;
    const modal = createDispatchCallModal();
    const governor = window.BloomscapesBatteryGovernor;
    let suspended = false;
    let service;
    const open = () => service?.intent || ["shipping", "messages", "push-to-talk", "communication", "docks", "traffic"].includes(document.body.dataset.currentView);
    const visible2 = () => !suspended && open() && (governor?.visible() ?? (!document.hidden && navigator.onLine !== false));
    service = createAuraDispatchCallService({
      scopeFor: dispatchCallScope,
      read: readDispatchCalls,
      visible: visible2,
      respond: respondDispatchCall,
      watch: watchDispatchCalls,
      render: (model) => modal.update(model)
    });
    window.GncAuraDispatch = service;
    const sync = () => service.sync();
    window.addEventListener("agmetric-surface-ready", () => queueMicrotask(sync));
    for (const event of ["gnc-user-access-change", "bloomscapes-farm-ready", "online", "focus"]) window.addEventListener(event, sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("bloomscapes-farm-changing", () => service.pause(true));
    window.AgMetricLifecycle?.subscribe((event) => {
      if (event.type === "session") sync();
    });
    window.addEventListener("pagehide", (event) => {
      suspended = true;
      if (event.persisted) return service.pause();
      service.dispose();
      modal.dispose();
    });
    window.addEventListener("pageshow", (event) => {
      if (!event.persisted) return;
      suspended = false;
      sync();
    });
    service.sync();
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountDispatchCalls, { once: true });
    else mountDispatchCalls();
  }

  // src/core/route-read-transport.js
  var landingReads = /* @__PURE__ */ new Set([
    "read_smart_sales_decisions_v250",
    "read_schedule_blocks_v250",
    "read_smart_sales_intelligence_v1",
    "read_traffic_workspace_v1",
    "prod_read_dock_handoff_v1",
    "prod_production_schedule_page_v1",
    "prod_production_schedule_reconciled_page_v1",
    "prod_list_block_walk_status_v1",
    "prod_read_block_walk_v1",
    "prod_shipping_work_page_v1",
    "prod_shipping_pull_queue_page_v1",
    "prod_gnc_hl_replenishment_rows",
    "prod_gnc_intercompany_replenishment_rows",
    "prod_av_booked_options_v1",
    "prod_gnc_read_job_board",
    "prod_gnc_comm_thread",
    "prod_gnc_read_messages",
    "prod_gnc_read_location_note_page_v1"
  ]);
  var routeTables = /* @__PURE__ */ new Set([
    "prod_ph_hl_po_master",
    "prod_ph_dock_item_status",
    "prod_gnc_all_soc_master",
    "prod_ph_reserves",
    "prod_ph_cav_import",
    "prod_gnc_10_ph_production_schedule"
  ]);
  function scopedRead({ request: request3, url, identity: identity3 }) {
    if (!identity3 || !url.pathname.startsWith("/rest/v1/")) return false;
    const path = url.pathname.slice("/rest/v1/".length);
    if (request3.method === "GET") return routeTables.has(path);
    return request3.method === "POST" && path.startsWith("rpc/") && landingReads.has(path.slice(4)) && request3.headers.get("content-type")?.includes("application/json");
  }
  function requireOwnedRead(context, signal) {
    if (!context.current() || context.request.signal.aborted || signal.aborted) {
      throw new DOMException("View read cancelled.", "AbortError");
    }
  }
  function readSignature(context, revision, body) {
    const { identity: identity3, request: request3, url } = context;
    const fields2 = ["range", "range-unit", "prefer", "accept", "accept-profile", "content-profile", "if-modified-since", "if-none-match"];
    return JSON.stringify(["visible", revision, identity3, request3.method, url.href, body, ...fields2.map((h) => request3.headers.get(h))]);
  }
  function cacheableLanding(url, body) {
    const name = url.pathname.slice("/rest/v1/rpc/".length);
    if (name === "read_smart_sales_intelligence_v1") {
      return body.includes('"overview"') || body.includes('"geo"');
    }
    return ["read_smart_sales_decisions_v250", "read_traffic_workspace_v1", "prod_production_schedule_page_v1", "prod_shipping_pull_queue_page_v1"].includes(name);
  }
  function rememberRouteSummary(state, key, response, now) {
    if (!response.ok || response.status !== 200 || !response.body) return;
    if (state.summaries.size >= 12) state.summaries.delete(state.summaries.keys().next().value);
    state.summaries.set(key, { response: response.clone(), until: now() + 1800 });
  }
  function subscribeRouteRead(entry, signal) {
    entry.clients++;
    return new Promise((resolve, reject) => {
      let live = true;
      function finish(callback, value) {
        if (!live) return;
        live = false;
        signal.removeEventListener("abort", cancel);
        entry.clients--;
        callback(value);
      }
      function cancel() {
        finish(reject, new DOMException("Read released.", "AbortError"));
        if (!entry.clients) entry.controller.abort("superseded_poll");
      }
      signal.addEventListener("abort", cancel, { once: true });
      entry.promise.then((value) => finish(resolve, value), (error) => finish(reject, error));
      if (signal.aborted) cancel();
    });
  }
  function sharedRouteResponse(state, key, send2, signal, client) {
    const pending = state.flights.get(key);
    if (pending && !pending.signal.aborted) return subscribeRouteRead(pending, client);
    const controller = new AbortController();
    const entry = { controller, signal: AbortSignal.any([signal, controller.signal]), clients: 0 };
    entry.promise = send2(entry.signal).finally(() => {
      if (state.flights.get(key) === entry) state.flights.delete(key);
    });
    state.flights.set(key, entry);
    return subscribeRouteRead(entry, client);
  }
  async function sendRouteRead(state, context, send2, args, now, signal) {
    const { request: request3 } = context;
    const post = request3.method === "POST";
    const body = post ? await request3.clone().text() : "";
    requireOwnedRead(context, signal);
    const version = state.revision;
    const key = readSignature(context, version, body);
    const cached = state.summaries.get(key);
    if (cached && cached.until > now() && request3.cache !== "reload") return cached.response.clone();
    state.summaries.delete(key);
    const dispatch = async (active3) => {
      const [url, options] = args;
      const response2 = await send2(url, { ...options, signal: active3 });
      if (!context.current() || active3.aborted) throw new DOMException("View exited.", "AbortError");
      if (post && version === state.revision && body.length < 4096 && cacheableLanding(context.url, body)) rememberRouteSummary(state, key, response2, now);
      return response2;
    };
    const response = await sharedRouteResponse(state, key, dispatch, signal, request3.signal);
    requireOwnedRead(context, signal);
    return response.clone();
  }
  function routeReadTransport(state, context, send2, now) {
    if (!scopedRead(context)) return null;
    const { signal } = state.route;
    return (...args) => sendRouteRead(state, context, send2, args, now, signal);
  }

  // src/core/indexeddb-snapshot-pages.js
  var INVENTORY_PAGE_ROWS = 48;
  function inventorySnapshotKey(farm, scope, part2) {
    return [farm, scope, part2];
  }
  function inventoryPageRange(key) {
    return IDBKeyRange.bound([...key, 0], [...key, Number.MAX_SAFE_INTEGER]);
  }
  function readInventoryPages(store, key, header3, reader) {
    const { inventoryPageSize, inventoryRowCount, revision, ...metadata } = header3;
    if (key[2] !== "snapshot" || inventoryPageSize !== INVENTORY_PAGE_ROWS || !Number.isSafeInteger(inventoryRowCount) || inventoryRowCount <= inventoryPageSize || header3.farm !== key[0] || header3.cacheScope !== key[1]) return reader.finish(null);
    const inventory = [];
    const pages2 = store.openCursor(inventoryPageRange(key));
    pages2.onerror = () => reader.finish(null);
    pages2.onsuccess = () => {
      if (reader.done) return;
      const cursor = pages2.result;
      if (!cursor) {
        const saved = { ...metadata, revision, inventoryRowCount, inventory };
        return reader.finish(inventory.length === inventoryRowCount ? saved : null);
      }
      const { rows: rows2, revision: pageRevision } = cursor.value || {};
      const count2 = Math.min(inventoryPageSize, inventoryRowCount - inventory.length);
      if (count2 <= 0 || cursor.key[3] !== inventory.length || pageRevision !== revision || !Array.isArray(rows2) || rows2.length !== count2) return reader.finish(null);
      inventory.push(...rows2);
      cursor.continue();
    };
  }
  function readInventorySnapshotEntry(store, key, deadlineMs, accept) {
    return new Promise((resolve) => {
      const request3 = store.get(key);
      const reader = { done: false, finish(value) {
        reader.done = true;
        clearTimeout(deadline);
        resolve(value);
      } };
      const deadline = setTimeout(() => reader.finish(null), deadlineMs);
      request3.onerror = () => reader.finish(null);
      request3.onsuccess = () => {
        if (reader.done) return;
        const record3 = request3.result;
        if (accept && !accept(record3)) return reader.finish(null);
        if (!record3?.inventoryPageSize) return reader.finish(record3 || null);
        readInventoryPages(store, key, record3, reader);
      };
    });
  }

  // src/core/indexeddb-snapshot-cache.js
  var SNAPSHOT_DATABASE = "agmetric_snapshot_v1";
  var SNAPSHOT_STORE = "farms";
  var SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1e3;
  var SNAPSHOT_READ_DEADLINE_MS = 90;
  var pendingSnapshotWrites = /* @__PURE__ */ new Map();
  function openInventorySnapshotDatabase(factory) {
    return new Promise((resolve) => {
      const request3 = factory.open(SNAPSHOT_DATABASE, 1);
      let expired = false;
      const finish = (database) => {
        clearTimeout(deadline);
        resolve(database);
      };
      const deadline = setTimeout(() => {
        expired = true;
        finish(null);
      }, SNAPSHOT_READ_DEADLINE_MS);
      request3.onupgradeneeded = () => request3.result.createObjectStore(SNAPSHOT_STORE);
      request3.onerror = request3.onblocked = () => {
        expired = true;
        finish(null);
      };
      request3.onsuccess = () => {
        const database = request3.result;
        if (expired) return database.close();
        database.onversionchange = () => database.close();
        finish(database);
      };
    });
  }
  async function readIndexedFarmSnapshot(farm, scope, viewport = false, factory) {
    let database;
    try {
      factory ??= globalThis.indexedDB;
      if (!factory || !farm || !scope) return null;
      database = await openInventorySnapshotDatabase(factory);
      if (!database) return null;
      const store = database.transaction(SNAPSHOT_STORE).objectStore(SNAPSHOT_STORE);
      if (viewport === "window") {
        const key2 = inventorySnapshotKey(farm, scope, "window");
        return await readInventorySnapshotEntry(store, key2, SNAPSHOT_READ_DEADLINE_MS);
      }
      const part2 = viewport === true ? "viewport" : "snapshot";
      const key = inventorySnapshotKey(farm, scope, part2);
      const deadline = viewport === true ? SNAPSHOT_READ_DEADLINE_MS : 1200;
      const accept = (record3) => {
        const age = Date.now() - record3?.loadedAt;
        return record3?.farm === farm && record3.cacheScope === scope && record3.revision && record3.lastSyncRevisionAt && (viewport !== false || !record3.masterOnly) && age >= 0 && age < SNAPSHOT_MAX_AGE_MS;
      };
      const saved = await readInventorySnapshotEntry(store, key, deadline, accept);
      if (!Array.isArray(saved?.inventory) || saved.inventory.length !== saved.inventoryRowCount) return null;
      return saved;
    } catch {
      return null;
    } finally {
      database?.close();
    }
  }
  function sameSnapshotActor(scope, actor) {
    if (!actor || typeof scope !== "string") return false;
    try {
      const key = JSON.parse(scope);
      return Array.isArray(key) && key[0] === actor;
    } catch {
      return false;
    }
  }
  function pruneSnapshotKeys(store, actor, retainedScope, current) {
    const scan = store.openKeyCursor();
    scan.onsuccess = () => {
      const cursor = scan.result;
      if (!cursor || !current()) return;
      const key = cursor.primaryKey;
      if (Array.isArray(key) && key[1] !== retainedScope && sameSnapshotActor(key[1], actor)) {
        store.delete(key);
      }
      cursor.continue();
    };
  }
  function updateSnapshotWindow(store, change, accepted) {
    const { actor, scope, farm, current, record: record3, expected } = change;
    if (!record3) {
      pruneSnapshotKeys(store, actor, null, current);
      return accepted();
    }
    const key = inventorySnapshotKey(farm, scope, "window");
    const read = store.get(key);
    read.onsuccess = () => {
      if (!current() || (read.result?.stamp ?? null) !== expected) return;
      pruneSnapshotKeys(store, actor, scope, current);
      store.put(record3, key);
      accepted();
    };
  }
  function commitSnapshotWindow(database, change) {
    return new Promise((resolve) => {
      let applied = false;
      const transaction = database.transaction(SNAPSHOT_STORE, "readwrite");
      transaction.oncomplete = () => resolve(applied);
      transaction.onabort = transaction.onerror = () => resolve(false);
      updateSnapshotWindow(transaction.objectStore(SNAPSHOT_STORE), change, () => {
        applied = true;
      });
    });
  }
  async function changeIndexedFarmWindow(change, factory) {
    if (!change.actor) return false;
    if (change.record && (!change.farm || !sameSnapshotActor(change.scope, change.actor))) return false;
    if (!change.record) cancelActorCheckpoints(change.actor);
    if (!factory) return false;
    const database = await openInventorySnapshotDatabase(factory);
    try {
      if (!database || !change.current()) return false;
      return await commitSnapshotWindow(database, change);
    } finally {
      database?.close();
    }
  }
  function cancelActorCheckpoints(actor) {
    for (const [key, pending] of pendingSnapshotWrites) {
      if (!sameSnapshotActor(pending.snapshot.cacheScope, actor)) continue;
      clearTimeout(pending.timer);
      pendingSnapshotWrites.delete(key);
    }
  }

  // src/core/zero-wait-snapshot-store.js
  var datasets = ["ph_master_inventory", "ph_soc_master", "ph_requests_pending", "ph_suspend_tags", "v_user_roster_access"];
  var windowLifetime = 7 * 24 * 60 * 60 * 1e3;
  var maxFarms = 4;
  function marker(value) {
    const token = typeof value === "number" ? String(value) : value;
    return typeof token === "string" && /^[a-zA-Z0-9.,_+:/ |-]{1,128}$/.test(token) ? token : "";
  }
  function compactRow(row3) {
    const key = row3?.roster_id ?? row3?.request_id ?? row3?.tag_line_id ?? row3?.unique_id ?? row3?.id ?? row3?.row_id ?? row3?.itemcode;
    return [marker(key), marker(row3?.revision ?? row3?.updated_at ?? row3?.last_updated)];
  }
  function compactWindow(source) {
    if (!Array.isArray(source?.rows)) return null;
    const rows2 = source.rows.slice(0, 36).map(compactRow).filter(([id]) => id);
    return { count: source.rows.length, revision: marker(source.revision), epoch: marker(source.epoch), rows: rows2 };
  }
  function displayIndex(record3) {
    const index = {};
    for (const name of datasets) {
      const saved = record3?.windows?.[name];
      if (!Number.isSafeInteger(saved?.count) || saved.count < 0 || !Array.isArray(saved.rows)) continue;
      if (saved.rows.length > Math.min(36, saved.count)) continue;
      index[name] = {
        count: saved.count,
        revision: marker(saved.revision),
        epoch: marker(saved.epoch),
        rows: saved.rows.filter(Array.isArray).map(([id, stamp]) => [marker(id), marker(stamp)])
      };
    }
    return index;
  }
  function currentWindow(record3, session2) {
    if (record3?.scope !== session2.scope || record3.farm !== session2.farm) return null;
    const age = Date.now() - record3.savedAt;
    if (!(age >= 0 && age < windowLifetime)) return null;
    return { windows: displayIndex(record3), watermark: marker(record3.watermark), stamp: record3.stamp };
  }
  function yieldForPaint() {
    if (globalThis.scheduler?.yield) return globalThis.scheduler.yield();
    return new Promise((resolve) => requestAnimationFrame(resolve));
  }
  function sessionKey({ scope, farm }) {
    return JSON.stringify([scope, farm]);
  }
  function openWindowSession(state, session2) {
    const key = sessionKey(session2);
    if (state.scope !== session2.scope) {
      state.entries.clear();
      state.scope = session2.scope;
    }
    if (!state.entries.has(key)) {
      if (state.entries.size >= maxFarms) state.entries.delete(state.entries.keys().next().value);
      state.entries.set(key, { actor: session2.actor, tail: Promise.resolve() });
    }
    const entry = state.entries.get(key);
    const current = () => state.entries.get(key) === entry && session2.current();
    return { ...session2, entry, current };
  }
  async function readWindow(session2, env) {
    const { entry, farm, scope } = session2;
    if (currentWindow(entry.memory, session2)) return entry.memory;
    if (!entry.loading) {
      entry.loading = readIndexedFarmSnapshot(farm, scope, "window", env.indexedDB).finally(() => {
        entry.loading = null;
      });
    }
    const record3 = await entry.loading;
    if (session2.current() && !entry.memory) entry.memory = record3;
    return entry.memory;
  }
  function nextWindows(previous, sources, changed) {
    const windows = changed ? {} : displayIndex(previous);
    for (const key of datasets) {
      const compact = compactWindow(sources[key]);
      if (compact) windows[key] = compact;
    }
    return windows;
  }
  function staleInventory(previous, next) {
    const oldMaster = previous?.windows.ph_master_inventory;
    const master = next.windows.ph_master_inventory;
    if (!oldMaster || !master || !previous.watermark || previous.watermark === next.watermark) return false;
    return Boolean(master.epoch && master.epoch !== oldMaster.epoch || master.revision && master.revision !== oldMaster.revision);
  }
  async function saveWindow(session2, env, prior, next, cold) {
    const { current, entry, farm, scope, actor } = session2;
    const previous = currentWindow(prior, session2);
    if (!current()) return false;
    const replace = async () => {
      if (!current()) return false;
      const change = { actor, farm, scope, current, record: next, expected: prior?.stamp ?? null };
      const saved = await changeIndexedFarmWindow(change, env.indexedDB);
      if (current()) entry.memory = saved || !env.indexedDB ? next : null;
      return saved && current();
    };
    const healer = env.GncAutonomousRecovery;
    if (!cold || !healer || !staleInventory(previous, next)) return replace();
    return healer.snapshot({
      farm,
      current,
      prior: previous.watermark,
      watermark: next.watermark,
      dataset: "ph_master_inventory",
      pull: async () => next.windows.ph_master_inventory.rows,
      replace
    });
  }
  async function persistWindow(session2, env, pulse, collect) {
    const cold = !session2.entry.checked;
    await yieldForPaint();
    if (!session2.current()) return false;
    const prior = await readWindow(session2, env);
    if (!session2.current()) return false;
    const previous = currentWindow(prior, session2);
    const watermark = pulse?.watermark || previous?.watermark || "";
    const sources = collect(session2);
    const windows = nextWindows(previous, sources, watermark !== previous?.watermark);
    if (!Object.keys(windows).length) return false;
    const next = { scope: session2.scope, farm: session2.farm, watermark, windows, savedAt: Date.now(), stamp: crypto.randomUUID() };
    const saved = await saveWindow(session2, env, prior, next, cold);
    if (saved && pulse) session2.entry.checked = true;
    return saved;
  }
  function reportWindowFailure(env, error) {
    env.GncRuntimeWatchdog?.capture?.(error, "snapshot-window");
    return false;
  }
  function createZeroWaitSnapshotStore(env) {
    const state = { entries: /* @__PURE__ */ new Map(), scope: "" };
    const failed = (error) => reportWindowFailure(env, error);
    function prime(session2, warm) {
      if (!session2.current()) return false;
      const active3 = openWindowSession(state, session2);
      const apply = (saved) => {
        const index = currentWindow(saved, active3);
        if (!index || !active3.current()) return false;
        warm(active3, index.windows);
        return true;
      };
      if (active3.entry.memory) return apply(active3.entry.memory);
      return readWindow(active3, env).then(apply).catch(failed);
    }
    function checkpoint(session2, pulse, collect) {
      if (!session2.current() || pulse && pulse.farm_code !== session2.farm) return false;
      const active3 = openWindowSession(state, session2);
      const write = () => persistWindow(active3, env, pulse, collect);
      active3.entry.tail = active3.entry.tail.then(write).catch(failed);
      return active3.entry.tail;
    }
    function roster(session2, rows2) {
      return checkpoint(session2, null, () => ({ v_user_roster_access: { rows: rows2 } }));
    }
    async function retire(actor) {
      if (!actor) return false;
      for (const [key, entry] of state.entries) {
        if (entry.actor === actor) state.entries.delete(key);
      }
      try {
        return await changeIndexedFarmWindow({ actor, current: () => true }, env.indexedDB);
      } catch (error) {
        return failed(error);
      }
    }
    return Object.freeze({ prime, checkpoint, roster, retire });
  }

  // src/core/quota-egress-governor.js
  var quotaReadTtl = 15 * 60 * 1e3;
  var quotaRelations = /* @__PURE__ */ new Set([
    "ph_master_inventory",
    "gnc_inventory_master",
    "ph_soc_master",
    "gnc_soc_orders_reserves",
    "ph_requests_pending",
    "ph_suspend_tags",
    "ph_active_suspend",
    "ph_consolidation_queue_lines",
    "v_ph_consolidation_snapshot",
    "v_ph_consolidation_stock",
    "v_ph_consolidation_current_sy",
    "v_ph_consolidation_carryover",
    "v_user_roster_access",
    "v_role_auto_configs"
  ]);
  function quotaAbort(reason = "superseded_poll") {
    return Object.assign(new DOMException("Background check cancelled.", "AbortError"), { reason });
  }
  function checkQuotaSignal(signal) {
    if (signal?.aborted) throw quotaAbort();
  }
  function shareQuotaRequest(flights, key, run, signal) {
    const current = flights.get(key);
    if (current && !current.signal?.aborted) return current.promise;
    const entry = { signal };
    entry.promise = Promise.resolve().then(() => {
      checkQuotaSignal(signal);
      return run();
    }).finally(() => {
      if (flights.get(key) === entry) flights.delete(key);
    });
    flights.set(key, entry);
    return entry.promise;
  }
  function validQuotaPulse(data, farm) {
    return data?.farm_code === farm && /^[a-f0-9]{32}$/.test(data.watermark) && new TextEncoder().encode(JSON.stringify(data)).byteLength < 300;
  }
  async function checkQuotaRevision(state, input, revision) {
    const { farm, signal, read, refresh: refresh2, current } = input;
    const pulse = await read(farm, signal);
    checkQuotaSignal(signal);
    if (!current()) throw quotaAbort();
    if (!validQuotaPulse(pulse, farm)) throw Error("Invalid farm revision receipt.");
    const key = JSON.stringify([input.owner, farm, input.view, pulse.watermark]);
    if (!input.force && state.applied === key && state.revision === revision) return false;
    const refreshed = await refresh2(signal, pulse);
    checkQuotaSignal(signal);
    if (!current()) throw quotaAbort();
    if (refreshed !== false && state.revision === revision) state.applied = key;
    return refreshed;
  }
  function quotaReadKey(request3, url, identity3, revision) {
    const table = url.pathname.match(/^\/rest\/v1\/(?:prod_)?([a-z_0-9]+)$/)?.[1];
    if (request3.method !== "GET" || !quotaRelations.has(table) || !identity3) return "";
    const headers = ["range", "range-unit", "prefer", "accept", "accept-profile", "if-none-match", "if-modified-since"];
    return JSON.stringify([identity3, revision, url.href, request3.cache, ...headers.map((name) => request3.headers.get(name))]);
  }
  function quotaMutation(method, path) {
    if (["DELETE", "PATCH", "PUT"].includes(method)) return true;
    if (method !== "POST") return false;
    if (path.startsWith("/rest/v1/rpc/")) {
      return /^\/rest\/v1\/rpc\/(?:prod_)?(?:gnc_)?(?:admin_direct_reset_user_password|admin_roster_passkeys|apply|save|set|update|upsert|delete|insert|complete|create|remove|publish|submit|commit|record_eval|assign|handoff|dispatch|release|approve|review|finish|sync|request_queue_remove)_/.test(path);
    }
    return path.startsWith("/rest/v1/") || path.startsWith("/functions/v1/prod-app-api");
  }
  function normalizeQuotaObject(url, normalize) {
    if (!url.pathname.startsWith("/storage/v1/object/public/") || !normalize) return;
    const normalized2 = normalize(url.href);
    if (!normalized2) throw Error("Invalid public photo URL.");
    const photo = new URL(normalized2);
    if (photo.origin !== url.origin || photo.pathname !== url.pathname) throw Error("Photo origin or object changed.");
    if (/^\d{10,16}$/.test(photo.searchParams.get("t"))) photo.searchParams.delete("t");
    url.search = photo.search;
  }
  function quotaTransport(state, context, send2, invalidate) {
    const { request: request3, url, identity: identity3, normalize, current } = context;
    if (request3.method === "GET") normalizeQuotaObject(url, normalize);
    const key = quotaReadKey(request3, url, identity3, state.revision);
    if (key) return async (...args) => {
      const response = await shareQuotaRequest(state.flights, key, () => send2(...args), request3.signal);
      checkQuotaSignal(request3.signal);
      if (!current()) throw quotaAbort();
      return response.clone();
    };
    if (!quotaMutation(request3.method, url.pathname)) return send2;
    return async (...args) => {
      const response = await send2(...args);
      if (response.ok && current()) {
        invalidate();
        context.onMutation?.();
      }
      return response;
    };
  }
  async function quotaPreferences(state, key, run, now) {
    const cached = state.preferences.get(key);
    if (cached && cached.until > now()) return cached.value.clone();
    const revision = state.revision;
    const response = await run();
    if (response.ok && revision === state.revision) {
      if (state.preferences.size >= 4) state.preferences.delete(state.preferences.keys().next().value);
      state.preferences.set(key, { value: response.clone(), until: now() + quotaReadTtl });
    }
    return response;
  }
  function createQuotaEgressGovernor(now = Date.now) {
    const state = { route: new AbortController(), summaries: /* @__PURE__ */ new Map(), flights: /* @__PURE__ */ new Map(), revision: 0, applied: null, preferences: /* @__PURE__ */ new Map() };
    function cancelRoute() {
      state.route.abort(quotaAbort("view_navigation"));
      state.route = new AbortController();
    }
    function invalidate() {
      state.summaries.clear();
      state.revision++;
      state.applied = null;
      state.preferences.clear();
    }
    function check(input) {
      const { owner, farm, view, force, signal } = input;
      if (!owner || !farm || signal?.aborted) return Promise.reject(quotaAbort());
      const revision = state.revision;
      const key = JSON.stringify(["pulse", owner, farm, view, revision, Boolean(force)]);
      return shareQuotaRequest(state.flights, key, () => checkQuotaRevision(state, input, revision), signal);
    }
    return Object.freeze({
      check,
      invalidate,
      cancelRoute,
      transport: (context, send2) => routeReadTransport(state, context, send2, now) ?? quotaTransport(state, context, send2, invalidate),
      preferences: (key, run) => quotaPreferences(state, key, run, now)
    });
  }
  if (typeof window !== "undefined" && window.document?.documentElement?.hasAttribute("data-agmetric-shadow")) {
    const governor = createQuotaEgressGovernor();
    const snapshots = createZeroWaitSnapshotStore(window);
    window.AgMetricQuota = Object.freeze({ ...governor, snapshots });
  }

  // src/core/farm-weather-forecast-service.js
  var retryDelay = 5 * 60 * 1e3;
  var stations = Object.freeze({
    __proto__: null,
    "10-PH": { zip: "74451", key: "park_hill_ok", timeZone: "America/Chicago" },
    "60-HL": { zip: "74464", key: "tahlequah_ok", timeZone: "America/Chicago" },
    "20-TX": { zip: "77437", key: "el_campo_tx", timeZone: "America/Chicago" },
    "40-NC": { zip: "27886", key: "tarboro_nc", timeZone: "America/New_York" }
  });
  function homeWeatherZip(farm) {
    return stations[farm]?.zip || "";
  }
  function numbers(value) {
    return value.every(Number.isFinite);
  }
  function weatherDay(daily, date, index) {
    const day2 = {
      date,
      code: daily.weather_code?.[index],
      high: daily.temperature_2m_max?.[index],
      low: daily.temperature_2m_min?.[index],
      rain: daily.precipitation_probability_max?.[index],
      gust: daily.wind_gusts_10m_max?.[index]
    };
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && numbers([day2.code, day2.high, day2.low, day2.rain, day2.gust]) ? day2 : null;
  }
  function peakPrecipitation(hourly, date, current) {
    const entries = Array.isArray(hourly?.time) ? hourly.time : [];
    return entries.reduce((peak, time, index) => {
      if (typeof time !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) || !time.startsWith(date) || time < current) return peak;
      const chance = hourly.precipitation_probability?.[index];
      return Number.isFinite(chance) && chance > (peak?.chance ?? 0) ? { time: time.slice(11, 16), chance } : peak;
    }, null);
  }
  function normalizeFarmWeather(payload, farm) {
    const station = stations[farm];
    if (!station || payload?.farm !== farm || payload.zipcode !== station.zip) return null;
    const { current, daily, hourly } = payload.forecast || {};
    const temperature = current?.temperature_2m;
    const code = current?.weather_code;
    const wind = current?.wind_speed_10m;
    if (!numbers([temperature, code, wind]) || !Array.isArray(daily?.time) || !Number.isFinite(Date.parse(payload.forecast_at))) return null;
    const days = daily.time.slice(0, 5).map((date, index) => weatherDay(daily, date, index));
    if (days.length !== 5 || days.some((day2) => day2 === null)) return null;
    return {
      farm,
      zip: station.zip,
      stationKey: station.key,
      timeZone: station.timeZone,
      temperature,
      code,
      wind,
      days,
      fetchedAt: Date.parse(payload.forecast_at),
      hold: payload.active_hold === true,
      peak: peakPrecipitation(hourly, days[0].date, current.time)
    };
  }
  async function readFarmForecast(farm, signal) {
    const { client, owner } = await requireBloomscapesSession();
    signal.throwIfAborted();
    const bounded2 = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
    const response = await client.rpc("prod_read_home_farm_weather_v1", { p_farm: farm }).abortSignal(bounded2);
    if (response.error || nativeAuthProfile?.id !== owner) return null;
    return response.data;
  }
  function readStoredForecast(storage, key) {
    try {
      return JSON.parse(storage?.getItem(key) || "null");
    } catch {
      return null;
    }
  }
  function retainForecast(storage, key, payload) {
    try {
      storage?.setItem(key, JSON.stringify(payload));
    } catch {
      return;
    }
  }
  function createHomeForecastReader({ read = readFarmForecast, now = Date.now, storage } = {}) {
    const receipts = /* @__PURE__ */ new Map();
    const expires = /* @__PURE__ */ new Map();
    const key = (owner, farm) => "agmetric-home-weather-v1:" + owner + ":" + farm;
    const cached = (owner, farm) => normalizeFarmWeather(receipts.get(key(owner, farm)) || readStoredForecast(storage, key(owner, farm)), farm);
    let pending;
    function cancel(reason) {
      const request3 = pending;
      pending = void 0;
      request3?.controller.abort(reason);
    }
    function refresh2(owner, farm) {
      const id = key(owner, farm);
      if (pending?.id === id) return pending.result;
      if (pending) cancel("superseded_poll");
      const retained = cached(owner, farm);
      if (!stations[farm] || forecastIsFresh(expires.get(id), retained, now())) return Promise.resolve(retained);
      const controller = new AbortController();
      const { signal } = controller;
      const result = Promise.resolve().then(() => read(farm, signal)).then((payload) => {
        if (signal.aborted) return retained;
        const report = normalizeFarmWeather(payload, farm);
        if (!report) return retained;
        receipts.set(id, payload);
        retainForecast(storage, id, payload);
        expires.set(id, now() + quotaReadTtl);
        return report;
      }).catch(() => retained).finally(() => {
        if (pending?.controller !== controller) return;
        pending = void 0;
        if ((expires.get(id) || 0) <= now()) expires.set(id, now() + retryDelay);
      });
      pending = { id, controller, result };
      return result;
    }
    return { cached, refresh: refresh2, cancel };
  }
  function forecastIsFresh(expires, retained, now) {
    if (expires !== void 0) return expires > now;
    const age = retained ? now - retained.fetchedAt : quotaReadTtl;
    return age >= 0 && age < quotaReadTtl;
  }

  // src/views/home-weather-widget.js
  var degree = (value) => Math.round(value) + "\xB0";
  var descriptions = /* @__PURE__ */ new Map([
    [0, ["\u2600", "Clear"]],
    [1, ["\u2600", "Mostly clear"]],
    [2, ["\u26C5", "Partly cloudy"]],
    [3, ["\u2601", "Overcast"]],
    [45, ["\u224B", "Fog"]],
    [48, ["\u224B", "Freezing fog"]]
  ]);
  function conditions(code) {
    if (descriptions.has(code)) return descriptions.get(code);
    if (code >= 95) return ["\u03DF", "Thunderstorms"];
    if (code >= 85 || code >= 71 && code <= 77) return ["\u2744", "Snow"];
    if (code >= 80 || code >= 51) return ["\u2602", "Rain"];
    return ["\u2601", "Cloudy"];
  }
  function farmWeatherAlerts(report) {
    return [
      Math.min(report.temperature, report.days[0].low) <= 34 ? "Freeze risk" : "",
      report.wind >= 20 || report.days[0].gust >= 30 ? "High wind" : "",
      report.hold ? "Weather Hold" : ""
    ].filter(Boolean);
  }
  function miniDay(day2, index) {
    const label = index === 0 ? "Today" : (/* @__PURE__ */ new Date(day2.date + "T12:00:00Z")).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    const [icon, name] = conditions(day2.code);
    return '<span class="home-weather-day"><strong>' + label + '</strong><span aria-label="' + name + '">' + icon + "</span><span>" + degree(day2.high) + "/" + degree(day2.low) + "</span><span>" + Math.round(day2.rain) + "%</span></span>";
  }
  function primaryBand(report) {
    const [icon, name] = conditions(report.code);
    const { high, low, rain } = report.days[0];
    const alerts = farmWeatherAlerts(report).map((alert) => '<span class="home-weather-alert">' + alert + "</span>").join("");
    return '<span class="home-weather-primary"><strong><span aria-hidden="true">' + icon + "</span> " + degree(report.temperature) + "</strong><span>" + name + '</span><span class="home-weather-farm">' + report.farm + " \xB7 " + report.zip + "</span>" + alerts + '<span class="home-weather-readings">H ' + degree(high) + " / L " + degree(low) + " \xB7 Rain " + Math.round(rain) + "% \xB7 Wind " + Math.round(report.wind) + " mph</span></span>";
  }
  function detailMarkup(report) {
    const precipitation = report.peak ? "Peak rain chance " + Math.round(report.peak.chance) + "% at " + report.peak.time + " local time." : "No rain timing is available for the rest of today.";
    const freeze = report.days[0].low <= 34 ? "Overnight freeze risk." : "No overnight freeze forecast.";
    return "<h2>Nursery forecast</h2><p>" + precipitation + "</p><p>Peak gusts " + Math.round(report.days[0].gust) + " mph. " + freeze + "</p><p>Forecast updated " + new Date(report.fetchedAt).toLocaleString("en-US", { timeZone: report.timeZone }) + '.</p><form method="dialog"><button>Close</button></form>';
  }
  function renderHomeForecast(report) {
    return '<button type="button" data-weather-expand aria-label="Nursery forecast details" aria-haspopup="dialog" style="box-sizing:border-box;min-inline-size:0;padding-inline:8px">' + primaryBand(report) + '<span class="home-weather-days">' + report.days.map(miniDay).join("") + '</span></button><dialog data-home-weather-detail aria-label="Nursery forecast details">' + detailMarkup(report) + "</dialog>";
  }
  function showForecast(host, farm, report) {
    const receipt2 = farm + "|" + (report ? String(report.fetchedAt) + "|" + String(report.hold) : "unavailable");
    if (host.dataset.weatherReceipt === receipt2) return;
    const zip = homeWeatherZip(farm);
    host.querySelector("dialog[open]")?.close();
    host.hidden = !report && !zip;
    host.dataset.weatherReceipt = receipt2;
    host.innerHTML = report ? renderHomeForecast(report) : zip ? '<button type="button" data-weather-expand class="home-weather-unavailable">' + farm + " \xB7 " + zip + " \xB7 View forecast</button>" : "";
  }
  function mountForecastControls(host, refresh2) {
    host.addEventListener("click", (event) => {
      if (!event.target.closest("[data-weather-expand]")) return;
      host.querySelector("dialog")?.showModal();
      refresh2(true);
    });
  }
  function updateRequestedForecast(host, farm, report) {
    const detail = host.querySelector("dialog");
    const open = !detail || detail.open;
    showForecast(host, farm, report);
    if (open && !host.closest(".hidden")) host.querySelector("dialog:not([open])")?.showModal();
    if (!report) showToast("Forecast unavailable. Try again when online.");
  }
  function localForecastStorage() {
    try {
      return window.localStorage;
    } catch {
      return void 0;
    }
  }
  function mountHomeWeatherWidget(grid) {
    const host = document.createElement("section");
    grid.before(host);
    host.dataset.homeWeather = "";
    host.setAttribute("aria-label", "Farm weather");
    host.hidden = true;
    const forecast = createHomeForecastReader({ storage: localForecastStorage() });
    let active3;
    mountForecastControls(host, refresh2);
    function clearSessionWeather() {
      forecast.cancel("user_logout");
      host.hidden = true;
      delete host.dataset.weatherReceipt;
      active3 = void 0;
    }
    window.addEventListener("agmetric:logout", clearSessionWeather);
    function refresh2(requested = false) {
      const exiting = typeof hasExplicitLogoutMarker === "function" && hasExplicitLogoutMarker();
      if (exiting || typeof nativeAuthProfile === "undefined" || !nativeAuthSessionActive || !nativeAuthProfile?.id) {
        clearSessionWeather();
        return;
      }
      const owner = nativeAuthProfile.id;
      const farm = getBloomscapesFarm();
      const key = owner + "|" + farm;
      if (active3?.key !== key) {
        forecast.cancel("superseded_poll");
        active3 = { key };
        showForecast(host, farm, forecast.cached(owner, farm));
      }
      if (!requested) return;
      if (host.closest("#view-home").classList.contains("hidden") || navigator.onLine === false || document.hidden) return;
      const scope = active3;
      forecast.refresh(owner, farm).then((report) => {
        if (active3 !== scope || nativeAuthProfile?.id !== owner || getBloomscapesFarm() !== farm) return;
        updateRequestedForecast(host, farm, report);
      });
    }
    return { host, refresh: refresh2 };
  }

  // src/ui/agmetric-home-grid.js
  function setDimension(element2, name, value) {
    if (element2.style.getPropertyValue(name) !== value) element2.style.setProperty(name, value);
  }
  function layout(grid, nav) {
    const viewport = document.documentElement;
    const bottom = Math.min(viewport.clientHeight, nav.getBoundingClientRect().top);
    if (nav.getClientRects().length) setDimension(viewport, "--agmetric-menu-nav-clearance", Math.max(0, viewport.clientHeight - bottom) + "px");
    if (grid.dataset.homeLayout !== "adaptive") grid.dataset.homeLayout = "adaptive";
  }
  function markVerifiedHomeGridReady(grid) {
    if (typeof nativeAuthProfile === "undefined" || typeof getAppAccessSnapshot !== "function" || grid.dataset.renderedModuleCount === void 0) return;
    const profile = nativeAuthProfile?.id;
    const owner = profile ? profile + ":" + getBloomscapesFarm() : "";
    if (grid.dataset.agmetricHomeReady !== owner) delete grid.dataset.agmetricHomeReady;
    if (!owner || !nativeAuthSessionActive || nativeAuthSessionUserId !== profile) return;
    if (typeof appAccessSnapshotState === "undefined" || appAccessSnapshotState.profileId !== profile || appAccessSnapshotState.authEpoch !== productionLiveSyncReadAuthEpoch) return;
    const settled = rosterPolicyReadyForHome();
    const cached = getAppAccessSnapshot() && Number(grid.dataset.renderedModuleCount) > 0;
    if (cached || settled && bloomscapesFarmState.loaded && appAccessSnapshotState.status === "error") {
      if (grid.dataset.agmetricHomeReady !== owner) grid.dataset.agmetricHomeReady = owner;
    }
  }
  function trackHomeShift(grid) {
    let request3;
    let owner;
    let revision = 0;
    async function read() {
      const id = ++revision;
      const access = effectiveCapabilities();
      const commands = access?.quickViews;
      request3?.abort();
      owner = commands;
      grid.dispatchEvent(new CustomEvent("agmetric-active-task"));
      if (!commands || typeof fetchDirectPostgrestReadPage !== "function" || typeof currentUser !== "string") return;
      if (!Object.keys(commands.catalog).some((key) => access.shiftLevel(key))) return;
      request3 = new AbortController();
      const { signal } = request3;
      const name = currentUser;
      const query = "select=username,quick_view_grants&limit=1&username=eq." + encodeURIComponent(name);
      try {
        const result = await fetchDirectPostgrestReadPage("v_user_roster_access", query, { timeoutMs: 8e3, signal });
        if (signal.aborted || id !== revision || owner !== effectiveCapabilities()?.quickViews) return;
        const row3 = result?.rows?.[0];
        if (row3?.username !== name || !Array.isArray(row3.quick_view_grants?.grants)) return;
        grid.dispatchEvent(new CustomEvent("agmetric-active-task", { detail: row3.quick_view_grants }));
      } catch (error) {
        if (!signal.aborted) window.GncRuntimeWatchdog?.capture?.(error, "activeTask");
      }
    }
    function reset() {
      if (owner && owner !== effectiveCapabilities()?.quickViews) void read();
    }
    window.addEventListener("agmetric-roster-policy", read);
    window.addEventListener("agmetric:logout", reset);
    window.addEventListener("gnc-user-access-change", reset);
  }
  function mountHomeGrid() {
    const grid = document.querySelector("#view-home #home-dashboard-grid");
    const nav = document.getElementById("bottom-nav");
    const home = grid?.closest("#view-home");
    if (!home || !nav) return;
    const header3 = document.querySelector("#app-top-chrome .nav-header");
    const controls3 = document.getElementById("global-header-search-row");
    if (header3 && controls3) header3.append(controls3);
    const weather = mountHomeWeatherWidget(grid);
    mountMenuDrawerLayout(document);
    let frame = 0;
    function paintHome() {
      frame = 0;
      if (home.hidden || home.classList.contains("hidden")) return;
      weather.refresh();
      markVerifiedHomeGridReady(grid);
      organize();
      layout(grid, nav);
      followWorkspaceLink(grid);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(paintHome);
    }
    const organize = mountHomeOrganizedLayout(grid);
    trackHomeShift(grid);
    grid.addEventListener("agmetric-home-visibility", () => {
      if (!home.hidden && !home.classList.contains("hidden")) organize();
      schedule();
    });
    window.addEventListener("agmetric-surface-ready", (event) => {
      if (event.detail.view === "home") schedule();
    });
    const resize = new ResizeObserver(schedule);
    for (const element2 of [grid, weather.host, nav, document.getElementById("app-top-chrome")]) {
      if (element2) resize.observe(element2);
    }
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("bloomscapes-farm-ready", schedule);
    window.addEventListener("agmetric-roster-policy", schedule);
    subscribeBrainSurfaces();
    window.addEventListener("hashchange", () => followWorkspaceLink(grid));
    window.addEventListener("online", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
  }
  if (typeof document !== "undefined") {
    globalThis.AgMetricFlyerStudio = Object.freeze({
      async open(request3) {
        const {openFlyerStudio}=await globalThis.AgMetricRoutes.workspace("flyer-studio",()=>import("./flyer-studio.mjs?v=3.1.325"));if(!openFlyerStudio)return;
        if (request3.current()) await openFlyerStudio(request3);
      }
    });
    globalThis.AgMetricRequestImpact = Object.freeze({ mountRequestSalesImpact });
    globalThis.AgMetricRepDocks = Object.freeze({ liveOrders, clearLiveOrders, historicalOrders });
    globalThis.AgMetricLineGallery = Object.freeze({ galleryEntries, retryGalleryPhoto, requestLines, requestGalleryMarkup, activateRequestGallery });
    globalThis.GncUserRosterAccess = Object.freeze({
      mountBorrowedCrew: (host) => mountCrewLauncher(host, loadUserRosterAccess),
      workspaceTargets: workspaceTargets(),
      forwardWorkspace,
      isWorkspaceFragment,
      renderGrantedShell,
      prepareGrantedDetail,
      renderGrantedDetail,
      mountPipelineAction,
      effectiveCapabilities,
      mountUserRosterAccessView,
      filterRosterFarms,
      rosterModuleDenied,
      rosterSubviewDenied,
      rosterPreviewOptions,
      rosterPreviewPeople,
      rosterTableItems,
      warmRosterPreviewPolicy,
      rosterRequestRepPolicy,
      currentPendingRequestRepVisible,
      currentRequestCreationRepAllowed
    });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountHomeGrid, { once: true });
    else mountHomeGrid();
  }
  function markAgMetricBootMode(env = globalThis) {
    try {
      const { document: document2, localStorage } = env;
      if (localStorage.getItem("gnc_explicit_logout_v1") === "1") return;
      const session2 = JSON.parse(localStorage.getItem("gnc_supabase_auth_v1") || "null");
      if (!session2?.user?.id || typeof session2.access_token !== "string" || !session2.access_token.trim() || !Number.isFinite(Number(session2.expires_at)) || Number(session2.expires_at) * 1e3 <= Date.now()) return;
      document2.documentElement.dataset.bootMode = "authenticated";
      document2.documentElement.classList.add("agdata-authenticated-boot");
    } catch {
      return;
    }
  }
  function bindAgMetricBootCurtain(html) {
    const marker2 = "<script data-agmetric-boot-curtain>guardRememberedSessionBeforePaint();<\/script>";
    if (html.split(marker2).length !== 2 || html.split("<head>").length !== 2) throw Error("AgMetric boot curtain marker missing.");
    const style = [
      "html[data-boot-mode=authenticated].agdata-authenticated-boot,html[data-boot-mode=authenticated].agdata-authenticated-boot body{background:#081c12!important}",
      "html[data-boot-mode=authenticated].agdata-authenticated-boot #view-login{display:none!important}",
      "html[data-agmetric-shadow] body:not([data-agmetric-nav-ready]) :is(#bottom-nav,#global-header-inline-back),html[data-agmetric-shadow] #home-dashboard-grid:not([data-agmetric-home-ready]){visibility:hidden}"
    ].join("\n");
    const head = "<head>\n<script data-agmetric-boot-curtain>(" + markAgMetricBootMode.toString() + ")();<\/script>\n<style>" + style + "</style>";
    return html.replace(marker2, "<script>guardRememberedSessionBeforePaint();<\/script>").replace("<head>", head);
  }
})();

;
/* Approved-user historical photo gallery. Full objects resolve only by explicit Open. */
'use strict';
{
  let storageKey = '', actorKey = '';
  const ROW = 356;
  const STATUS_REFRESH_MS = 300000;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date = value => String(value || '').slice(0, 10) || 'Unknown date';
  let bridge, dialog, viewer, returnFocus, generation = 0, timer, frame, requestBusy = false, openGeneration = 0, readOnly = false;
  let statusTimer = null, inFlight = null, statusBackoffUntil = 0, statusFailures = 0;
  let photos = [], cursor = null, asOf = '', hasMore = true, loading = false, loadError = false, lastWindow = '', selection = new Map();
  let draft = { q: '', container: '', location: '', lot: '', from: '', to: '', recipientId: '', message: '', pending: null };
  const thumbCache = new Map();
  let archiveActive = 0;
  const el = id => dialog.querySelector('#phg-' + id);
  const active = () => dialog?.open && bridge?.allowed();
  const api = async (operation, input = {}) => {
    const owner = bridge, opened = openGeneration;
    if (!owner?.allowed()) throw new Error('Photo History is not enabled for this account.');
    const result = await owner.request(operation, input);
    if (owner !== bridge || opened !== openGeneration || !owner.allowed()) throw new Error('Photo History session changed. Reopen to continue.');
    if (result?.ok !== true) throw new Error(result?.code === 'PHOTO_HISTORY_BUSY' ? 'Another send is finishing. Retry with this same selection.' : 'Photo History could not finish. Retry.');
    return result;
  };
  function persist() {
    try { if(storageKey)localStorage.setItem(storageKey, JSON.stringify({ draft, selected: [...selection.values()] })); } catch (_) {}
  }
  function tell(message) { el('message').textContent = message; }
  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      if (saved.draft && typeof saved.draft === 'object') draft = { ...draft, ...saved.draft };
      selection = new Map((Array.isArray(saved.selected) ? saved.selected : []).slice(0,20).filter(p => p?.id).map(p => [p.id,p]));
    } catch (_) {}
  }
  function create() {
    const style = document.createElement('style');
    style.textContent = `
      .phg-dialog{box-sizing:border-box;max-width:none!important;max-height:none!important;width:100vw;height:100dvh;margin:0;padding:0;border:0;background:var(--surface-card,#071b14);color:var(--text-primary,#edf8f2);font:16px system-ui;}
      .phg-dialog::backdrop{background:#000b}.phg-shell{height:100%;display:flex;flex-direction:column;padding:env(safe-area-inset-top) 12px env(safe-area-inset-bottom)}
      .phg-dialog *{box-sizing:border-box}.phg-dialog button,.phg-dialog input,.phg-dialog select,.phg-dialog textarea{font:inherit;min-height:44px;border:1px solid var(--border-subtle,#5acb9d);border-radius:9px;background:var(--surface-elevated,#102e22);color:var(--text-primary,#fff);padding:8px 12px;touch-action:manipulation}
      .phg-dialog :focus-visible{outline:3px solid var(--surface-selected,#a9dcff);outline-offset:2px}.phg-dialog button:disabled{cursor:not-allowed;border-style:dashed}.phg-header{display:flex;align-items:center;gap:12px;padding:10px 0}.phg-header h2{font-size:22px;font-weight:800;flex:1;margin:0}
      .phg-dialog label{display:flex;flex-direction:column;gap:4px;font-size:13px}.phg-search{display:flex;gap:8px}.phg-search input{flex:1;min-width:0}.phg-filters{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;padding:8px 0}.phg-filters input{width:100%}
      .phg-dialog summary{cursor:pointer;padding:8px 0;min-height:44px}.phg-muted{color:var(--text-muted,#b4cdc0);font-size:12px;margin:4px 0}.phg-scroll{overflow:auto;overscroll-behavior:contain;flex:1;min-height:100px;position:relative;overflow-anchor:none}.phg-space{position:relative;min-height:100%}.phg-window{position:absolute;inset:0 0 auto;display:grid;gap:12px}
      .phg-card{height:344px;min-width:0;border:1px solid var(--border-subtle,#408c6c);border-radius:12px;overflow:hidden;background:var(--surface-card,#10271e);padding:8px;display:flex;flex-direction:column;gap:4px}.phg-card.selected{border:3px solid var(--surface-selected,#45e7a5);padding:6px}.phg-card strong{font-size:14px;line-height:18px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.phg-file{font:11px monospace;color:var(--text-muted,#c3e0d1);overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .phg-preview{position:relative;background:#07120d;height:168px;flex-shrink:0;border-radius:7px;overflow:hidden;display:flex;align-items:center;justify-content:center}.phg-preview img{width:100%;height:100%;object-fit:contain}.phg-preview button{position:absolute;inset:0;background:var(--surface-card,#10271e);max-height:168px}.phg-actions{display:flex;gap:6px;margin-top:auto}.phg-actions button{flex:1;padding:6px;font-size:13px}.phg-actions label{flex:1;display:flex;flex-direction:row;align-items:center;gap:8px;cursor:pointer}.phg-actions input{width:24px;height:24px;min-height:24px;accent-color:var(--surface-selected,#27df98)}
      .phg-tray{border-top:1px solid var(--border-subtle,#5acb9d);padding:8px 0;flex-shrink:0}.phg-tray summary{font-weight:700}.phg-selected{display:flex;gap:5px;overflow-x:auto;padding:4px 0}.phg-selected button{white-space:nowrap;font-size:12px;max-width:220px;overflow:hidden;text-overflow:ellipsis}.phg-send-fields{display:flex;gap:8px;align-items:end}.phg-send-fields label{flex:1;min-width:0}.phg-send-fields textarea{width:100%;height:48px;resize:vertical;max-height:120px}.phg-dialog .phg-primary{background:#006544;color:#fff;font-weight:750}.phg-notice{border:1px solid #62d2a6;padding:6px 10px;border-radius:9px;display:flex;gap:10px;align-items:center;font-size:13px}.phg-notice span{flex:1}.phg-notice button{font-size:12px}.phg-notices{max-height:100px;overflow:auto}.phg-error{color:var(--text-alert,#ffca9d);font-size:13px;margin:2px 0;min-height:18px}.phg-viewer{padding:12px}.phg-viewer img{display:block;width:100%;height:calc(100% - 85px);object-fit:contain}
      @media(max-width:640px){.phg-header h2{font-size:18px}.phg-filters{grid-template-columns:repeat(2,minmax(0,1fr))}.phg-send-fields{flex-wrap:wrap}.phg-send-fields label{flex-basis:42%}.phg-send-fields button{width:100%}.phg-card{font-size:12px}.phg-shell{padding-left:8px;padding-right:8px}.phg-tray details[open]{max-height:42dvh;overflow:auto}}`;
    document.head.append(style);
    dialog = document.createElement('dialog');
    dialog.id = 'photo-history-dialog';
    dialog.className = 'phg-dialog';
    dialog.setAttribute('aria-labelledby','phg-title');
    dialog.setAttribute('data-fast-press-ignore','');
    dialog.innerHTML = `<div class="phg-shell"><header class="phg-header"><button id="phg-close" aria-label="Close Photo History">Back</button><h2 id="phg-title">Photo History <small>READ-ONLY ARCHIVE</small></h2><button id="phg-export" type="button">Export Excel</button></header>
      <div class="phg-search"><input id="phg-q" type="search" inputmode="search" aria-label="Search Common Name, ITEMCODE or filename" placeholder="Common Name, ITEMCODE or photo filename"><button id="phg-clear">Clear</button></div>
      <div class="phg-filters compact-filter-rail" aria-label="Photo filters">${[['container','Container size'],['location','Location'],['lot','Lot'],['from','From date'],['to','Through date']].map(([id,label])=>`<label>${label}<input id="phg-${id}" type="${id==='from'||id==='to'?'date':'text'}" autocomplete="off"></label>`).join('')}<button id="phg-reset">Reset filters</button></div>
      <p id="phg-count" class="phg-muted" role="status">Historical photos — not confirmation of current availability. Scroll to browse all matches.</p><p id="phg-message" class="phg-error" role="alert"></p><div id="phg-notices" class="phg-notices" aria-live="polite"></div>
      <div id="phg-scroll" class="phg-scroll" tabindex="0" aria-label="Historical photo gallery"><div id="phg-space" class="phg-space"><div id="phg-window" class="phg-window"></div></div></div>
      <footer class="phg-tray"><details id="phg-tray"><summary id="phg-selection-count">0 photos selected</summary><div id="phg-selected" class="phg-selected"></div><div class="phg-send-fields"><label>Sales rep<select id="phg-recipientId"><option value="">Choose a sales rep</option></select></label><label>Optional message<textarea id="phg-message-input" maxlength="2000" placeholder="Add context for the sales rep"></textarea></label><button id="phg-send" class="phg-primary">Send One Email</button></div><p class="phg-muted">Dylan and JD are included automatically with the selected sales rep. Up to 20 photos per email. Dates and original filenames are included. No inventory or Requests are changed.</p><button id="phg-status-refresh" type="button">Refresh delivery status</button></details></footer></div>`;
    dialog.querySelectorAll('input,textarea,select,button').forEach(e=>e.setAttribute('data-fast-press-ignore',''));
    document.body.append(dialog);
    el('close').onclick = close;
    el('export').onclick = exportAll;
    dialog.addEventListener('cancel', e=>{e.preventDefault();close();});
    for (const id of ['q','container','location','lot','from','to']) {
      el(id).value = draft[id] || '';
      el(id).addEventListener('input',()=>{draft[id]=el(id).value;persist();clearTimeout(timer);timer=setTimeout(resetSearch,id==='q'?220:300);});
    }
    el('clear').onclick=()=>{draft.q='';el('q').value='';persist();resetSearch();el('q').focus();};
    el('reset').onclick=()=>{for(const id of ['container','location','lot','from','to']){draft[id]='';el(id).value='';}persist();resetSearch();};
    el('message-input').value=draft.message;
    el('message-input').oninput=()=>{draft.message=el('message-input').value;persist();};
    el('recipientId').onchange=()=>{draft.recipientId=el('recipientId').value;persist();};
    el('send').onclick=send;
    el('status-refresh').onclick = refreshDeliveryStatusFromButton;
    el('scroll').addEventListener('scroll',()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=null;renderWindow();});},{passive:true});
    new ResizeObserver(()=>{lastWindow='';if(active())renderWindow();}).observe(el('scroll'));
  }
  function resetSearch() {
    if (!active()) return;
    clearTimeout(timer);generation++;loading=false;photos=[];cursor=null;asOf='';hasMore=true;loadError=false;lastWindow='';
    el('scroll').scrollTop=0;tell('');renderWindow();loadNext();
  }
  let exportBusy = false;
  async function exportAll() {
    if (!active() || exportBusy) return;
    const opened = openGeneration, filters = { q:draft.q, container:draft.container, location:draft.location, lot:draft.lot, from:draft.from, to:draft.to };
    exportBusy = true; el('export').disabled = true; tell('Preparing filtered photo history…');
    try {
      let asOf = '', cursorValue = null, more = true; const all = [];
      while (more) {
        const result = await api('search', { ...filters, cursor:cursorValue, asOf, limit:48 });
        if (opened !== openGeneration || !active()) return;
        if (!asOf) asOf = result.asOf;
        else if (result.asOf !== asOf) throw new Error('Photo history changed during export. Retry.');
        all.push(...result.photos);
        if (all.length > 5000) throw new Error('This filtered photo history exceeds the 5,000 row export limit. Narrow the filters and retry.');
        more = result.hasMore === true;
        const last = result.photos.at(-1);
        if (more && !last) throw new Error('Photo history returned an incomplete export page. Retry.');
        if (last) cursorValue = { at:last.photo_at, id:last.id };
      }
      const exporter = window.downloadManagerRowsToExcel;
      if (typeof exporter !== 'function') throw new Error('Excel export is unavailable. Reload and retry.');
      const columns = [['Photo Date','Photo Date'],['Uploaded By','Uploaded By'],['Item Code','Item Code'],['Common Name','Common Name'],['Container','Container'],['Location','Location'],['Lot','Lot'],['Spec','Spec'],['Filename','Filename'],['Archived','Archived'],['Context','Context']];
      const rows = all.map(photo => {
        const context = Array.isArray(photo.contexts) ? photo.contexts.find(item => item && typeof item === 'object') || {} : {};
        return { 'Photo Date':photo.photo_at || '', 'Uploaded By':photo.uploaded_by || context.uploaded_by || context.uploadedBy || '',
          'Item Code':photo.itemcode || '', 'Common Name':photo.commonname || '', Container:photo.contsize || '',
          Location:photo.locationcode || '', Lot:photo.lotcode || '', Spec:photo.spec || context.spec || '',
          Filename:photo.filename || '', Archived:photo.archived === true, Context:JSON.stringify(photo.contexts || []) };
      });
      exporter(columns, rows, 'Photo History'); tell(`Exported ${rows.length.toLocaleString()} filtered photo records.`);
    } catch (error) { if (opened === openGeneration && active()) tell(error?.message || 'Photo export failed.'); }
    finally { exportBusy = false; if (opened === openGeneration && active()) el('export').disabled = false; }
  }
  async function loadNext() {
    if (!active() || loading || !hasMore || loadError) return;
    const version=generation;loading=true;
    try {
      const result=await api('search',{q:draft.q,container:draft.container,location:draft.location,lot:draft.lot,from:draft.from,to:draft.to,cursor,asOf,limit:36});
      if(version!==generation || !active())return;
      const seen=new Set(photos.map(p=>p.id));
      photos.push(...result.photos.filter(p=>!seen.has(p.id)));hasMore=result.hasMore;asOf=result.asOf;
      const last=result.photos.at(-1);if(last)cursor={at:last.photo_at,id:last.id};else hasMore=false;
      el('count').textContent=`${photos.length.toLocaleString()} matching photos${hasMore?' · more appear automatically as you scroll':''} · Historical, not current availability. Indexed ${date(result.indexedAt)}.`;
    } catch(error) {
      if(version!==generation || !active())return;
      loadError=true;tell(error.message);el('count').textContent='Could not load photos — selection retained.';
    } finally {if(version===generation){loading=false;lastWindow='';if(active())renderWindow();}}
  }
  function renderWindow() {
    if (!active()) return;
    const scroller=el('scroll'),width=scroller.clientWidth,cols=Math.max(2,Math.floor(width/255));
    const start=Math.max(0,Math.floor(scroller.scrollTop/ROW)-1)*cols;
    const count=(Math.ceil(scroller.clientHeight/ROW)+3)*cols;
    const end=Math.min(photos.length,start+count);
    const key=[start,end,cols,photos.length,...selection.keys(),!!draft.pending,loadError].join(':');
    el('space').style.height=(Math.ceil(photos.length/cols)*ROW+(hasMore?50:0))+'px';
    if(key!==lastWindow){
      lastWindow=key;const grid=el('window');grid.style.gridTemplateColumns=`repeat(${cols},minmax(0,1fr))`;grid.style.transform=`translateY(${Math.floor(start/cols)*ROW}px)`;
      grid.innerHTML=photos.slice(start,end).map(p=>`<article class="phg-card ${!readOnly&&selection.has(p.id)?'selected':''}" data-id="${esc(p.id)}"><div class="phg-preview"><img alt="${esc(p.commonname||p.filename)}" data-photo-id="${esc(p.id)}" decoding="async" loading="lazy" fetchpriority="low"><button class="phg-retry" hidden>Retry thumbnail</button></div><strong title="${esc(p.commonname)}">${esc(p.commonname||'Name not recorded')}</strong><span class="phg-file">${esc([p.contsize,p.itemcode].filter(Boolean).join(' · '))||'Filename search available'}</span><span class="phg-file">${esc([p.locationcode,p.lotcode].filter(Boolean).join(' · '))}</span><span class="phg-file" title="${esc(p.filename)}">${esc(p.filename)}</span><span class="phg-muted">${date(p.photo_at)} · ${p.archived?'Archived':'Historical'}</span><div class="phg-actions">${readOnly?'':'<label><input type="checkbox" aria-label="Select '+esc(p.filename)+'" '+(selection.has(p.id)?'checked':'')+' '+(draft.pending?'disabled':'')+'>Select</label>'}<button class="phg-open">Open photo</button></div></article>`).join('');
      if(!photos.length)grid.innerHTML=`<p>${loadError?'Could not load photos.':loading?'Loading photos…':hasMore?'Loading photos…':'No matching photos. Try another name or clear the filters.'}</p>`;
      if(loadError){const retry=document.createElement('button');retry.textContent='Retry loading';retry.onclick=()=>{loadError=false;loadNext();};grid.append(retry);}
      grid.querySelectorAll('article').forEach(card=>{
        const p=photos.find(p=>p.id===card.dataset.id);
        const select=card.querySelector('input');if(select)select.onchange=e=>toggle(p,e.target.checked);
        card.querySelector('.phg-open').onclick=()=>openPhoto(p);
        card.querySelector('.phg-retry').onclick=()=>hydrate(card,p,true);
        const image=card.querySelector('img');
        image.onerror=()=>{image.removeAttribute('src');card.querySelector('.phg-retry').hidden=false;};
      });
    }
    // Only the viewport plus a small near-screen margin is eligible for an image request.
    const bounds=scroller.getBoundingClientRect(),mobile=width<641,margin=mobile?160:320;
    let budget=mobile?12:24;
    el('window').querySelectorAll('article').forEach(card=>{
      const rect=card.getBoundingClientRect();
      if(budget>0 && rect.bottom>bounds.top-margin && rect.top<bounds.bottom+(mobile?320:480)){
        const image=card.querySelector('img');if(!image.getAttribute('src') && card.querySelector('.phg-retry').hidden){budget--;hydrate(card,photos.find(p=>p.id===card.dataset.id));}
      }
    });
    if(scroller.scrollTop+scroller.clientHeight>Math.ceil(photos.length/cols)*ROW-ROW*2)loadNext();
  }
  async function hydrate(card,p,retry=false){
    if(!p||!card.isConnected||card.dataset.hydrating==='yes')return;
    const img=card.querySelector('img'),button=card.querySelector('.phg-retry');
    if(p.thumbnailUrl){
      const guard=window.AgDataStorageGuard;
      const src=guard?.blocked(p.thumbnailUrl) ? guard.original(p.thumbnailUrl) : guard?.normalize(p.thumbnailUrl) || p.thumbnailUrl;
      if(!src || guard?.blocked(src)){button.hidden=false;return;}
      button.hidden=true;img.src=src;return;
    }
    if(thumbCache.has(p.id)){img.src=thumbCache.get(p.id);button.hidden=true;return;}
    if(archiveActive>=3&&!retry)return;
    card.dataset.hydrating='yes';archiveActive++;button.hidden=true;
    try{const result=await api('asset',{id:p.id});thumbCache.set(p.id,result.thumbnail);if(thumbCache.size>100)thumbCache.delete(thumbCache.keys().next().value);if(card.isConnected)img.src=result.thumbnail;}
    catch(_){if(card.isConnected)button.hidden=false;}
    finally{archiveActive--;card.dataset.hydrating='';if(active())requestAnimationFrame(renderWindow);}
  }
  function toggle(p,checked){
    if(readOnly||draft.pending)return;
    if(checked && !selection.has(p.id) && selection.size>=20){tell('Choose up to 20 photos for one email.');lastWindow='';renderWindow();return;}
    if(checked)selection.set(p.id,p);else selection.delete(p.id);persist();renderSelection();lastWindow='';renderWindow();
  }
  function renderSelection(){
    const tray=el('tray'),notices=el('notices');
    tray.hidden=readOnly;notices.hidden=readOnly;
    if(readOnly)return;
    el('selection-count').textContent=`${selection.size} photos selected · choose rep & send`;
    el('selected').innerHTML=[...selection.values()].map(p=>`<button data-id="${esc(p.id)}" ${draft.pending?'disabled':''} title="Remove ${esc(p.filename)}">× ${esc(p.commonname||p.filename)} · ${date(p.photo_at)}</button>`).join('');
    el('selected').querySelectorAll('button').forEach(b=>b.onclick=()=>toggle(selection.get(b.dataset.id),false));
    el('recipientId').disabled=!!draft.pending;el('message-input').disabled=!!draft.pending;
    el('send').disabled=requestBusy||!selection.size;
    el('send').textContent=requestBusy?'Saving…':draft.pending?'Retry Same Send':'Send One Email';
    if(selection.size)el('tray').open=true;
  }
  async function send(){
    if(readOnly||requestBusy)return;
    const opened = openGeneration;
    if(!draft.pending && (!selection.size||!draft.recipientId)){tell('Select photos and choose a sales rep first.');return;}
    if(!draft.pending){draft.pending={ids:[...selection.keys()],recipientId:draft.recipientId,message:draft.message,idempotencyKey:crypto.randomUUID()};persist();}
    requestBusy=true;tell('');renderSelection();
    try{
      await api('send',draft.pending);
      if(opened!==openGeneration||!active())return;
      selection.clear();draft.pending=null;draft.message='';el('message-input').value='';persist();await refreshStatusAfterChange();
    }catch(error){
      if(opened!==openGeneration||!active())return;
      if(['PHOTO_HISTORY_RECIPIENT_UNAVAILABLE','PHOTO_HISTORY_ASSET_UNAVAILABLE','PHOTO_HISTORY_SELECTION_INVALID'].includes(error?.payload?.code)){
        draft.pending=null;persist();tell(error.message);
      }else tell(error.message+' Your original send is retained; Retry Same Send cannot create a duplicate.');
    }
    finally{if(opened===openGeneration){requestBusy=false;renderSelection();lastWindow='';renderWindow();}}
  }
  function isPhotoDeliveryPollingAllowed() {
    return !readOnly && document.visibilityState === 'visible' && window.navigator?.onLine !== false && active();
  }
  function stopStatusPolling() {
    if (statusTimer !== null) clearInterval(statusTimer);
    statusTimer = null;
  }
  function syncStatusPolling() {
    if (!isPhotoDeliveryPollingAllowed()) {
      stopStatusPolling();
      return;
    }
    if (statusTimer === null) statusTimer = setInterval(checkBackgroundDeliveryStatus, STATUS_REFRESH_MS);
  }
  function checkBackgroundDeliveryStatus() {
    if (!isPhotoDeliveryPollingAllowed()) {
      stopStatusPolling();
      return;
    }
    if (inFlight || Date.now() < statusBackoffUntil) return;
    void refreshStatus();
  }
  function renderDeliveryStatus(shares) {
    el('notices').innerHTML=shares.filter(s=>s.delivered||['failed','unknown'].includes(s.status)).map(s=>`<div class="phg-notice"><span>${s.delivered?'Email Sent':'Email Failed'} · ${s.photo_count} photos · ${esc(s.recipient_name)}${s.copied_usernames?.length?' · Dylan and JD included':''}</span>${!s.delivered?`<button data-retry="${esc(s.id)}">Retry</button>`:''}<button data-dismiss="${esc(s.id)}">Dismiss</button></div>`).join('');
    el('notices').querySelectorAll('button').forEach(button => {
      button.onclick = () => changeDeliveryStatus(button);
    });
  }
  async function changeDeliveryStatus(button) {
    button.disabled = true;
    try {
      const {retry, dismiss} = button.dataset;
      await api(retry ? 'retry' : 'dismiss', {id: retry || dismiss});
      await refreshStatusAfterChange();
    } catch (error) {
      if (active()) tell(error.message);
      button.disabled = false;
    }
  }
  async function refreshStatusAfterChange() {
    const opened = openGeneration;
    if (inFlight) await inFlight;
    if (opened === openGeneration) return refreshStatus(true);
    return false;
  }
  async function refreshDeliveryStatusFromButton() {
    if (!isPhotoDeliveryPollingAllowed()) return;
    const opened = openGeneration;
    const button = el('status-refresh');
    button.disabled = true;
    const updated = await refreshStatus(true);
    if (!updated && opened === openGeneration && isPhotoDeliveryPollingAllowed()) tell('Could not refresh delivery status. Try again.');
    button.disabled = false;
  }
  function refreshStatus(explicit = false) {
    if (!isPhotoDeliveryPollingAllowed()) return Promise.resolve(false);
    if (inFlight) return inFlight;
    if (!explicit && Date.now() < statusBackoffUntil) return Promise.resolve(false);
    const opened = openGeneration;
    statusBackoffUntil = Date.now() + STATUS_REFRESH_MS;
    inFlight = api('status').then(result => {
      if (opened !== openGeneration || !isPhotoDeliveryPollingAllowed()) return false;
      statusFailures = 0;
      renderDeliveryStatus(result.shares);
      return true;
    }).catch(() => {
      if (opened === openGeneration) {
        statusFailures = Math.min(statusFailures + 1, 3);
        statusBackoffUntil = Date.now() + STATUS_REFRESH_MS * 2 ** (statusFailures - 1);
      }
      return false;
    }).finally(() => { inFlight = null; });
    return inFlight;
  }
  async function openPhoto(p){
    if(viewer?.open)return;
    viewer=document.createElement('dialog');viewer.className='phg-dialog phg-viewer';viewer.setAttribute('data-fast-press-ignore','');viewer.setAttribute('aria-label','Historical photo viewer');
    viewer.innerHTML=`<header class="phg-header"><button>Back to gallery</button><span>${esc(p.commonname||p.filename)} · ${date(p.photo_at)}</span></header><p role="status">Opening selected photo…</p>`;
    document.body.append(viewer);viewer.showModal();
    const finish=()=>{viewer.close();viewer.remove();};viewer.querySelector('button').onclick=finish;viewer.oncancel=e=>{e.preventDefault();finish();};
    try{const result=await api('asset',{id:p.id,open:true});if(!viewer.open)return;viewer.querySelector('p').remove();
      if(result.archived){const a=document.createElement('a');a.textContent='Open original in Google Drive';a.href=result.url;a.target='_blank';a.rel='noopener noreferrer';viewer.append(a);}
      else {const img=document.createElement('img');img.alt=p.filename;img.src=result.url;img.onerror=()=>{const text=document.createElement('p');text.textContent='Photo unavailable. Close and try again.';viewer.append(text);};viewer.append(img);}
    }catch(error){if(viewer.open)viewer.querySelector('p').textContent=error.message;}
  }
  async function open(nextBridge){
    if(!nextBridge?.allowed() || !/^[a-z0-9_]+$/.test(String(nextBridge.actorKey||'')))return false;
    readOnly=nextBridge.readOnly===true;
    if(actorKey && actorKey!==nextBridge.actorKey){
      close();if(dialog){dialog.remove();dialog=null;}selection.clear();photos=[];thumbCache.clear();
      draft={q:'',container:'',location:'',lot:'',from:'',to:'',recipientId:'',message:'',pending:null};
    }
    bridge=nextBridge;actorKey=nextBridge.actorKey;
    storageKey=actorKey==='dylan_collyge'?'gnc-photo-history-dylan-v1':'gnc-photo-history-'+actorKey+'-v1';
    if(!dialog){restore();create();}
    if(dialog.open)return false;
    requestBusy=false;
    returnFocus=document.activeElement;dialog.showModal();const opened=++openGeneration;
    renderSelection();resetSearch();
    if(!readOnly){try{const result=await api('recipients');if(opened!==openGeneration||!active())return false;el('recipientId').innerHTML='<option value="">Choose a sales rep</option>'+result.recipients.map(r=>`<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');el('recipientId').value=draft.recipientId;}catch(error){if(active())tell(error.message);}
       if (opened === openGeneration) {
         void refreshStatus(true);
         syncStatusPolling();
       }}
    return false;
  }
  function close(){persist();generation++;openGeneration++;clearTimeout(timer);stopStatusPolling();statusFailures=0;statusBackoffUntil=0;if(viewer?.open){viewer.close();viewer.remove();}dialog?.close();returnFocus?.focus?.({preventScroll:true});}
  function clear(){close();selection.clear();draft={q:'',container:'',location:'',lot:'',from:'',to:'',recipientId:'',message:'',pending:null};photos=[];thumbCache.clear();try{if(storageKey)localStorage.removeItem(storageKey);}catch(_){}if(dialog){dialog.remove();dialog=null;}actorKey='';storageKey='';requestBusy=false;}
  window.GncPhotoHistory={open,close,clear};
  document.addEventListener('visibilitychange', syncStatusPolling, {passive: true});
  window.addEventListener('online', syncStatusPolling, {passive: true});
  window.addEventListener('offline', stopStatusPolling, {passive: true});
}
