import {retryOperationalRpc} from './rpc-recovery-domain.js';
import {waitForOperationalPrerequisite} from './operational-rpc-retry.js';

/** @param {object} environment Compiled browser environment. @returns {string} Bound production origin or empty. */
export function getProductionFarmOrigin(environment = globalThis.GncBloomscapesEnvironment) {
    const productionRefs = Object.values(environment?.donorProjectByHostname ?? {});
    const productionRef = environment?.projectRef;
    if (!environment?.enabled || !productionRef || !productionRefs.includes(productionRef)) return '';
    const expected = 'https://' + productionRef + '.supabase.co';
    return environment.supabaseUrl === expected ? expected : '';
}

export const productionFarmReads = Object.freeze({
    snapshotRevision: ['prod_gnc_read_farm_snapshot_revision','p_farm'],
    syncPulse: ['prod_gnc_get_sync_revision_pulse','p_farm_code'],
    evalReports: ['prod_gnc_eval_reports_scope','p_farm','p_preview'],
    fieldWorkQueue: ['prod_gnc_list_que_field_work','p_farm','p_view_all'],
    blockWater: ['prod_gnc_10_ph_read_block_water','p_warehouse']
});

const resourcePath = '/rest/v1/';
const scheduleTable = 'prod_schedule_bed_space_reference';
const readRpcs = new Set([
    ...Object.values(productionFarmReads).map(([name]) => name),
    'prod_gnc_drive_nursery_flags_read', 'prod_read_bloom_work_bed_space_v1'
]);
const writeRpcs = new Set(['prod_gnc_drive_nursery_flag_write', 'prod_gnc_confirm_ta_list_v1']);
const rejectedJwtCodes = new Set(['PGRST301', 'PGRST303', 'AUTH_REQUIRED']);

function browserPorts() {
    return {headers:getNativeAuthRequestHeaders, send:fetchWithTimeout};
}

function requireCurrent(options) {
    options.signal?.throwIfAborted();
    if (!options.current()) throw Object.assign(new Error('The production account or farm changed.'), {code:'REQUEST_SCOPE_CHANGED'});
}

function authRequired() {
    return Object.assign(new Error('An active production native session is required.'), {code:'DATASET_AUTH_REQUIRED'});
}

async function readNativeHeaders(options, ports, refresh) {
    const headers = await waitForOperationalPrerequisite(() => ports.headers(refresh), {...options,timeoutMs:4000});
    requireCurrent(options);
    if (!headers?.Authorization || !headers.apikey) throw authRequired();
    return headers;
}

async function runProductionRequest(url, body, options, ports, safe) {
    requireCurrent(options);
    let auth = await readNativeHeaders(options, ports, false);
    const send = () => ports.send(url, {
        method:body === undefined ? 'GET' : 'POST', body, signal:options.signal,
        headers:{...auth,'Content-Type':'application/json'}, cache:'no-store', referrerPolicy:'no-referrer',
        recoverableRpcAttempt:true
    }, options.timeoutMs, 'Production farm request');
    let response = await retryOperationalRpc(send, {...options,safe});
    if (response.status === 401 && rejectedJwtCodes.has((await response.clone().json().catch(() => null))?.code)) {
        auth = await readNativeHeaders(options, ports, true);
        response = await retryOperationalRpc(send, {...options,safe});
    }
    const payload = await response.json().catch(() => null);
    requireCurrent(options);
    if (!response.ok) {
        throw Object.assign(new Error(payload?.message || 'Production farm request failed.'), {status:response.status,code:payload?.code});
    }
    if (payload === null) throw Error('Production farm request returned no JSON receipt.');
    return payload;
}

/** @param {object} ports Operation dependencies. @param {*} environment Input to createProductionFarmTransport. @returns {*} Result of createProductionFarmTransport. */
export function createProductionFarmTransport(ports, environment) {
    const origin = () => {
        const value = getProductionFarmOrigin(environment);
        if (!value) throw Error('The production Supabase environment is required.');
        return value;
    };
    return Object.freeze({
        origin,
        rpc(name, args, options) {
            const safe = readRpcs.has(name);
            if (!safe && !writeRpcs.has(name)) throw Error('Unknown production farm RPC.');
            return runProductionRequest(origin() + resourcePath + 'rpc/' + name, JSON.stringify(args), options, ports ?? browserPorts(), safe);
        },
        table(name, query, options) {
            if (name !== scheduleTable) throw Error('Unknown production reference table.');
            return runProductionRequest(origin() + resourcePath + name + '?' + query, undefined, options, ports ?? browserPorts(), false);
        }
    });
}
