import {createProductionFarmTransport} from '../services/production-farm-transport.js';

const browserTransport = createProductionFarmTransport();
const productionFarms = new Set(['10-PH', '20-TX', '40-NC', '60-HL']);

function browserIdentity() {
    return {
        origin: SUPABASE_URL,
        actor: String(currentUser || '').trim().toLowerCase(),
        scope: getSupabaseReadIdentityScope(),
        epoch: nativeAuthRecoveryEpoch,
        permission: appAccessSnapshotState.snapshot?.dataPermissionVersion
    };
}

function sameIdentity(a, b) {
    return a.origin === b.origin && a.actor === b.actor && a.scope === b.scope
        && a.epoch === b.epoch && a.permission === b.permission;
}

function boundedReadSignal(signal) {
    const deadline = AbortSignal.timeout(12000);
    return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

/** Capture the current farm and login once for all pages or commands in an operation. @param {Function} readFarm Current farm reader. @param {object} transport Authenticated transport. @returns {*} Result of openProductionFarmScope. */
export function openProductionFarmScope(readFarm, transport = {}) {
    const {identity = browserIdentity, origin = browserTransport.origin, rpc = browserTransport.rpc, table = browserTransport.table} = transport;
    const owner = identity();
    const farm = readFarm();
    if (!owner.origin || owner.origin !== origin() || !owner.actor || !owner.scope || !productionFarms.has(farm)) {
        throw Object.assign(new Error('A production farm and signed-in account are required.'), {code:'PRODUCTION_SCOPE_REQUIRED'});
    }
    const current = () => readFarm() === farm && sameIdentity(owner, identity());
    const assertCurrent = signal => {
        signal?.throwIfAborted();
        if (!current()) {
            throw Object.assign(new Error('The production account or farm changed.'), {code:'REQUEST_SCOPE_CHANGED'});
        }
    };
    return Object.freeze({
        farm,
        actor: owner.actor,
        assertCurrent,
        async rpc(name, args, options) {
            assertCurrent(options.signal);
            const receipt = await rpc(name, args, {...options,current});
            assertCurrent(options.signal);
            return receipt;
        },
        async readTable(name, query, signal) {
            const bounded = boundedReadSignal(signal);
            assertCurrent(bounded);
            const rows = await table(name, query, {signal:bounded,timeoutMs:5000,current});
            assertCurrent(bounded);
            if (!Array.isArray(rows)) {
                throw new Error('Production schedule did not return a row page.');
            }
            return rows;
        }
    });
}

/** Apply one total deadline across preparation, dispatch and retries of a protected read. @param {object} scope Account- and farm-bound operations. @param {string} name RPC name. @param {object} args RPC arguments. @param {AbortSignal} signal Caller cancellation. @returns {*} Result of readProductionRpc. */
export function readProductionRpc(scope, name, args, signal) {
    return scope.rpc(name, args, {signal:boundedReadSignal(signal), timeoutMs:4500});
}
