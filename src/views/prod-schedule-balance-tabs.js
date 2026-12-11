import {compareShiftStock, shiftHaulBalance} from '../engine/prod-schedule-shift-balance.js';
import {readProductionSchedulePage} from '../services/production-bed-space.js';

const balanceLabels = Object.freeze({shortages:'Shortages', long:'Long (.Y)'});
const supplyNumber = new Intl.NumberFormat('en-US', {maximumFractionDigits:2});

/** Load one complete reference publication for the captured farm and production year. @param {object} scope Account- and farm-bound operations. @param {*} year Input to loadScheduleBalanceRows. @param {AbortSignal} signal Caller cancellation. @returns {Promise<*>} Result of loadScheduleBalanceRows. */
export async function loadScheduleBalanceRows(scope, year, signal) {
    const deadline = AbortSignal.timeout(30000);
    const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const schedule = [];
    let after = '', sourceSha;
    do {
        const page = await readProductionSchedulePage(scope, {year, after, sourceSha, signal:bounded});
        schedule.push(...page.rows.map(raw => ({
            plantingType:String(raw.planting_type ?? '').trim().toUpperCase(),
            raw:{...raw, remaining_qty:raw.remaining_to_plant}
        })));
        after = page.next;
        sourceSha = page.sourceSha;
    } while (after);
    scope.assertCurrent(bounded);
    return schedule;
}

/** @param {object} row Physical row. @returns {*} Result of scheduleHaulAction. */
export function scheduleHaulAction(row) {
    const balance = shiftHaulBalance(row);
    if (!balance.haulQty) return null;
    return {...balance, label:'+ Haul (' + supplyNumber.format(balance.offBlockSourceQty) + ' off-block)'};
}

function scheduleBalanceText(row) {
    const amount = supplyNumber.format(Math.abs(row.netVariance));
    const variance = row.netVariance < 0 ? 'Short: ' + amount : 'Long: +' + amount;
    return [
        row.name + ' · ' + row.code,
        'Needed: ' + supplyNumber.format(row.totalRemainingNeeded) + ' · .Y On Hand: '
            + supplyNumber.format(row.totalYOnHand) + ' · ' + variance,
        '.Y blocks: ' + (row.sourceBlocks.join(', ') || 'None'),
        'Destination blocks: ' + (row.destinationBlocks.join(', ') || 'None')
    ];
}

/** @param {Array} rows Rows to process. @param {*} query Input to filterScheduleBalance. @returns {*} Result of filterScheduleBalance. */
export function filterScheduleBalance(rows, query) {
    const terms = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter(row => {
        const search = [row.code, row.name, ...row.sourceBlocks, ...row.destinationBlocks].join(' ').toLowerCase();
        return terms.every(term => search.includes(term));
    });
}

function mountStockBalanceCard(host, row) {
    const card = host.ownerDocument.createElement('article');
    for (const [index, line] of scheduleBalanceText(row).entries()) {
        const node = card.ownerDocument.createElement(index ? 'p' : 'strong');
        node.textContent = line;
        card.append(node);
    }
    host.append(card);
}

/** Called by the schedule router with the current route and complete canonical farm inventory. @param {HTMLElement} host Mount target. @param {object} state Current user access state. @param {object} ports Operation dependencies. @returns {*} Mount result. */
export function mountScheduleBalanceTabs(host, state, ports) {
    const {active, schedule, stock, query} = state;
    const {select, bindHeaderSearch, mountWindow} = ports;
    const balances = schedule && stock ? compareShiftStock(schedule, stock) : null;
    const nav = host.ownerDocument.createElement('div');
    nav.className = 'schedule-worklist-controls';
    for (const [kind, label] of [['', 'Planting Types'], ...Object.entries(balanceLabels)]) {
        const tab = nav.ownerDocument.createElement('button');
        tab.type = 'button';
        const count = balances && kind ? ' (' + supplyNumber.format(balances[kind].length) + ')' : '';
        tab.textContent = label + count;
        tab.setAttribute('aria-pressed', String(active === kind));
        tab.onclick = () => select(kind);
        nav.append(tab);
    }
    host.append(nav);
    if (!active || !Object.hasOwn(balanceLabels, active)) return;
    const results = host.ownerDocument.createElement('div');
    host.append(results);
    if (!balances) {
        results.setAttribute('role', 'status');
        results.textContent = state.error || 'Waiting for a complete farm inventory and production schedule.';
        return;
    }
    let dispose;
    const draw = value => {
        dispose?.();
        results.replaceChildren();
        const matching = filterScheduleBalance(balances[active], value);
        if (matching.length) dispose = mountWindow(results, matching, mountStockBalanceCard, 115);
        else results.textContent = 'No matching ' + balanceLabels[active].toLowerCase() + '.';
    };
    bindHeaderSearch(host, {placeholder:'Search item, common name, or block…', query, input:draw});
    draw(query());
    return () => dispose?.();
}
