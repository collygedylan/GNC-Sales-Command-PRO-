/** @param {HTMLSelectElement} select Dock status picker. @returns {void} Adds missing options. */
function mountDockStatusChoices(select) {
    if (!select || select.options.length > 1) return;
    const dispatch = ['Live Driver','Driver Waiting','Loading Now','Drop Trailer','Ready','Stage','Hold Trailer','Hold','Do Not Pull'];
    const statuses = [['Missing > 10','Missing more than 10'],['Missing < 5','Missing less than 5'],['Palletize','Palletize']];
    for (const [value,label] of [...statuses,...dispatch.map(value => [value,value])]) {
        select.add(new Option(label,value));
    }
}

/** @param {Element} container Results. @param {HTMLElement} crumb Breadcrumb. @param {boolean} awaitingProgress Check item status. @returns {void} Shows the empty state. */
function showEmptyBloomscapesDockBrowse(container, crumb, awaitingProgress) {
    const missing = [
        dockTeamSchemaReady === false ? 'shared Trip status' : '',
        awaitingProgress && dockItemSchemaReady === false ? 'Dock item status' : ''
    ].filter(Boolean);
    const message = missing.length ? `${missing.join(' and ')} unavailable. Refresh after the current release finishes deploying.` : 'No dock items found.';
    setContainerHtml(container,`<div class="p-8 text-center text-gray-400">${message}</div>`);
    setContainerUiState(container,'empty');
    crumb.innerText = missing.length ? 'Dock Setup Required' : 'No Results';
}
