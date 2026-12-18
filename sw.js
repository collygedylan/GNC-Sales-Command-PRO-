// AgData source commit: cc4a4d93df5c094ba9f472e222896363aec69580
const APP_SHELL_BUILD = 'AgData v3.1.214';
const APP_SHELL_RUNTIME_REVISION = 'cloud-relay-cache-r2';
const APP_ASSET_VERSION = '3.1.214';
importScripts('./assets/storage-request-guard.js?v=' + APP_ASSET_VERSION);
importScripts('./assets/service-worker-url.js?v=' + APP_ASSET_VERSION);
importScripts('./assets/bloomscapes-radio-worker.js?v=' + APP_ASSET_VERSION);
importScripts('./src/core/live-shell-worker.js?v=' + APP_ASSET_VERSION);
const { installCurrentShell, fetchWithTimeout, handleShellResourceRequest, releaseDescriptorUrl,
  broadcastShellVersion, retireUnusedShellGenerations, activateBannerCheckpoint, prepareCurrentShellActivation } = self.GncLiveShellWorker;
const APP_SHELL_QUERY_PARAM = 'shellv';
const APP_SHELL_URL = './index.html?shellv=' + encodeURIComponent(APP_SHELL_BUILD);
const INSTALL_ASSET_TIMEOUT_MS = 8500;
const CACHE_VERSION = 'agdata-v3.1.214';
const CACHE_RUNTIME_REVISION = 'cc4a4d93df5c094ba9f472e222896363aec69580';
const CACHE_NAME = CACHE_VERSION + '-reclass-cleanup-' + CACHE_RUNTIME_REVISION;
const SHELL_FETCH_TIMEOUT_MS = 1200;
const IMAGE_CACHE_NAME = 'agdata-photo-cache-v1';
let runtimeImageCacheQueue = Promise.resolve();
const IMAGE_CACHE_METADATA_NAME = 'ag-data-runtime-image-metadata-v2';
const IMAGE_CACHE_METADATA_URL = './__gnc_image_cache_metadata__';
const IMAGE_CACHE_MAX_ENTRIES = 500;
const IMAGE_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const IMAGE_CACHE_MAX_BYTES = 100 * 1024 * 1024;
const OPAQUE_IMAGE_ESTIMATED_BYTES = 2 * 1024 * 1024;
// BEGIN GENERATED BRANDING ASSETS
// Derived from assets/branding/catalog.json by scripts/branding-assets.mjs.
const BRANDING_LEGACY_ALIASES = Object.freeze({
  "./ag-data-solutions-icon-v20260708023-32.png": "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./ag-data-solutions-icon-v2026080923-32.png": "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./ag-data-solutions-icon-v2026080925-32.png": "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./ag-data-solutions-icon-v20260708023-180.png": "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./ag-data-solutions-icon-v2026080923-180.png": "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./ag-data-solutions-icon-v2026080925-180.png": "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./ag-data-solutions-icon-v20260708023-192.png": "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./ag-data-solutions-icon-v2026080923-192.png": "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./ag-data-solutions-icon-v2026080925-192.png": "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./ag-data-solutions-icon-v20260708023-512.png": "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./ag-data-solutions-icon-v2026080923-512.png": "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./ag-data-solutions-icon-v2026080925-512.png": "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./ag-data-solutions-logo-v2026080923.png": "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./ag-data-solutions-logo-v2026080925.png": "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./ag-data-solutions-logo.png": "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./ag-data-solutions-logo-v2026090503-224.webp": "./assets/branding/ag-data-solutions-logo-v2026090503-224.webp",
  "./ag-data-solutions-logo-v2026090503-448.webp": "./assets/branding/ag-data-solutions-logo-v2026090503-448.webp",
  "./ag-data-solutions-splash-v202607141237.png": "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./ag-data-solutions-splash-v2026080923.png": "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./ag-data-solutions-splash-v2026080925.png": "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./ag-data-solutions-splash-v2026081615.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081701.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081702.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081703.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081704.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081705.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081706.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081707.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081708.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png",
  "./ag-data-solutions-splash-v2026081709.png": "./assets/branding/ag-data-solutions-splash-v2026081709.png"
});
const BRANDING_CANONICAL_ASSETS = Object.freeze([
  "./assets/branding/ag-data-solutions-icon-v2026080925-32.png",
  "./assets/branding/ag-data-solutions-icon-v2026080925-180.png",
  "./assets/branding/ag-data-solutions-icon-v2026080925-192.png",
  "./assets/branding/ag-data-solutions-icon-v2026080925-512.png",
  "./assets/branding/ag-data-solutions-logo-v2026080925.png",
  "./assets/branding/ag-data-solutions-logo-v2026090503-224.webp",
  "./assets/branding/ag-data-solutions-logo-v2026090503-448.webp",
  "./assets/branding/ag-data-solutions-splash-v2026080925.png",
  "./assets/branding/ag-data-solutions-splash-v2026081709.png"
]);
// END GENERATED BRANDING ASSETS
const DEFERRED_VIEW_ASSETS = /* release-generated */ [
  "./assets/bunch-note-cards.css",
  "./assets/bunch-note-chunks/CardBoard-YFEHSIHX.js",
  "./assets/bunch-note-chunks/StructuredBunchNote-CWKBSZD5.js",
  "./assets/bunch-note-chunks/chunk-JQXRNT4Y.js",
  "./assets/bunch-note-structured.js",
  "./assets/bunch-note.css",
  "./assets/bunch-queue-shell.js",
  "./assets/bunch-queue.css",
  "./assets/bunch-queue.js",
  "./assets/field-counting-chunks/FieldCountingView-WQKVCJUQ.js",
  "./assets/field-counting-chunks/chunk-4U4VUOO3.js",
  "./assets/field-counting.css",
  "./assets/field-counting.js",
  "./assets/historical-requests-chunks/HistoricalRequestsView-E5CDSZVS.js",
  "./assets/historical-requests-chunks/chunk-7PJI7SCR.js",
  "./assets/historical-requests.css",
  "./assets/historical-requests.js",
  "./assets/report-pages-live.js",
  "./assets/report-pages.js"
];
const STATIC_ASSETS = [
  "./assets/bloomscapes-radio-worker.js",
  "./",
  "./index.html",
  "./assets/app-shell-prepaint.css",
  "./assets/ph-qr-workflow.min.js", "./assets/ph-water-visibility.js",
  "./assets/ph-block-water.js", "./assets/ph-production-water.js", "./assets/ph-shipping-view.js",
  "./assets/location-code.js",
  "./assets/bunch-note.js",
  "./assets/bunch-queue-shell.js",
  "./assets/sales-workspace.js",
  "./assets/mobile-workspace.js",
  "./assets/navigation-preferences.js",
  "./assets/user-access-control.js",
  "./assets/bunch-note.css",
  "./assets/bunch-queue.css",
  "./assets/bunch-note-cards.css",
  "./assets/sales-workspace.css",
  "./assets/mobile-workspace.css",
  "./assets/navigation-preferences.css",
  "./assets/user-access-control.css",
  "./assets/theme-tokens.css",
  "./assets/live-tailwind-v2026082010.min.css",
  "./assets/vendor/phosphor/regular/style.css",
  "./assets/vendor/phosphor/bold/style.css",
  "./assets/vendor/phosphor/duotone/style.css",
  "./assets/vendor/phosphor/fill/style.css",
  "./assets/vendor/phosphor/light/style.css",
  "./assets/app-lifecycle.js",
  "./assets/live-app-update.js", "./assets/app-update-state.js",
  "./assets/app-update-restore.js", "./assets/cold-operational-display.js",
  "./assets/app-shell-style-01.css",
  "./assets/app-shell-style-02.css",
  "./assets/app-shell-style-03.css",
  "./assets/app-shell-style-04.css",
  "./assets/app-shell-style-05.css",
  "./assets/app-shell-style-06.css",
  "./assets/app-shell-style-07.css",
  "./assets/app-shell-style-08.css",
  "./assets/app-shell-style-09.css",
  "./assets/ops-precision-pilot.css",
  "./assets/production-schedule.css",
  "./assets/app-shell-style-10.css",
  "./assets/app-shell-style-11.css",
  "./assets/app-shell-style-12.css",
  "./assets/app-shell-style-13.css",
  "./assets/app-shell-style-14.css",
  "./assets/app-styles.css", "./assets/av-mobile-toolbar.css",
  "./assets/app-shell-style-15.css",
  "./assets/app-shell-style-16.css",
  "./assets/vendor/supabase-browser-2.112.3.min.js",
  "./assets/drive-demand-detail.js",
  "./assets/inventory-list-contract.js",
  "./assets/inventory-card-window.js",
  "./assets/chunk-render-pacing.js",
  "./assets/suspend-tag-page.js",
  "./assets/drive-common-name-preparation.js",
  "./assets/queue-inventory-hydration.js",
  "./assets/login-network-trace.js",
  "./assets/agdata-kernel.js",
  "./assets/storage-request-guard.js",
  "./assets/watchdog-surface-observer.js", "./assets/watchdog-local-diagnostics.js", "./assets/runtime-watchdog.js",
  "./assets/live-sync-registry.js",
  "./assets/manager-source-live-events.js",
  "./assets/customer-mapping-live-events.js",
  "./assets/live-sync-adapters.js",
  "./assets/live-sync-coordinator.js",
  "./assets/av-derived-rows.js",
  "./assets/bounded-snapshot-cache.js",
  "./assets/stable-view-dom.js",
  "./assets/company-directory-cache.js",
  "./assets/manager-table-management.js",
  "./assets/queue-completion-state.js",
  "./assets/request-submission.js",
  "./assets/ops-precision-pilot.js",
  "./assets/production-schedule.js",
  "./assets/eval-reports-engine.js",
  "./assets/report-pages-live.js",
  "./assets/photo-history-v2026090401.js",
  "./assets/runtime-watchdog-panel.js",
  "./assets/bloom-runtime-functions.js",
    "./assets/row-workflow-functions.js",
    "./assets/suspend-exact-owner.js",
    "./assets/manager-table-workspace.js", "./assets/manager-tab-routing.js", "./assets/bloomscapes-workflows.js", "./assets/bloomscapes-operations.js", "./assets/bloomscapes-photo-evidence.js", "./assets/bloomscapes-architecture.js", "./assets/manager-module-render.js", "./assets/app-filter-capture.js", "./assets/app-filter-restore.js",
    "./assets/manager-table-layout.js",
    "./assets/login-continuity.js", "./assets/request-folder-choice.js", "./assets/inventory-share-text.js", "./assets/header-excel-export.js",
    "./assets/av-filter-rail.js",
    "./assets/av-filter-markup.js", "./assets/deferred-card-photo-queue.js",
    "./assets/eval-report2-controls.js", "./assets/eval-report2-overview.js", "./assets/bloom-cart-persistence.js", "./assets/bloom-cart-actions.js", "./assets/bloom-inventory-project.js",
    "./assets/manager-workspace.css",
    "./assets/public-photo-share.js", "./assets/access-display-cache.js", "./assets/navigation-visibility.js", "./assets/navigation-routing.js",
    "./assets/operational-rpc-retry.js", "./assets/rpc-recovery-domain.js", "./assets/canonical-row-unlock.js",
    "./assets/app-api-transport.js", "./assets/bloomscapes-user-access-transport.js", "./assets/detail-photo-attachments.js",
    "./assets/reclass-move-outbox.js",
    "./assets/reclass-move-worksheet.js", "./assets/reclass-move-command.js",
    "./assets/reclass-access-policy.js", "./assets/reclass-modal-open.js", "./assets/reclass-preflight.js", "./assets/reclass-submission.js",
    "./assets/erp-manual-continuation.js", "./assets/erp-foreground-wakelock.js", "./assets/erp-foreground-recovery.js",
    "./assets/request-live-rows.js",
    "./assets/request-photo-gallery-read.js", "./assets/request-photo-gallery-modal.js", "./assets/request-photo-gallery-deep-link.js",
    "./assets/suspend-planstart-domain.js",
    "./assets/suspend-receipt-domain.js",
    "./assets/suspend-detail-save-domain.js",
    "./assets/body-prepaint-theme.js",
    "./src/core/env-config.js", "./src/ui/av-photo-viewer.css", "./src/ui/bloomscapes-admin-directory.css", "./assets/preboot-recovery.js",
    "./assets/service-worker-url.js",
  "./assets/app-runtime.js"
];
const SHELL_INSTALL_RECEIPT = './__agdata_shell_install_complete__';
const ASSETS_TO_CACHE = [
  './assets/agmetric-early-viewport.js',
  './assets/agmetric-que-shell.js',
  './assets/agmetric-shear-list.css',
  './assets/agmetric-crop-reports.css',
  './assets/agmetric-home-grid.css',
  './assets/agmetric-home-grid.js',
  './assets/agmetric-anti-flash.css',
  './assets/agmetric-anti-flash.js',
  './assets/prod-shadow-transport.js',
  './assets/drive-custom-reports.js',
  './assets/drive-custom-reports.css',
  './assets/ml-trends-panel.js',
  './assets/ml-trends-panel.css',
  './assets/agmetric-detail-notes.js',
  './assets/agmetric-account-enrollment.js',
  './assets/historical-requests-chunks/HistoricalRequestsView-TUJ3747Z.js',
  './assets/historical-requests-chunks/chunk-7PJI7SCR.js',
  './services/bunch-note-pdf.mjs',
  ...STATIC_ASSETS,
  ...["./assets/photo-workflow-controls.css?v=3.1.214","./assets/bloomscapes-workflows.css?v=3.1.214","./assets/bloomscapes-cards.css?v=3.1.214","./assets/drive-reports-v2.css?v=3.1.214","./assets/bloomscapes-handheld.css?v=3.1.214","./assets/bloomscapes-timecards.css?v=3.1.214","./assets/bloomscapes-work-studio.css?v=3.1.214","./assets/field-work-consolidation.css?v=3.1.214","./assets/bloomscapes-load-maximizer.css?v=3.1.214","./assets/bloomscapes-flyer-designer.css?v=3.1.214","./assets/bloomscapes-flyer-history.css?v=3.1.214","./assets/battery-mobile.css?v=3.1.214","./assets/preboot-recovery.js?v=3.1.214","./assets/location-code.js?v=3.1.214","./assets/bunch-note.js?v=3.1.214","./assets/bunch-queue-shell.js?v=3.1.214","./assets/sales-workspace.js?v=3.1.214","./assets/mobile-workspace.js?v=3.1.214","./assets/navigation-preferences.js?v=3.1.214","./assets/access-matrix-policy.js?v=3.1.214","./assets/consolidation-cpb-access.js?v=3.1.214","./assets/bloomscapes-consolidation-lookups.js?v=3.1.214","./assets/bloomscapes-cpb-grid.js?v=3.1.214","./assets/bloomscapes-table-management-consolidation.js?v=3.1.214","./assets/user-access-control.js?v=3.1.214","./assets/bunch-note.css?v=3.1.214","./assets/bunch-queue.css?v=3.1.214","./assets/bunch-note-cards.css?v=3.1.214","./assets/sales-workspace.css?v=3.1.214","./assets/mobile-workspace.css?v=3.1.214","./assets/navigation-preferences.css?v=3.1.214","./assets/user-access-control.css?v=3.1.214","./assets/theme-tokens.css?v=3.1.214","./assets/live-tailwind-v2026082010.min.css?v=3.1.214","./assets/vendor/phosphor/regular/style.css?v=3.1.214","./assets/vendor/phosphor/bold/style.css?v=3.1.214","./assets/vendor/phosphor/duotone/style.css?v=3.1.214","./assets/vendor/phosphor/fill/style.css?v=3.1.214","./assets/vendor/phosphor/light/style.css?v=3.1.214","./assets/battery-live-sync-governor.js?v=3.1.214","./assets/live-app-update.js?v=3.1.214","./assets/live-app-styles-base-v2026090503.css?v=3.1.214","./assets/ops-precision-pilot.css?v=3.1.214","./assets/production-schedule.css?v=3.1.214","./assets/live-app-styles-authority-v2026090503.css?v=3.1.214","./assets/app-styles.css?v=3.1.214","./assets/smart-sales-workspace.css?v=3.1.214","./assets/home-weather-widget.css?v=3.1.214","./assets/av-mobile-toolbar.css?v=3.1.214","./assets/manager-workspace.css?v=3.1.214","./assets/assigned-items.css?v=3.1.214","./assets/app-shell-style-16.css?v=3.1.214","./assets/erp-sync-progress.css?v=3.1.214","./assets/editable-input-contrast.css?v=3.1.214","./assets/search-safe-area.css?v=3.1.214","./assets/request-detail-reference.css?v=3.1.214","./assets/bloomscapes-home-tiles.css?v=3.1.214","./assets/bloom-picker-actions.css?v=3.1.214","./assets/bloomscapes-business-areas.css?v=3.1.214","./assets/drive-native-report-layout.css?v=3.1.214","./assets/body-prepaint-theme.js?v=3.1.214","./assets/vendor/supabase-browser-2.112.3.min.js?v=3.1.214","./assets/drive-demand-detail.js?v=3.1.214","./assets/inventory-list-contract.js?v=3.1.214","./assets/inventory-card-window.js?v=3.1.214","./assets/chunk-render-pacing.js?v=3.1.214","./assets/suspend-tag-page.js?v=3.1.214","./assets/suspend-fulfillment-model.js?v=3.1.214","./assets/suspend-fulfillment-command.js?v=3.1.214","./assets/suspend-fulfillment-dialog.js?v=3.1.214","./assets/queue-inventory-hydration.js?v=3.1.214","./assets/login-network-trace.js?v=3.1.214","./assets/smart-hold-intelligence.js?v=3.1.214","./assets/agdata-kernel.js?v=3.1.214","./assets/storage-request-guard.js?v=3.1.214","./assets/watchdog-surface-observer.js?v=3.1.214","./assets/watchdog-queue-controls.js?v=3.1.214","./assets/preboot-health.js?v=3.1.214","./assets/watchdog-local-diagnostics.js?v=3.1.214","./assets/runtime-watchdog.js?v=3.1.214","./assets/live-sync-registry.js?v=3.1.214","./assets/manager-source-live-events.js?v=3.1.214","./assets/customer-mapping-live-events.js?v=3.1.214","./assets/live-sync-adapters.js?v=3.1.214","./assets/live-sync-coordinator.js?v=3.1.214","./assets/inventory-hydration-recovery.js?v=3.1.214","./assets/av-derived-rows.js?v=3.1.214","./assets/bounded-snapshot-cache.js?v=3.1.214","./assets/stable-view-dom.js?v=3.1.214","./assets/company-directory-cache.js?v=3.1.214","./assets/nursery-command-tables.css?v=3.1.214","./assets/nursery-command-model.js?v=3.1.214","./assets/nursery-command-tables.js?v=3.1.214","./assets/manager-table-management.js?v=3.1.214","./assets/queue-completion-state.js?v=3.1.214","./assets/request-submission.js?v=3.1.214","./assets/ops-precision-pilot.js?v=3.1.214","./assets/production-schedule.js?v=3.1.214","./assets/eval-reports-engine.js?v=3.1.214","./assets/report-pages-live.js?v=3.1.214","./assets/photo-history-v2026090401.js?v=3.1.214","./assets/runtime-watchdog-panel.js?v=3.1.214","./assets/erp-foreground-wakelock.js?v=3.1.214","./assets/ph-qr-workflow.min.js?v=3.1.214","./assets/ph-water-visibility.js?v=3.1.214","./assets/ph-block-water.js?v=3.1.214","./assets/ph-production-water.js?v=3.1.214","./assets/bloomscapes-notification-links.js?v=3.1.214"],
  ...DEFERRED_VIEW_ASSETS,
  './assets/bunch-queue-shell.js?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/bunch-queue.js?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/bunch-queue.css?v=' + encodeURIComponent(APP_SHELL_BUILD),
  APP_SHELL_URL,
  './manifest.json',
  './assets/theme-tokens.css?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/ops-precision-pilot.js',
  './assets/production-schedule.css?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/production-schedule.js?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/eval-reports-engine.js',
  './assets/photo-history-v2026090401.js',
  './assets/drive-demand-detail.js',
  './assets/login-network-trace.js?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/navigation-preferences.js?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/live-sync-registry.js',
  './assets/live-sync-adapters.js',
  './assets/agdata-kernel.js',
  './assets/bloom-runtime-functions.js',
  './assets/app-shell-style-16.css',
  './assets/app-shell-prepaint.css',
  './assets/inventory-hydration-recovery.js',
  './assets/request-submission.js',
  './assets/request-sales-impact.js',
  './assets/inventory-list-contract.js',
  './assets/chunk-render-pacing.js',
  './assets/suspend-tag-page.js',
  './assets/queue-inventory-hydration.js',
  './assets/av-derived-rows.js',
  './assets/bounded-snapshot-cache.js',
  './assets/snapshot-cache-worker.js',
  './assets/live-tailwind-v2026082010.min.css',
  './assets/live-app-runtime-v2026082010.min.js?v=' + encodeURIComponent(APP_SHELL_BUILD),
  './assets/runtime-watchdog-panel.js',
  './assets/live-app-styles-base-v2026090503.css',
  './assets/live-app-styles-authority-v2026090503.css',
  './assets/image-optimize-worker-v2026090401.js?v=' + APP_ASSET_VERSION,
  './assets/vendor/supabase-browser-2.112.3.min.js',
  './assets/vendor/fabric-6.7.1.min.mjs',
  './assets/vendor/phosphor/regular/style.css',
  './assets/vendor/phosphor/regular/Phosphor.woff2',
  './assets/vendor/phosphor/bold/style.css',
  './assets/vendor/phosphor/bold/Phosphor-Bold.woff2',
  './assets/vendor/phosphor/duotone/style.css',
  './assets/vendor/phosphor/duotone/Phosphor-Duotone.woff2',
  './assets/vendor/phosphor/fill/style.css',
  './assets/vendor/phosphor/fill/Phosphor-Fill.woff2',
  './assets/vendor/phosphor/light/style.css',
  './assets/vendor/phosphor/light/Phosphor-Light.woff2',
  ...BRANDING_CANONICAL_ASSETS
].map((asset) => {
  if (!/\.(?:css|js|mjs)(?:\?|$)/i.test(asset)) return asset;
  const revision = new URL(asset, 'https://cache.invalid/').searchParams.get('v') || '';
  const version = revision.startsWith(APP_ASSET_VERSION + '.') ? revision : APP_ASSET_VERSION;
  return asset.split('?')[0] + '?v=' + version + '&rev=cc4a4d93df5c094ba9f472e222896363aec69580';
});
const RUNTIME_CACHE_EXTENSION_REGEX = /\.(?:css|js|mjs|json|png|jpg|jpeg|webp|svg|ico|woff2?)$/i;
const CONTENT_VERSION_REGEX = /(?:[._-](?:v?20\d{6,}|[a-f0-9]{8,})[._-]|\/assets\/vendor\/)/i;
const PRIVATE_NETWORK_PATH_REGEX = /\/(?:auth\/v1|rest\/v1|functions\/v1|storage\/v1\/object\/sign)(?:\/|$)/i;
function normalizeShellBuild(value = '') {
  return String(value || '').trim();
}
function buildShellUrl(build = '') {
  const safeBuild = normalizeShellBuild(build) || APP_SHELL_BUILD;
  return './index.html?' + APP_SHELL_QUERY_PARAM + '=' + encodeURIComponent(safeBuild);
}
function isIndependentAppUrl(value) {
  const url = getRequestUrl(value);
  const scope = getRequestUrl(self.registration.scope);
  if (!url || !scope || url.origin !== scope.origin) return false;
  const appPath = new URL('v2/', scope).pathname;
  return url.pathname === appPath.slice(0, -1) || url.pathname.startsWith(appPath);
}
function isIndependentAppRequest(request) {
  return isIndependentAppUrl(request) || Boolean(request && request.referrer && isIndependentAppUrl(request.referrer));
}
function isRetiredRootCacheName(name) {
  // Only shell generations retire; permanent photo caches and user stores survive.
  return name !== CACHE_NAME && !/(?:photo|image)/i.test(name)
    && /^(?:agdata-(?:v\d|shell-)|ag-data-v4\.3-rebuild-)/.test(name);
}
async function matchRootCache(request, options) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const current = await cache.match(request, options);
    if (current) return current;
    for (const name of (await caches.keys()).filter(name => isRetiredRootCacheName(name) && /^(?:agdata-(?:v|shell-)|ag-data-v4\.3-rebuild-)/.test(name)).reverse()) {
      const previous = await caches.open(name);
      const response = await previous.match(request, options);
      if (response) return response;
    }
    return undefined;
  } catch (error) {
    return undefined;
  }
}
function getRequestedShellBuild(request) {
  const requestUrl = getRequestUrl(request);
  if (!requestUrl) return '';
  return normalizeShellBuild(requestUrl.searchParams.get(APP_SHELL_QUERY_PARAM) || '');
}
async function hasCompleteShellInstall() {
  const cache = await caches.open(CACHE_NAME);
  const receipt = await cache.match(SHELL_INSTALL_RECEIPT);
  if (receipt?.status !== 200 || await receipt.text() !== APP_SHELL_BUILD) return false;
  const responses = await Promise.all([...new Set(ASSETS_TO_CACHE)].map(asset => cache.match(asset)));
  return responses.every(response => response && response.status === 200);
}
function getAbsoluteAssetUrl(asset = '') {
  try {
    return new URL(String(asset || ''), self.registration.scope).href;
  } catch (error) {
    return '';
  }
}
function getBrandingCanonicalUrl(requestOrUrl = null) {
  const requestUrl = getRequestUrl(requestOrUrl);
  const scopeUrl = getRequestUrl(self.registration.scope);
  if (!requestUrl || !scopeUrl || requestUrl.origin !== scopeUrl.origin
    || requestUrl.search || requestUrl.hash || !requestUrl.pathname.startsWith(scopeUrl.pathname)) return null;
  const relativePath = './' + requestUrl.pathname.slice(scopeUrl.pathname.length);
  const canonicalPath = BRANDING_LEGACY_ALIASES[relativePath];
  if (typeof canonicalPath !== 'string' || !canonicalPath.startsWith('./assets/branding/')) return null;
  try {
    const canonicalUrl = new URL(canonicalPath, scopeUrl);
    if (canonicalUrl.origin !== scopeUrl.origin
      || !canonicalUrl.pathname.startsWith(new URL('./assets/branding/', scopeUrl).pathname)) return null;
    return canonicalUrl;
  } catch (error) {
    return null;
  }
}

async function handleBrandingAliasRequest(canonicalUrl) {
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  const cached = cache ? await cache.match(canonicalUrl.href).catch(() => null) : null;
  if (cached) return cached;
  try {
    const response = await fetch(canonicalUrl.href, { cache: 'no-store', credentials: 'same-origin' });
    if (cache && response && response.status === 200
      && (!response.url || new URL(response.url).href === canonicalUrl.href)) {
      await cache.put(canonicalUrl.href, response.clone()).catch(() => {});
    }
    return response || Response.error();
  } catch (error) {
    return Response.error();
  }
}

function isPrecachedRuntimeAssetUrl(url = null) {
  if (!url) return false;
  const href = typeof url === 'string' ? url : url.href;
  if (!href) return false;
  return ASSETS_TO_CACHE.some((asset) => getAbsoluteAssetUrl(asset) === href);
}

function shouldRuntimeCacheRequest(request, response) {
  if (!request || !response || response.status !== 200) return false;
  if (isIndependentAppRequest(request)) return false;
  const requestUrl = getRequestUrl(request);
  if (!requestUrl) return false;
  if (requestUrl.origin !== self.location.origin) return isPrecachedRuntimeAssetUrl(requestUrl);
  if (/\/index\.html$/i.test(requestUrl.pathname)) return false;
  return RUNTIME_CACHE_EXTENSION_REGEX.test(requestUrl.pathname);
}

function shouldBypassServiceWorkerCache(request) {
  const requestUrl = getRequestUrl(request);
  if (!requestUrl) return true;
  if (isIndependentAppRequest(request)) return true;
  // AURA is loaded only after a verified authorized session. Never persist its modules
  // in the shared origin's service-worker cache on devices with multiple users.
  if (/\/(?:services\/(?:auraVoiceService|auraConversation|auraGeminiSpeech)|utils\/(?:auraIntentParser|auraLingo)|components\/common\/(?:auraVoiceWidget|auraQueryPanel)|src\/ui\/aura-widget\/[a-z-]+)\.js$/i.test(requestUrl.pathname)) return true;
  if (/\/assets\/aura-voice\.js$/i.test(requestUrl.pathname)) return true;
  if (/\/assets\/alpha-command-center\.(?:js|css)$/i.test(requestUrl.pathname)) return true;
  if (requestUrl.origin !== self.location.origin && PRIVATE_NETWORK_PATH_REGEX.test(requestUrl.pathname)) return true;
  if (PRIVATE_NETWORK_PATH_REGEX.test(requestUrl.pathname)) return true;
  if (/\btoken=|\bsignature=|\bsigned=/i.test(requestUrl.search)) return true;
  return false;
}

async function readImageCacheMetadata() {
  try {
    const cache = await caches.open(IMAGE_CACHE_METADATA_NAME);
    const response = await cache.match(IMAGE_CACHE_METADATA_URL);
    const value = response ? await response.json() : null;
    return value && typeof value === 'object' && value.entries ? value : { entries: {} };
  } catch (error) {
    return { entries: {} };
  }
}

async function writeImageCacheMetadata(metadata) {
  try {
    const cache = await caches.open(IMAGE_CACHE_METADATA_NAME);
    await cache.put(IMAGE_CACHE_METADATA_URL, new Response(JSON.stringify(metadata), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    }));
  } catch (error) {}
}

function isRuntimeImageRequest(request) {
  const requestUrl = getRequestUrl(request);
  if (!requestUrl) return false;
  if (request && request.destination === 'image') return true;
  if (/\.(?:png|jpg|jpeg|webp|gif|avif|svg)(?:$|[?#])/i.test(requestUrl.href)) return true;
  if (/\/storage\/v1\/(?:render\/image|object)\/public\//i.test(requestUrl.pathname)) return true;
  if (/drive\.google\.com$/i.test(requestUrl.hostname) && /\/(?:thumbnail|uc)$/i.test(requestUrl.pathname)) return true;
  if (/googleusercontent\.com$/i.test(requestUrl.hostname)) return true;
  return false;
}

async function pruneRuntimeImageCache(cache, metadata = null) {
  if (!cache) return;
  try {
    const keys = await cache.keys();
    const safeMetadata = metadata || await readImageCacheMetadata();
    const now = Date.now();
    const entries = keys.map((key) => {
      const stored = safeMetadata.entries[key.url] || {};
      return {
        key,
        url: key.url,
        cachedAt: Number(stored.cachedAt || 0),
        size: Math.max(0, Number(stored.size || OPAQUE_IMAGE_ESTIMATED_BYTES))
      };
    }).sort((a, b) => a.cachedAt - b.cachedAt);
    let totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
    let totalEntries = entries.length;
    for (const entry of entries) {
      const expired = !entry.cachedAt || now - entry.cachedAt > IMAGE_CACHE_MAX_AGE_MS;
      const overflowing = totalEntries > IMAGE_CACHE_MAX_ENTRIES || totalBytes > IMAGE_CACHE_MAX_BYTES;
      if (!expired && !overflowing) continue;
      await cache.delete(entry.key).catch(() => false);
      delete safeMetadata.entries[entry.url];
      totalEntries -= 1;
      totalBytes -= entry.size;
    }
    await writeImageCacheMetadata(safeMetadata);
  } catch (error) {}
}

function normalizeStoragePhotoRequest(request) {
  const url = new URL(request.url);
  if (!/\/storage\/v1\/(?:render\/image|object)\/public\//i.test(url.pathname)) return request;
  url.pathname = url.pathname.replace(/\/storage\/v1\/render\/image\/public\//, '/storage/v1/object/public/');
  ['width', 'height', 'resize', 'quality', 'format'].forEach(key => url.searchParams.delete(key));
  return new Request(url.href, { method: 'GET', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
}
async function handleRuntimeImageRequest(event) {
  const request = normalizeStoragePhotoRequest(event.request);
  if (shouldBypassServiceWorkerCache(request)) return fetch(request);
  const imageCache = await caches.open(IMAGE_CACHE_NAME).catch(() => null);
  const cachedResponse = imageCache ? await imageCache.match(request, { ignoreVary: true }).catch(() => null) : null;
  const response = cachedResponse || await AgDataStorageGuard.fetchOnce(request).catch(() => null);
  if (!cachedResponse && response && [400, 404].includes(response.status) && AgDataStorageGuard.isPublicStorage(request.url)) {
    event.waitUntil(self.clients.matchAll().then(clients => {
      for (const client of clients) client.postMessage({ type: 'AGDATA_STORAGE_FAILURE', url: request.url, status: response.status });
    }));
  }
  if (response && (response.ok || response.type === 'opaque')) {
    const copy = response.clone();
    // Serialize metadata/touches so overlapping photos cannot lose LRU updates or exceed the cap.
    runtimeImageCacheQueue = runtimeImageCacheQueue.catch(() => {}).then(async () => {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      const metadata = await readImageCacheMetadata();
      const contentLength = Number(response.headers.get('content-length') || 0);
      metadata.entries[request.url] = { cachedAt: Date.now(), size: contentLength || (response.type === 'opaque' ? OPAQUE_IMAGE_ESTIMATED_BYTES : 0) };
      if (!cachedResponse) await cache.put(request, copy);
      await pruneRuntimeImageCache(cache, metadata);
    }).catch(() => {});
    event.waitUntil(runtimeImageCacheQueue);
  }
  return response || matchRootCache(request).then(fallback => fallback || Response.error());
}

async function navigateInactiveClientToCurrentShell(clientId = '', reason = 'inactive-shell-update') {
  const safeClientId = String(clientId || '').trim();
  if (!safeClientId) return false;
  try {
    const client = await self.clients.get(safeClientId);
    if (!client || typeof client.postMessage !== 'function') return false;
    if (client.visibilityState !== 'hidden' && client.focused !== false) return false;
    const clientUrl = getRequestUrl(client.url);
    if (!isProductionShellUrl(clientUrl)) return false;
    if (clientUrl && clientUrl.searchParams.get('shellr') === APP_SHELL_RUNTIME_REVISION) return false;
    if (clientUrl.searchParams.get(APP_SHELL_QUERY_PARAM) === APP_SHELL_BUILD) return false;
    client.postMessage({ type: 'GNC_SHELL_VERSION', build: APP_SHELL_BUILD, reason });
    return true;
  } catch {
    return false;
  }
}

async function navigateClientToForcedUpgrade(client, reportedBuild = '') {
  if (!client || !isProductionShellUrl(client.url)) return false;
  const build = reportedBuild || getRequestedShellBuild(client.url);
  const remoteVersion = APP_SHELL_BUILD;
  const localVersion = build;
  if (!(remoteVersion !== localVersion)) return false;
  // Activation follows the complete install receipt. Legacy clients may ignore messages.
  try { client.postMessage({ type: 'GNC_SHELL_VERSION', build: APP_SHELL_BUILD, version: APP_SHELL_BUILD, shellUrl: APP_SHELL_URL }); return true; } catch { return false; }
}

const cameraCaptureClients = new Map();
const cameraCaptureBlocked = clientId => Number(cameraCaptureClients.get(clientId)) > Date.now();
self.addEventListener('install', (event) => {
  event.waitUntil(installCurrentShell());
});
self.addEventListener('activate', (event) => {
  event.waitUntil(prepareCurrentShellActivation().then(complete => {
    if (!complete) return false;
    return self.clients.claim()
      .then(() => broadcastShellVersion('GNC_SHELL_ACTIVATED'))
      .then(() => retireUnusedShellGenerations());
  }));
});
self.addEventListener('message', (event) => {
  const data = event && event.data ? event.data : {};
  if (!data || typeof data !== 'object') return;
  if (!event.source || !isProductionShellUrl(event.source.url)) return;
  if (data.type === 'GNC_TAKE_SUSPEND_ACTION') { consumeSuspendNotificationAction(event); return; }
  if (data.type === 'GNC_SHELL_READY' && data.build === APP_SHELL_BUILD) {
    event.waitUntil(retireUnusedShellGenerations());
    return;
  }
  if (data.type === 'GNC_GET_SHELL_VERSION' && data.version && data.version !== APP_SHELL_BUILD
      && /^AgData v\d+\.\d+\.\d+$/.test(String(data.version))) {
    event.waitUntil(hasCompleteShellInstall().then(complete => complete && navigateClientToForcedUpgrade(event.source, data.version)));
  }
  if (data.type === 'CAMERA_CAPTURE_STATE' && event.source?.id) {
    cameraCaptureClients.set(event.source.id,data.active === true ? Math.min(Number(data.until)||0,Date.now()+30*60_000) : 0);
    return;
  }
  if (data.type === 'SKIP_WAITING') {
    // Claiming a sibling does not navigate it or disturb its active camera work.
    event.waitUntil(activateBannerCheckpoint(data, () => cameraCaptureBlocked(event.source.id)));
    return;
  }
  if (data.type === 'GNC_GET_SHELL_VERSION') {
    try {
      event.source.postMessage({ type: 'GNC_SHELL_VERSION', build: APP_SHELL_BUILD, version: APP_SHELL_BUILD, shellUrl: APP_SHELL_URL });
    } catch {}
  }
});
/** @param {FetchEvent} event Scoped app resource. @returns {void} Dispatches the existing shell and asset owners. */
function handleProductionFetch(event) {
  if (isIndependentAppRequest(event.request)) return;
  const manifest = new URL('./manifest.json', self.registration.scope).href;
  const descriptor = releaseDescriptorUrl(event.request) || (event.request.url.split('?')[0] === manifest ? manifest : '');
  if (event.request.mode === 'navigate' && !descriptor && !isProductionShellUrl(event.request)) return;
  if (descriptor && event.clientId) event.waitUntil(navigateInactiveClientToCurrentShell(event.clientId, 'inactive-network-activity'));
  if (shouldBypassServiceWorkerCache(event.request)) return;
  if (isProductionShellUrl(event.request) || descriptor) {
    event.respondWith(handleShellResourceRequest(event, descriptor));
    return;
  }
  const brandingCanonicalUrl = getBrandingCanonicalUrl(event.request);
  if (brandingCanonicalUrl) {
    event.respondWith(handleBrandingAliasRequest(brandingCanonicalUrl));
    return;
  }
  if (isRuntimeImageRequest(event.request)) {
    event.respondWith(handleRuntimeImageRequest(event));
    return;
  }
  const worker = self.GncLiveShellWorker;
  event.respondWith(worker.isImmutableAssetRequest(event.request)
    ? worker.fetchImmutableAsset(event.request) : worker.fetchRuntimeResource(event));
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.keepalive) return;
  if (new URL(event.request.url).origin !== self.location.origin || isIndependentAppRequest(event.request)) return;
  if (event.request.mode === 'navigate') {
    handleProductionFetch(event);
    return;
  }
  if (shouldBypassServiceWorkerCache(event.request)) return;
  // Referrer policy can hide /v2 behind an origin-only referrer. Resolve the
  // actual client before starting any root cache reads/writes for its resources.
  event.respondWith((async () => {
    if (!await belongsToProductionShell(event.clientId)) return fetch(event.request);
    let response;
    handleProductionFetch({
      request: event.request,
      clientId: event.clientId,
      preloadResponse: event.preloadResponse,
      waitUntil: promise => event.waitUntil(promise),
      respondWith: promise => { response = promise; }
    });
    return response || fetch(event.request);
  })());
});
// Only a real notificationclick creates an action; consume once through a same-origin client without storing credentials.
function consumeSuspendNotificationAction(event) {
  if (event.data?.type !== 'GNC_TAKE_SUSPEND_ACTION' || !event.ports?.[0]) return;
  event.waitUntil((async () => {
    let decision = '';
    const client = event.source?.id ? await clients.get(event.source.id) : null;
    const id = String(event.data.approvalId || '');
    if (client && isProductionShellUrl(client.url) && /^[0-9a-f-]{36}$/i.test(id)) {
      const cache = await caches.open('gnc-suspend-notification-actions');
      const key = new URL('./__suspend_action/' + id, self.registration.scope).href;
      const response = await cache.match(key);
      if (response) {
        await cache.delete(key);
        const saved = await response.json();
        if (saved.expiresAt > Date.now() && ['approve','deny'].includes(saved.decision)) decision = saved.decision;
      }
    }
    event.ports[0].postMessage({ decision });
  })());
}
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => Promise.all(clientList.map((client) => {
      if (!client || !isProductionShellUrl(client.url)) return Promise.resolve();
      try { return client.postMessage({ type: 'GNC_RESUBSCRIBE_PUSH' }); } catch (error) { return Promise.resolve(); }
    })))
  );
});
