const productionQueTabs = [
    ['pending','REQUEST'], ['suspend-tag','SUSPEND'], ['ta-list','TA List'], ['projects','Work Projects'],
    ['inventory-consolidation','Inventory Consolidation'],
    ['moves','Location Moves'], ['recount','Recount'], ['shear-list','Shear List'], ['eval-work','Eval Work'],
    ['bunch-notes','BUNCH NOTES'], ['bunch-count-review','Count Review'], ['work-field-work','Field Work'],
    ['work-bunch-notes','Field Bunch Notes'], ['work-can-filling','Can Filling'], ['work-shearing','Shear'],
    ['work-y-grading','Shift'], ['work-hauling','Haul']
];

/** Use the existing Que router's permission decisions and badge renderer. @param {HTMLElement} host Mount target. @param {object} options Operation options. @returns {*} Mount result. */
export function mountProductionQueCategories(host, {allows, count, renderButtons}) {
    const categories = productionQueTabs.filter(([key]) => allows(key)).map(([key, label]) => ({
        key, label, count:count(key)
    }));
    renderButtons(host, categories);
    return categories;
}
