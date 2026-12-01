"use strict";
(() => {
  // src/ui/ml-photo-review.js
  var reasons = [
    ["seasonal", "Dormant / Seasonal Look"],
    ["detail", "Close-Up / Tag Shot"],
    ["bot_wrong", "Correct Plant \u2014 Bot Wrong"]
  ];
  var pendingReview = Promise.resolve();
  function label(values) {
    return values.filter(Boolean).join(" \xB7 ") || "Unidentified";
  }
  function reviewDialog({ match, thumbnail }) {
    const dialog = document.createElement("dialog");
    dialog.className = "gnc-ml-photo-review";
    dialog.setAttribute("aria-label", "Wrong plant photo");
    dialog.innerHTML = '<form><h2>Check this plant photo</h2><p>The photo bot detected a different plant.</p><img width="132" height="132" alt="Selected photo"><dl></dl><fieldset><legend>Reason to save anyway</legend>' + reasons.map(([value, name]) => '<label><input type="radio" name="reason" value="' + value + '">' + name + "</label>").join("") + '</fieldset><label class="gnc-ml-note">Note <input name="note" maxlength="160" placeholder="Describe why this is the correct photo"></label><p data-review-status role="status"></p><footer><button type="button" data-retake>Retake / Cancel Photo</button><button type="submit" disabled>Manual Override \u2014 Save Photo Anyway</button></footer></form>';
    const description = dialog.querySelector("dl");
    const { expected, predicted } = match;
    appendFact(description, "Expected Plant", label([expected.common_name, expected.genus, expected.itemcode]));
    appendFact(description, "Detected Plant", label([
      predicted.common_name,
      predicted.genus,
      Math.round(predicted.confidence * 100) + "% confidence"
    ]));
    const url = URL.createObjectURL(thumbnail);
    dialog.querySelector("img").src = url;
    return { dialog, url, form: dialog.querySelector("form") };
  }
  function appendFact(list, heading, value) {
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = heading;
    description.textContent = value;
    list.append(term, description);
  }
  async function saveReview(input, view, finish) {
    const { form } = view;
    const button = form.querySelector('[type="submit"]');
    const status = form.querySelector("[data-review-status]");
    const note = form.elements.note.value.trim();
    const reason = form.elements.reason.value || (note ? "other" : "");
    if (!reason || button.disabled) return;
    if (!input.current()) return finish({ cancelled: true });
    button.disabled = true;
    status.textContent = "Recording your decision\u2026";
    const accepted = await input.record(reason, note).catch(() => false);
    if (accepted && input.current()) return finish({ id: input.match.id, reason, note });
    if (!view.dialog.open) return;
    status.textContent = "Could not record the reason. Retry or retake the photo.";
    button.disabled = false;
  }
  function showReview(input) {
    if (!input.current() || input.signal.aborted) return { cancelled: true };
    const view = reviewDialog(input);
    const { dialog, form, url } = view;
    return new Promise((resolve) => {
      const finish = (value) => {
        input.signal.removeEventListener("abort", abort);
        dialog.close();
        dialog.remove();
        URL.revokeObjectURL(url);
        resolve(value);
      };
      const abort = () => finish({ cancelled: true });
      const cancel = () => {
        void input.record("cancelled", "").catch(() => false);
        abort();
      };
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        cancel();
      });
      form.querySelector("[data-retake]").addEventListener("click", cancel);
      form.addEventListener("input", () => {
        if (form.querySelector("[data-review-status]").textContent === "Recording your decision\u2026") return;
        form.querySelector('[type="submit"]').disabled = !(form.elements.reason.value || form.elements.note.value.trim());
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        void saveReview(input, view, finish);
      });
      input.signal.addEventListener("abort", abort, { once: true });
      document.body.append(dialog);
      dialog.showModal();
      form.querySelector("[data-retake]").focus();
    });
  }
  function reviewMlPhoto(input) {
    const prompt = pendingReview.then(() => showReview(input));
    pendingReview = prompt.catch(() => void 0);
    return prompt;
  }

  // src/services/ml-photo-guard.js
  var checkBudget = 725;
  var auditBudget = 4200;
  function mlSessionHeaders() {
    if (!nativeAuthSessionActive || !nativeAuthAccessToken || nativeAuthProfile?.username !== currentUser || nativeAuthProfile?.active === false || nativeAuthProfile?.disabled_at) return null;
    return { apikey: SUPABASE_KEY, Authorization: "Bearer " + nativeAuthAccessToken };
  }
  async function requestPhotoMl(route, body, signal) {
    const headers = mlSessionHeaders();
    if (!headers) return null;
    if (body instanceof FormData === false) headers["Content-Type"] = "application/json";
    const response = await fetch(APP_API_FUNCTION_URL + "/ml-photo-" + route, {
      method: "POST",
      headers,
      body,
      signal,
      cache: "no-store",
      redirect: "error"
    });
    return response.ok ? response.json() : null;
  }
  async function photoDigest(blob) {
    return Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())),
      (byte) => byte.toString(16).padStart(2, "0")
    ).join("");
  }
  async function requestPhotoCheck(optimized, identity, signal) {
    const thumbnail = optimized.thumbnail320Blob;
    if (!thumbnail || thumbnail.size > 96e3 || !optimized.blob) return null;
    const hash = await photoDigest(optimized.blob);
    if (signal.aborted) return null;
    const body = new FormData();
    body.set("image", thumbnail, "plant-preview");
    body.set("hash", hash);
    body.set("identity", JSON.stringify(identity));
    return requestPhotoMl("precheck", body, signal);
  }
  function mlPhotoIdentity(row, projectRow = "") {
    const pick = (key) => String(row?.[key.toUpperCase()] ?? row?.[key] ?? "").trim();
    return {
      rowUid: pick("unique_id"),
      itemCode: pick("itemcode"),
      locationCode: pick("locationcode"),
      lotCode: pick("lotcode"),
      ...projectRow ? { projectRow } : {}
    };
  }
  async function getTimelyPhotoCatch(optimized, identity, signal) {
    const timeout = new AbortController();
    let timer;
    try {
      return await Promise.race([
        requestPhotoCheck(optimized, identity, AbortSignal.any([signal, timeout.signal])).catch(() => null),
        new Promise((resolve) => {
          timer = setTimeout(() => {
            timeout.abort();
            resolve(null);
          }, checkBudget);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  async function recordDecision(id, reason, note, url, signal) {
    const body = JSON.stringify({ p_id: id, p_reason: reason, p_note: note, p_url: url });
    const result = await requestPhotoMl("decision", body, AbortSignal.any([signal, AbortSignal.timeout(auditBudget)]));
    return result?.data === true;
  }
  async function reviewPhotoBeforeUpload({ optimized, identity, current, signal = new AbortController().signal }) {
    if (!current() || signal.aborted) return { cancelled: true };
    if (navigator.onLine === false || !mlSessionHeaders() || !identity.itemCode || !identity.locationCode || !identity.rowUid && !identity.projectRow) return {};
    const match = await getTimelyPhotoCatch(optimized, identity, signal);
    if (!current() || signal.aborted) return { cancelled: true };
    if (match?.is_mismatch !== true || !match.id || !match.expected || !match.predicted) return {};
    return reviewMlPhoto({
      match,
      thumbnail: optimized.thumbnail320Blob,
      current,
      signal,
      record: (reason, note) => recordDecision(match.id, reason, note, null, signal)
    });
  }
  async function recordPublishedMlPhoto(override, url, current) {
    if (!override?.id || !url) return;
    const signal = new AbortController().signal;
    for (let attempt = 0; attempt < 2 && current(); attempt += 1) {
      const saved = await recordDecision(override.id, override.reason, override.note, url, signal).catch(() => false);
      if (saved) return;
    }
    if (current()) showToast("Photo saved", "The ML audit is awaiting its final photo receipt.", true);
  }
  async function readMlPhotoSummary(signal) {
    const receipt = await requestPhotoMl("summary", "{}", AbortSignal.any([signal, AbortSignal.timeout(auditBudget)]));
    return receipt?.data || null;
  }
  function mayOpenMlPhotoSummary() {
    return ["dylan_collyge", "megan_kelly", "jd_jones"].includes(currentUser) || isAdminRoleValue(currentRole) || isSuperAdminRoleValue(currentRole);
  }

  // src/views/reports/ml-trends-panel.js
  var count = (value) => Number(value || 0).toLocaleString();
  var group = (...parts) => parts.filter(Boolean).join(" \xB7 ");
  function addList(parent, title, rows, render, empty) {
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = title;
    section.append(heading);
    if (rows.length === 0) {
      const message = document.createElement("p");
      message.textContent = empty;
      section.append(message);
    } else {
      const list = document.createElement("ul");
      for (const row of rows) {
        const item = document.createElement("li");
        item.textContent = render(row);
        list.append(item);
      }
      section.append(list);
    }
    parent.append(section);
  }
  function formatTrend(row) {
    const source = { inventory_hold: "Hold/Stop", lab_report: "Lab signal", photo_screening: "Photo screening" }[row.source];
    return group(
      row.common_name,
      row.genus,
      row.block && "Block " + row.block,
      row.warehouse_code,
      source,
      row.signal,
      count(row.observation_count) + " rows"
    );
  }
  function formatCatch(row) {
    const reason = row.override_reason || (row.decision === "cancelled" ? "Retaken / Cancelled" : row.decision ? "Override awaiting photo receipt" : "Awaiting review");
    const expected = group(row.expected_common_name, row.expected_genus) || "Unknown";
    const detected = group(row.predicted_common_name, row.predicted_genus) || "Unknown";
    return group(
      new Date(row.created_at).toLocaleString(),
      row.username,
      row.itemcode,
      "Expected " + expected + " \u2192 detected " + detected,
      Math.round(row.confidence * 100) + "%",
      reason
    );
  }
  function showSummary(target, data) {
    target.replaceChildren();
    const progress = document.createElement("p");
    progress.textContent = count(data.scored_count) + " / " + count(data.scoring_target) + " photos scored \xB7 " + count(data.calibrated_count) + " / " + count(data.profile_count) + " crop profiles calibrated";
    target.append(progress);
    addList(target, "Disease & Pest Trend Hotspots", data.trends, formatTrend, "No recent hotspots.");
    addList(target, "Recent Wrong-Plant Catches & Manual Overrides", data.catches, formatCatch, "No catches or overrides recorded.");
  }
  var MlTrendsPanel = class extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return;
      this.innerHTML = '<details><summary>ML Trends &amp; Photo Bot</summary><h2>ML Plant Health &amp; Photo Bot</h2><div data-ml-report-content aria-live="polite"></div><button type="button" data-ml-refresh>Refresh</button></details>';
      this.querySelector("details").addEventListener("toggle", () => this.load());
      this.querySelector("[data-ml-refresh]").addEventListener("click", () => this.load());
    }
    disconnectedCallback() {
      this.controller?.abort();
      this.controller = null;
    }
    async load() {
      if (!this.isConnected || !this.querySelector("details").open || this.controller || !mayOpenMlPhotoSummary()) return;
      const scope = getSupabaseReadIdentityScope();
      const controller = this.controller = new AbortController();
      const content = this.querySelector("[data-ml-report-content]");
      content.textContent = "Fetching ML report\u2026";
      try {
        const data = await readMlPhotoSummary(controller.signal);
        if (!this.isConnected || controller.signal.aborted || scope !== getSupabaseReadIdentityScope()) return;
        if (!data) {
          content.textContent = "The ML report is unavailable.";
          return;
        }
        showSummary(content, data);
      } catch {
        if (this.isConnected && !controller.signal.aborted && scope === getSupabaseReadIdentityScope()) {
          content.textContent = "The ML report is temporarily unavailable. Select Refresh to retry.";
        }
      } finally {
        if (this.controller === controller) this.controller = null;
      }
    }
  };
  customElements.define("gnc-ml-trends-panel", MlTrendsPanel);
  globalThis.GncMlPhotoGuard = Object.freeze({
    identity: mlPhotoIdentity,
    review: reviewPhotoBeforeUpload,
    published: recordPublishedMlPhoto,
    reports: () => mayOpenMlPhotoSummary() ? "<gnc-ml-trends-panel></gnc-ml-trends-panel>" : ""
  });
})();
