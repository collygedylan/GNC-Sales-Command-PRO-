import {readProductionFarmResource} from '../services/production-farm-reads.js';

const syncPulseFields = ['erp_sync_max_updated_at', 'overrides_max_updated_at', 'walkie_max_created_at', 'q', 'server_time'];

/** Keep the farm cache's revision checks on the bounded native read path. @param {object} scope Account- and farm-bound operations. @param {AbortSignal} signal Caller cancellation. @returns {*} Result of readProductionViewRevision. */
export function readProductionViewRevision(scope, signal) {
    return readProductionFarmResource(scope, 'snapshotRevision', {signal});
}

/** Retain the exact pulse shape consumed by the existing sync coordinator. @param {object} scope Account- and farm-bound operations. @param {AbortSignal} signal Caller cancellation. @returns {Promise<*>} Result of readProductionViewSyncPulse. */
export async function readProductionViewSyncPulse(scope, signal) {
    const pulse = await readProductionFarmResource(scope, 'syncPulse', {signal});
    if (syncPulseFields.some(field => pulse?.[field] !== null && !Number.isSafeInteger(pulse?.[field]))) {
        throw Error('Invalid sync revision pulse.');
    }
    return pulse;
}

/** @param {object} scope Account- and farm-bound operations. @param {*} preview Input to readProductionViewEvalReports. @param {AbortSignal} signal Caller cancellation. @returns {Promise<*>} Result of readProductionViewEvalReports. */
export async function readProductionViewEvalReports(scope, preview, signal) {
    const receipt = await readProductionFarmResource(scope, 'evalReports', {selection:preview, signal});
    if (receipt?.farm_code !== scope.farm || !Array.isArray(receipt.evaluators)) {
        throw Error('Evaluator scope could not be verified.');
    }
    if (preview && (receipt.scope !== 'own' || receipt.evaluators.length !== 1
        || receipt.evaluators[0].username !== preview)) {
        throw Error('Evaluator preview scope could not be verified.');
    }
    return receipt;
}

/** @param {object} scope Account- and farm-bound operations. @param {*} viewAll Input to readProductionViewFieldWork. @param {AbortSignal} signal Caller cancellation. @returns {Promise<*>} Result of readProductionViewFieldWork. */
export async function readProductionViewFieldWork(scope, viewAll, signal) {
    const receipt = await readProductionFarmResource(scope, 'fieldWorkQueue', {selection:viewAll === true, signal});
    if (receipt?.farm_code !== scope.farm || !Array.isArray(receipt.rows) || !Array.isArray(receipt.views)
        || receipt.rows.some(row => row.farm_code !== scope.farm)) {
        throw Error('Work queue scope was not confirmed.');
    }
    return receipt;
}

/** @param {object} scope Account- and farm-bound operations. @param {AbortSignal} signal Caller cancellation. @returns {Promise<*>} Result of readProductionViewBlockWater. */
export async function readProductionViewBlockWater(scope, signal) {
    if (scope.farm !== '10-PH') throw Error('Water status is scoped to Park Hill.');
    const receipt = await readProductionFarmResource(scope, 'blockWater', {signal});
    if (!Array.isArray(receipt?.rows) || !/^\d{4}-\d{2}-\d{2}$/.test(receipt.today ?? '')
        || !Number.isSafeInteger(Number(receipt.revision)) || Number(receipt.revision) < 0) {
        throw Error('Water schedule response was incomplete.');
    }
    return receipt;
}
