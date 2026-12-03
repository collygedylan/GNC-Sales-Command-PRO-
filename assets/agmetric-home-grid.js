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
    const tiles = [...grid.children].filter((tile) => tile.matches(".home-module-tile") && tile.getClientRects().length);
    const columns = homeTileColumns(tiles.length, window.innerWidth, window.innerHeight);
    const remainder = tiles.length % columns;
    const tracks = columns * (remainder || 1);
    const lastRow = tiles.length - remainder;
    const bottom = Math.min(document.documentElement.clientHeight, nav.getBoundingClientRect().top);
    const height = Math.max(0, bottom - home.getBoundingClientRect().top);
    setDimension(grid, "--home-tracks", String(tracks));
    setDimension(grid, "--home-rows", String(Math.max(1, Math.ceil(tiles.length / columns))));
    setDimension(home, "--home-stage-height", height + "px");
    tiles.forEach((tile, index) => {
      const span = index >= lastRow ? columns : tracks / columns;
      setDimension(tile, "--home-span", String(span));
    });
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
    const observer = new MutationObserver(schedule);
    observer.observe(grid, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden", "style"] });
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
})();
