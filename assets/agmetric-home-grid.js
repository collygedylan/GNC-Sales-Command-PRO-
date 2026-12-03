"use strict";
(() => {
  // src/ui/agmetric-home-grid.js
  function homeTileColumns(count, width) {
    if (width < 640) return count <= 3 ? 1 : 2;
    if (count <= 3) return Math.max(1, count);
    const limit = width < 900 ? 4 : count;
    for (let rows = Math.floor(Math.sqrt(count)); rows >= 2; rows--) {
      if (count % rows === 0 && count / rows <= limit) return count / rows;
    }
    return Math.min(limit, Math.ceil(Math.sqrt(count)));
  }
  function setDimension(element, name, value) {
    if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
  }
  function layout(grid, nav) {
    if (!grid.getClientRects().length) return;
    const tiles = [...grid.children].filter((tile) => tile.matches(".home-module-tile") && tile.getClientRects().length);
    const columns = homeTileColumns(tiles.length, window.innerWidth);
    const remainder = tiles.length % columns;
    const tracks = columns * (remainder || 1);
    const lastRow = tiles.length - remainder;
    const bottom = Math.min(document.documentElement.clientHeight, nav.getBoundingClientRect().top);
    const height = Math.max(0, bottom - grid.getBoundingClientRect().top);
    setDimension(grid, "--home-tracks", String(tracks));
    setDimension(grid, "--home-rows", String(Math.max(1, Math.ceil(tiles.length / columns))));
    setDimension(grid, "--home-stage-height", height + "px");
    tiles.forEach((tile, index) => {
      const span = index >= lastRow ? columns : tracks / columns;
      setDimension(tile, "--home-span", String(span));
    });
  }
  function mountHomeGrid() {
    const grid = document.querySelector("#view-home #home-dashboard-grid");
    const nav = document.getElementById("bottom-nav");
    if (!grid || !nav) return;
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        layout(grid, nav);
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
