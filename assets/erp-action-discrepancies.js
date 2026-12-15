/** @param {string} operation Table command. @param {object} payload Scoped filters. @param {AbortSignal} signal Read lifetime. @returns {Promise<object>} Authorized table result. */
async function requestBloomscapesManagerTable(operation, payload, signal) {
    const farm = getBloomscapesFarm();
    const {client, owner} = await requireBloomscapesSession();
    const deadline = AbortSignal.timeout(12000);
    const request = client.rpc('gnc_manager_table_data', {p_farm:farm, p_operation:operation, p_payload:payload});
    const result = await request.abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline);
    await requireBloomscapesOwner(owner);
    if (farm !== getBloomscapesFarm() || signal?.aborted) throw staleSupabaseReadScopeError();
    return bloomscapesData(result);
}
