import {openProductionFarmScope} from '../core/production-farm-scope.js';
import {bindWorkBedSpacePanel} from './bloom-work-bed-space.js';
import {createDriveNurseryFlagController, mountDriveNurseryFlagCard} from './drive/drive-nursery-flags.js';
import {loadScheduleBalanceRows} from './prod-schedule-balance-tabs.js';
import {
    readProductionViewBlockWater, readProductionViewEvalReports, readProductionViewFieldWork,
    readProductionViewRevision, readProductionViewSyncPulse
} from './production-farm-view-reads.js';
import {mountProductionTaList} from './throwaway-queue.js';

function workBedSource(row) {
    return {
        itemcode:row.ITEMCODE ?? row.itemcode, contsize:row.CONTSIZE ?? row.contsize,
        location:row.LOCATIONCODE ?? row.locationcode,
        onHand:Number(String(row.PTRONHAND ?? row.ptronhand ?? '').replaceAll(',', ''))
    };
}

/** Open once per verified farm and account. Drive and Que share the same flag state. @param {Function} readFarm Current farm reader. @param {object} transport Authenticated transport. @returns {*} Result of openProductionOperationsViews. */
export function openProductionOperationsViews(readFarm, transport) {
    const scope = openProductionFarmScope(readFarm, transport);
    const flags = createDriveNurseryFlagController(scope);
    return Object.freeze({
        flags,
        loadScheduleRows:(year, signal) => loadScheduleBalanceRows(scope, year, signal),
        mountWorkBedSpace:(panel, canonicalRow, lifecycle) =>
            bindWorkBedSpacePanel(panel, {...lifecycle, scope, source:workBedSource(canonicalRow)}),
        mountDriveFlagCard:(host, row, ports) => mountDriveNurseryFlagCard(host, row, {...ports, flags}),
        mountTaList:(host, ports) => mountProductionTaList(host, {...ports, flags}),
        readRevision:signal => readProductionViewRevision(scope, signal),
        readSyncPulse:signal => readProductionViewSyncPulse(scope, signal),
        readEvalReports:(preview, signal) => readProductionViewEvalReports(scope, preview, signal),
        readFieldWork:(viewAll, signal) => readProductionViewFieldWork(scope, viewAll, signal),
        readBlockWater:signal => readProductionViewBlockWater(scope, signal)
    });
}
