import {bloomWorkBedVerdict, normalizeWorkBedBlock} from '../engine/work-block-bed-space.js';
import {readProductionBedSpace} from '../services/production-bed-space.js';

const workBedFormat = new Intl.NumberFormat('en-US', {maximumFractionDigits:3});
const workBedDisplay = value => Number.isFinite(value) ? workBedFormat.format(value) : 'Unverified';
const workBedBreakdown = [
    ['total','Total Block Beds'], ['liveOccupiedBeds','Live Inventory Occupied'],
    ['reservedScheduleBeds','Reserved Prod Schedule'], ['trueOpenBeds','True Open Beds']
];

function renderWorkBedLayouts() {
    return workBedBreakdown.map(([key, label]) =>
        '<div><dt>' + label + '</dt><dd data-work-bed-field="' + key + '"></dd></div>').join('');
}

/** Include in each selected row's Work Projects fieldset. @returns {*} Result of renderWorkBedSpacePanel. */
export function renderWorkBedSpacePanel() {
    return '<details data-work-bed-panel><summary>Check Bed Space</summary>'
        + '<label style="display:inline-flex;align-items:center;flex-wrap:wrap;gap:.5rem">Target Block'
        + '<input data-work-bed-target placeholder="B.04.000" style="max-width:100%"></label>'
        + '<dl data-work-bed-breakdown hidden>' + renderWorkBedLayouts() + '</dl>'
        + '<p data-work-bed-unmapped></p><strong role="status" data-work-bed-status></strong></details>';
}

/** Keep checkboxes with their labels while allowing the row to wrap at phone widths. @param {*} controls Input to renderWorkProjectTaskOptions. @returns {*} Result of renderWorkProjectTaskOptions. */
export function renderWorkProjectTaskOptions(controls) {
    return '<div style="display:flex;flex-wrap:wrap;gap:.65rem 1.25rem">'
        + controls.map(({input, label}) => '<label style="display:inline-flex;align-items:center;gap:.5rem;min-width:0">'
            + input + '<span>' + label + '</span></label>').join('')
        + '</div>';
}

function workBedStatus(value) {
    if (value.status === 'fits') return 'FITS (+' + workBedDisplay(Math.max(0, value.remaining)) + ' beds left)';
    if (value.status === 'over') return 'OVER CAPACITY (-' + workBedDisplay(-value.remaining) + ' beds)';
    return 'CPB / Block Capacity Unverified';
}

function paintWorkBedSpace(panel, value) {
    for (const field of panel.querySelectorAll('[data-work-bed-field]')) {
        field.textContent = workBedDisplay(value[field.dataset.workBedField]);
    }
    panel.querySelector('[data-work-bed-breakdown]').hidden = false;
    panel.querySelector('[data-work-bed-unmapped]').textContent = value.unmappedCount
        ? value.unmappedCount + ' rows without verified quantity or CPB. Bed subtotals include mapped rows.' : '';
    panel.querySelector('[data-work-bed-status]').textContent = workBedStatus(value);
}

function clearWorkBedSpace(panel, message) {
    panel.querySelector('[data-work-bed-breakdown]').hidden = true;
    panel.querySelector('[data-work-bed-unmapped]').textContent = '';
    panel.querySelector('[data-work-bed-status]').textContent = message;
}

async function checkWorkBedSpace(panel, source, scope, block, current, signal) {
    const {itemcode, contsize, location, onHand} = source;
    clearWorkBedSpace(panel, 'Checking bed space…');
    try {
        const evidence = await readProductionBedSpace(scope, {block, itemcode, contsize, signal});
        if (current() && !signal.aborted) {
            paintWorkBedSpace(panel, bloomWorkBedVerdict(onHand, evidence, block === normalizeWorkBedBlock(location)));
        }
    } catch (error) {
        if (current() && !signal.aborted) clearWorkBedSpace(panel, 'CPB / Block Capacity Unverified · ' + error.message);
    }
}

/** Bind to one canonical physical source row and the dialog's lifetime. @param {HTMLElement} panel Panel to bind. @param {object} options Operation options. @returns {*} Mount result. */
export function bindWorkBedSpacePanel(panel, {source, scope, current, signal}) {
    const target = panel.querySelector('[data-work-bed-target]');
    let pending;
    target.addEventListener('input', () => {
        pending?.abort();
        clearWorkBedSpace(panel, '');
    }, {signal});
    target.addEventListener('change', () => {
        pending?.abort();
        const block = normalizeWorkBedBlock(target.value);
        if (!block) return clearWorkBedSpace(panel, 'Choose a valid target block.');
        pending = new AbortController();
        const requestSignal = signal ? AbortSignal.any([signal, pending.signal]) : pending.signal;
        void checkWorkBedSpace(panel, source, scope, block, current, requestSignal);
    }, {signal});
}
