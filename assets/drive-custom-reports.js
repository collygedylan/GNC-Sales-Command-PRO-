"use strict";
(() => {
  // src/views/grower/grower-elements.js
  function el(tag, text2, attrs = {}) {
    const node = document.createElement(tag);
    if (text2 !== void 0 && text2 !== null) node.textContent = text2;
    for (const [key, value2] of Object.entries(attrs)) node.setAttribute(key, value2);
    return node;
  }
  function button(text2, action2) {
    const node = el("button", text2, { type: "button" });
    node.onclick = action2;
    return node;
  }
  function metrics(item) {
    const list = el("dl", null, { class: "metrics" });
    for (const [key, label] of Object.entries({
      aggregated_on_hand: "Total On Hand",
      aggregated_available: "Total Available",
      aggregated_open_stock: "Open Stock",
      lot_count: "Lot count"
    })) {
      const pair = el("div");
      const value2 = item?.[key];
      pair.append(el("dt", label), el("dd", value2 == null ? "\u2014" : Number(value2).toLocaleString()));
      list.append(pair);
    }
    return list;
  }
  function dateLabel(date) {
    return new Date(date).toLocaleDateString(void 0, { year: "numeric", month: "short", day: "numeric" });
  }

  // src/views/drive/item-columns.js
  function displayValue(key, value2) {
    if (value2 && typeof value2 === "object") {
      return JSON.stringify(value2, (name, part) => name.startsWith("__") ? void 0 : part);
    }
    const text2 = formatDriveDetailFieldValue(value2);
    if (/code|lot|sku|id$/i.test(key) || !/^-?(?:0|[1-9]\d*)\.\d+$/.test(text2)) return text2;
    const number = Number(text2);
    if (!Number.isFinite(number) || Math.abs(number) >= 1e13) return text2;
    if (/price|cost|currency/i.test(key)) return number.toFixed(2);
    return String(Number(number.toPrecision(15)));
  }
  function itemColumns(rows, headers, lookup) {
    const keys = new Set(headers);
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!key.startsWith("__")) keys.add(key);
      }
    }
    return Array.from(keys, (key) => {
      const values = rows.map((row) => displayValue(key, Object.hasOwn(row, key) ? row[key] : lookup(row, key)));
      return { key, values, search: [key, ...values].join("\n").toLowerCase() };
    });
  }
  function itemLots(selected) {
    const exact = resolveCanonicalInventoryRow(selected) || selected;
    const key = getInventoryCardItemLocationKey(exact);
    const lots = key && masterInventoryByNormalizedItemLocation.get(key);
    const farm = getBloomscapesFarm();
    const rows = [{ ...exact, ...selected }];
    const seen = /* @__PURE__ */ new Set([String(exact.LOTCODE ?? exact.lotcode ?? "")]);
    for (const row of lots || []) {
      if (bloomscapesRowFarm(row, farm) !== farm || getInventoryCardItemLocationKey(row) !== key) continue;
      const lot = String(row.LOTCODE ?? row.lotcode ?? "");
      if (seen.has(lot)) continue;
      seen.add(lot);
      rows.push(row);
    }
    return rows;
  }
  function grid(columns2, count) {
    const wrap = el("div", null, { class: "lot-grid", tabindex: "0" });
    const table = el("table", null, { "aria-label": "Item Details" });
    const head = table.createTHead().insertRow();
    const body = table.createTBody();
    const rows = Array.from({ length: count }, () => body.insertRow());
    for (const column of columns2) {
      head.append(el("th", column.key, { scope: "col" }));
      column.values.forEach((value2, index) => rows[index].append(el("td", value2)));
    }
    wrap.append(table);
    return wrap;
  }
  function cards(columns2, lots) {
    const list = el("div", null, { class: "lot-cards" });
    for (const { key, values } of columns2) {
      const card = el("article");
      card.append(el("strong", key));
      values.forEach((value2, i) => {
        if (lots.length > 1) card.append(el("small", "Lot " + (lots[i].LOTCODE ?? lots[i].lotcode ?? "\u2014")));
        card.append(el("p", value2));
      });
      list.append(card);
    }
    return list;
  }
  var style = `
#item-column-search{position:sticky;top:0;z-index:2;background:#103322;padding:8px;border:1px solid #437559;border-radius:10px;margin-bottom:8px}
.column-summary,.column-controls{display:flex;align-items:center;justify-content:space-between;gap:6px}
.column-summary{font-size:13px;color:#caffdd;margin-bottom:6px;flex-wrap:wrap}
.column-summary output{padding:3px 8px;border-radius:16px;background:#20573b;font-variant-numeric:tabular-nums}
.column-controls input{min-width:0;flex:1;background:#081c12;border:1px solid #84ad91;color:white;font:inherit;font-size:16px;padding:8px;border-radius:7px;height:44px}
.column-controls input::placeholder{color:#b4cebf}
.column-controls button{min-height:44px;padding:6px}
.lot-cards{max-height:60dvh;overflow:auto}
.lot-grid{max-width:100%;overflow:auto;max-height:60dvh;border:1px solid #437559}
.lot-grid table{border-spacing:0;color:#f0faf3;font-size:14px}
.lot-grid :is(td,th){min-width:10rem;max-width:22rem;padding:9px;text-align:left;white-space:pre-wrap;border:1px solid #325940}
.lot-grid th{position:sticky;top:0;background:#20573b;color:#caffdd}
.lot-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,225px),1fr));gap:8px}
.lot-cards article{margin:0;min-width:0;background:#103322}
.lot-cards strong,.lot-cards small{display:block;color:#b4ebce;font-size:13px}
.lot-cards small{margin-top:8px}
`;
  function showItemColumns(area, item) {
    const lots = itemLots(item);
    const columns2 = itemColumns(lots, DRIVE_DETAIL_ITEM_FIELD_ORDER, getDriveDetailFieldRawValue);
    const host = el("div", null, { id: "item-column-search" });
    const summary = el("div", null, { class: "column-summary" });
    const count = el("output", null, { for: "item-column-query" });
    const controls = el("div", null, { class: "column-controls" });
    const input = el("input", null, {
      type: "text",
      id: "item-column-query",
      enterkeyhint: "done",
      placeholder: "Quick Search Column Header...",
      "aria-label": "Search column headers or values"
    });
    const clear = button("Clear", () => {
      input.value = "";
      paint();
      input.focus();
    });
    const results = el("div");
    function paint() {
      const term = input.value.trim().toLowerCase();
      const visible = term ? columns2.filter((column) => column.search.includes(term)) : columns2;
      count.textContent = visible.length + " of " + columns2.length + " columns";
      clear.hidden = !input.value;
      const content = document.documentElement.dataset.viewLayout === "grid" ? grid(visible, lots.length) : cards(visible, lots);
      results.replaceChildren(visible.length ? content : el("p", "No matching columns."));
    }
    summary.append(el("label", "Item Details", { for: input.id }), count);
    controls.append(input, clear);
    host.append(summary, controls);
    area.append(el("style", style), host, results);
    input.oninput = paint;
    input.onkeydown = dismissSearchKeyboard;
    window.addEventListener("agmetric:layout", paint);
    paint();
    return () => window.removeEventListener("agmetric:layout", paint);
  }

  // src/core/grower-detail-access.js
  var growerRoles = /* @__PURE__ */ new Set(["super-admin", "admin", "manager", "grower", "grower-admin", "qc-supervisor"]);
  function growerDetailAllowed(role, controls, permission) {
    const normalized = String(role || "").trim().toLowerCase().replace(/[ _]+/g, "-");
    if (!growerRoles.has(normalized)) return false;
    return ![controls?.[permission], controls?.view_permissions?.[permission], controls?.permissions?.[permission]].includes("N");
  }
  function currentGrowerAccess(permission) {
    if (typeof nativeAuthProfile === "undefined" || !nativeAuthProfile || !nativeAuthSessionActive || nativeAuthProfile.username !== currentUser || window.__agdataSessionBoundary || borrowedHelpPreview()) return false;
    const controls = resolveUserAccessMatrix(currentUser);
    return growerDetailAllowed(nativeAuthProfile.role, controls?.verified ? controls : null, permission);
  }

  // src/views/grower/grower-inspection-receipts.js
  var receiptKey = /* @__PURE__ */ Symbol.for("gnc.growerInspectionReceipts");
  var receiptLifetime = 3e4;
  function scopeRecords(client, scope) {
    const clients = globalThis[receiptKey] ??= /* @__PURE__ */ new WeakMap();
    if (!clients.has(client)) clients.set(client, /* @__PURE__ */ new Map());
    const scopes = clients.get(client);
    if (!scopes.has(scope)) scopes.set(scope, /* @__PURE__ */ new Map());
    const records = scopes.get(scope);
    for (const [id, entry] of records) {
      if (entry.until <= Date.now()) records.delete(id);
    }
    return records;
  }
  function inspectionReceipts(client, username, farm, check) {
    const auth = () => typeof getSupabaseReadIdentityScope === "function" ? getSupabaseReadIdentityScope() : "";
    const records = () => scopeRecords(client, JSON.stringify([username, farm, auth()]));
    function publish(row) {
      check();
      const cache = records();
      cache.delete(row.id);
      cache.set(row.id, { row, until: Date.now() + receiptLifetime });
      if (cache.size > 32) cache.delete(cache.keys().next().value);
      globalThis.dispatchEvent?.(new CustomEvent("gnc:grower-inspection-confirmed", { detail: { username, farm } }));
    }
    function attach(id, path) {
      check();
      const entry = records().get(id);
      if (!entry) return;
      const row = entry.row;
      publish({ ...row, photos: [.../* @__PURE__ */ new Set([...row.photos || [], path])] });
    }
    function merge(rows, accept) {
      check();
      const merged = new Map(rows.map((row) => [row.id, row]));
      for (const { row } of records().values()) {
        if (!accept(row)) continue;
        const live = merged.get(row.id);
        const serverTime = Date.parse(live?.updated_at), receiptTime = Date.parse(row.updated_at);
        const liveIsCurrent = serverTime > receiptTime || serverTime === receiptTime && (row.photos || []).every((path) => live.photos?.includes(path));
        if (!liveIsCurrent) merged.set(row.id, row);
      }
      return [...merged.values()];
    }
    return { publish, attach, merge };
  }

  // src/views/grower/grower-data.js
  function data(result) {
    if (result.error) throw new Error(result.error.message || "Grower service unavailable");
    return result.data;
  }
  function blockOf(row) {
    const alpha = String(row.blockalpha ?? row.BLOCKALPHA ?? "").trim();
    const number = String(row.blocknumber ?? row.BLOCKNUMBER ?? "").trim();
    return alpha && number ? { alpha, number, label: number + alpha } : null;
  }
  function growerService(client, username, farm, active) {
    function check() {
      if (!active()) throw new Error("The Grower session has changed.");
    }
    const receipts = inspectionReceipts(client, username, farm, check);
    async function access() {
      check();
      return data(await client.from("prod_user_access").select("role,view_grower_tab,edit_grower_inspections,view_pest_control_tab,review_pest_diagnostics,edit_scout_reports").eq("username", username).eq("active", true).maybeSingle());
    }
    async function inspections(history) {
      const result = [];
      const at = (/* @__PURE__ */ new Date()).toISOString();
      const include = (row) => history || Date.parse(row.expires_at) > Date.now();
      let after = "";
      while (true) {
        check();
        let query = client.from("prod_grower_inspections").select("*").eq("warehouse_id", farm).lte("inspected_at", at);
        if (!history) query = query.gt("expires_at", at);
        if (after) query = query.gt("id", after);
        const page = data(await query.order("id").limit(200));
        result.push(...page);
        if (page.length < 200) return receipts.merge(result, include);
        after = page.at(-1).id;
      }
    }
    async function totals(block) {
      check();
      return data(await client.rpc("get_grower_block_item_totals_v1", {
        p_warehouse_id: farm,
        p_blockalpha: block.alpha,
        p_blocknumber: block.number
      }));
    }
    async function notes(offset) {
      check();
      return data(await client.from("prod_eval_grower_notes").select("*").eq("warehouse_id", farm).order("created_at", { ascending: false }).order("id").range(offset, offset + 19));
    }
    return {
      access,
      inspections,
      totals,
      notes,
      confirmedRecords: receipts.merge,
      ...growerMediaAndWrites(client, farm, check, receipts)
    };
  }
  function growerMediaAndWrites(client, farm, check, receipts) {
    async function invoke(name, options) {
      check();
      return data(await client.functions.invoke("prod-app-api/" + name, options));
    }
    async function save(id, item, category, notes, averageSpec) {
      const { variety, sale_year, container_size, aggregated_on_hand, aggregated_available } = item;
      const identity2 = id ? { id } : { warehouse_id: farm, blockalpha: item.blockalpha, blocknumber: item.blocknumber, itemcode: item.itemcode };
      const receipt = await invoke("grower_save_inspection", { body: {
        ...identity2,
        variety,
        sale_year,
        container_size,
        aggregated_on_hand,
        aggregated_available,
        category,
        grower_notes: notes,
        average_spec: averageSpec
      } });
      if (!receipt?.id || id && receipt.id !== id || receipt.warehouse_id !== farm || ["blockalpha", "blocknumber", "itemcode"].some((key) => receipt[key] !== item[key])) throw new Error("Inspection receipt did not match.");
      receipts.publish(receipt);
      return receipt;
    }
    async function upload(id, file) {
      const result = await invoke("grower_scan_photo", { body: file, headers: {
        "content-type": file.type,
        "x-grower-inspection-id": id
      } });
      if (result?.id !== id || !["scored", "submitted", "unavailable"].includes(result.scan) || !result.path?.startsWith("grower-inspections/" + id + "/"))
        throw new Error("Photo attachment was not confirmed.");
      receipts.attach(id, result.path);
      return result;
    }
    async function photos(row) {
      check();
      const seconds = Math.min(300, Math.floor((Date.parse(row.expires_at) - Date.now()) / 1e3));
      const paths = row.photos.filter((path) => typeof path === "string" && path.startsWith("grower-inspections/" + row.id + "/"));
      if (!paths.length || !(seconds > 0)) return [];
      return data(await client.storage.from("grower-inspections").createSignedUrls(paths, seconds));
    }
    return { save, upload, photos };
  }

  // src/views/grower/grower-cards.js
  function scanText(row, path) {
    const scan = row.ml_scan_result?.[path];
    if (!scan) return "Scan pending or unavailable";
    if (!Array.isArray(scan.flags)) return "Scan unavailable";
    return scan.flags.length ? scan.flags.map((flag) => String(flag).replaceAll("_", " ")).join(", ") : "No visible signs flagged";
  }
  async function addPhotos(section, row, service, active) {
    const expires = Date.parse(row.expires_at);
    if (!row.photos?.length || expires <= Date.now()) return;
    section.append(el("h4", "Private Grower Photos"), el("h4", "AI Pest & Disease Scanner"));
    const figures = /* @__PURE__ */ new Map();
    for (const path of row.photos) {
      const figure = el("figure");
      figure.append(el("figcaption", scanText(row, path), { class: "badge" }));
      figures.set(path, figure);
      section.append(figure);
    }
    try {
      const signed = await service.photos(row);
      if (!active() || expires <= Date.now()) return;
      for (const record of signed) {
        if (!record.signedUrl || record.error) continue;
        figures.get(record.path)?.prepend(el("img", null, { src: record.signedUrl, alt: "Private grower photo", loading: "lazy", referrerpolicy: "no-referrer" }));
      }
    } catch {
      section.append(el("p", "Private thumbnails could not be loaded."));
    }
  }
  function inspectionCard(row, liveTotals, service, active, edit, { showNotes = true } = {}) {
    const card = el("article", null, { "data-inspection": row.id });
    const days = Math.ceil((Date.parse(row.expires_at) - Date.now()) / 864e5);
    card.append(
      el("small", "Block " + row.block_label + " \xB7 " + dateLabel(row.inspected_at)),
      el("h3", row.variety),
      el("p", row.itemcode + " \xB7 SY " + (row.sale_year || "\u2014") + " \xB7 " + (row.container_size || "\u2014")),
      el("h4", "Average Spec"),
      el("p", row.average_spec || "\u2014"),
      el("h4", "Issue Category"),
      el("span", row.category, { class: "badge" }),
      el("span", days > 0 ? "Expires in " + days + " days" : "Expired", { class: "badge" })
    );
    if (showNotes) card.append(el("h4", "Grower Notes"), el("p", row.grower_notes || "\u2014"));
    const summary = el("div", "Loading live totals\u2026");
    card.append(summary);
    liveTotals(blockOf(row)).then((items) => {
      if (!active()) return;
      const item = items.find((i) => i.itemcode === row.itemcode);
      summary.replaceChildren(metrics(item));
      if (!item) summary.append(el("small", "No current inventory for this block and item."));
    }).catch(() => {
      summary.textContent = "Live totals could not be loaded.";
    });
    void addPhotos(card, row, service, active);
    if (edit) card.append(button("Edit", () => edit(row)));
    return card;
  }

  // src/engine/ph-place-identifiers.js
  function parseCanonicalBlockKey(locationcode, format = "water") {
    const value2 = String(locationcode ?? "").trim().toUpperCase();
    if (format === "water" && (value2 === "PROP" || value2 === "PROPAGATION")) {
      return { block_alpha: "PROP", block_number: 0, block_code: "PROP" };
    }
    const forward = /^(PROP|[A-L])([.-]?)(\d{1,4})(?:\.(\d{1,3}))?$/.exec(value2);
    const reverse = !forward && format !== "sign" && /^(\d{1,4})(PROP|[A-L])$/.exec(value2);
    if (!forward && !reverse) return null;
    const alpha = forward ? forward[1] : reverse[2];
    const digits = forward ? forward[3] : reverse[1];
    const number = Number(digits);
    if (format === "sign" && (forward[2] !== "." || forward[4] && forward[4].length !== 3)) return null;
    if (format === "route" && (digits.length > 2 || alpha === "PROP" || forward?.[2] === "-")) return null;
    if (number > (format === "water" ? 34 : 99)) return null;
    const key = format === "water" && alpha === "PROP" && number === 0 ? "PROP" : alpha + "." + String(number).padStart(2, "0");
    return { block_alpha: alpha, block_number: number, block_code: key };
  }

  // src/views/drive/drive-grower-data.js
  var flagColumns = "view_grower_tab,view_grower_in_drive";
  var activeColumns = "id,blockalpha,blocknumber,itemcode,category,expires_at";
  function unwrap(result) {
    if (result.error) throw new Error(result.error.message || "Grower data unavailable");
    return result.data;
  }
  function value(row, key) {
    return String(row[key] ?? row[key.toUpperCase()] ?? "").trim();
  }
  function blockFromDetailLocation(row) {
    const parsed = parseCanonicalBlockKey(value(row, "locationcode"), "route");
    if (!parsed) return null;
    const alpha = parsed.block_alpha;
    const number = String(parsed.block_number).padStart(2, "0");
    if (value(row, "blockalpha") && value(row, "blockalpha") !== alpha) return null;
    if (value(row, "blocknumber") && value(row, "blocknumber") !== number) return null;
    return { alpha, number };
  }
  function driveCrop(source, farm) {
    if (!source || !farm) return null;
    const block = blockOf(source) || blockFromDetailLocation(source);
    const itemcode = value(source, "itemcode");
    if (!block || !itemcode || bloomscapesRowFarm(source, farm) !== farm) return null;
    return {
      warehouse_id: farm,
      itemcode,
      blockalpha: block.alpha,
      blocknumber: block.number,
      locationcode: value(source, "locationcode"),
      lotcode: value(source, "lotcode"),
      variety: value(source, "commonname")
    };
  }
  function cropKey(row) {
    return JSON.stringify([row.blockalpha, row.blocknumber, row.itemcode]);
  }
  function actorKey() {
    if (!nativeAuthSessionActive || window.__agdataSessionBoundary || nativeAuthProfile?.username !== currentUser || borrowedHelpPreview()) return "";
    return JSON.stringify([getSupabaseReadIdentityScope(), getBloomscapesFarm(), currentUser]);
  }
  function activeRows(client, farm, columns2) {
    const time = (/* @__PURE__ */ new Date()).toISOString();
    return client.from("prod_grower_inspections").select(columns2).eq("warehouse_id", farm).lte("inspected_at", time).gt("expires_at", time);
  }
  async function loadBadges(client, farm, check) {
    const result = /* @__PURE__ */ new Map();
    let cursor;
    while (true) {
      check();
      let query = activeRows(client, farm, activeColumns).order("id").limit(200);
      if (cursor) query = query.gt("id", cursor);
      const rows = unwrap(await query);
      for (const row of rows) {
        const key = cropKey(row);
        if (!result.has(key)) result.set(key, []);
        result.get(key).push(row);
      }
      if (rows.length < 200) return result;
      cursor = rows.at(-1).id;
    }
  }
  async function loadRecords(client, farm, check, row) {
    check();
    const result = [];
    let after = "";
    while (true) {
      check();
      let query = activeRows(client, farm, "*").eq("blockalpha", row.blockalpha).eq("blocknumber", row.blocknumber).eq("itemcode", row.itemcode).order("id").limit(100);
      if (after) query = query.gt("id", after);
      const page = unwrap(await query);
      result.push(...page);
      if (page.length < 100) return result.sort((a, b) => Date.parse(b.inspected_at) - Date.parse(a.inspected_at));
      after = page.at(-1).id;
    }
  }
  function createDriveStore(key) {
    const farm = getBloomscapesFarm(), user = currentUser, client = getSupabaseBrowserClient();
    const current = () => actorKey() === key;
    function check() {
      if (!current()) throw new Error("The Drive account or farm has changed.");
    }
    const service = growerService(client, user, farm, current);
    let flags, index, refreshed = 0;
    function permissions() {
      check();
      if (!flags || Date.now() >= refreshed) {
        refreshed = Date.now() + 3e4;
        flags = client.from("prod_user_access").select(flagColumns).eq("username", user).eq("active", true).maybeSingle().then(unwrap);
      }
      return flags;
    }
    let indexUntil = 0;
    function badges() {
      check();
      if (!index || Date.now() >= indexUntil) {
        indexUntil = Date.now() + 3e4;
        index = loadBadges(client, farm, check);
      }
      return index;
    }
    return { farm, user, current, service, permissions, badges, records: (row) => loadRecords(client, farm, check, row), resetBadges: () => {
      index = null;
    } };
  }
  var session;
  function driveStore() {
    const key = actorKey();
    if (!key) {
      session = null;
      return null;
    }
    if (!session?.current()) session = createDriveStore(key);
    return session;
  }

  // src/views/drive/drive-grower-badges.js
  var liveBadges = /* @__PURE__ */ new Set();
  function paintBadge(node, rows) {
    node.replaceChildren();
    const active = rows.filter((row) => Date.parse(row.expires_at) > Date.now());
    const categories = [...new Set(active.map((row) => row.category))];
    if (!categories.length) return;
    const label = document.createElement("button");
    label.type = "button";
    label.onclick = (event) => {
      event.stopPropagation();
      const card = node.closest("[data-card-detail][data-dom-id]");
      if (card && node.store?.current()) node.openCard(card);
    };
    label.textContent = "Grower: " + categories.join(", ");
    label.style.cssText = "display:inline-block;background:#103220;color:#edfff1;border-radius:8px;padding:2px 7px;font:600 12px/1.5 system-ui";
    node.append(label);
    const deadline = Math.min(...active.map((row) => Date.parse(row.expires_at)));
    node.expiry = setTimeout(() => {
      if (node.isConnected && node.store?.current()) paintBadge(node, active);
    }, Math.max(1, deadline - Date.now()));
  }
  async function refreshBadge(node) {
    clearTimeout(node.expiry);
    if (!currentGrowerAccess("view_grower_in_drive")) {
      node.replaceChildren();
      return;
    }
    const store = driveStore();
    const epoch = ++node.revision;
    node.store = store;
    const current = () => node.isConnected && epoch === node.revision && store?.current() && store.farm === node.dataset.farm && node.closest("#drive-content");
    if (!current()) {
      node.replaceChildren();
      return;
    }
    try {
      const access = await store.permissions();
      if (!current()) return;
      if (access?.view_grower_in_drive !== "Y") {
        node.replaceChildren();
        return;
      }
      const index = await store.badges();
      if (current()) paintBadge(node, index.get(decodeURIComponent(node.dataset.crop)) || []);
    } catch {
      if (current()) node.replaceChildren();
    }
  }
  function registerDriveBadge(openCard) {
    customElements.define("agmetric-drive-grower-badge", class extends HTMLElement {
      revision = 0;
      openCard = openCard;
      connectedCallback() {
        liveBadges.add(this);
        void refreshBadge(this);
      }
      disconnectedCallback() {
        this.revision++;
        liveBadges.delete(this);
        clearTimeout(this.expiry);
        this.replaceChildren();
      }
    });
  }
  function badgeMarkup(row) {
    const crop = driveCrop(row, getBloomscapesFarm());
    return crop ? '<agmetric-drive-grower-badge data-farm="' + encodeURIComponent(crop.warehouse_id) + '" data-crop="' + encodeURIComponent(cropKey(crop)) + '"></agmetric-drive-grower-badge>' : "";
  }
  function invalidateDriveBadges(store) {
    store.resetBadges();
    for (const badge of liveBadges) void refreshBadge(badge);
  }

  // src/views/drive/drive-grower-panel.js
  var theme = `
:host{display:block;color:#f0faf3;font:500 15px/1.45 system-ui;min-width:0}
[hidden]{display:none!important}*{box-sizing:border-box}
nav,section,form{background:linear-gradient(135deg,#103220,#081c12);border-radius:10px;padding:10px;margin:0 0 10px;overflow-wrap:anywhere}
:host{width:100%;max-width:100%;box-sizing:border-box}nav{display:flex;gap:4px;padding:5px;max-width:100%}nav button{flex:1 1 0;min-width:0;min-height:44px;padding:6px 1px;font-size:clamp(12px,3.6vw,15px);white-space:nowrap}nav button:last-child{flex-grow:1.35}button{border:1px solid #84ad91;border-radius:7px;background:#163a27;color:#effbf2;padding:7px 12px;min-height:38px;font:inherit;cursor:pointer}
button[aria-pressed=true],button[type=submit]{background:#c3ebcd;color:#103220}button:disabled{opacity:.7}
h2,h3,h4,p,dl,figure{margin:4px 0}article{margin:8px 0;padding:10px;border:1px solid #5f856b;border-radius:9px}
article p{white-space:pre-wrap}.badge{display:inline-block;margin:3px 6px 3px 0;background:#29583c;color:#f1fff4;border-radius:5px;padding:2px 6px}
.metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}dd{margin:0;font-weight:700}small,dt{color:#cfe2d4}
label{display:grid;gap:3px;margin:6px 0}textarea,select{width:100%;max-width:100%;background:#102b1d;color:#f1faf4;border:1px solid #8eae98;border-radius:6px;font:inherit;padding:7px}
img{width:88px;height:88px;object-fit:cover}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #ffd680}
`;
  var mounted;
  var badgeRequest;
  function surface(attr) {
    const host = el("div", null, { [attr]: "" }), shadow = host.attachShadow({ mode: "open" });
    shadow.append(el("style", theme));
    return { host, shadow };
  }
  function paintRecords(ctx, area, rows, valid) {
    area.replaceChildren(el("h2", "Grower inspections"));
    if (!rows.length) area.append(el("p", "No active inspections for this block and item."));
    const totals = rows.length ? ctx.store.service.totals(blockOf(ctx.crop)) : null;
    for (const row of rows) area.append(inspectionCard(row, () => totals, ctx.store.service, valid, null, { showNotes: false }));
  }
  function showRecordError(area, retry) {
    area.replaceChildren("Inspections could not be loaded. ", button("Retry", retry));
  }
  async function showTabRecords(ctx, area, epoch, current, reopen) {
    const valid = () => ctx.active() && current() === epoch;
    area.textContent = "Loading grower inspections\u2026";
    try {
      const found = await ctx.store.records(ctx.crop);
      if (!valid()) return;
      const rows = ctx.store.service.confirmedRecords(found, (row) => cropKey(row) === cropKey(ctx.crop) && Date.parse(row.expires_at) > Date.now());
      rows.sort((a, b) => Date.parse(b.inspected_at) - Date.parse(a.inspected_at));
      paintRecords(ctx, area, rows, valid);
    } catch {
      if (valid()) showRecordError(area, reopen);
    }
  }
  function tabPanel(ctx, openGrower) {
    const nav = el("nav", null, { "aria-label": "Drive item detail" }), area = el("section");
    const details = button("Details", () => select2("details"));
    const grower = button("Grower", () => select2("grower"));
    const fields = button("Item Details", () => select2("columns"));
    const access = globalThis.GncUserRosterAccess?.effectiveCapabilities?.();
    const showFields = access?.canPerformAction("drive.item-detail", true) ?? true;
    grower.disabled = !ctx.crop;
    let revision = 0;
    function select2(tab) {
      if (!ctx.active() || tab === "grower" && grower.disabled) return;
      ++revision;
      ctx.closeColumns?.();
      ctx.closeColumns = null;
      ctx.root.toggleAttribute("data-drive-grower-open", tab !== "details");
      details.setAttribute("aria-pressed", String(tab === "details"));
      grower.setAttribute("aria-pressed", String(tab === "grower"));
      fields.setAttribute("aria-pressed", String(tab === "columns"));
      area.hidden = tab === "details";
      area.replaceChildren();
      document.getElementById("main-scroll-area")?.scrollTo(0, 0);
      if (tab === "grower") void showTabRecords(ctx, area, revision, () => revision, reopen);
      if (tab === "columns") ctx.closeColumns = showItemColumns(area, activeItem);
    }
    ctx.revoke = () => {
      grower.remove();
      if (nav.childElementCount === 1) nav.remove();
      grower.disabled = true;
      if (grower.getAttribute("aria-pressed") === "true") select2("details");
    };
    function reopen() {
      select2("grower");
    }
    nav.append(details);
    if (ctx.crop) nav.append(grower);
    if (showFields) nav.append(fields);
    select2(openGrower ? "grower" : "details");
    return nav.childElementCount > 1 ? [nav, area] : [area];
  }
  function identity(row) {
    return row && JSON.stringify([row.warehouse_id, row.itemcode, row.blockalpha, row.blocknumber, row.locationcode, row.lotcode]);
  }
  function createMount(root, crop, store, source, permission) {
    const row = activeItem;
    const key = identity(crop);
    const top = surface("data-drive-grower-top");
    const ctx = { root, crop, store, active };
    function active() {
      return mounted === mount2 && (!store || store.current()) && String(activeDetailSourceView || lastView || "").trim() === source && (crop ? identity(driveCrop(activeItem, store.farm)) === key : activeItem === row);
    }
    function dispose() {
      observer.disconnect();
      ctx.closeColumns?.();
      top.host.remove();
      if (mounted === mount2) {
        root.removeAttribute("data-drive-grower-open");
        mounted = null;
      }
    }
    const observer = new MutationObserver(() => {
      if (root.hidden || root.classList.contains("hidden") || !active()) dispose();
    });
    const mount2 = { key, store, dispose, ready, active };
    function ready(openGrower) {
      top.host.append(el("style", "#view-detail #dtab-overview{display:none!important}#view-detail[data-drive-grower-open] > :not([data-drive-grower-top]){display:none!important}"));
      root.prepend(top.host);
      top.shadow.append(...tabPanel(ctx, openGrower));
      if (!crop) return;
      void store.permissions().then((flags) => {
        if (active() && flags?.[permission] !== "Y") ctx.revoke();
      }).catch((error) => globalThis.GncRuntimeWatchdog?.capture?.(error, "grower-detail-permissions"));
    }
    observer.observe(root, { attributes: true, attributeFilter: ["class", "hidden"] });
    return mount2;
  }
  function detail(source, row) {
    const permission = source === "drive" ? "view_grower_in_drive" : "view_grower_tab";
    const access = globalThis.GncUserRosterAccess?.effectiveCapabilities?.();
    const visible = access?.canPerformAction("grower-inspections." + (source === "drive" ? "view-grower-in-drive" : "grower"), true);
    const store = row && visible !== false && currentGrowerAccess(permission) ? driveStore() : null;
    const crop = store && driveCrop(row, store.farm);
    if (crop && mounted?.store === store && mounted.key === identity(crop) && mounted.active()) return;
    mounted?.dispose();
    const root = document.getElementById("view-detail");
    if (!row || !root) return;
    const mount2 = createMount(root, crop, store, source, permission);
    mounted = mount2;
    const openGrower = crop && source === "drive" && badgeRequest?.store === store && badgeRequest.key === identity(crop) && performance.now() < badgeRequest.until;
    badgeRequest = null;
    mount2.ready(openGrower);
  }
  if (globalThis.window && globalThis.customElements) {
    registerDriveBadge((card) => {
      const row = findItemByDomId(card.dataset.domId);
      const store = driveStore();
      const crop = store && driveCrop(row, store.farm);
      if (!crop || !currentGrowerAccess("view_grower_in_drive")) return;
      badgeRequest = { key: identity(crop), store, until: performance.now() + 5e3 };
      card.click();
    });
    window.addEventListener("gnc:grower-inspection-confirmed", (event) => {
      const store = driveStore();
      if (store?.current() && store.user === event.detail.username && store.farm === event.detail.farm) {
        invalidateDriveBadges(store);
      }
    });
    window.GncDriveGrower = { badgeMarkup, detail };
  }

  // src/engine/reclass-hold-stop.js
  function salesYear(input) {
    const text2 = String(input ?? "").trim();
    if (!/^(?:[0-9]{2}|[1-9][0-9]{3})$/.test(text2)) return null;
    return text2.length === 2 ? 2e3 + Number(text2) : Number(text2);
  }
  function isLotEligibleForHoldStop(row, activeSeasonContext) {
    const raw = row?.__reclassIdentityRaw ?? row ?? {};
    const settings = activeSeasonContext ?? {};
    const current = salesYear(settings.currentSalesYear ?? settings.salesYear);
    const season = String(settings.currentSeason ?? settings.seasonCode ?? settings.season ?? "").trim().toUpperCase();
    const lot = String(raw.lotcode ?? raw.LOTCODE ?? "").trim().toUpperCase();
    const parsed = /^(\d{2}|\d{4})\.([A-Z][A-Z0-9]*)$/.exec(lot);
    if (!parsed && lot.includes(".")) return false;
    const year = salesYear(parsed?.[1] ?? raw.salesyear ?? raw.SALESYEAR ?? raw.saleyear ?? raw.SALEYEAR);
    const code = parsed?.[2] ?? String(raw.season ?? raw.SEASON ?? "").trim().toUpperCase();
    return !!season && season === code && year !== null && current !== null && year <= current;
  }

  // src/engine/drive-stock-reports.js
  var driveStockReports = [
    { id: "low-stock", label: "Low Stock" },
    { id: "current-priority", label: "Current Season and Sales Year with Priority" }
  ];
  var emptyPriority = /* @__PURE__ */ new Set(["", "-", "N/A", "NA", "NULL", "UNDEFINED"]);
  function thresholdItemcode(value2) {
    return String(value2 ?? "").trim().toUpperCase();
  }
  function quantity(input) {
    if (typeof input !== "number" && (typeof input !== "string" || !input.trim())) return NaN;
    const parsed = Number(input);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  function driveThreshold(thresholds, code) {
    const value2 = thresholds?.get(thresholdItemcode(code));
    return Number.isFinite(value2) && value2 >= 0 ? value2 : 150;
  }
  function isDriveRowLowStock(row, activeSeasonContext, thresholdByItemcodeMap) {
    if (!isLotEligibleForHoldStop(row, activeSeasonContext)) return false;
    const threshold = driveThreshold(thresholdByItemcodeMap, row.itemcode ?? row.ITEMCODE);
    const lots = quantity(row.s_lts ?? row.S_LTS);
    const open = quantity(row.openStock ?? row.open_stock ?? row.OPEN_STOCK);
    return Number.isFinite(lots) && lots < threshold || Number.isFinite(open) && open < threshold;
  }
  function isDriveRowCurrentSeasonPriority(row, activeSeasonContext) {
    if (!isLotEligibleForHoldStop(row, activeSeasonContext)) return false;
    const priority = row.priority ?? row.PRIORITY ?? row.prty ?? row.PRTY;
    return !emptyPriority.has(String(priority ?? "").trim().toUpperCase());
  }
  function stockReportMatcher(keys, settings, thresholds, canonical) {
    const low = keys.has("low-stock");
    const priority = keys.has("current-priority");
    if (!low && !priority) return null;
    return (source) => {
      if (!isLotEligibleForHoldStop(source, settings)) return false;
      const row = canonical(source) || source;
      const lots = source.s_lts ?? source.S_LTS ?? row.s_lts ?? row.S_LTS;
      const open = source.openStock ?? source.open_stock ?? source.OPEN_STOCK ?? row.openStock ?? row.open_stock;
      return low && isDriveRowLowStock({ ...row, s_lts: lots, openStock: open }, settings, thresholds) || priority && isDriveRowCurrentSeasonPriority(row, settings);
    };
  }

  // src/core/drive-thresholds.js
  async function thresholdRpc(farm, edit) {
    const { client, owner } = await requireBloomscapesSession();
    const request = edit ? client.rpc("prod_set_drive_threshold_v1", { p_farm: farm, p_itemcode: edit.code, p_threshold: edit.value }) : client.rpc("prod_read_drive_thresholds_v1", { p_farm: farm });
    const { data: data2, error } = await request.abortSignal(AbortSignal.timeout(8e3));
    await requireBloomscapesOwner(owner);
    if (error) throw error;
    if (data2?.farm !== farm) throw Error("Threshold farm mismatch");
    return data2;
  }
  var DriveThresholds = class {
    /** @param {object} state Current workspace. @param {object} effects Identity and view callbacks.
     * @param {Function} [rpc] Native transport. @returns {DriveThresholds} Farm commands. */
    constructor(state, effects, rpc = thresholdRpc) {
      this.state = state;
      this.effects = effects;
      this.rpc = rpc;
      this.drafts = /* @__PURE__ */ new Map();
      this.saving = /* @__PURE__ */ new Set();
      state.lowStockThresholdByItemcode = /* @__PURE__ */ new Map();
      state.thresholdRevision = 0;
    }
    /** @returns {Promise<void>|undefined} One lookup per account and farm, retried on explicit entry. */
    load() {
      if (this.ready || this.loading || !this.effects.current()) return this.loading;
      this.loading = this.read();
      return this.loading;
    }
    /** @returns {Promise<void>} Publish the sparse overrides together. */
    async read() {
      try {
        const receipt = await this.rpc(this.effects.farm);
        if (!this.effects.current()) return;
        this.state.lowStockThresholdByItemcode = new Map(Object.entries(receipt.thresholds));
        this.state.thresholdRevision++;
        this.editable = receipt.editable === true;
        this.ready = true;
        this.error = "";
      } catch {
        this.error = "Low Stock settings unavailable. Reopen to retry.";
        if (this.effects.current()) this.effects.failure("read");
      } finally {
        this.loading = null;
        if (this.effects.current()) this.effects.changed();
      }
    }
    /** @param {string} code Assigned item. @param {string} text Raw input. @returns {void} */
    draft(code, text2) {
      if (!this.editable || !this.effects.current() || this.saving.has(code)) return;
      this.drafts.set(code, text2);
      this.error = "";
      this.effects.paint();
    }
    /** @param {string} code Assigned item. @returns {Promise<void>} Publish only a matching receipt. */
    async save(code) {
      if (!this.editable || !this.effects.current() || this.saving.has(code) || !this.drafts.has(code)) return;
      const text2 = this.drafts.get(code).trim();
      const value2 = Number(text2);
      if (!/^\d+$/.test(text2) || value2 > 2147483647) {
        this.error = "Enter a whole number from 0 to 2147483647.";
        this.effects.paint();
        return;
      }
      this.saving.add(code);
      this.effects.paint();
      try {
        const receipt = await this.rpc(this.effects.farm, { code: thresholdItemcode(code), value: value2 });
        if (!this.effects.current()) return;
        if (receipt.itemcode !== thresholdItemcode(code) || receipt.low_stock_threshold !== value2) {
          throw Error("Threshold receipt mismatch");
        }
        this.state.lowStockThresholdByItemcode.set(receipt.itemcode, value2);
        this.state.thresholdRevision++;
        this.drafts.delete(code);
        this.error = "";
      } catch {
        this.error = "Low Stock was not saved. Retry.";
        if (this.effects.current()) this.effects.failure("save");
      } finally {
        this.saving.delete(code);
        if (this.effects.current()) this.effects.changed();
      }
    }
    /** @param {string} code Item code. @returns {number} Confirmed quantity for both filter and input. */
    value(code) {
      return driveThreshold(this.state.lowStockThresholdByItemcode, code);
    }
    /** @param {object} props Live Assigned Items props. @returns {object} Existing numeric editor bindings. */
    editor(props) {
      const targets = { get: (code) => ({
        ...props.lowStock.targets?.get(code),
        manual_override_qty: this.value(code)
      }) };
      return {
        lowStock: {
          targets,
          drafts: this.drafts,
          saving: this.saving,
          error: this.error,
          canEdit: this.editable && props.canManageAssignments
        },
        onLowStockDraft: (code, text2) => this.draft(code, text2),
        onLowStockSave: (code) => this.save(code)
      };
    }
  };
  function thresholdEffects(workspace, state) {
    const paint = () => {
      if (isViewVisible("managers") && getManagerAssignedColumnState().viewHost?.isConnected) updateManagerAssignedItemsView();
    };
    return {
      farm: getBloomscapesFarm(),
      current: () => workspace.current(state),
      paint,
      failure: (operation) => globalThis.GncRuntimeWatchdog?.captureHandled?.("drive_threshold_" + operation),
      changed: () => {
        const table = getManagerAssignedColumnState();
        table.dataEpoch = (table.dataEpoch || 0) + 1;
        paint();
        if (state.selection.has("low-stock") && workspace.context.isDrive()) workspace.context.refresh();
      }
    };
  }
  var DriveReportScope = class {
    /** @param {object} context Current view. @param {Function} cached Saved reports reader.
     * @returns {DriveReportScope} Report state owner. */
    constructor(context, cached) {
      this.context = context;
      this.cached = cached;
    }
    /** @returns {object} Active account and farm state. */
    getState() {
      const key = this.context.identity();
      if (this.state?.key !== key) {
        this.state?.dialog?.close();
        this.state?.reader?.abort();
        const cacheIdentity = key ? this.context.cacheIdentity?.() || key : "";
        this.state = {
          key,
          cacheIdentity,
          reports: this.cached(cacheIdentity, this.context.fields),
          selection: /* @__PURE__ */ new Set(),
          readAfter: 0,
          revision: 0
        };
      }
      return this.state;
    }
    /** @returns {object|undefined} Account-bound stock report selection. */
    captureStock() {
      const state = this.getState();
      if (!state.key) return;
      return { owner: state.cacheIdentity, keys: driveStockReports.map((row) => row.id).filter((id) => state.selection.has(id)) };
    }
    /** @param {object} saved Filter capture. @returns {void} Restore checked presets in this farm only. */
    restoreStock(saved) {
      const state = this.getState();
      if (!state.key || saved?.owner !== state.cacheIdentity || !Array.isArray(saved.keys)) return;
      for (const { id } of driveStockReports) {
        if (saved.keys.includes(id)) state.selection.add(id);
        else state.selection.delete(id);
      }
    }
    /** @param {object} candidate Command scope. @returns {boolean} Whether the account is still current. */
    current(candidate) {
      return candidate === this.getState() && Boolean(candidate.key);
    }
    /** @param {object} candidate Workspace. @param {Iterable} [keys] Checked reports. @returns {void} */
    updateSelection(candidate, keys = []) {
      if (!this.current(candidate) || !this.context.isDrive()) return;
      candidate.selection = new Set(keys);
      if (candidate.selection.has("low-stock")) void this.thresholds()?.load();
      globalThis.schedulePersistAppFilterState?.();
      if (this.context.browse()) this.context.refresh();
      else this.context.openDrive();
    }
  };

  // src/core/prod-shadow-transport-av.js
  function avBookingScope() {
    if (!nativeAuthSessionActive || !nativeAuthProfile?.id || window.__agdataSessionBoundary) return null;
    const lens = borrowedHelpPreview();
    const subject = lens?.username || nativeAuthProfile.username;
    const role = lens?.role || nativeAuthProfile.role;
    if (lens && !lens.username || !["rep", "sales_rep", "manager", "admin", "super-admin"].includes(role)) return null;
    const farm = getBloomscapesFarm();
    return {
      owner: nativeAuthProfile.id,
      farm,
      subject,
      preview: lens?.username || null,
      key: JSON.stringify([getSupabaseReadIdentityScope(), subject, role])
    };
  }
  async function readAvBookingPage(scope, kind, customer, consignee, after, signal) {
    const { client, owner } = await requireBloomscapesSession();
    if (scope.key !== avBookingScope()?.key || owner !== scope.owner) throw Error("AV account changed.");
    const { data: data2, error } = await client.rpc("prod_av_booked_options_v1", {
      p_farm: scope.farm,
      p_kind: kind,
      p_customer: customer || null,
      p_consignee: consignee || null,
      p_after: after,
      p_preview_username: scope.preview
    }).abortSignal(signal);
    if (error) throw error;
    if (scope.key !== avBookingScope()?.key || data2?.subject !== scope.subject || data2?.farm !== scope.farm || !Array.isArray(data2.rows) || data2.rows.length > 250 || typeof data2.more !== "boolean") throw Error("Invalid AV booking receipt.");
    return data2;
  }

  // src/views/av-booked-customer-filter.js
  function itemCode(row) {
    return String(row.ITEMCODE || row.itemcode || "").trim().replace(/\.+$/, "").toUpperCase();
  }
  function picker(kind, rows, value2, choose) {
    const control = document.createElement("select");
    const label = kind === "customer" ? "Customer" : "Consignee";
    control.setAttribute("aria-label", label);
    control.style.cssText = "max-width:100%;min-width:0;width:100%;border:1px solid #438568;border-radius:1rem;padding:.3rem;color:#103c2b;background:white";
    control.add(new Option("All " + label.toLowerCase() + "s", ""));
    for (const row of rows) control.add(new Option(row.label, row.id));
    control.value = value2;
    control.onchange = () => choose(control.value);
    return control;
  }
  function action(label, click) {
    const button3 = document.createElement("button");
    button3.type = "button";
    button3.textContent = label;
    button3.onclick = click;
    return button3;
  }
  var AvBookedCustomerFilter = class {
    constructor(scopeFor, read, refresh) {
      this.scopeFor = scopeFor;
      this.read = read;
      this.refresh = refresh;
      this.revision = 0;
    }
    current() {
      const scope = this.scopeFor();
      if (!this.state || this.state.scope?.key !== scope?.key) {
        this.state?.request?.abort();
        this.state = { scope, customer: "", consignee: "", customers: null, consignees: null, codes: /* @__PURE__ */ new Set() };
        this.revision++;
      }
      return this.state;
    }
    select(kind, value2, owner) {
      if (owner !== this.current()) return this.paint();
      owner[kind] = value2;
      if (kind === "customer") {
        owner.consignee = "";
        owner.consignees = null;
      }
      owner.request?.abort();
      owner.request = null;
      owner.codes = /* @__PURE__ */ new Set();
      owner.error = false;
      this.revision++;
      if (owner.customer) this.start(owner);
      else this.paint();
      this.refresh();
    }
    async pages(owner, kind, signal) {
      const rows = [];
      let after = "";
      do {
        signal.throwIfAborted();
        const receipt = await this.read(owner.scope, kind, owner.customer, owner.consignee, after, signal);
        rows.push(...receipt.rows);
        if (!receipt.more) return rows;
        const last = receipt.rows.at(-1)?.id;
        if (!last || last === after) throw Error("Invalid booking cursor.");
        after = last;
      } while (!signal.aborted);
      signal.throwIfAborted();
    }
    async loadSelection(owner, request, signal) {
      if (!owner.customers) {
        owner.customers = await this.pages(owner, "customer", signal);
        return;
      }
      const options = owner.consignees || this.pages(owner, "consignee", signal);
      const [consignees, items] = await Promise.all([options, this.pages(owner, "item", signal)]);
      if (owner.request !== request || owner !== this.current()) return;
      owner.consignees = consignees;
      owner.codes = new Set(items.map((row) => row.id));
      this.revision++;
    }
    async start(owner) {
      if (owner !== this.current() || owner.request || !owner.scope) return;
      const request = new AbortController();
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(3e4)]);
      owner.request = request;
      owner.error = false;
      this.paint();
      try {
        await this.loadSelection(owner, request, signal);
      } catch {
        if (owner.request === request) owner.error = true;
      } finally {
        if (owner.request === request && owner === this.current()) {
          owner.request = null;
          this.paint();
          if (owner.customer) this.refresh();
        }
      }
    }
    paint() {
      if (!this.host) return;
      const owner = this.current();
      this.paintedState = owner;
      this.host.hidden = !owner.scope;
      if (!owner.scope) return this.host.replaceChildren();
      const controls = [];
      if (owner.customers) controls.push(picker("customer", owner.customers, owner.customer, (v) => this.select("customer", v, owner)));
      if (owner.customer && owner.consignees) controls.push(picker("consignee", owner.consignees, owner.consignee, (v) => this.select("consignee", v, owner)));
      if (!owner.customers || owner.error || owner.request) {
        const label = owner.error ? "Retry bookings" : owner.request ? "Loading bookings\u2026" : "Customer";
        const trigger = action(label, () => this.start(owner));
        trigger.disabled = Boolean(owner.request);
        controls.push(trigger);
      }
      this.host.replaceChildren(...controls);
    }
    mount(container) {
      const next = container.querySelector("[data-av-booked]");
      if (this.host !== next || this.paintedState !== this.current()) {
        this.host = next;
        this.paint();
      }
    }
    version() {
      this.current();
      return this.revision;
    }
    apply(items) {
      const owner = this.current();
      return owner.customer ? items.filter((row) => owner.codes.has(itemCode(row))) : items;
    }
  };
  function createAvBookedCustomerFilter(scopeFor = avBookingScope, read = readAvBookingPage, refresh = () => setAvPhotoMode(getAvPhotoMode())) {
    return new AvBookedCustomerFilter(scopeFor, read, refresh);
  }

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
  var text = (value2) => String(value2 ?? "").trim().toUpperCase();
  function inventoryReportSeason(row) {
    const season = text(row.SEASON ?? row.season);
    const lot = text(row.LOTCODE ?? row.lotcode);
    return prefixed.exec(season)?.[2] || season || prefixed.exec(lot)?.[2] || "";
  }
  function matchesShftSeasonReport(row) {
    return shftSeasons.has(inventoryReportSeason(row)) && text(row.DESIGITEM ?? row.desigitem).includes("SHFT");
  }
  function salesYear2(value2) {
    const raw = text(value2);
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
      year: salesYear2(yearField) ?? salesYear2(parts?.[1]),
      hold: ["H", "S"].includes(text(row.HOLDSTOPCODE || row.holdstopcode))
    };
  }
  function comparePairs(a, b) {
    const rank = (season) => nurseryOrder.includes(season) ? nurseryOrder.indexOf(season) : nurseryOrder.length;
    return a.year - b.year || rank(a.season) - rank(b.season) || a.season.localeCompare(b.season);
  }
  function cropKeys(facts, current) {
    const { season, year, hold } = facts;
    const keys = [];
    if (nurseryOrder.includes(season)) keys.push(season);
    if (["U1", "U2", "U3"].includes(season)) keys.push("summer");
    if (hold) keys.push("hold");
    if (year !== null && current.year !== null) {
      if (year < current.year) keys.push("carry");
      if (season && season === current.season && year <= current.year) keys.push("current");
    }
    return keys;
  }
  function cropReportCatalog(rows, settings) {
    const current = cropFacts(settings);
    const choices = new Map(staticChoices.map(([id, label]) => [id, { id, label, count: 0 }]));
    const pairs = /* @__PURE__ */ new Map();
    const records = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const id = String(row.UNIQUE_ID ?? row.unique_id ?? "").trim();
      if (!id || records.has(id)) continue;
      const facts = cropFacts(row);
      const keys = cropKeys(facts, current);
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

  // src/views/reports/av-shft-report.js
  var stockOption = { value: "shifted-inventory", label: "Shifted Inventory" };
  var selectedOwner = "";
  function eligibleOwner() {
    if (!nativeAuthSessionActive || window.__agdataSessionBoundary || activeAVTab !== "open" || isBloomscapesDriveTour() || !canAccessView("av")) return "";
    return getSupabaseReadIdentityScope();
  }
  function scopedShftRows(rows, farm) {
    return rows.filter((row) => row && evalReportRowIsInFarm(row, farm) && matchesShftSeasonReport(row) && !shouldHideNotOnInventoryApprovalRowFromInventory(row));
  }
  function projection() {
    const owner = eligibleOwner();
    if (!owner || selectedOwner !== owner) return null;
    const farm = getBloomscapesFarm();
    const source = getAvSalesInventorySourceRows({ skipSalesWindow: true });
    const base = getCanonicalDriveProjection(source, "av-shft-report:" + owner, () => scopedShftRows(filterBloomscapesPreviewInventoryRows(source), farm));
    const term = getAvSearchTerm();
    let items = term ? filterBySearch(base, term, "av_open") : base;
    if (typeof applyInventoryExcelFilters === "function") items = applyInventoryExcelFilters("av", items);
    return { items, term, reportLabel: stockOption.label, isPartial: isAvLiveCatalogIncomplete() };
  }
  function stockMenu() {
    const owner = eligibleOwner();
    if (!owner) return null;
    const active = selectedOwner === owner;
    return {
      choices: [...getAvViewChoices(), stockOption],
      selected: active ? stockOption.value : getAvViewModeKey(),
      label: active ? stockOption.label : ""
    };
  }
  function setAvStockFilter(value2) {
    const owner = eligibleOwner();
    if (!owner || value2 !== stockOption.value) {
      selectedOwner = "";
      return setAvSourceFilter(value2);
    }
    selectedOwner = owner;
    closeAvSourceDropdown();
    invalidateResolvedViewStateCaches();
    scheduleAVRender(0, 16, true);
    return false;
  }
  if (globalThis.window) window.setAvStockFilter = setAvStockFilter;
  var avShftReport = { stockMenu, projection };

  // src/views/drive/drive-browse-entry.js
  function staleDriveEntry(saved, tab, display, level) {
    return display === "name" && ["name", "card", "loc"].includes(tab) && saved?.activeDriveTab === tab && (tab !== "name" || level > 0 && Number(saved.driveViewLevel) === level);
  }
  function syncDriveBrowseEntry(state) {
    const picker2 = document.getElementById("drive-mobile-mode");
    if (!picker2 || !state.key || !isViewVisible("drive")) return;
    if (!state.browseEntered && appFilterStateRestoredUserKey === getAppFilterStateStorageKey()) {
      state.browseEntered = true;
      const saved = readAppFilterStateSnapshot()?.drive;
      if (staleDriveEntry(saved, activeDriveTab, picker2.value, driveViewLevel) && !readCommittedAppUpdateSnapshot()) {
        applyDriveTabColumnFilterScope(activeDriveTab, "name");
        activeDriveTab = "name";
        resetDriveDrillSelectionState();
        driveUniversalSearchRestoreState = null;
        driveUniversalSearchPendingScrollTop = null;
        syncDriveTabPills();
        renderDriveQuickRequestBar([]);
        schedulePersistAppFilterState();
      }
    }
    if (picker2.value !== activeDriveTab && Array.from(picker2.options).some((option2) => option2.value === activeDriveTab)) {
      picker2.value = activeDriveTab;
    }
  }

  // src/views/drive/inventory-season-pickers.js
  function isInventorySeasonPicker(scope, key) {
    return (scope === "drive" || scope === "av") && /^(season|lotcode)$/i.test(key);
  }
  function connectInventorySeasonPickers(shell) {
    const avOptions = shell.getOrderedAvSeasonOptions;
    shell.getOrderedAvSeasonOptions = (...args) => {
      const choices = /* @__PURE__ */ new Set(["ALL", ...shell.getCurrentSeasonFirstOrder(), ...avOptions(...args)]);
      return [...choices].sort(shell.inventoryBucketComparator());
    };
    const columnValues = shell.getDriveColumnValueOptions;
    const countedValues = shell.getInventoryExcelOptions;
    shell.getDriveColumnValueOptions = (items, field) => {
      const values = columnValues(items, field);
      return isInventorySeasonPicker(shell.getCurrentVisibleViewId(), field) ? values.toSorted(shell.inventoryBucketComparator()) : values;
    };
    shell.getInventoryExcelOptions = (state, field) => {
      const options = countedValues(state, field);
      if (!isInventorySeasonPicker(state.scope, field)) return options;
      const compare2 = shell.inventoryBucketComparator();
      return options.toSorted((a, b) => compare2(a.label, b.label));
    };
  }

  // src/views/drive/drive-report-browse.js
  if (globalThis.window) {
    window.addEventListener("DOMContentLoaded", () => connectInventorySeasonPickers(window), { once: true });
  }
  function connectDriveReportBrowse(workspace, shell) {
    const evaluate = shell.getDriveEvaluatorReportRows;
    shell.getDriveEvaluatorReportRows = (...args) => workspace.scopeRows(evaluate(...args));
    const signature = shell.getDriveReportSearchSignature;
    shell.getDriveReportSearchSignature = () => signature() + workspace.selectionSignature();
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
  var positiveOperators = /* @__PURE__ */ new Set(["eq", "contains"]);
  function driveReportAcceptsList(operator) {
    return positiveOperators.has(operator) || operator === "in";
  }
  function operands(value2, field, operator) {
    if (operator === "eq" && field.numeric && /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?%?$/.test(value2.trim())) return [value2.trim()];
    return value2.split(operator === "in" ? /[,\n]/ : ",").map((part) => part.trim()).filter(Boolean);
  }
  function canAuthorDriveReport(username) {
    return coreAuthors.has(username);
  }
  function driveReportNeedsValue(operator) {
    return operator !== "blank" && operator !== "not-blank";
  }
  function numeric(value2) {
    const text2 = String(value2).replace(/,/g, "").replace(/%$/, "").trim();
    return text2 && Number.isFinite(Number(text2)) ? Number(text2) : null;
  }
  function compare(left, right, field) {
    if (field.numeric) {
      const a = numeric(left), b = numeric(right);
      if (a !== null && b !== null) return a - b;
    }
    return collator.compare(left, right);
  }
  function match(value2, rule, field) {
    const { operator, value: expected } = rule;
    if (operator === "blank") return value2 === "";
    if (operator === "not-blank") return value2 !== "";
    if (operator === "contains") return rule.operands.some((part) => value2.toLowerCase().includes(part.toLowerCase()));
    if (operator === "in" || operator === "eq") return rule.operands.some((part) => compare(value2, part, field) === 0);
    if (comparisonOperators.has(operator) && (!value2 || field.numeric && numeric(value2) === null)) return false;
    const order = compare(value2, expected, field);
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
    if (driveReportAcceptsList(rule.operator)) return operands(rule.value, field, rule.operator).length > 0;
    if (field.numeric && comparisonOperators.has(rule.operator)) return numeric(rule.value) !== null;
    return Boolean(rule.value.trim());
  }
  function validDriveReport(report, fields) {
    return typeof report.name === "string" && Boolean(report.name.trim()) && report.name.length <= 100 && report.name.trim().toLowerCase() !== shftReportLabel.toLowerCase() && driveReportScopes.includes(report.visibility_scope) && Array.isArray(report.filter_rules) && report.filter_rules.length > 0 && report.filter_rules.length <= 32 && report.filter_rules.every((rule) => validRule(rule, fields)) && Array.isArray(report.visible_columns) && report.visible_columns.length > 0 && report.visible_columns.every((key) => fields.has(key)) && Array.isArray(report.sort_config) && report.sort_config.length <= 5 && report.sort_config.every((rule) => fields.has(rule?.column) && ["asc", "desc"].includes(rule.direction));
  }
  function rowValue(row, field) {
    return String(row.value(field) ?? "").trim();
  }
  function compileRuleGroups(rules, fields) {
    const positive = /* @__PURE__ */ new Map();
    const groups = [];
    for (const rule of rules) {
      const field = fields.get(rule.field);
      const compiled = { ...rule, operands: driveReportAcceptsList(rule.operator) ? operands(rule.value, field, rule.operator) : [] };
      const matches = (row) => match(rowValue(row, rule.field), compiled, field);
      if (!positiveOperators.has(rule.operator)) {
        groups.push([matches]);
        continue;
      }
      if (!positive.has(rule.field)) {
        positive.set(rule.field, []);
        groups.push(positive.get(rule.field));
      }
      positive.get(rule.field).push(matches);
    }
    return groups;
  }
  function matchesRuleGroup(row, group) {
    return group.some((matches) => matches(row));
  }
  function filterDriveReport(rows, rules, fields) {
    if (!rules.length || !rules.every((rule) => validRule(rule, fields))) return [];
    const groups = compileRuleGroups(rules, fields);
    return rows.filter((row) => groups.every((group) => matchesRuleGroup(row, group)));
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
  function element(tag, text2 = "") {
    const node = document.createElement(tag);
    node.textContent = text2;
    return node;
  }
  function button2(label, command) {
    const node = element("button", label);
    node.type = "button";
    node.onclick = command;
    return node;
  }
  function select(options, selected, label) {
    const node = element("select");
    node.setAttribute("aria-label", label);
    node.append(...options.map(([value2, text2]) => new Option(text2, value2)));
    node.value = selected;
    return node;
  }
  function labelControl(text2, control) {
    const label = element("label", text2);
    label.append(control);
    return label;
  }
  function ruleEditor({ field, operator, value: value2 }, ctx) {
    const line = element("div");
    line.className = "drive-custom-rule";
    const fields = select(ctx.fieldOptions, field, "Filter column");
    const operators2 = select([...driveReportOperators], operator, "Filter operator");
    const input = element("input");
    input.setAttribute("aria-label", "Filter value");
    input.maxLength = 500;
    input.value = value2;
    const sync = () => {
      input.disabled = !driveReportNeedsValue(operators2.value);
      input.placeholder = driveReportAcceptsList(operators2.value) ? "Separate values with commas" : "Value";
      ctx.refresh();
    };
    const remove = button2("Remove rule", () => {
      line.remove();
      ctx.refresh();
    });
    line.append(fields, operators2, input, remove);
    operators2.onchange = sync;
    input.disabled = !driveReportNeedsValue(operator);
    input.placeholder = driveReportAcceptsList(operator) ? "Separate values with commas" : "Value";
    line.readRule = () => ({ field: fields.value, operator: operators2.value, value: input.disabled ? "" : input.value.trim() });
    return line;
  }
  function columnPicker(ctx, selected) {
    const fieldset = element("fieldset");
    const grid2 = element("div");
    grid2.className = "drive-custom-columns";
    const entries = ctx.fieldOptions.map(([key, text2]) => {
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.value = key;
      checkbox.checked = selected.includes(key);
      grid2.append(labelControl(text2, checkbox));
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
      button2("Select All", () => apply(() => true)),
      button2("Core Columns", () => apply((key) => driveReportCoreColumns.includes(key))),
      grid2
    );
    return { fieldset, read: () => entries.filter((input) => input.checked).map((input) => input.value) };
  }
  function visibilityPicker(selected) {
    const fieldset = element("fieldset");
    fieldset.append(element("legend", "Visibility / Sharing"));
    for (const [value2, text2] of [
      ["core_three", "Only Dylan, Megan, & JD"],
      ["drive_and_reports_users", "All Users with Drive Mode & Reports Access"]
    ]) {
      const input = element("input");
      Object.assign(input, { type: "radio", name: "visibility_scope", value: value2, checked: value2 === selected });
      fieldset.append(labelControl(text2, input));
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
    const addRule = button2("Add Filter Rule", add);
    for (const rule of report?.filter_rules || [{ field: "COMMONNAME", operator: "contains", value: "" }]) rules.append(ruleEditor(rule, ctx));
    form.append(
      element("h2", report ? "Edit Custom Report" : "Build New Report"),
      labelControl("Report Name", name),
      element("h3", "Filter Rules"),
      rules,
      addRule,
      element("p", "Equals and Contains use any comma-separated value. Positive rules for the same column match any of those rules."),
      counter,
      columns2.fieldset,
      visibility,
      status,
      button2("Cancel", () => {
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
  var relation = "custom_drive_reports";
  var columns = "id,name,created_by,updated_by,visibility_scope,filter_rules,visible_columns,sort_config,created_at,updated_at";
  var pageSize = 100;
  var timeoutMs = 8e3;
  async function listReports(requireSession, request, signal) {
    const reports = [];
    const session2 = await requireSession();
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    for (; ; ) {
      deadline.throwIfAborted();
      const query = { select: columns, order: "id.asc", limit: String(pageSize) };
      const after = reports.at(-1)?.id;
      if (after) query.id = "gt." + after;
      const page = await request("GET", query, void 0, session2, deadline);
      reports.push(...page);
      if (page.length < pageSize) return reports;
    }
  }
  function reportFilter(report) {
    return { id: "eq." + report.id, updated_at: "eq." + report.updated_at };
  }
  function reportRequestError(status) {
    return Object.assign(new Error("Custom Reports request failed (HTTP " + status + "). Try again."), { status });
  }
  async function readReportResponse(response) {
    if (!response.ok) throw reportRequestError(response.status);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Custom Reports returned an invalid response. Try again.");
    return rows;
  }
  function createDriveReportTransport({ url, requireSession, requireOwner, send }) {
    async function request(method, query, body, session2, signal = AbortSignal.timeout(timeoutMs)) {
      const { headers, owner } = session2 ?? await requireSession();
      signal.throwIfAborted();
      const resource = url + "/rest/v1/" + relation + "?" + new URLSearchParams(query);
      const options = {
        method,
        signal,
        headers: { ...headers, Prefer: "return=representation" },
        body: body ? JSON.stringify(body) : void 0,
        cache: "no-store",
        referrerPolicy: "no-referrer",
        recoverableRpcAttempt: true
      };
      try {
        const rows = await send(resource, options, timeoutMs, "Custom Reports", readReportResponse);
        await requireOwner(owner);
        signal.throwIfAborted();
        return rows;
      } catch (error) {
        signal.throwIfAborted();
        throw error;
      }
    }
    async function save(definition, actor) {
      const { id, updated_at, ...input } = definition;
      const target = id || crypto.randomUUID();
      const query = id ? { select: columns, ...reportFilter({ id, updated_at }) } : { select: columns };
      const [receipt, extra] = await request(id ? "PATCH" : "POST", query, id ? input : { ...input, id: target });
      if (extra || receipt?.id !== target || receipt.updated_by !== actor || receipt.name !== input.name || receipt.visibility_scope !== input.visibility_scope) throw new Error("The report changed. Refresh the list before saving again.");
      return receipt;
    }
    async function remove(report) {
      const [receipt, extra] = await request("DELETE", { select: "id", ...reportFilter(report) });
      if (extra || receipt?.id !== report.id) throw new Error("The report changed. Refresh the list before deleting again.");
      return receipt.id;
    }
    return { list: (signal) => listReports(requireSession, request, signal), save, remove };
  }

  // src/views/drive/drive-report-results.js
  function toolbarButton(label, action2) {
    const button3 = document.createElement("button");
    Object.assign(button3, { type: "button", textContent: label, onclick: action2 });
    return button3;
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
    return JSON.stringify([getSupabaseReadIdentityScope(), getBloomscapesFarm(), views?.view_drive_mode, views?.view_reports]);
  }
  function reportCacheIdentity() {
    const username = reportUsername();
    if (!username) return "";
    const views = resolveUserAccessMatrix(username)?.view_permissions;
    return JSON.stringify([
      location.origin,
      nativeAuthProfile.id || username,
      getBloomscapesFarm(),
      views?.view_drive_mode,
      views?.view_reports
    ]);
  }
  function recordReportFailure(operation, error) {
    window.GncRuntimeWatchdog?.record?.("RPC_FAILURE", {
      severity: "medium",
      sub_module: "custom_reports",
      error_message: "RPC_FAILURE:custom_reports:" + operation.toUpperCase() + (error.status ? "_HTTP_" + error.status : "_FAILED"),
      suspected_functions: ["DriveReportWorkspace." + (operation === "list" ? "readReports" : "save")]
    });
  }
  function driveCropSettings() {
    return { season: getConfiguredCurrentSeasonCode(), saleyear: getConfiguredCurrentSalesYearCode() };
  }
  function driveReportCropCatalog() {
    const farm = getBloomscapesFarm();
    const rows = getDriveAuthorizedBrowseRows(fullInventory);
    const settings = driveCropSettings();
    const key = JSON.stringify(["drive-crop-catalog", farm, settings]);
    return getCanonicalDriveProjection(rows, key, () => cropReportCatalog(rows.filter((row) => evalReportRowIsInFarm(row, farm)), settings));
  }
  function projectReportRow(row) {
    const drive = projectDriveReport2Row(row);
    let canonical;
    return { row, value: (key) => {
      if (key === "SEASON") return inventoryReportSeason(row);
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
  async function requireDriveReportSession() {
    const { owner } = await requireBloomscapesSession();
    const headers = await getNativeAuthRequestHeaders();
    await requireBloomscapesOwner(owner);
    if (!headers) throw Object.assign(
      new Error("Custom Reports is waiting for account verification. Try again."),
      { code: "NATIVE_PROFILE_RETRY_REQUIRED" }
    );
    return { headers, owner };
  }
  function liveDriveReportContext() {
    const fields = [...driveReport2Fields(DRIVE_COLUMN_FILTER_ALLOWED_HEADERS), ...evaluationFields];
    return {
      fields: new Map(fields.map((field) => [field.key, { ...field, label: fieldLabels[field.key] || field.label }])),
      username: reportUsername,
      identity: reportIdentity,
      cacheIdentity: reportCacheIdentity,
      recordFailure: recordReportFailure,
      rows: authorizedReportRows,
      project: projectReportRow,
      match: matchPhysicalRows,
      openDrive: openReportDrive,
      cropCatalog: driveReportCropCatalog,
      cropSettings: driveCropSettings,
      projectRows: getCanonicalDriveProjection,
      isDrive: () => isViewVisible("drive"),
      refresh: refreshReportView,
      notice: (message) => showToast("Custom Reports", message, true),
      transport: {
        url: SUPABASE_URL,
        requireSession: requireDriveReportSession,
        requireOwner: requireBloomscapesOwner,
        send: fetchWithTimeout
      },
      browse: () => activeDriveMode === "ok" && driveReport2BrowseTab(activeDriveTab)
    };
  }

  // src/views/drive/drive-report-selection.js
  var customPrefix = "custom:";
  var legacyCropRoll = /^\s*crop[\s_-]+roll(?:\b|_)/i;
  var rowId = (row) => String(row.UNIQUE_ID ?? row.unique_id ?? "").trim();
  function customReportKey(report) {
    return customPrefix + report.id;
  }
  function isVisibleSavedReport(report) {
    const name = String(report?.name ?? report?.report_name ?? "");
    return report?.id !== "b90a1a70-4532-4587-b8ca-c469bef71585" && name.trim().toLowerCase() !== shftReportLabel.toLowerCase() && !legacyCropRoll.test(name);
  }
  function driveReportChoices(catalog, reports) {
    return [...catalog.choices, ...reports.map((report) => ({ id: customReportKey(report), label: report.name }))];
  }
  function matchingDriveReportRows(rows, selection, catalog, reports, match2, stock = null) {
    if (!selection.size) return rows;
    const custom = reports.filter((report) => selection.has(customReportKey(report)));
    const crops = new Set([...selection].filter((id) => !id.startsWith(customPrefix)));
    if (!crops.size && custom.length === 1) return distinctRows(match2(rows, custom[0]));
    const matches = new Set(crops.size ? selectedCropRows(catalog, crops).map(rowId) : []);
    for (const report of custom) {
      for (const row of match2(rows, report)) matches.add(rowId(row));
    }
    return distinctRows(rows.filter((row) => matches.has(rowId(row)) || stock?.(row)));
  }
  function distinctRows(rows) {
    const distinct = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const id = rowId(row);
      if (id && !distinct.has(id)) distinct.set(id, row);
    }
    return [...distinct.values()];
  }

  // src/views/drive/drive-report-library.js
  var prefix = "agmetric.custom-drive-reports.v1:";
  var transient = /* @__PURE__ */ new Set([0, 408, 425, 429, 502, 503, 504]);
  function cacheKey(identity2) {
    return prefix + identity2;
  }
  function usableReports(reports, fields) {
    return Array.isArray(reports) ? reports.filter((report) => typeof report?.id === "string" && isVisibleSavedReport(report) && validDriveReport(report, fields)) : [];
  }
  function cachedDriveReports(identity2, fields) {
    if (!identity2) return [];
    try {
      const saved = JSON.parse(globalThis.localStorage.getItem(cacheKey(identity2)));
      const reports = usableReports(saved, fields);
      if (Array.isArray(saved) && saved.length !== reports.length) storeDriveReports(identity2, reports);
      return reports;
    } catch {
      return [];
    }
  }
  function storeDriveReports(identity2, reports) {
    if (!identity2) return;
    try {
      globalThis.localStorage.setItem(cacheKey(identity2), JSON.stringify(reports));
    } catch {
    }
  }
  function wasDriveReportCanceled(error) {
    return error?.name === "AbortError" || error?.code === "REQUEST_ABORTED";
  }
  function waitForRetry(signal) {
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const timer = setTimeout(finish, 800);
      signal.addEventListener("abort", finish, { once: true });
    });
  }
  async function loadDriveReports(list, signal, fields) {
    if (globalThis.navigator?.onLine === false) return null;
    let reports;
    try {
      reports = await list(signal);
    } catch (error) {
      signal.throwIfAborted();
      if (!transient.has(error.status) && error.name !== "TimeoutError" && error.code !== "NATIVE_PROFILE_RETRY_REQUIRED" && error.code !== "TRANSPORT_TIMEOUT" && !(error instanceof TypeError)) throw error;
      await waitForRetry(signal);
      signal.throwIfAborted();
      if (globalThis.navigator?.onLine === false) return null;
      reports = await list(signal);
    }
    return usableReports(reports, fields);
  }

  // src/ui/drive-report-multiselect.js
  var allRows = "All Rows (None)";
  var pickers = /* @__PURE__ */ new WeakMap();
  var template = `
    <header class="drive-report-modal-header">
        <div>
            <div class="drive-report-modal-eyebrow">Drive Mode Filter</div>
            <h2 id="drive-report-modal-title" tabindex="-1" autofocus>Select Reports</h2>
        </div>
        <output data-drive-report-count aria-live="polite"></output>
    </header>
    <div class="drive-report-modal-search">
        <input type="search" class="excel-filter-search" aria-label="Search reports" placeholder="Search reports...">
    </div>
    <div role="group" aria-label="Reports" data-drive-report-choices></div>
    <p data-drive-report-empty hidden>No reports match your search.</p>
    <div data-drive-report-status hidden>
        <p role="alert" data-drive-report-error></p>
        <button type="button" data-drive-report-retry>Retry</button>
    </div>
    <footer class="drive-report-modal-footer">
        <button type="button" data-drive-report-build>Build New</button>
        <button type="button" data-drive-report-clear>Clear</button>
        <button type="button" data-drive-report-cancel>Cancel</button>
        <button type="button" data-drive-report-done>Done</button>
    </footer>`;
  function option(choice, checked) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    Object.assign(input, { type: "checkbox", value: choice.id, checked });
    label.append(input, choice.label);
    return label;
  }
  function searchWords(value2) {
    return String(value2).toLowerCase().trim().split(/\s+/).filter(Boolean);
  }
  function filterChoices(picker2) {
    const words = searchWords(picker2.search.value);
    for (const label of picker2.list.children) {
      const text2 = label.textContent.toLowerCase();
      label.hidden = !words.every((word) => text2.includes(word));
    }
    picker2.empty.hidden = Array.from(picker2.list.children).some((label) => !label.hidden);
  }
  function paintChecklist(picker2) {
    const choices = picker2.model.choices;
    const available = new Set(choices.map((choice) => choice.id));
    for (const key of picker2.draft) {
      if (!available.has(key)) picker2.draft.delete(key);
    }
    const signature = JSON.stringify(choices.map(({ id, label }) => [id, label]));
    if (signature !== picker2.list.dataset.signature) {
      picker2.list.replaceChildren(...choices.map((choice) => option(choice, picker2.draft.has(choice.id))));
      picker2.list.dataset.signature = signature;
    } else {
      for (const { firstElementChild: input } of picker2.list.children) input.checked = picker2.draft.has(input.value);
    }
    filterChoices(picker2);
    picker2.count.textContent = picker2.draft.size + " selected";
  }
  function paintStatus(picker2) {
    const message = picker2.model.error || "";
    picker2.status.hidden = !message;
    picker2.error.textContent = message;
  }
  function openPicker(picker2) {
    if (picker2.dialog.open) return;
    picker2.draft = new Set(picker2.model.selected);
    picker2.search.value = "";
    paintChecklist(picker2);
    picker2.list.scrollTop = 0;
    picker2.dialog.showModal();
    picker2.trigger.setAttribute("aria-expanded", "true");
    picker2.model.open?.(true);
  }
  function commit(picker2, selection) {
    picker2.dialog.close();
    picker2.model.apply(selection);
  }
  function bindPicker(picker2) {
    const { dialog, trigger, list, count, search } = picker2;
    trigger.onclick = () => openPicker(picker2);
    search.oninput = () => {
      list.scrollTop = 0;
      filterChoices(picker2);
    };
    list.onchange = ({ target }) => {
      if (target.checked) picker2.draft.add(target.value);
      else picker2.draft.delete(target.value);
      count.textContent = picker2.draft.size + " selected";
    };
    dialog.onclose = () => {
      if (!dialog.open) {
        trigger.setAttribute("aria-expanded", "false");
        picker2.model.open?.(false);
        paintStatus(picker2);
      }
    };
    dialog.querySelector("[data-drive-report-retry]").onclick = () => picker2.model.retry?.();
    dialog.querySelector("[data-drive-report-done]").onclick = () => commit(picker2, picker2.draft);
    dialog.querySelector("[data-drive-report-clear]").onclick = () => commit(picker2, /* @__PURE__ */ new Set());
    dialog.querySelector("[data-drive-report-cancel]").onclick = () => dialog.close();
    picker2.builder.onclick = () => {
      dialog.close();
      picker2.model.build?.();
    };
  }
  function mount(host) {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.dataset.driveReportTrigger = "";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-controls", "drive-report-menu");
    trigger.setAttribute("aria-expanded", "false");
    const dialog = document.createElement("dialog");
    dialog.id = "drive-report-menu";
    dialog.setAttribute("aria-labelledby", "drive-report-modal-title");
    dialog.innerHTML = template;
    host.replaceChildren(trigger, dialog);
    const picker2 = {
      trigger,
      dialog,
      list: dialog.querySelector("[data-drive-report-choices]"),
      search: dialog.querySelector("input"),
      count: dialog.querySelector("[data-drive-report-count]"),
      empty: dialog.querySelector("[data-drive-report-empty]"),
      builder: dialog.querySelector("[data-drive-report-build]"),
      status: dialog.querySelector("[data-drive-report-status]"),
      error: dialog.querySelector("[data-drive-report-error]")
    };
    bindPicker(picker2);
    pickers.set(host, picker2);
    return picker2;
  }
  function paintDriveReportPicker(host, model) {
    const picker2 = pickers.get(host) || mount(host);
    if (picker2.dialog.open && picker2.model?.owner !== model.owner) picker2.dialog.close();
    picker2.model = model;
    const labels = new Map(model.choices.map(({ id, label }) => [id, label]));
    const active = [...model.selected].filter((id) => labels.has(id));
    const suffix = active.length > 1 ? " + " + (active.length - 1) + " more" : "";
    picker2.trigger.textContent = "Report: " + (labels.get(active[0]) || allRows) + suffix;
    picker2.builder.hidden = !model.build;
    if (picker2.dialog.open) paintChecklist(picker2);
    paintStatus(picker2);
  }
  function closeDriveReportPicker(host) {
    const dialog = pickers.get(host)?.dialog;
    if (dialog?.open) dialog.close();
  }

  // src/views/drive/drive-report-workspace.js
  var DriveReportWorkspace = class extends DriveReportScope {
    /** @param {object} context Active view adapters. @returns {DriveReportWorkspace} Report controller. */
    constructor(context) {
      super(context, cachedDriveReports);
      this.transport = createDriveReportTransport(context.transport || {});
    }
    /** @returns {DriveThresholds|undefined} Commands tied to this account and farm. */
    thresholds() {
      const state = this.getState();
      if (!state.key) return;
      state.thresholds ||= new DriveThresholds(state, thresholdEffects(this, state));
      return state.thresholds;
    }
    canWrite() {
      return canAuthorDriveReport(this.context.username());
    }
    replaceReports(candidate, reports) {
      candidate.reports = reports;
      storeDriveReports(candidate.cacheIdentity, reports);
      const authorized = new Set(reports.map(customReportKey));
      for (const key of candidate.selection) {
        if (key.startsWith("custom:") && !authorized.has(key)) candidate.selection.delete(key);
      }
    }
    async readReports(candidate, foreground = false) {
      if (!this.current(candidate) || candidate.reader && !candidate.reader.signal.aborted || candidate.busy || !foreground && Date.now() < candidate.readAfter) return;
      const reader = new AbortController();
      const revision = candidate.revision;
      candidate.reader = reader;
      candidate.readAfter = Date.now() + 3e4;
      candidate.loadError = "";
      try {
        const reports = await loadDriveReports(this.transport.list, reader.signal, this.context.fields);
        if (!reader.signal.aborted && reports && this.current(candidate) && candidate.revision === revision) {
          this.replaceReports(candidate, reports);
          this.context.refresh();
        }
      } catch (error) {
        this.reportReadFailure(candidate, error, reader);
      } finally {
        if (candidate.reader === reader) candidate.reader = null;
      }
    }
    reportReadFailure(candidate, error, reader) {
      if (reader.signal.aborted || wasDriveReportCanceled(error) || !this.current(candidate) || !candidate.pickerOpen || !this.context.isDrive() || globalThis.document?.hidden || globalThis.navigator?.onLine === false) return;
      candidate.loadError = "Saved reports could not be loaded. Retry to refresh the list.";
      this.context.recordFailure?.("list", error);
      this.context.refresh();
    }
    setPickerOpen(candidate, open) {
      if (!this.current(candidate)) return;
      candidate.pickerOpen = open;
      candidate.loadError = "";
      if (open) void this.readReports(candidate, true);
      else candidate.reader?.abort();
    }
    selectReport(candidate, id) {
      if (!this.current(candidate) || !candidate.reports.some((report) => report.id === id)) return;
      candidate.selection = /* @__PURE__ */ new Set([customReportKey({ id })]);
      this.context.openDrive();
    }
    async save(candidate, definition) {
      if (!this.current(candidate) || !this.canWrite() || candidate.busy) return false;
      candidate.busy = true;
      candidate.revision += 1;
      try {
        const receipt = await this.transport.save(definition, this.context.username());
        if (!this.current(candidate) || !this.canWrite()) return false;
        this.replaceReports(candidate, [...candidate.reports.filter((row) => row.id !== receipt.id), receipt].filter(isVisibleSavedReport));
        if (this.context.isDrive()) this.selectReport(candidate, receipt.id);
        return true;
      } catch (error) {
        if (wasDriveReportCanceled(error) || !this.current(candidate)) return false;
        if (globalThis.navigator?.onLine !== false) this.context.recordFailure?.("save", error);
        throw error;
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
        this.replaceReports(candidate, candidate.reports.filter((row) => row.id !== id));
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
      if (candidate.selection.size !== 1) return;
      return candidate.reports.find((report) => candidate.selection.has(customReportKey(report)));
    }
    /** @returns {string} Scope cached projections to the current threshold revision. */
    selectionSignature() {
      const { selection, reports, thresholdRevision } = this.getState();
      if (!selection.size || !this.context.browse()) return "";
      const custom = reports.filter((report) => selection.has(customReportKey(report)));
      const revision = selection.has("low-stock") ? thresholdRevision : null;
      return JSON.stringify([...selection, this.context.cropSettings(), revision, custom.map((report) => [report.id, report.updated_at])]);
    }
    /** @param {object[]} rows Authorized browse rows. @returns {object[]} Distinct selected physical lots. */
    scopeRows(rows) {
      const signature = this.selectionSignature();
      if (!signature || !rows.length) return rows;
      const { selection, reports, lowStockThresholdByItemcode } = this.getState();
      const { season, saleyear } = this.context.cropSettings();
      const stock = stockReportMatcher(
        selection,
        { season, salesYear: saleyear },
        lowStockThresholdByItemcode,
        (row) => resolveCanonicalInventoryRow(row)
      );
      return this.context.projectRows(rows, "drive-report-union:" + signature, () => matchingDriveReportRows(
        rows,
        selection,
        this.context.cropCatalog(),
        reports,
        (input, report) => this.context.match(input, report, this.context.fields),
        stock
      ));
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
    /** @returns {void} Mount authorized choices in the existing Report picker. */
    mountMode() {
      const host = document.querySelector("[data-drive-crop-reports]");
      if (!host) return;
      const candidate = this.getState();
      const scope = getActiveEvalReportsAccess().scope;
      host.hidden = !candidate.key || activeDriveMode !== "ok" || isBloomscapesDriveTour();
      if (host.hidden) return closeDriveReportPicker(host);
      if (!candidate.browseEntered && appFilterStateRestoredUserKey === getAppFilterStateStorageKey()) {
        this.restoreStock(readAppFilterStateSnapshot()?.drive?.stockReports);
      }
      syncDriveBrowseEntry(candidate);
      if (scope !== "hidden" && !candidate.thresholds) void this.thresholds()?.load();
      const catalog = scope === "hidden" ? { choices: [] } : this.context.cropCatalog();
      const choices = driveReportChoices(catalog, candidate.reports);
      if (scope !== "hidden") choices.splice(catalog.choices.length, 0, ...driveStockReports);
      const available = new Set(choices.map((choice) => choice.id));
      for (const key of candidate.selection) {
        if (!available.has(key) && (scope === "hidden" || key.startsWith("custom:"))) candidate.selection.delete(key);
      }
      host.hidden = !choices.length && !this.canWrite();
      if (host.hidden) return closeDriveReportPicker(host);
      paintDriveReportPicker(host, {
        choices,
        owner: candidate,
        selected: candidate.selection,
        apply: (keys) => this.updateSelection(candidate, keys),
        build: this.canWrite() ? () => this.openEditor(candidate) : null,
        error: candidate.loadError,
        open: (open) => this.setPickerOpen(candidate, open),
        retry: () => {
          void this.readReports(candidate, true);
          this.context.refresh();
        }
      });
      if (candidate.dialog?.open) candidate.dialog.refreshPreview();
    }
    render(host, crumb) {
      if (!host) return false;
      const report = this.context.browse() && this.selected();
      const count = report ? renderDriveReportBrowse(host, crumb, report) : 0;
      this.toolbar(host, count);
      return Boolean(report);
    }
    toolbar(host, count) {
      const candidate = this.getState();
      const report = this.context.browse() && this.selected();
      mountReportToolbar(host, report, count, {
        edit: this.canWrite() ? () => this.openEditor(candidate, report) : null,
        remove: () => void this.remove(candidate, report),
        clear: () => this.updateSelection(candidate)
      });
    }
    mountCatalog(host) {
      if (!host) return;
      const candidate = this.getState();
      mountDriveReportCatalog(host, candidate.reports, (id) => this.selectReport(candidate, id));
      void this.readReports(candidate);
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
  if (globalThis.window) window.GncCustomDriveReports = { get: currentWorkspace, av: avShftReport, booked: createAvBookedCustomerFilter() };
})();
