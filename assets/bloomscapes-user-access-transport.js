const companyDirectoryFields = Object.freeze({
    ph_company_directory_contacts:'id,name,location,department,extension,cell_number,home_number,needs_review',
    ph_company_directory_codes:'id,code,description,department_reference,needs_review',
    ph_company_directory_blocks:'letter,name,needs_review',
    ph_company_directory_beds:'id,block_letter,bed_identifier,capacity'
});

/** @param {string} table Directory relation. @param {string} query Stable sort and filters.
 * @returns {Promise<object[]>} Projected records from the shared paged GET transport. */
function readCompanyDirectoryRelation(table,query) {
    const columns = companyDirectoryFields[table];
    if (!columns) throw Error('Unknown directory relation.');
    return supabaseFetch(table,'GET',null,query.replace('select=*','select='+columns));
}

/** @param {string} table Directory. @param {object} values Patch. @param {string} key Column.
 * @param {string} id Record ID. @returns {Promise<unknown>} Save receipt. */
function saveCompanyDirectoryRecord(table,values,key,id) {
    return id ? supabaseFetch(table,'PATCH',values,companyDirectoryRecordFilter(key,id))
        : supabaseFetch(table,'POST',values,'');
}

/** @param {string} table Directory. @param {string} key Column. @param {string} id Record ID.
 * @returns {Promise<unknown>} Deletion receipt. */
function deleteCompanyDirectoryRecord(table,key,id) {
    return supabaseFetch(table,'DELETE',null,companyDirectoryRecordFilter(key,id));
}

function companyDirectoryRecordFilter(key,id) {
    return key+'=eq.'+encodeURIComponent(id);
}

let bloomscapesSelfAccessRequest;

/** @param {object} identity Active account. @returns {Function|null} Staff directory loader. */
function navigationAccessMatrixLoader(identity) {
    if (identity.legacy || ['rep','sales_rep'].includes(nativeAuthProfile?.role)) return null;
    return () => supabaseClient.from('user_access').select('*').order('username').limit(1000)
        .then(normalizeNavigationAccessRows);
}

/** @param {object} envelope Access command. @returns {Promise<object>} Canonical access response. */
function sendBloomscapesUserAccess(envelope) {
    const owner=getCanonicalAccessSessionIdentity();
    if (envelope.operation!=='resolve' || !owner || owner.legacy) {
        return postAppFunctionJson(APP_API_FUNCTION_URL,envelope,{
            timeoutMs:15000,label:'User and role access',idempotencyKey:envelope.command_id
        });
    }
    const epoch=nativeAuthRecoveryEpoch;
    const current=()=>epoch===nativeAuthRecoveryEpoch
        && globalThis.sameAccessSession(owner,getCanonicalAccessSessionIdentity());
    if (bloomscapesSelfAccessRequest?.current()) return bloomscapesSelfAccessRequest.promise;
    const request={current,promise:null};
    request.promise=readBloomscapesSelfAccess(current).finally(()=>{
        if (bloomscapesSelfAccessRequest===request) bloomscapesSelfAccessRequest=null;
    });
    bloomscapesSelfAccessRequest=request;
    return request.promise;
}

async function readBloomscapesSelfAccess(current) {
    if (navigator.onLine===false) throw Object.assign(new Error('Access refresh is offline.'),{code:'USER_ACCESS_UNAVAILABLE'});
    if (!readCachedNativeAuthSession()) {
        const session = await getNativeAuthSession();
        if (!current()) throw staleSupabaseReadScopeError();
        if (!session || !readCachedNativeAuthSession()) throw nativeAuthReadRetryError();
    }
    let snapshot;
    try {
        snapshot=await supabaseRpc('gnc_get_my_user_access_snapshot',{},{
            timeoutMs:4500,signal:AbortSignal.timeout(14500)
        });
    } catch (error) {
        if (!current()) throw staleSupabaseReadScopeError();
        if (error.status===401) throw nativeAuthReadRetryError(error);
        if (error.code==='TRANSPORT_TIMEOUT') error.code='USER_ACCESS_TIMEOUT';
        throw error;
    }
    if (!current()) throw staleSupabaseReadScopeError();
    if (snapshot?.profile?.area_scopes) requestAnimationFrame(() => {
        if (!current()) return;
        const grid = document.getElementById('home-dashboard-grid');
        if (typeof mountBloomscapesAreaHubs === 'function') mountBloomscapesAreaHubs(grid);
    });
    return snapshot;
}

/** @param {object} envelope Lifecycle command. @returns {Promise<object>} Confirmed service response. */
async function sendBloomscapesUserLifecycle(envelope) {
    if (!supabaseClient?.functions?.invoke) throw new Error('User lifecycle service is unavailable.');
    const result=await supabaseClient.functions.invoke('auth-admin',{body:envelope});
    if (result.error) throw result.error;
    if (result.data?.ok!==true) {
        const error=new Error(String(result.data?.error || 'User lifecycle request failed.'));
        error.code=String(result.data?.error || 'USER_LIFECYCLE_FAILED');
        error.status=Number(result.data?.status) || 0;
        throw error;
    }
    return result.data;
}

/** @param {string} username Scope subject. @param {object|null} input Scope update. @returns {Promise<object>} Verified scope. */
async function requestBloomscapesPersonalScope(username,input=null) {
    const {client,owner}=await requireBloomscapesSession();
    const response=await client.rpc('gnc_user_personal_scope',{p_subject:username,p_input:input});
    await requireBloomscapesOwner(owner);
    return bloomscapesData(response);
}
