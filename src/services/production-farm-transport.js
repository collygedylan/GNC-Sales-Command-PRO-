import {retryOperationalRpc} from './rpc-recovery-domain.js';
import {waitForOperationalPrerequisite} from './operational-rpc-retry.js';

export const productionOrigin = 'https://kzrnyjsosryejjejliii.supabase.co';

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

export function createProductionFarmTransport(ports) {
    return Object.freeze({
        rpc(name, args, options) {
            const safe = readRpcs.has(name);
            if (!safe && !writeRpcs.has(name)) throw Error('Unknown production farm RPC.');
            return runProductionRequest(productionOrigin + resourcePath + 'rpc/' + name, JSON.stringify(args), options, ports ?? browserPorts(), safe);
        },
        table(name, query, options) {
            if (name !== scheduleTable) throw Error('Unknown production reference table.');
            return runProductionRequest(productionOrigin + resourcePath + name + '?' + query, undefined, options, ports ?? browserPorts(), false);
        }
    });
}
