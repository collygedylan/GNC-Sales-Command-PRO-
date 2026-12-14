"use strict";
var AgMetricAntiFlash = (() => {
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

  // src/ui/anti-flash-render-guard.js
  var anti_flash_render_guard_exports = {};
  __export(anti_flash_render_guard_exports, {
    commitHtmlWithoutBlink: () => commitHtmlWithoutBlink,
    isOperationalAntiFlashHost: () => isOperationalAntiFlashHost,
    preservePreviousViewDuringLoad: () => preservePreviousViewDuringLoad,
    suppressRefreshAnimations: () => suppressRefreshAnimations
  });
  var operationalHosts = /* @__PURE__ */ new Set([
    "home-dashboard-content",
    "home-dynamic-content",
    "home-dashboard-grid",
    "managers-content",
    "building-content",
    "drive-content",
    "av-content",
    "docks-content",
    "request-content",
    "que-content",
    "reserves-content",
    "sales-office-content",
    "po-management-content",
    "moves-content",
    "task-content",
    "low-stock-content",
    "reports-content",
    "review-content",
    "move-up-content",
    "grower-content",
    "pest-management-content",
    "shear-list-content",
    "department-calendar-content"
  ]);
  var readTokens = /* @__PURE__ */ new WeakMap();
  var committedKeys = /* @__PURE__ */ new WeakMap();
  function collectScrollOffsets(container) {
    const offsets = [];
    for (let element = container; element; element = element.parentElement) {
      if (element === container || element.scrollTop || element.scrollLeft) {
        offsets.push([element, element.scrollTop, element.scrollLeft]);
      }
      if (element.id === "app-wrapper") break;
    }
    return offsets;
  }
  function restoreScrollOffsets(offsets) {
    for (const [element, top, left] of offsets) {
      if (element.scrollTop !== top) element.scrollTop = top;
      if (element.scrollLeft !== left) element.scrollLeft = left;
    }
  }
  function sameMarkup(container, fragment) {
    if (container.childNodes.length !== fragment.childNodes.length) return false;
    return Array.from(container.childNodes).every((node, index) => node.isEqualNode(fragment.childNodes[index]));
  }
  function unchangedKey(container, renderKey) {
    const previous = committedKeys.get(container);
    return Boolean(renderKey && previous?.key === renderKey && previous.first === container.firstChild && previous.last === container.lastChild && previous.count === container.childNodes.length);
  }
  function rememberKey(container, key) {
    if (!key) return void committedKeys.delete(container);
    committedKeys.set(container, { key, first: container.firstChild, last: container.lastChild, count: container.childNodes.length });
  }
  function applyFragment(container, fragment) {
    const stableDom = container.ownerDocument.defaultView?.AgMetricStableViewDom;
    if (container.firstChild && stableDom?.apply(container, fragment)) return;
    container.replaceChildren(fragment);
  }
  function commitHtmlWithoutBlink(container, nextHtml, renderKey = "") {
    if (!container || typeof nextHtml !== "string") return false;
    readTokens.delete(container);
    if (unchangedKey(container, renderKey)) return false;
    const template = container.ownerDocument.createElement("template");
    template.innerHTML = nextHtml;
    if (sameMarkup(container, template.content)) {
      rememberKey(container, renderKey);
      return false;
    }
    const offsets = collectScrollOffsets(container);
    applyFragment(container, template.content);
    restoreScrollOffsets(offsets);
    rememberKey(container, renderKey);
    return true;
  }
  async function preservePreviousViewDuringLoad(container, asyncLoader) {
    if (!container) return false;
    const token = {};
    readTokens.set(container, token);
    try {
      const next = await asyncLoader();
      if (readTokens.get(container) !== token || !container.isConnected) return false;
      if (typeof next === "string") return commitHtmlWithoutBlink(container, next);
      return commitHtmlWithoutBlink(container, next?.html, next?.renderKey);
    } finally {
      if (readTokens.get(container) === token) readTokens.delete(container);
    }
  }
  function suppressRefreshAnimations(rootEl) {
    if (rootEl?.dataset && rootEl.dataset.hydrated !== "true") rootEl.dataset.hydrated = "true";
  }
  function isOperationalAntiFlashHost(container, nextHtml) {
    if (!operationalHosts.has(container?.id)) return false;
    if (!container.closest('#view-wrapper > [id^="view-"]:not(#view-detail)')) return false;
    if (nextHtml === void 0) return true;
    return typeof nextHtml === "string" && nextHtml.length > 0 && !/class=["'][^"']*\bskeleton\b/.test(nextHtml);
  }
  return __toCommonJS(anti_flash_render_guard_exports);
})();
