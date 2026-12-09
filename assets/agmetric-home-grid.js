"use strict";
(() => {
  // src/ui/agmetric-home-grid.js
  function homeTileColumns(count, width, height) {
    const portrait = width < 768 || height > width;
    if (count <= 3) return portrait ? 1 : Math.max(1, count);
    const shortSide = Math.floor(Math.sqrt(count));
    for (let factor = shortSide; factor >= 2; factor--) {
      if (count % factor !== 0) continue;
      const longSide = count / factor;
      if (!portrait) return longSide;
      if (longSide <= factor * 3) return factor;
      break;
    }
    return portrait ? shortSide : Math.ceil(Math.sqrt(count));
  }
  function setDimension(element, name, value) {
    if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
  }
  function layout(home, grid, nav) {
    if (!grid.getClientRects().length) return;
    const bottom = Math.min(document.documentElement.clientHeight, nav.getBoundingClientRect().top);
    const height = Math.max(0, bottom - home.getBoundingClientRect().top);
    setDimension(home, "--home-stage-height", height + "px");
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
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        layout(home, grid, nav);
      });
    }
    const visibility = new MutationObserver(schedule);
    visibility.observe(grid, { attributes: true, attributeFilter: ["data-rendered-module-count"] });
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
      const { document: document2, localStorage } = env;
      if (localStorage.getItem("gnc_explicit_logout_v1") === "1") return;
      const session = JSON.parse(localStorage.getItem("gnc_supabase_auth_v1") || "null");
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
