import {publishShearCompletion} from '../views/que-shear-list-complete.js';

const listRoute = 'prod_gnc_shear_list_read';
const commandRoute = 'prod_gnc_shear_list_command';

/** @param {object} options Existing native auth and farm ownership. @returns {object} Shear List transport. */
export function createShearListTransport({session, verifyOwner, scope}) {
    async function request(route, input, signal) {
        const {client, owner} = await session();
        if (!scope.current()) throw new Error('The active Shear List changed.');
        const rpc = client.rpc(route, {p_farm:scope.farm, ...input});
        const result = await rpc.abortSignal(signal ?? AbortSignal.timeout(12000));
        await verifyOwner(owner);
        if (!scope.current()) throw new Error('The active Shear List changed.');
        if (result.error) throw new Error(result.error.message || 'The Shear List request failed.');
        if (result.data?.farmId !== scope.farm) throw new Error('The Shear List farm was not confirmed.');
        return result.data;
    }

    return {
        async read(cursor = null, signal) {
            const result = await request(listRoute, {p_after:cursor}, signal);
            if (!Array.isArray(result.rows) || typeof result.canEdit !== 'boolean'
                || result.rows.some(row => row.farmId !== scope.farm)) {
                throw new Error('The Shear List read was not confirmed.');
            }
            return result;
        },
        async command(operation, id, input = {}) {
            const result = await request(commandRoute, {p_operation:operation, p_id:id, p_input:input});
            if (result.id !== id || (result.status !== 'REVIEW_REQUIRED'
                && (result.row?.id !== id || result.row?.farmId !== scope.farm))) {
                throw new Error('The Shear List command receipt did not match.');
            }
            if (operation==='complete' && result.status==='DONE' && result.inventoryRows) publishShearCompletion(result,scope.current);
            return result;
        }
    };
}
