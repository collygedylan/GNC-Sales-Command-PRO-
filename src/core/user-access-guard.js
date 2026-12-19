const explicitAgMetricAccessFlags = Object.freeze([
    'manage_tables', 'manage_user_access', 'can_assign_shipping', 'can_assign_docks',
    'can_access_tagging', 'can_manage_tag_room', 'view_all_requests'
]);

/** @param {string} value Signed or stored app username. @returns {string} Canonical app username. */
export function normalizeSignedAppUsername(value) {
    return String(value ?? '').trim().toLowerCase().replace(/\s+/g, '_');
}

/**
 * @param {object} result Resolved access matrix.
 * @param {object|undefined} saved Access row for the requested account.
 * @param {string} name Canonical username.
 * @returns {void} Applies explicit AgMetric grants to the matrix.
 */
export function applyExplicitAgMetricAccessFlags(result, saved, name) {
    if (!globalThis.document?.documentElement?.hasAttribute('data-agmetric-shadow')) return;
    const matched = result.verified && saved.active !== false && name
        && normalizeSignedAppUsername(saved.username) === name;
    for (const flag of explicitAgMetricAccessFlags) {
        result[flag] = matched && saved[flag] === 'Y' ? 'Y' : 'N';
    }
    const policy=matched && globalThis.GncUserRosterAccess?.rosterRequestRepPolicy?.(name);
    if (policy) applyRosterRequestFlags(result,policy);
}

function applyRosterRequestFlags(matrix,policy) {
    if (Object.hasOwn(policy,'view_all')) matrix.view_all_requests=policy.view_all===true?'Y':'N';
    if (policy.reps) {
        const flags=Object.fromEntries(Object.entries(policy.reps).map(([rep,enabled])=>[rep,enabled?'Y':'N']));
        matrix.sales_rep_access=flags;
        matrix.allowed_request_reps={...flags};
    }
}

/** @param {string} username Staged username. @param {string} flag Permission field.
 * @param {string} value Requested value. @param {string} before Previously rendered value.
 * @returns {Promise<object>} Confirmed staged directory row. */
export async function saveStagedAgMetricAccessFlag(username,flag,value,before) {
    if (!explicitAgMetricAccessFlags.includes(flag) || !['Y','N'].includes(value)) throw Error('Invalid staged permission.');
    const {client,owner} = await requireBloomscapesSession();
    const {data,error} = await client.rpc('prod_save_staged_directory_flag_v1',{
        p_username:username,p_flag:flag,p_value:value,p_before:before
    });
    await requireBloomscapesOwner(owner);
    if (error) throw error;
    if (data?.enrollment_status!=='STAGED' || data.fields?.username!==username || data.fields[flag]!==value) {
        throw Error('The server did not confirm this staged permission.');
    }
    return data;
}
