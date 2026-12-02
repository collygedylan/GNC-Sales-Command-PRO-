"use strict";
(() => {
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
  var categories = ["Nutrients", "Grower", "Crew", "Pests", "Needs Graded", "Shearing", "Shotgun"];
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
    async function invoke(name, options2) {
      check();
      return data(await client.functions.invoke("prod-app-api/" + name, options2));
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
      if (result?.id !== id || result.scan !== "submitted" || !result.path?.startsWith("grower-inspections/" + id + "/"))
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

  // src/views/grower/grower-elements.js
  function el(tag, text, attrs = {}) {
    const node = document.createElement(tag);
    if (text !== void 0 && text !== null) node.textContent = text;
    for (const [key, value2] of Object.entries(attrs)) node.setAttribute(key, value2);
    return node;
  }
  function button(text, action) {
    const node = el("button", text, { type: "button" });
    node.onclick = action;
    return node;
  }
  function field(label, control) {
    const wrapper = el("label");
    control.setAttribute("aria-label", label);
    wrapper.append(el("span", label), control);
    return wrapper;
  }
  function options(select2, entries, first) {
    const old = select2.value;
    select2.replaceChildren(new Option(first, ""));
    for (const value2 of entries) select2.add(new Option(value2, value2));
    if (entries.includes(old)) select2.value = old;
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
  function inspectionCard(row, liveTotals, service, active, edit) {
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
      el("span", days > 0 ? "Expires in " + days + " days" : "Expired", { class: "badge" }),
      el("h4", "Grower Notes"),
      el("p", row.grower_notes || "\u2014")
    );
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

  // src/views/drive/drive-grower-data.js
  var flagColumns = "role,view_grower_in_drive,edit_grower_inspections,edit_note_for_grower";
  var activeColumns = "id,blockalpha,blocknumber,itemcode,category,expires_at";
  function unwrap(result) {
    if (result.error) throw new Error(result.error.message || "Grower data unavailable");
    return result.data;
  }
  function value(row, key) {
    return String(row[key] ?? row[key.toUpperCase()] ?? "").trim();
  }
  function driveCrop(source, farm) {
    if (!source || !farm) return null;
    const block = blockOf(source), itemcode = value(source, "itemcode");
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
  function canEditDriveInspection(flags) {
    return flags?.view_grower_in_drive === "Y" && flags.edit_grower_inspections === "Y" && ["super-admin", "grower_admin", "grower"].includes(flags.role);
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
    function permissions(fresh = false) {
      check();
      if (!flags || fresh || Date.now() >= refreshed) {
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
    return {
      farm,
      user,
      current,
      service,
      permissions,
      badges,
      records: (row) => loadRecords(client, farm, check, row),
      resetBadges: () => {
        index = null;
      },
      saveNote: (...args) => {
        check();
        return saveNote(client, user, ...args);
      }
    };
  }
  async function saveNote(client, user, row, note, spec, photos, previous) {
    const fields = { note_for_grower: note, eval_spec: spec, eval_photo_urls: photos };
    const table = client.from("prod_eval_grower_notes");
    const command = previous ? table.update(fields).eq("id", previous).eq("created_by", user).match(rowIdentity(row)) : table.insert({ ...row, ...fields });
    const saved = unwrap(await command.select("id,warehouse_id,blockalpha,blocknumber,itemcode,locationcode,lotcode,created_by,note_for_grower").single());
    if (!saved?.id || saved.created_by !== user || saved.note_for_grower !== note || Object.entries(rowIdentity(row)).some(([k, v]) => saved[k] !== v)) throw new Error("Note receipt did not match this lot.");
    return saved.id;
  }
  function rowIdentity(row) {
    const { warehouse_id, blockalpha, blocknumber, itemcode, locationcode, lotcode } = row;
    return { warehouse_id, blockalpha, blocknumber, itemcode, locationcode, lotcode };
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
    const categories2 = [...new Set(active.map((row) => row.category))];
    if (!categories2.length) return;
    const label = document.createElement("span");
    label.textContent = "Grower: " + categories2.join(", ");
    label.style.cssText = "display:inline-block;background:#103220;color:#edfff1;border-radius:8px;padding:2px 7px;font:600 12px/1.5 system-ui";
    node.append(label);
    const deadline = Math.min(...active.map((row) => Date.parse(row.expires_at)));
    node.expiry = setTimeout(() => {
      if (node.isConnected && node.store?.current()) paintBadge(node, active);
    }, Math.max(1, deadline - Date.now()));
  }
  async function refreshBadge(node) {
    clearTimeout(node.expiry);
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
  function registerDriveBadge() {
    customElements.define("agmetric-drive-grower-badge", class extends HTMLElement {
      revision = 0;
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

  // src/views/drive/drive-grower-commands.js
  function publishedEval(row) {
    const spec = document.getElementById("lsn-spec");
    const source = resolveCanonicalInventoryRow(row) || row;
    return {
      spec: spec?.value ?? getItemDisplayValue(source, "SPEC", "drive") ?? "",
      photos: [...new Set(getPhotoUrlList(getSharedAppPhotoLinkCsvRaw(source, { includePending: false })))].filter((url) => /^https:\/\//i.test(url))
    };
  }
  function noteEditor(ctx) {
    const form = el("form"), input = el("textarea", null, { rows: "2", "aria-label": "Note for Grower", maxlength: "8000" });
    const send = el("button", "Save note", { type: "submit" }), status = el("p", null, { role: "status" });
    let id = "", lastText;
    form.append(field("Note for Grower", input), send, status);
    form.onsubmit = async (event) => {
      event.preventDefault();
      const note = input.value.trim();
      if (!ctx.active() || send.disabled || !note || note === lastText) return;
      const evaluation = publishedEval(activeItem);
      send.disabled = true;
      input.readOnly = true;
      try {
        const flags = await ctx.store.permissions(true);
        if (!ctx.active() || flags?.edit_note_for_grower !== "Y") throw new Error("Note permission is required.");
        id = await ctx.store.saveNote(ctx.crop, note, evaluation.spec, evaluation.photos, id);
        if (!ctx.active()) return;
        lastText = note;
        send.textContent = "Update note";
        status.textContent = "Saved to Eval Notes for Grower.";
      } catch (error) {
        if (ctx.active()) status.textContent = error.message;
      } finally {
        send.disabled = false;
        input.readOnly = false;
      }
    };
    return form;
  }
  function inspectionEditor(ctx, row, done) {
    const form = el("form"), category = el("select"), notes = el("textarea", row?.grower_notes || "", { rows: "3", maxlength: "8000" });
    options(category, categories, "Choose category");
    category.required = true;
    category.value = row?.category || "";
    const save = el("button", "Save inspection", { type: "submit" }), cancel = button("Cancel", () => done(false));
    const status = el("p", null, { role: "status" });
    form.append(el("h3", row ? "Edit inspection" : "New inspection"), field("Issue category", category), field("Grower notes", notes), save, cancel, status);
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (!ctx.active() || save.disabled) return;
      save.disabled = cancel.disabled = true;
      try {
        const permission = await ctx.store.permissions(true);
        if (!canEditDriveInspection(permission) || !ctx.active()) throw new Error("Inspection edit permission is required.");
        const block = { alpha: ctx.crop.blockalpha, number: ctx.crop.blocknumber };
        const items = await ctx.store.service.totals(block);
        const item = items.find((item2) => item2.itemcode === ctx.crop.itemcode) || row;
        if (!item || !ctx.active()) throw new Error("This block and item are unavailable.");
        await ctx.store.service.save(row?.id, item, category.value, notes.value);
        if (ctx.active()) done(true);
      } catch (error) {
        if (ctx.active()) status.textContent = error.message;
      } finally {
        save.disabled = cancel.disabled = false;
      }
    };
    return form;
  }

  // src/views/drive/drive-grower-panel.js
  var theme = `
:host{display:block;color:#f0faf3;font:500 15px/1.45 system-ui;min-width:0}
[hidden]{display:none!important}*{box-sizing:border-box}
nav,section,form{background:linear-gradient(135deg,#103220,#081c12);border-radius:10px;padding:10px;margin:0 0 10px;overflow-wrap:anywhere}
nav{display:flex;gap:6px}nav button{flex:1}button{border:1px solid #84ad91;border-radius:7px;background:#163a27;color:#effbf2;padding:7px 12px;min-height:38px;font:inherit;cursor:pointer}
button[aria-pressed=true],button[type=submit]{background:#c3ebcd;color:#103220}button:disabled{opacity:.7}
h2,h3,h4,p,dl,figure{margin:4px 0}article{margin:8px 0;padding:10px;border:1px solid #5f856b;border-radius:9px}
article p{white-space:pre-wrap}.badge{display:inline-block;margin:3px 6px 3px 0;background:#29583c;color:#f1fff4;border-radius:5px;padding:2px 6px}
.metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}dd{margin:0;font-weight:700}small,dt{color:#cfe2d4}
label{display:grid;gap:3px;margin:6px 0}textarea,select{width:100%;max-width:100%;background:#102b1d;color:#f1faf4;border:1px solid #8eae98;border-radius:6px;font:inherit;padding:7px}
img{width:88px;height:88px;object-fit:cover}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #ffd680}
`;
  var mounted;
  function surface(attr) {
    const host = el("div", null, { [attr]: "" }), shadow = host.attachShadow({ mode: "open" });
    shadow.append(el("style", theme));
    return { host, shadow };
  }
  function paintRecords(ctx, flags, area, rows, edit, valid) {
    area.replaceChildren(el("h2", "Grower inspections"));
    if (canEditDriveInspection(flags)) area.append(button("+ Add inspection", () => edit(null)));
    if (!rows.length) area.append(el("p", "No active inspections for this block and item."));
    const totals = rows.length ? ctx.store.service.totals(blockOf(ctx.crop)) : null;
    for (const row of rows) area.append(inspectionCard(row, () => totals, ctx.store.service, valid, canEditDriveInspection(flags) ? edit : null));
  }
  function showRecordError(area, retry) {
    area.replaceChildren("Inspections could not be loaded. ", button("Retry", retry));
  }
  function tabPanel(ctx, flags) {
    const nav = el("nav", null, { "aria-label": "Drive item detail" }), area = el("section");
    const details = button("Details", () => select2(false)), grower = button("Grower", () => select2(true));
    let revision = 0;
    function select2(open) {
      if (!ctx.active()) return;
      ++revision;
      ctx.root.toggleAttribute("data-drive-grower-open", open);
      details.setAttribute("aria-pressed", String(!open));
      grower.setAttribute("aria-pressed", String(open));
      area.hidden = !open;
      area.replaceChildren();
      if (open) void show(revision);
    }
    function reopen() {
      select2(true);
    }
    function edit(row) {
      const editor = inspectionEditor(ctx, row, (saved) => {
        if (saved) invalidateDriveBadges(ctx.store);
        select2(true);
      });
      area.replaceChildren(editor);
    }
    async function show(epoch) {
      const valid = () => ctx.active() && revision === epoch;
      area.textContent = "Loading grower inspections\u2026";
      try {
        const found = await ctx.store.records(ctx.crop);
        if (!valid()) return;
        const rows = ctx.store.service.confirmedRecords(found, (row) => cropKey(row) === cropKey(ctx.crop) && Date.parse(row.expires_at) > Date.now());
        rows.sort((a, b) => Date.parse(b.inspected_at) - Date.parse(a.inspected_at));
        paintRecords(ctx, flags, area, rows, edit, valid);
      } catch {
        if (valid()) showRecordError(area, reopen);
      }
    }
    nav.append(details, grower);
    select2(false);
    return [nav, area];
  }
  function identity(row) {
    return row && JSON.stringify([row.warehouse_id, row.itemcode, row.blockalpha, row.blocknumber, row.locationcode, row.lotcode]);
  }
  function createMount(root, crop, store) {
    const key = identity(crop);
    const top = surface("data-drive-grower-top"), note = surface("data-drive-grower-note");
    const ctx = { root, crop, store, active };
    function active() {
      return mounted === mount && store.current() && activeDetailSourceView === "drive" && identity(driveCrop(activeItem, store.farm)) === key;
    }
    function dispose() {
      observer.disconnect();
      top.host.remove();
      note.host.remove();
      if (mounted === mount) {
        root.removeAttribute("data-drive-grower-open");
        mounted = null;
      }
    }
    const observer = new MutationObserver(() => {
      if (root.hidden || root.classList.contains("hidden") || !active()) dispose();
    });
    const mount = { key, store, dispose, ready, active };
    async function ready() {
      const flags = await store.permissions();
      if (!active()) return;
      if (flags?.view_grower_in_drive === "Y") {
        top.host.append(el("style", "#view-detail[data-drive-grower-open] > :not([data-drive-grower-top]){display:none!important}"));
        top.shadow.append(...tabPanel(ctx, flags));
        root.prepend(top.host);
      }
      const fields = root.querySelector("#lsn-input-container");
      if (flags?.edit_note_for_grower === "Y" && fields) {
        note.shadow.append(noteEditor(ctx));
        fields.after(note.host);
      }
    }
    observer.observe(root, { attributes: true, attributeFilter: ["class", "hidden"] });
    return mount;
  }
  function detail(source, row) {
    const store = source === "drive" && row ? driveStore() : null;
    const crop = store && driveCrop(row, store.farm);
    if (crop && mounted?.store === store && mounted.key === identity(crop) && mounted.active()) return;
    mounted?.dispose();
    const root = document.getElementById("view-detail");
    if (!crop || !root) return;
    const mount = createMount(root, crop, store);
    mounted = mount;
    void mount.ready().catch(() => mount.dispose());
  }
  if (globalThis.window && globalThis.customElements) {
    registerDriveBadge();
    window.addEventListener("gnc:grower-inspection-confirmed", (event) => {
      const store = driveStore();
      if (store?.current() && store.user === event.detail.username && store.farm === event.detail.farm) {
        invalidateDriveBadges(store);
      }
    });
    window.GncDriveGrower = { badgeMarkup, detail };
  }

  // src/views/drive/drive-browse-entry.js
  function staleDriveEntry(saved, tab, display, level) {
    return display === "name" && ["name", "card", "loc"].includes(tab) && saved?.activeDriveTab === tab && (tab !== "name" || level > 0 && Number(saved.driveViewLevel) === level);
  }
  function syncDriveBrowseEntry(state) {
    const picker = document.getElementById("drive-mobile-mode");
    if (!picker || !state.key || !isViewVisible("drive")) return;
    if (!state.browseEntered && appFilterStateRestoredUserKey === getAppFilterStateStorageKey()) {
      state.browseEntered = true;
      const saved = readAppFilterStateSnapshot()?.drive;
      if (staleDriveEntry(saved, activeDriveTab, picker.value, driveViewLevel) && !readCommittedAppUpdateSnapshot()) {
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
    if (picker.value !== activeDriveTab && Array.from(picker.options).some((option) => option.value === activeDriveTab)) {
      picker.value = activeDriveTab;
    }
  }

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
    shell.renderDriveRecordResults = (token, host, crumb, rows, label, key, options2 = {}) => {
      const report = workspace.selected();
      if (!report) return records(token, host, crumb, rows, label, key, options2);
      const render = options2.renderRow || ((item) => generateCard(
        item,
        "drive",
        getDriveCardStatusClass(item, options2.fallbackStatusClass || "status-green")
      ));
      const renderKey = JSON.stringify([key, report.id, report.updated_at]);
      return records(
        token,
        host,
        crumb,
        rows,
        label,
        renderKey,
        { ...options2, reportCards: true, renderRow: workspace.cardRenderer(render, report) }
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
  function numeric(value2) {
    const text = String(value2).replace(/,/g, "").replace(/%$/, "").trim();
    return text && Number.isFinite(Number(text)) ? Number(text) : null;
  }
  function compare(left, right, field2) {
    if (field2.numeric) {
      const a = numeric(left), b = numeric(right);
      if (a !== null && b !== null) return a - b;
    }
    return collator.compare(left, right);
  }
  function match(value2, rule, field2) {
    const { operator, value: expected } = rule;
    if (operator === "blank") return value2 === "";
    if (operator === "not-blank") return value2 !== "";
    if (operator === "contains") return value2.toLowerCase().includes(expected.toLowerCase());
    if (operator === "in") return expected.split(/[,\n]/).map((part) => part.trim()).some((part) => part && compare(value2, part, field2) === 0);
    if (comparisonOperators.has(operator) && (!value2 || field2.numeric && numeric(value2) === null)) return false;
    const order = compare(value2, expected, field2);
    if (operator === "eq") return order === 0;
    if (operator === "ne") return order !== 0;
    if (operator === "ge") return order >= 0;
    if (operator === "le") return order <= 0;
    if (operator === "gt") return order > 0;
    return order < 0;
  }
  function validRule(rule, fields) {
    const field2 = fields.get(rule?.field);
    if (!field2 || !driveReportOperators.has(rule.operator) || typeof rule.value !== "string" || rule.value.length > 500) return false;
    if (!driveReportNeedsValue(rule.operator)) return rule.value === "";
    if (rule.operator === "in") return rule.value.split(/[,\n]/).some((part) => part.trim());
    if (field2.numeric && comparisonOperators.has(rule.operator)) return numeric(rule.value) !== null;
    return Boolean(rule.value.trim());
  }
  function validDriveReport(report, fields) {
    return typeof report.name === "string" && Boolean(report.name.trim()) && report.name.length <= 100 && driveReportScopes.includes(report.visibility_scope) && Array.isArray(report.filter_rules) && report.filter_rules.length > 0 && report.filter_rules.length <= 32 && report.filter_rules.every((rule) => validRule(rule, fields)) && Array.isArray(report.visible_columns) && report.visible_columns.length > 0 && report.visible_columns.every((key) => fields.has(key)) && Array.isArray(report.sort_config) && report.sort_config.length <= 5 && report.sort_config.every((rule) => fields.has(rule?.column) && ["asc", "desc"].includes(rule.direction));
  }
  function rowValue(row, field2) {
    return String(row.value(field2) ?? "").trim();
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
  function button2(label, command) {
    const node = element("button", label);
    node.type = "button";
    node.onclick = command;
    return node;
  }
  function select(options2, selected, label) {
    const node = element("select");
    node.setAttribute("aria-label", label);
    node.append(...options2.map(([value2, text]) => new Option(text, value2)));
    node.value = selected;
    return node;
  }
  function labelControl(text, control) {
    const label = element("label", text);
    label.append(control);
    return label;
  }
  function ruleEditor({ field: field2, operator, value: value2 }, ctx) {
    const line = element("div");
    line.className = "drive-custom-rule";
    const fields = select(ctx.fieldOptions, field2, "Filter column");
    const operators2 = select([...driveReportOperators], operator, "Filter operator");
    const input = element("input");
    input.setAttribute("aria-label", "Filter value");
    input.maxLength = 500;
    input.value = value2;
    const sync = () => {
      input.disabled = !driveReportNeedsValue(operators2.value);
      input.placeholder = operators2.value === "in" ? "Separate values with commas" : "Value";
      ctx.refresh();
    };
    const remove = button2("Remove rule", () => {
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
      button2("Select All", () => apply(() => true)),
      button2("Core Columns", () => apply((key) => driveReportCoreColumns.includes(key))),
      grid
    );
    return { fieldset, read: () => entries.filter((input) => input.checked).map((input) => input.value) };
  }
  function visibilityPicker(selected) {
    const fieldset = element("fieldset");
    fieldset.append(element("legend", "Visibility / Sharing"));
    for (const [value2, text] of [
      ["core_three", "Only Dylan, Megan, & JD"],
      ["drive_and_reports_users", "All Users with Drive Mode & Reports Access"]
    ]) {
      const input = element("input");
      Object.assign(input, { type: "radio", name: "visibility_scope", value: value2, checked: value2 === selected });
      fieldset.append(labelControl(text, input));
    }
    return fieldset;
  }
  function reportFormControls(options2, report) {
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
    const ctx = { fieldOptions: [...options2.fields].map(([key, field2]) => [key, field2.label]) };
    const columns2 = columnPicker(ctx, report?.visible_columns ?? driveReportCoreColumns);
    const visibility = visibilityPicker(report?.visibility_scope || "core_three");
    return { form, name, rules, counter, status, submit, ctx, columns: columns2, visibility };
  }
  function buildDialogForm(dialog, options2, report) {
    const { form, name, rules, counter, status, submit, ctx, columns: columns2, visibility } = reportFormControls(options2, report);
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
      const count = options2.count(definition.filter_rules);
      counter.textContent = count === null ? "Matching Rows: Loading inventory\u2026" : "Matching Rows: " + count.toLocaleString();
      submit.disabled = options2.busy() || count === null || !validDriveReport(definition, options2.fields);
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
      counter,
      columns2.fieldset,
      visibility,
      status,
      button2("Cancel", () => {
        if (!options2.busy()) dialog.close();
      }),
      submit
    );
    form.oninput = ctx.refresh;
    form.onsubmit = (event) => {
      event.preventDefault();
      void saveDialogReport(options2, dialog, read(), status, ctx.refresh);
    };
    dialog.append(form);
    ctx.refresh();
    return ctx.refresh;
  }
  async function saveDialogReport(options2, dialog, definition, status, refresh) {
    if (options2.busy() || !validDriveReport(definition, options2.fields)) return;
    try {
      status.textContent = "";
      const pending = options2.save(definition);
      refresh();
      if (await pending && dialog.open) dialog.close();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      if (dialog.open) refresh();
    }
  }
  function openDriveReportBuilder(options2, report) {
    const dialog = element("dialog");
    dialog.className = "drive-custom-report-dialog";
    dialog.setAttribute("aria-label", report ? "Edit Custom Report" : "Build New Report");
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.addEventListener("cancel", (event) => {
      if (options2.busy()) event.preventDefault();
    });
    document.body.append(dialog);
    dialog.refreshPreview = buildDialogForm(dialog, options2, report);
    dialog.showModal();
    return dialog;
  }

  // src/views/drive/drive-report-transport.js
  var columns = "id,name,created_by,updated_by,visibility_scope,filter_rules,visible_columns,sort_config,created_at,updated_at";
  var pageSize = 100;
  async function listReports(requireSession, request) {
    const reports = [];
    const session2 = await requireSession();
    const deadline = AbortSignal.timeout(8e3);
    for (; ; ) {
      deadline.throwIfAborted();
      const after = reports.at(-1)?.id;
      const page = await request((table) => reportPage(table, after), session2, deadline);
      reports.push(...page);
      if (page.length < pageSize) return reports;
    }
  }
  function reportPage(table, after) {
    const query = table.select(columns).order("id").limit(pageSize);
    return after ? query.gt("id", after) : query;
  }
  function createDriveReportTransport(requireSession, requireOwner) {
    async function request(build, session2, signal = AbortSignal.timeout(8e3)) {
      const { client, owner } = session2 ?? await requireSession();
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
  function groupOptions(label, options2) {
    const group = document.createElement("optgroup");
    group.label = label;
    group.dataset.customDriveChoices = "";
    group.append(...options2);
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
      const options2 = labels.map(([id, label]) => new Option(label, driveReportOptionPrefix + id));
      if (author) options2.push(new Option("+ Build New Report", driveReportBuildOption));
      if (options2.length) select2.append(groupOptions("Custom Reports", options2));
      select2.dataset.customDriveSignature = key;
    }
    select2.value = state.selected ? driveReportOptionPrefix + state.selected : standard;
  }
  function toolbarButton(label, action) {
    const button3 = document.createElement("button");
    Object.assign(button3, { type: "button", textContent: label, onclick: action });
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
  var evaluationKeys = new Set(evaluationFields.map((field2) => field2.key));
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
      fields: new Map(fields.map((field2) => [field2.key, { ...field2, label: fieldLabels[field2.key] || field2.label }])),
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
      syncDriveBrowseEntry(candidate);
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
