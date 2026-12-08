import {readProductionRpc} from '../core/production-farm-scope.js';

import {productionFarmReads} from './production-farm-transport.js';

/** Keep these foreground and background calls on the same cancellation and native read recovery path. @param {object} scope Account- and farm-bound operations. @param {*} resource Input to readProductionFarmResource. @param {object} options Operation options. @returns {Promise<*>} Result of readProductionFarmResource. */
export async function readProductionFarmResource(scope, resource, {selection, signal} = {}) {
    if (!Object.hasOwn(productionFarmReads,resource)) throw Error('Unknown production farm read.');
    const [name, farmParameter, selectionParameter] = productionFarmReads[resource];
    const body = {[farmParameter]:scope.farm};
    if (selectionParameter) body[selectionParameter] = selection ?? (resource === 'fieldWorkQueue' ? false : null);
    const receipt = await readProductionRpc(scope, name, body, signal);
    if (resource === 'snapshotRevision' && (receipt?.farm_code !== scope.farm || typeof receipt.revision !== 'string')) {
        throw Error('The farm snapshot revision did not confirm the active farm.');
    }
    return receipt;
}
