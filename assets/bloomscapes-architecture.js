const BLOOMSCAPES_ARCHITECTURE_TAB = 'bloomscapes-architecture';

/** Check the active owner identity before mounting the architecture panel.
 * @param {string} user Current username.
 * @param {object} nativeProfile Confirmed native profile.
 * @param {boolean} nativeActive Native session status.
 * @returns {boolean} Whether the panel is available.
 */
function canViewBloomscapesArchitecture(user, nativeProfile, nativeActive) {
    return nativeActive === true && user === 'dylan_collyge' && nativeProfile?.username === user
        && nativeProfile.role?.toLowerCase() === 'super-admin' && !nativeProfile.disabled_at;
}

/** @returns {string} Architecture panel markup for the current deployment. */
function renderBloomscapesArchitecturePanel() {
    if (globalThis.document?.documentElement?.hasAttribute('data-agmetric-shadow')) return `<section aria-label="System Architecture and Table Map">
      <h2>System Architecture &amp; Table Map</h2><p data-bloomscapes-sandbox role="status"></p>
      <div data-bloomscapes-table-counts></div><div data-production-schema></div></section>`;
    return `<section aria-labelledby="bloomscapes-architecture-title" class="space-y-3 p-3">
      <h2 id="bloomscapes-architecture-title" class="text-lg font-bold">System Architecture &amp; Table Map</h2>
      <p data-bloomscapes-sandbox role="status"></p>
      <label><input type="checkbox" checked disabled> Email Sandbox Mode: dylan_collyge Only</label>
      <p>Recipient protection is enforced by the isolated server.</p>
      <div data-bloomscapes-table-counts></div>
      <iframe title="Bloomscapes schema explorer" src="./architecture/index.html"
        style="display:block;width:100%;min-height:70dvh;border:0" sandbox="allow-scripts"></iframe>
    </section>`;
}

/** Load the server-authorized architecture snapshot for the mounted panel.
 * @param {HTMLElement} container Panel host.
 * @returns {Promise<void>} Resolves after the current snapshot is displayed.
 */
async function mountBloomscapesSandboxStatus(container) {
    const status = container.querySelector('[data-bloomscapes-sandbox]');
    if (!status) return;
    try {
        const catalog=container.querySelector('[data-production-schema]');
        const enabled = !catalog && await readBloomscapesPanel('sandbox');
        if (status.isConnected && enabled === true) status.textContent = 'Email Sandbox Mode · Dylan only';
        const snapshot = await readBloomscapesPanel('architecture');
        if (status.isConnected) renderBloomscapesTableCounts(container,snapshot);
        if (catalog?.isConnected) renderProductionSchema(catalog,snapshot.schema_catalog);
    } catch (error) {
        if (status.isConnected) status.textContent = error.message;
    }
}

function renderProductionSchema(host,catalog) {
    const search=document.createElement('input');
    search.type='search';
    search.setAttribute('aria-label','Filter relations and columns');
    const list=document.createElement('div');
    for (const relation of catalog || []) {
        const item=document.createElement('details');
        item.appendChild(document.createElement('summary')).textContent=relation.name;
        for (const column of relation.columns) item.appendChild(document.createElement('p')).textContent=column.join(' · ');
        if (relation.triggers.length) item.appendChild(document.createElement('p')).textContent='Triggers · '+relation.triggers.join(', ');
        list.append(item);
    }
    search.addEventListener('input',()=>{
        const query=search.value.trim().toLowerCase();
        for (const item of list.children) item.hidden=!item.textContent.toLowerCase().includes(query);
    });
    host.replaceChildren(search,list);
}

function renderBloomscapesTableCounts(container,snapshot) {
    const host = container.querySelector('[data-bloomscapes-table-counts]');
    if (!host) return;
    host.replaceChildren();
    const heading = document.createElement('p');
    heading.textContent = 'Live relation counts · '+snapshot.measured_at;
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const title of ['Relation','Type','Rows']) {
        const cell = document.createElement('th');
        cell.textContent = title;
        header.appendChild(cell);
    }
    const body = table.createTBody();
    for (const relation of snapshot.relations) {
        const row = body.insertRow();
        for (const value of [relation.name,relation.kind,relation.rows]) row.insertCell().textContent = String(value);
    }
    host.append(heading,table);
}
