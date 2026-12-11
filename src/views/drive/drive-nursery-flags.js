import {driveFlagRowId, matchesNurseryFlag, nurseryFlagColors, resolveNurseryFlagColor} from '../../engine/nursery-flag-rules.js';
import {readDriveNurseryFlags, saveDriveNurseryFlag} from '../../services/drive-nursery-flag-transport.js';
import {confirmProductionTaList} from '../../services/production-ta-list.js';

const flagFilters = [['','All Rows'], ['flagged','Dead Pulled & Flagged (Any Color)'], ['ta','In TA List'],
    ...Object.keys(nurseryFlagColors).map(color => [color, color])];

function notifyDriveFlagListeners(state) {
    for (const listener of state.listeners) listener();
}

async function refreshDriveFlagState(scope, state, signal) {
    try {
        state.records = await readDriveNurseryFlags(scope, signal);
        state.ready = true;
    } finally {
        state.reading = null;
        notifyDriveFlagListeners(state);
    }
}

function assertDriveFlagCommands(scope, state, rows) {
    scope.assertCurrent();
    if (!state.ready || state.reading || rows.some(({row_id, revision}) =>
        state.pending.has(row_id) || state.records.get(row_id)?.revision !== revision)) {
        throw Error('Refresh Drive flags before changing these rows.');
    }
}

async function runDriveFlagCommands(scope, state, rows, submit) {
    assertDriveFlagCommands(scope, state, rows);
    for (const row of rows) state.pending.add(row.row_id);
    notifyDriveFlagListeners(state);
    try {
        const receipt = await submit();
        scope.assertCurrent();
        for (const flags of receipt) state.records.set(flags.row_id, flags);
        return receipt;
    } finally {
        for (const row of rows) state.pending.delete(row.row_id);
        notifyDriveFlagListeners(state);
    }
}

/** Keep one scoped flag snapshot for both Drive and Que; write only service-confirmed receipts. @param {object} scope Account- and farm-bound operations. @returns {*} Result of createDriveNurseryFlagController. */
export function createDriveNurseryFlagController(scope) {
    const state = {records:new Map(), pending:new Set(), listeners:new Set(), taDrafts:new Map(), ready:false, reading:null};
    return {
        read(rowId) { scope.assertCurrent(); return state.records.get(rowId); },
        busy(rowId) { return !!state.reading || state.pending.has(rowId); },
        taDrafts() { scope.assertCurrent(); return state.taDrafts; },
        get ready() { return state.ready; },
        refresh(signal) {
            scope.assertCurrent(signal);
            if (state.pending.size) return Promise.resolve();
            return state.reading ??= refreshDriveFlagState(scope, state, signal);
        },
        observe(listener) {
            state.listeners.add(listener);
            return () => state.listeners.delete(listener);
        },
        filter(rows, selection) {
            scope.assertCurrent();
            return state.ready && selection ? rows.filter(row =>
                matchesNurseryFlag(state.records.get(driveFlagRowId(row)), selection)) : rows;
        },
        async save(id, action, color) {
            const prior = state.records.get(id);
            const [receipt] = await runDriveFlagCommands(scope, state, [{row_id:id, revision:prior?.revision}],
                async () => [await saveDriveNurseryFlag(scope, {id, action, color, prior})]);
            return receipt;
        },
        confirm(command, rows) {
            return runDriveFlagCommands(scope, state, rows, async () =>
                (await confirmProductionTaList(scope, command, rows)).rows);
        }
    };
}

function appendNurseryOptions(select, values) {
    for (const [value, label] of values) {
        const option = select.ownerDocument.createElement('option');
        option.value = value;
        option.textContent = label;
        select.append(option);
    }
}

/** @param {HTMLElement} host Mount target. @param {*} initial Input to mountDriveNurseryFilter. @param {*} change Input to mountDriveNurseryFilter. @returns {*} Mount result. */
export function mountDriveNurseryFilter(host, initial, change) {
    const label = host.ownerDocument.createElement('label');
    label.textContent = 'Dead Pulled / Flagged ';
    const select = host.ownerDocument.createElement('select');
    appendNurseryOptions(select, flagFilters);
    select.value = initial;
    select.onchange = () => change(select.value);
    label.append(select);
    host.append(label);
    return () => label.remove();
}

function addDriveFlagButton(host, name, handler, disabled) {
    const button = host.ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.disabled = disabled;
    button.onclick = handler;
    host.append(button);
}

function renderDriveFlagBadge(host, flags) {
    if (!flags) return;
    const color = flags.dead_pulled_flag_color;
    const node = host.ownerDocument.createElement('span');
    if (Object.hasOwn(nurseryFlagColors, color)) {
        node.style.background = nurseryFlagColors[color];
        node.style.color = '#17251c';
        node.textContent = 'Dead Pulled · ' + color;
    }
    if (flags.ta_list_queued) node.textContent += (node.textContent ? ' · ' : '') + 'Queued · TA List';
    if (node.textContent) host.append(node);
}

/** Mount on the existing exact Drive card and retain an in-progress color choice. @param {HTMLElement} host Mount target. @param {object} row Physical row. @param {object} options Operation options. @returns {*} Mount result. */
export function mountDriveNurseryFlagCard(host, row, {flags, canEdit, settings, reportError}) {
    const id = driveFlagRowId(row);
    if (!id) return;
    const badge = host.ownerDocument.createElement('div');
    const controls = host.ownerDocument.createElement('div');
    host.append(badge, controls);
    const update = () => {
        const record = flags.read(id);
        badge.replaceChildren();
        renderDriveFlagBadge(badge, record);
        for (const input of controls.querySelectorAll('button, select')) {
            input.disabled = !flags.ready || flags.busy(id);
        }
        if (queue) queue.hidden = record?.ta_list_queued === true;
        if (clear) clear.hidden = !record?.dead_pulled_flag_color;
    };
    const command = (action, color) => void flags.save(id, action, color).catch(reportError);
    let queue, clear;
    if (canEdit(row)) {
        const select = host.ownerDocument.createElement('select');
        select.setAttribute('aria-label', 'Nursery flag color');
        appendNurseryOptions(select, [['','Choose a color'], ...Object.keys(nurseryFlagColors).map(color => [color,color])]);
        select.value = flags.read(id)?.dead_pulled_flag_color || resolveNurseryFlagColor(row, settings);
        controls.append(select);
        addDriveFlagButton(controls, 'Save Flag', () => select.value && command('flag', select.value), true);
        addDriveFlagButton(controls, 'Clear Flag', () => command('clear'), true);
        clear = controls.lastElementChild;
        addDriveFlagButton(controls, '+ Add to TA List', () => command('queue'), true);
        queue = controls.lastElementChild;
    }
    update();
    const stop = flags.observe(update);
    return () => { stop(); badge.remove(); controls.remove(); };
}
