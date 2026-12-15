/** @param {string} farm Selected farm. @returns {Promise<string[]>} Verified route grants. */
async function readBloomscapesBorrowedWorkRoutes(farm) {
    const {owner}=await requireBloomscapesSession();
    const routes=await supabaseRpc('gnc_borrowed_work_routes',{p_farm:farm},{timeoutMs:10000});
    await requireBloomscapesOwner(owner);
    if (!Array.isArray(routes) || routes.some(value=>typeof value!=='string')) throw Error('Borrowed work route response invalid');
    return routes;
}
/** @param {string} farm Selected farm. @param {string} audience Verified audience. @param {number} offset Page offset. @returns {Promise<object[]>} Order documents. */
async function readBloomscapesSplitOrderDocuments(farm,audience,offset) {
    const {client,owner}=await requireBloomscapesSession();
    const result=await client.rpc('gnc_split_order_documents',{p_farm:farm,p_audience:audience,p_offset:offset})
        .abortSignal(AbortSignal.timeout(6500));
    await requireBloomscapesOwner(owner);
    const rows=bloomscapesData(result);
    if (!Array.isArray(rows)) throw Error('Order line documents unavailable');
    return rows;
}
