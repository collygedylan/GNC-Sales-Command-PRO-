function mountSalesOfficeAvNoteModal() {
    const saved = mountBloomscapesStaticBody('sales-office-av-modal');
    if (saved) return saved;
    const template = document.createElement('template');
    template.innerHTML = `
    <div id="sales-office-av-modal" class="hidden fixed inset-0 bg-black bg-opacity-50 z-[10000] flex items-center justify-center p-4" onclick="if(event.target===this) closeSalesOfficeAvNoteModal()">
        <div class="bg-white rounded-2xl shadow-2xl p-6 w-full max-w-lg text-left">
            <div class="flex items-start justify-between gap-3 mb-4 border-b border-gray-100 pb-3">
                <div>
                    <div class="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-[#007a4d]"><i class="ph-bold ph-handbag text-sm"></i>Bloom Picker</div>
                    <h3 class="mt-3 text-lg font-black text-slate-900">Edit Sales Office AV Note</h3>
                    <div id="sales-office-av-modal-label" class="mt-1 text-[11px] font-semibold text-slate-500"></div>
                </div>
                <button type="button" class="text-gray-500 font-bold py-2 px-3" onclick="closeSalesOfficeAvNoteModal()">Close</button>
            </div>
            <input type="hidden" id="sales-office-av-uid">
            <textarea id="sales-office-av-text" class="input-field border-purple-200 focus:border-purple-500 min-h-[160px] resize-y text-left" placeholder="Enter AV note..."></textarea>
            <div class="flex gap-2 mt-2">
                <button type="button" class="w-1/3 bg-gray-100 text-gray-600 font-bold p-3 rounded-lg shadow-sm active:scale-95" onclick="closeSalesOfficeAvNoteModal()">Cancel</button>
                <button type="button" id="sales-office-av-save-btn" class="w-2/3 bg-[#007a4d] text-white font-bold p-3 rounded-lg shadow-md active:scale-95" onclick="saveSalesOfficeAvNote()">Save AV Note</button>
            </div>
        </div>
    </div>
    `;
    const modal = template.content.firstElementChild;
    document.body.append(modal);
    return modal;
}

/** Open the AV note editor for a permitted Sales Office row.
 * @param {string} uniqueId Physical inventory row ID.
 * @returns {void}
 */
function openSalesOfficeAvNoteModal(uniqueId) {
    const uid = String(uniqueId || '').trim();
    if (!uid) return;
    const item = salesOfficeInventory.find((row) => String((row && row.UNIQUE_ID) || '').trim() === uid) || findItemByUniqueId(uid);
    if (!item) {
        showToast('Not Found', 'That Sales Office row could not be found.', true);
        return;
    }
    const source = String(firstNonEmptyValue(item.SO_SOURCE, item.so_source, '') || '').trim().toLowerCase();
    if (source === 'season' && !isAvBlanksPhotoBypassUserAllowed()) {
        ensureSeasonSalesNoteAccessFresh(0);
        showToast('Read Only', 'You are not assigned to enter Season Sales Notes.', true);
        return;
    }
    const modal = mountSalesOfficeAvNoteModal();
    const uidField = document.getElementById('sales-office-av-uid');
    const textField = document.getElementById('sales-office-av-text');
    const label = document.getElementById('sales-office-av-modal-label');
    if (!modal || !uidField || !textField) return;
    uidField.value = uid;
    textField.value = getSalesOfficeDisplayAvNote(item, '');
    if (label) label.innerText = `${item.COMMONNAME || 'Unknown'} - ${item.CONTSIZE || '-'} - ${item.LOCATIONCODE || 'No Loc'} / ${item.LOTCODE || '-'}`;
    modal.classList.remove('hidden');
    setTimeout(() => {
        try {
            textField.focus();
            textField.setSelectionRange(textField.value.length, textField.value.length);
        } catch { globalThis.safeIgnoreProbeError?.("openSalesOfficeAvNoteModal"); }
    }, 60);
}

/** @returns {void} Clears the AV note editor and parks its hidden body. */
function closeSalesOfficeAvNoteModal() {
    const modal = document.getElementById('sales-office-av-modal');
    const uidField = document.getElementById('sales-office-av-uid');
    const textField = document.getElementById('sales-office-av-text');
    const saveBtn = document.getElementById('sales-office-av-save-btn');
    if (modal) modal.classList.add('hidden');
    if (uidField) uidField.value = '';
    if (textField) textField.value = '';
    if (saveBtn) saveBtn.innerText = 'Save AV Note';
    if (typeof detachBloomscapesStaticBody === 'function') detachBloomscapesStaticBody('sales-office-av-modal');
}

function purgeLegacyRequestStorage(storage) {
    const requestDraftKey = /^(?:.*[.:_-])?(?:createRequest|bloomRequest)(?:Draft)?(?:[.:_-].*)?$/i;
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
        if (requestDraftKey.test(key || '')) storage.removeItem(key);
    }
}

/** @param {Window} browser Storage host. @returns {void} Purges legacy Create Request form keys from both stores. */
function purgeLegacyBloomRequestDraft(browser) {
    for (const name of ['localStorage', 'sessionStorage']) {
        try {
            purgeLegacyRequestStorage(browser[name]);
        } catch {
            // A blocked storage mirror must not block boot or closing the form.
        }
    }
}

/** @returns {void} Clears the unsubmitted Request form through its existing close command. */
function resetBloomRequestDraft() {
    const modal = document.getElementById('request-rep-modal');
    if (modal && !modal.classList.contains('hidden') && !requestSubmitInFlight) closeRequestModal();
    else purgeLegacyBloomRequestDraft(window);
}

/** @returns {boolean} Opens a fresh Create Request form for the selected Bloom cards. */
function openCurrentBloomRequest() {
    if (requestSubmitInFlight || !canAccessView('bloom') || !getRequestSubmissionOwnerKey()) return false;
    restoreBloomCartSelection();
    const rows = getBloomPickerCardRows();
    if (!rows.length || !canUseCartInventoryActions(rows)) return false;
    const capabilities = getRequestEntryCapabilities();
    const canCreate = getCurrentVisibleViewId() === 'av' ? capabilities?.canCreateAv : capabilities?.canCreateGeneral;
    if (!canCreate || resolveUserAccessMatrix()?.make_request === 'N' || getRoleAccessState().isForeman) return false;
    resetBloomRequestDraft();
    resetQuickDriveRequestState();
    detailRequestSourceDomIds = rows.map(row => row.DOM_ID);
    activeRequestSubmissionBatchId = '';
    setRequestSubmissionFormLocked(false);
    toggleCartPanel(false);
    // Start with an empty form. Durable submissions keep their existing retry path.
    showRequestModalBase({ restoringSubmission: true });
    return false;
}

/** @param {string} chosenRep Selected label. @param {string} owner Current account. @param {number} generation Submission generation. @returns {Promise<string|null>} Authorized rep, an empty value, or retired form. */
async function resolveHydratedAdminRequestRep(chosenRep,owner,generation) {
    if (!chosenRep || !isFullAppAdministrator() || isRequestRepPickerLockedForCurrentUser()) return '';
    const modalGeneration = requestModalAsyncGeneration;
    await ensureRequestRepUserOptionsReady();
    if (owner !== getRequestSubmissionOwnerKey() || generation !== requestSubmissionGeneration
        || modalGeneration !== requestModalAsyncGeneration || String(tempSelectedReqRep || '').trim() !== chosenRep) return null;
    return resolveRequestRepSelectionForCurrentUser(chosenRep);
}

/** @param {object} fields Verified Request command fields. @returns {object} New durable outbox entry. */
function makeRequestCreateOutboxEntry({rejected,...fields}) {
    const supersedesBatchId = rejected && ['review-required','mapping-review'].includes(rejected.status) ? rejected.clientBatchId : null;
    return {...fields,clientBatchId:createStableClientBatchId(),supersedesBatchId,
        createdAt:new Date().toISOString(),status:'pending',attempts:0};
}

/** @param {object} entry Owned Request command. @returns {Promise<boolean>} Whether the durable submission was acknowledged. */
async function submitRequestCreateWithBloomCleanup(entry) {
    const cartIds = new Map();
    if (!entry.formSnapshot?.quickMode) {
        for (const source of entry.selectionSnapshot || []) {
            if (!selectedItems.has(source.domId)) continue;
            for (const id of getBloomPickerCardIds(source.domId, source.item)) {
                cartIds.set(id, requestSelectionTokens.get(id));
            }
        }
    }
    const acknowledged = await performRequestSubmission(entry, { navigate: true });
    if (!acknowledged || entry.ownerKey !== getRequestSubmissionOwnerKey()) return acknowledged;
    const submitted = [...cartIds.keys()].filter(id => !selectedItems.has(id)
        || requestSelectionTokens.get(id) === cartIds.get(id));
    if (submitted.length) {
        removeBloomPickerCardRows(submitted);
        updateGlobalActionBar();
        refreshCartButtons(submitted);
    }
    return true;
}

function normalizeRequestActor(value) {
    return typeof value === 'string'
        ? value.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
}

function normalizeRequestBatchRow(row) {
    const normalized = { ...row };
    for (const key of ['requested_by','request_created_by_username','created_by_username','request_selected_rep_username']) {
        if (Object.hasOwn(row, key)) normalized[key] = normalizeRequestActor(row[key]);
    }
    for (const key of ['req_qty','request_qty','effective_qty','req_match','loc_match_pct','ptravailable',
        'available_qty','review_qty','on_hand','open_stock','loc_on_hand','unit_list_price','line_dollar_value']) {
        const value = row[key];
        const number = typeof value === 'number' || typeof value === 'string' && value.trim()
            ? Number(value) : NaN;
        normalized[key] = Number.isFinite(number) ? number : null;
    }
    normalized.desired_spec = typeof row.desired_spec === 'string' && row.desired_spec.trim()
        ? row.desired_spec.trim() : 'N/A';
    normalized.request_spec = normalized.desired_spec;
    for (const field of ['photo_date','photo_expires_at']) {
        const value = row[field];
        normalized[field] = typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
    }
    return normalized;
}

function buildValidatedRequestBatch(entries, submission) {
    const rows = new Map();
    for (const entry of entries) {
        const row = normalizeRequestBatchRow(buildRequestCreateRow(entry, submission));
        if (![row.master_id, row.itemcode, row.locationcode].every(value => typeof value === 'string' && value.trim())) return [];
        if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(row.requested_by)
            || !/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(row.request_selected_rep_username)) return [];
        if (!rows.has(row.master_id)) rows.set(row.master_id, row);
    }
    return [...rows.values()];
}

/** @returns {Promise<boolean>} Whether the installed Request schema is usable. */
async function isRequestCreateSchemaReady() {
    if (navigator.onLine !== false && !(await ensureRequestSchemaCompatible())) {
        showToast('Request Entry Paused', 'The hosted request schema is not compatible with this app build. Your selections are still here; try again after the database update.', true);
        if (window.__gncOpsPilot && typeof window.__gncOpsPilot.captureFailure === 'function') {
            window.__gncOpsPilot.captureFailure('request_schema_mismatch', new Error('REQUEST_SCHEMA_MISMATCH'));
        }
        return false;
    }
    return true;
}

/** @param {object[]} requestSourceEntries Canonical physical rows. @param {object} submission Selected Request context. @param {object} fields Outbox context. @returns {Promise<boolean>} Result of the common submission command. */
async function submitValidatedRequestBatch(requestSourceEntries, submission, fields) {
    const requests = buildValidatedRequestBatch(requestSourceEntries, submission);
    if (!requests.length) {
        showToast('Review Request', 'Refresh the selected inventory rows and sales rep before submitting.', true, {requestInputGuidance:true});
        return false;
    }

    return await submitRequestCreateWithBloomCleanup(makeRequestCreateOutboxEntry({...fields,requests}));
}
