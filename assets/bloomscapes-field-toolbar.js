/** @param {HTMLElement} farm Farm selector. @param {string} _view Calling workspace.
 * @param {HTMLElement} header Shared search row. @returns {void} Place the selector once. */
function placeBloomscapesFarmFilter(farm, _view, header = document.getElementById('global-header-search-row')) {
    if (farm && header && farm.parentElement !== header) header.appendChild(farm);
}

/** @param {HTMLElement} root Docks workspace. @param {HTMLElement} bar Inventory controls.
 * @returns {void} Retain the shared field bindings without adding header controls. */
function mountDocksPrimaryFilters(root, bar) {
    const host = root?.querySelector('[data-docks-excel-drawer]');
    if (!host || !bar) return;
    let primary = root.querySelector('[data-docks-primary-filters]');
    if (!primary) {
        primary = document.createElement('div');
        primary.dataset.docksPrimaryFilters = '';
        host.prepend(primary);
    }
    for (const key of ['commonname','contsize']) {
        const field = bar.querySelector('[data-field="' + key + '"]')?.closest('.inventory-excel-field');
        if (!field) continue;
        primary.querySelector('[data-primary-field="' + key + '"]')?.remove();
        field.dataset.primaryField = key;
        primary.appendChild(field);
    }
    placeBloomscapesFarmFilter(document.getElementById('bloomscapes-farm-selector')?.parentElement, 'docks');
}

/** @param {HTMLElement} stamp Sync label. @param {string} value Imported timestamp.
 * @returns {void} Show the local date and time. */
function renderHomeSyncTimestamp(stamp, value) {
    const date = new Date(value || '');
    if (!value || !Number.isFinite(date.getTime())) {
        stamp.textContent = 'Awaiting imported file data';
        return;
    }
    const lines = [date.toLocaleDateString('en-US', {month:'2-digit',day:'2-digit',year:'numeric'}),
        date.toLocaleTimeString('en-US', {hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true})];
    stamp.replaceChildren(...lines.map((text, index) => {
        const line = document.createElement('span');
        line.dataset.syncTimestampLine = String(index + 1);
        line.textContent = text;
        return line;
    }));
}
