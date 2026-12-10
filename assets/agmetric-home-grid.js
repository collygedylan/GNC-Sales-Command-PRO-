"use strict";
(() => {
  // src/ui/home-grid-layout.js
  function homeTileColumns(count, width, height) {
    const mobile = width < 768 || height > width;
    if (count <= 2) return Math.max(1, count);
    if (count <= 4) return 2;
    if (mobile) return count <= 9 ? 2 : 3;
    if (count <= 9) return 3;
    return count <= 12 ? 4 : 5;
  }
  function visibleHomeTiles(grid) {
    return [...grid.querySelectorAll(":scope > .home-module-tile")].filter((tile) => tile.id && tile.getClientRects().length);
  }

  // src/core/prod-shadow-transport-home.js
  async function homeOrderPreference(owner, farm, order) {
    const session = await requireBloomscapesSession();
    if (session.owner !== owner || getBloomscapesFarm() !== farm) throw Error("Home selection changed.");
    const result = await session.client.rpc("prod_home_tile_order_v1", { p_farm: farm, p_order: order }).abortSignal(AbortSignal.timeout(4500));
    if (result.error) throw result.error;
    if (nativeAuthProfile?.id !== owner || getBloomscapesFarm() !== farm) throw Error("Home selection changed.");
    if (!Array.isArray(result.data)) throw Error("Home preference was not confirmed.");
    return result.data;
  }

  // src/ui/home-tile-reorder.js
  function moveId(ids, from, to) {
    const result = ids.filter((id) => id !== from);
    result.splice(ids.indexOf(to), 0, from);
    return result;
  }
  function loadLocal(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(value?.order)) return value;
    } catch {
      return { order: [], dirty: false };
    }
    return { order: [], dirty: false };
  }
  function storeLocal(state) {
    try {
      localStorage.setItem(state.key, JSON.stringify({ order: state.order, dirty: state.dirty }));
    } catch {
      state.localUnavailable = true;
    }
  }
  function applyOrder(grid, ids) {
    const positions = new Map(ids.map((id, index) => [id, index]));
    for (const tile of grid.querySelectorAll(":scope > .home-module-tile")) {
      const order = positions.get(tile.id) ?? positions.size;
      if (tile.style.order !== String(order)) tile.style.order = String(order);
    }
  }
  async function reconcile(grid, state, current) {
    if (state.running || !current()) return;
    state.running = true;
    const revision = state.revision;
    try {
      const saved = await homeOrderPreference(state.owner, state.farm, state.dirty ? state.order : null);
      if (!current() || revision !== state.revision) return;
      state.order = saved;
      state.dirty = false;
      storeLocal(state);
      applyOrder(grid, saved);
    } catch {
      if (current() && state.dirty) window.showToast?.("Home order", state.localUnavailable ? "Could not save this order." : "Saved on this device. Sync will retry when you return to Home.");
    } finally {
      state.running = false;
      if (revision !== state.revision && current()) void reconcile(grid, state, current);
    }
  }
  function scopeKey(owner, farm) {
    return "agmetric-home-order-v1:" + owner + ":" + farm;
  }
  function beginHomeTileHold(grid, tile, event, currentKey, reset) {
    const hold = { tile, scope: currentKey(), id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    hold.timer = setTimeout(() => {
      if (hold.scope !== currentKey()) return reset();
      hold.active = true;
      if (typeof clearActiveFastPress === "function") clearActiveFastPress(hold.id);
      tile.classList.add("home-tile-lifted");
      grid.setPointerCapture(event.pointerId);
    }, event.pointerType === "mouse" ? 320 : 380);
    return hold;
  }
  function installOrdering(grid, save, currentKey) {
    let gesture = null, suppressUntil = 0;
    const tileAt = (node) => node?.closest?.(".home-module-tile");
    const reset = () => {
      if (!gesture) return;
      clearTimeout(gesture.timer);
      gesture.tile.classList.remove("home-tile-lifted");
      gesture.target?.classList.remove("home-tile-drop");
      gesture = null;
    };
    function start(event) {
      const tile = tileAt(event.target);
      if (!tile?.id || tile.parentNode !== grid || !event.isPrimary || event.button !== 0 || !currentKey()) return;
      reset();
      gesture = beginHomeTileHold(grid, tile, event, currentKey, reset);
    }
    function move(event) {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (!gesture.active) {
        if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 9) reset();
        return;
      }
      const target = tileAt(document.elementFromPoint(event.clientX, event.clientY));
      gesture.target?.classList.remove("home-tile-drop");
      gesture.target = target?.parentNode === grid && target !== gesture.tile ? target : null;
      gesture.target?.classList.add("home-tile-drop");
    }
    function finish(event) {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (gesture.active && event.type === "pointerup") {
        suppressUntil = performance.now() + 400;
        if (gesture.target && currentKey() === gesture.scope) save(gesture.tile.id, gesture.target.id);
      }
      reset();
    }
    grid.addEventListener("pointerdown", start);
    grid.addEventListener("pointermove", move);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) grid.addEventListener(type, finish, true);
    grid.addEventListener("pointerleave", () => {
      if (!gesture?.active) reset();
    });
    grid.addEventListener("click", (event) => suppressHeldTileClick(event, suppressUntil), true);
    return reset;
  }
  function suppressHeldTileClick(event, until) {
    if (!event.detail || performance.now() >= until) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function mountHomeTileReorder(grid) {
    let state;
    const actual = () => typeof nativeAuthProfile !== "undefined" && nativeAuthProfile?.id && grid.dataset.agmetricHomeReady === nativeAuthProfile.id + ":" + getBloomscapesFarm() ? scopeKey(nativeAuthProfile.id, getBloomscapesFarm()) : "";
    const sync = () => {
      const captured = state;
      if (captured) void reconcile(grid, captured, () => state === captured && actual() === captured.key);
    };
    function save(from, to) {
      if (!state || state.key !== actual()) return;
      const visible = visibleHomeTiles(grid).sort((a, b) => Number(a.style.order) - Number(b.style.order)).map((tile) => tile.id);
      const ids = [.../* @__PURE__ */ new Set([...state.order, ...visible])];
      if (!ids.includes(to) || !ids.includes(from)) return;
      Object.assign(state, { order: moveId(ids, from, to), dirty: true, revision: state.revision + 1 });
      storeLocal(state);
      applyOrder(grid, state.order);
      sync();
    }
    const reset = installOrdering(grid, save, actual);
    window.addEventListener("online", sync);
    return () => {
      const key = actual();
      if (key !== state?.key) {
        reset();
        state = key ? { ...loadLocal(key), key, owner: nativeAuthProfile.id, farm: getBloomscapesFarm(), revision: 0 } : null;
        sync();
      }
      applyOrder(grid, state?.order || []);
    };
  }

  // src/ui/menu-drawer-layout.js
  function mountMenuDrawerLayout(doc) {
    const status = doc.getElementById("drawer-device-status");
    const utilities = doc.getElementById("drawer-quick-actions");
    const details = doc.getElementById("dashboard-sync-accordion");
    if (!status || !utilities || !details || status.contains(details)) return;
    const heading = doc.createElement("h2");
    heading.textContent = "Sync Status";
    status.prepend(heading);
    status.append(details);
    utilities.before(status);
  }

  // src/ui/agmetric-home-grid.js
  function setDimension(element, name, value) {
    if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
  }
  function layout(home, grid, nav) {
    if (!grid.getClientRects().length) return;
    const bottom = Math.min(document.documentElement.clientHeight, nav.getBoundingClientRect().top);
    const height = Math.max(0, bottom - home.getBoundingClientRect().top);
    setDimension(home, "--home-stage-height", height + "px");
    grid.dataset.homeLayout = "adaptive";
    setDimension(grid, "--agmetric-home-columns", String(homeTileColumns(visibleHomeTiles(grid).length, innerWidth, innerHeight)));
    markVerifiedHomeGridReady(grid);
  }
  function markVerifiedHomeGridReady(grid) {
    if (typeof nativeAuthProfile === "undefined" || typeof getAppAccessSnapshot !== "function" || grid.dataset.renderedModuleCount === void 0) return;
    const profile = nativeAuthProfile?.id;
    const owner = profile ? profile + ":" + getBloomscapesFarm() : "";
    if (owner && grid.dataset.agmetricHomeReady === owner) return;
    delete grid.dataset.agmetricHomeReady;
    if (!owner || !nativeAuthSessionActive || !bloomscapesFarmState.loaded || appAccessSnapshotState.profileId !== profile) return;
    if (getAppAccessSnapshot() || appAccessSnapshotState.status === "error") grid.dataset.agmetricHomeReady = owner;
  }
  function mountHomeGrid() {
    const grid = document.querySelector("#view-home #home-dashboard-grid");
    const nav = document.getElementById("bottom-nav");
    const home = grid?.closest("#view-home");
    if (!home || !nav) return;
    mountMenuDrawerLayout(document);
    const reorder = mountHomeTileReorder(grid);
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        layout(home, grid, nav);
        reorder();
      });
    }
    const visibility = new MutationObserver(schedule);
    visibility.observe(grid, { attributes: true, attributeFilter: ["data-rendered-module-count", "hidden"], childList: true, subtree: true });
    const resize = new ResizeObserver(schedule);
    for (const element of [grid, nav, document.getElementById("app-top-chrome")]) {
      if (element) resize.observe(element);
    }
    window.addEventListener("resize", schedule, { passive: true });
    schedule();
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountHomeGrid, { once: true });
    else mountHomeGrid();
  }
  function markAgMetricBootMode(env = globalThis) {
    try {
      const { document: document2, localStorage: localStorage2 } = env;
      if (localStorage2.getItem("gnc_explicit_logout_v1") === "1") return;
      const session = JSON.parse(localStorage2.getItem("gnc_supabase_auth_v1") || "null");
      if (!session?.user?.id || typeof session.access_token !== "string" || !session.access_token.trim() || !Number.isFinite(Number(session.expires_at)) || Number(session.expires_at) * 1e3 <= Date.now()) return;
      document2.documentElement.dataset.bootMode = "authenticated";
      document2.documentElement.classList.add("agdata-authenticated-boot");
    } catch {
      return;
    }
  }
  function bindAgMetricBootCurtain(html) {
    const marker = "<script data-agmetric-boot-curtain>guardRememberedSessionBeforePaint();<\/script>";
    if (html.split(marker).length !== 2 || html.split("<head>").length !== 2) throw Error("AgMetric boot curtain marker missing.");
    const style = [
      "html[data-boot-mode=authenticated].agdata-authenticated-boot,html[data-boot-mode=authenticated].agdata-authenticated-boot body{background:#081c12!important}",
      "html[data-boot-mode=authenticated].agdata-authenticated-boot #view-login{display:none!important}",
      "html[data-agmetric-shadow] body:not([data-agmetric-nav-ready]) #bottom-nav,html[data-agmetric-shadow] #home-dashboard-grid:not([data-agmetric-home-ready]){visibility:hidden}"
    ].join("\n");
    const head = "<head>\n<script data-agmetric-boot-curtain>(" + markAgMetricBootMode.toString() + ")();<\/script>\n<style>" + style + "</style>";
    return html.replace(marker, "<script>guardRememberedSessionBeforePaint();<\/script>").replace("<head>", head);
  }
})();
