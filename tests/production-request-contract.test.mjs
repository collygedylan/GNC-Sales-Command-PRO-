
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/views/request-folder-choice.js', import.meta.url), 'utf8');

function requestEvidence(match, spec) {
    const ports = {
        firstNonEmptyValue: (...values) => values.find(value => value != null && String(value) !== ''),
        getRequestReusableData: () => ({match}),
        normalizeRequestDesiredMeasurementValue: value => String(value ?? '').trim(),
        getRequestResolvedPickNoteValue: () => '',
        mergePhotoCsvList: () => '',
        getPhotoUrlList: () => [],
        parseAppNumber: value => {
            const text = String(value ?? '').replaceAll(',', '').trim();
            const number = Number(text);
            return text && Number.isFinite(number) ? number : null;
        }
    };
    vm.runInNewContext(source.replace(/^export /gm, ''), ports);
    return ports.buildRequestCreateEvidence({}, {spec});
}

test('Request creation emits numeric photo match evidence and preserves a valid zero', () => {
    for (const [sourceMatch, expected] of [['90.5%', 90.5], ['0%', 0], [65, 65], ['N/A', null], ['105%', null], ['90 percent', null]]) {
        const row = requestEvidence(sourceMatch);
        assert.equal(row.req_match, expected);
        assert.equal(row.loc_match_pct, expected);
        assert.equal(row.desired_spec, 'N/A');
    }
    assert.equal(requestEvidence(65, '24 inches').desired_spec, '24 inches');
});

function verifyRequestNaMapping() {
    const context = vm.createContext({
        resolveRequestCustomerContext: customer => customer ? {customername:customer} : null,
        isRequestNaCustomerValue: value => /^N\/?A$/i.test(value),
        getRequestSelectedSalesrepId: () => 'assigned-rep',
        getRequestCustomerContext: value => value
    });
    context.window = context;
    const submission = readFileSync(new URL('../assets/request-submission.js', import.meta.url), 'utf8');
    vm.runInContext(submission, context);
    vm.runInContext(source.replace(/^export /gm, ''), context);
    const mapping = context.resolveRequestCreateMapping('', '', 'Assigned Rep');
    assert.deepEqual({...mapping}, {
        customeridentityid:'N/A', customername:'N/A', consigneeidentityid:'N/A',
        consigneename:'N/A', request_selected_salesrep_id:'assigned-rep'
    });
    assert.equal(context.resolveRequestCreateMapping('Unmapped customer', '', 'Assigned Rep'), null);
}

test('Invariant 700: Drive Request supplies the complete reserved tuple and preserves the selected rep', verifyRequestNaMapping);
