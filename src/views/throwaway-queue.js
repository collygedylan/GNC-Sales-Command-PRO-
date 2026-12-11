import {driveFlagRowId} from '../engine/nursery-flag-rules.js';

const taOrder = new Intl.Collator('en-US', {numeric:true});

function throwawayField(row, key) {
    return String(row[key] ?? row[key.toLowerCase()] ?? '');
}

function throwawayBlock(row) {
    const [alpha, number] = throwawayField(row, 'LOCATIONCODE').toUpperCase().split('.');
    return [throwawayField(row, 'BLOCKALPHA') || alpha || '', throwawayField(row, 'BLOCKNUMBER') || number || ''];
}

/** Order physical rows by BlockAlpha, numeric BlockNumber, and exact location. */
function sortThrowawayRows(rows) {
    return rows.map(row => ({row, block:throwawayBlock(row)})).sort((a, b) =>
        taOrder.compare(a.block[0], b.block[0]) || taOrder.compare(a.block[1], b.block[1])
        || taOrder.compare(throwawayField(a.row, 'LOCATIONCODE'), throwawayField(b.row, 'LOCATIONCODE'))
        || taOrder.compare(driveFlagRowId(a.row), driveFlagRowId(b.row)));
}

function throwawayInventory(state) {
    const {readRows, resolveRow, flags} = state.ports;
    const rows = new Map();
    for (const source of readRows()) {
        const id = driveFlagRowId(source);
        if (!id || rows.has(id) || !flags.read(id)?.ta_list_queued) continue;
        const row = resolveRow(source);
        if (row && driveFlagRowId(row) === id) rows.set(id, row);
    }
    return [...rows.values()];
}

function filterThrowawayInventory(state) {
    const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return throwawayInventory(state).filter(row => {
        const keys = ['COMMONNAME', 'ITEMCODE', 'CONTSIZE', 'LOCATIONCODE', 'SEASON', 'LOTCODE'];
        const searchable = keys.map(key => throwawayField(row, key)).join(' ').toLowerCase();
        return terms.every(term => searchable.includes(term));
    });
}

function addThrowawayControl(host, tag, label) {
    const element = host.ownerDocument.createElement(tag);
    if (tag === 'button') element.type = 'button';
    element.textContent = label ?? '';
    host.append(element);
    return element;
}

function maximumThrowaway(row) {
    const quantity = Number(throwawayField(row, 'PTRAVAILABLE').replaceAll(',', ''));
    return Number.isFinite(quantity) ? Math.min(999999999, Math.max(0, Math.floor(quantity))) : 0;
}

function prepareThrowawayRow(state, row) {
    const row_id = driveFlagRowId(row);
    const flag = state.ports.flags.read(row_id);
    const qty = Number(state.quantities.get(row_id) ?? maximumThrowaway(row));
    if (!flag?.ta_list_queued || !state.ports.canEdit(row) || !Number.isSafeInteger(qty) || qty < 1 || qty > maximumThrowaway(row)) {
        throw Error('Enter a positive Confirmed Throwaway Qty within On Hand for ' + throwawayField(row, 'LOCATIONCODE') + '.');
    }
    return {row_id, qty, revision:flag.revision};
}

async function submitThrowawayRows(state, inventory) {
    if (state.busy || !state.ports.current()) return;
    state.busy = true;
    try {
        if (!inventory.length || inventory.length > 500) throw Error('Confirm 1 to 500 TA List rows at a time.');
        const rows = inventory.map(row => prepareThrowawayRow(state, row));
        const key = JSON.stringify(rows);
        if (state.command?.key !== key) state.command = {key, id:crypto.randomUUID()};
        state.message = 'Confirming throwaway quantities…';
        paintThrowawayQueue(state);
        await state.ports.flags.confirm(state.command.id, rows);
        for (const row of rows) state.quantities.delete(row.row_id);
        state.command = null;
        state.message = rows.length + ' confirmed. Summary queued for delivery.';
    } catch (error) {
        state.message = error.message;
    } finally {
        state.busy = false;
        if (state.ports.current()) paintThrowawayQueue(state);
    }
}

function mountThrowawayCard(state, row) {
    const card = addThrowawayControl(state.list, 'article');
    state.ports.renderDriveCard(card, row);
    if (!state.ports.canEdit(row)) return;
    const id = driveFlagRowId(row);
    const controls = addThrowawayControl(card, 'div');
    controls.className = 'flex flex-wrap items-center gap-2';
    const label = addThrowawayControl(controls, 'label', 'Confirmed Throwaway Qty ');
    const quantity = addThrowawayControl(label, 'input');
    const maximum = maximumThrowaway(row);
    Object.assign(quantity, {type:'number', inputMode:'numeric', min:'1', step:'1', max:String(maximum),
        value:state.quantities.get(id) ?? String(maximum), disabled:state.busy || maximum === 0});
    quantity.oninput = () => state.quantities.set(id, quantity.value);
    const button = addThrowawayControl(controls, 'button', 'Confirm & Throw Away');
    button.disabled = quantity.disabled;
    button.onclick = () => submitThrowawayRows(state, [row]);
}

function paintThrowawayQueue(state) {
    const {ports, list, status, batch} = state;
    if (!ports.current()) return;
    const rows = sortThrowawayRows(filterThrowawayInventory(state));
    const editable = rows.map(({row}) => row).filter(row => ports.canEdit(row) && maximumThrowaway(row) > 0);
    const empty = ports.flags.ready && ports.inventoryReady() ? 'No matching TA List rows.' : 'Loading TA List…';
    status.textContent = state.message || (rows.length ? '' : empty);
    batch.disabled = state.busy || !editable.length;
    batch.onclick = () => submitThrowawayRows(state, editable);
    list.replaceChildren();
    let prior;
    for (const {row, block} of rows) {
        const key = block.filter(Boolean).join('.');
        if (prior !== key) addThrowawayControl(list, 'h3', key || 'Unassigned block');
        prior = key;
        mountThrowawayCard(state, row);
    }
}

/** Attach the TA view to Que's existing content host, Drive renderer, and shared header search. @param {HTMLElement} host Mount target. @param {object} ports Operation dependencies. @returns {*} Mount result. */
export function mountProductionTaList(host, ports) {
    const life = new AbortController();
    const state = {ports, query:ports.query(), quantities:ports.flags.taDrafts?.() ?? new Map()};
    host.replaceChildren();
    state.status = addThrowawayControl(host, 'p');
    state.status.setAttribute('role', 'status');
    state.batch = addThrowawayControl(host, 'button', 'Submit Confirmed TA List');
    state.list = addThrowawayControl(host, 'section');
    const search = value => { state.query = value; paintThrowawayQueue(state); };
    ports.bindHeaderSearch(host, {placeholder:'Search TA List…', query:() => state.query, input:search});
    const refresh = () => { if (!life.signal.aborted && !state.busy) paintThrowawayQueue(state); };
    const stop = ports.flags.observe(refresh);
    const failed = error => { state.message = error.message; refresh(); };
    void Promise.all([ports.flags.refresh(life.signal), ports.ensureInventory(life.signal)]).then(refresh, failed);
    refresh();
    return () => { life.abort(); stop(); };
}
