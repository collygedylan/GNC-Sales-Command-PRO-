/** @param {object} item @param {string} sourceView @returns {boolean} */
function isCompactQueueDetail(item, sourceView) {
    return sourceView === 'request' && !!item && isRequestDetailItem(item, sourceView);
}

/** @param {object} snapshot @returns {string} */
function renderRequestCompactSummary(snapshot) {
    const text = value => escapeShareHtml(String(value ?? '--'));
    const identity = [snapshot.commonName, snapshot.contSize, snapshot.lotCode,
        snapshot.locationCode, `PRI ${snapshot.priorityValue || '--'}`];
    return `<div class="request-reference-bar" style="height:44px;max-height:48px">
        <div class="request-reference-line" aria-label="Item identity">${identity.map(value => `<span title="${text(value)}">${text(value)}</span>`).join('<b aria-hidden="true"> · </b>')}</div>
    </div>`;
}

/** @param {string} uid @returns {object} */
function captureRequestSummaryIntent(uid) {
    return { key: String(uid || '') };
}

/** @returns {void} */
function clearRequestSummaryEntry() {
    const host = document.getElementById('request-detail-info');
    if (host) host.replaceChildren();
    document.getElementById('view-detail')?.classList.remove('detail-request-reference');
}

function compactDetailCell(label, value) {
    const text = String(value ?? '').trim() || 'N/A';
    return `<div class="request-compact-cell" data-detail-field="${escapeShareHtml(label)}">
        <span class="request-compact-label">${escapeShareHtml(label)}</span>
        <span class="request-compact-value" title="${escapeShareHtml(text)}">${escapeShareHtml(text)}</span></div>`;
}

/** @param {object} item @param {object} snapshot @returns {string} */
function buildCompactRequestDetailHeader(item, snapshot) {
    const identity = { ...snapshot,
        contSize: firstNonEmptyValue(item.CONTSIZE, item.contsize, '--'),
        lotCode: firstNonEmptyValue(item.LOTCODE, item.lotcode, '--'),
        locationCode: firstNonEmptyValue(item.LOCATIONCODE, item.locationcode, '--') };
    const metrics = [['Priority',snapshot.priorityValue],['On Hand',snapshot.ptrValue],
        ['Review',snapshot.ptrReviewedValue],['Available',snapshot.ptrAvailableValue],['Open Stock',snapshot.sLtsValue]];
    const metadata = [['Qty',snapshot.requestQty],['Reserve',snapshot.reserveValue],
        ['Sales Rep',snapshot.salesRepName],['Customer / Consignee',snapshot.customerConsignee],
        ['Row Note',snapshot.requestNote],['Required Spec',snapshot.desiredSpec],['Required Caliper',snapshot.desiredCaliper]];
    const dock = isDockSuspendDcRequestMirrorRow(item)
        ? [['Dock #',firstNonEmptyValue(item.DOCKNUMBER,item.docknumber,'--')],
            ['Drop #',firstNonEmptyValue(item.DROPNUMBER,item.dropnumber,'--')],
            ['Load #',firstNonEmptyValue(item.LOADNUMBER,item.loadnumber,'--')]] : [];
    return `<div class="request-compact-header"><div class="request-compact-top">${renderRequestCompactSummary(identity)}
        ${dock.length ? `<div class="request-compact-dock">${dock.map(([label,value]) => compactDetailCell(label,value)).join('')}</div>` : ''}</div>
        <div class="request-compact-metrics" aria-label="Inventory metrics">${metrics.map(([label,value]) => compactDetailCell(label,value)).join('')}</div>
        <div class="request-compact-metadata" aria-label="Request metadata">${metadata.map(([label,value]) => compactDetailCell(label,value)).join('')}</div></div>`;
}

/** @param {object} item @param {string} sourceView @param {object|null} [options] @returns {void} */
function renderRequestDetailInfo(item, sourceView, options = null) {
    const host = document.getElementById('request-detail-info');
    const root = document.getElementById('view-detail');
    if (!host || !root) return;
    if (getCurrentVisibleViewId() !== 'detail') return clearRequestSummaryEntry();
    if (getItemUniqueId(item) !== getItemUniqueId(activeItem)) return;
    const compact = isCompactQueueDetail(item,sourceView);
    root.classList.toggle('detail-request-reference', compact);
    host.removeAttribute('style');
    host.replaceChildren();
    if (!compact) {
        document.getElementById('request-detail-load-state')?.after(host);
        return;
    }
    const intent = options?.requestSummaryIntent;
    if (intent?.key && intent.key !== getItemUniqueId(item)) return;
    root.prepend(host);
    host.innerHTML = buildRequestOpenInfoHtml(item,sourceView);
}

function getRequestOpenInfoSnapshot(item = activeItem, detailSourceView = '') {
            if (!item) return null;
            const commonName = String(firstNonEmptyValue(item.COMMONNAME, item.commonname, item.COMMON_NAME, item.common_name, 'Unknown') || 'Unknown').trim();
            const contSize = String(firstNonEmptyValue(item.CONTSIZE, item.contsize, item.CONTAINER_SIZE, item.container_size, '') || '').trim();
            const itemCode = String(firstNonEmptyValue(item.ITEMCODE, item.itemcode, item.ITEM_CODE, item.item_code, '') || '').trim();
            const locationCode = String(firstNonEmptyValue(item.LOCATIONCODE, item.locationcode, item.LOCATION_CODE, item.location_code, '') || '').trim();
            const lotCode = String(firstNonEmptyValue(item.LOTCODE, item.lotcode, item.LOT_CODE, item.lot_code, '') || '').trim();
            const sourceValue = String(firstNonEmptyValue(item.SOURCE, item.source, item.SOURCECODE, item.sourcecode, '') || '').trim();
            const {salesRepName,customerConsignee,visible} = visibleRequestIdentity(item);
            const requestFolder = !visible ? '' : typeof getRequestFolderName === 'function' ? String(getRequestFolderName(item) || '').trim() : String(firstNonEmptyValue(item.REQUEST_FOLDER, item.request_folder, '') || '').trim();
            const metrics = buildQueueInventoryMetricsHtml(item,detailSourceView || 'request',{detailMetrics:true});
            const desiredSpec = getRequestDesiredSpecValue(item);
            const desiredCaliper = getRequestDesiredCaliperValue(item);
            const requestNote = visible ? getRequestRowNoteValue(item) : '';
            const requestQty = String(resolveRequestCardQuantity(item) ?? '').trim();
            const topCode = [contSize, locationCode].filter(Boolean).join(' ') || itemCode || requestFolder || 'Request Row';
            const extras = [
                ['Item Code', itemCode],
                ['Location / Lot', [locationCode, lotCode].filter(Boolean).join(' / ')],
                ['Source', sourceValue],
                ['Request Folder', requestFolder]
            ];
            return {
                commonName,
                topCode,
                priorityValue: String(firstNonEmptyValue(item.PRIORITY, item.priority, '--') || '--').trim(),
                ptrValue: getCardPtrOnHandValue(metrics),
                ptrReviewedValue: getCardPtrReviewedValue(metrics),
                ptrAvailableValue: getCardPtrAvailableValue(metrics),
                sLtsValue: getCardOpenStockValue(metrics),
                locOnHand: firstNonEmptyValue(metrics.LOC_ON_HAND,metrics.loc_on_hand,''),
                locPhotoMatch: firstNonEmptyValue(metrics.LOC_PHOTO_MATCH,metrics.loc_photo_match,metrics.LOC_MATCH_QTY,''),
                requestQty: requestQty || '0',
                reserveValue: normalizeRequestReserveValue(firstNonEmptyValue(item.REQ_RESERVE, item.req_reserve, 'NO')),
                salesRepName: salesRepName || 'Unknown Rep',
                customerConsignee: customerConsignee || 'Unknown Customer',
                requestNote: String(requestNote || '').trim(),
                desiredSpec,
                desiredCaliper,
                extras
            };
        }

/** @param {object} [item] @param {string} [detailSourceView] @returns {string} */
function buildRequestOpenInfoHtml(item = activeItem, detailSourceView = '') {
            const snapshot = getRequestOpenInfoSnapshot(item, detailSourceView);
            return snapshot ? buildCompactRequestDetailHeader(item, snapshot) : '';
        }


/** @param {string} [prefix] @param {string} [inputId] @returns {Promise<*>} */
function queueLagSensitiveInputSave(prefix = '', inputId = '') {
            const safePrefix = String(prefix || '');
            if (!isLagSensitiveDetailPrefix(safePrefix) || !activeItem) return;
            if (SECURE_DRIVE_EVIDENCE_PREFIXES.has(safePrefix) && getDriveEvidenceConflictState(activeItem)) return;
            const detailView = document.getElementById('view-detail');
            if (!detailView || detailView.classList.contains('hidden')) return;
            if (['req-','lsn-','ssn-','na-'].includes(safePrefix)) return publishActiveDetailInputDraft(safePrefix,inputId);
            if (detailInputSaveTimers[safePrefix]) clearTimeout(detailInputSaveTimers[safePrefix]);
            const debounceMs = getDetailInputSaveDebounceMs(inputId);
            const timerId = setTimeout(() => {
                requestAnimationFrame(() => {
                    if (detailInputSaveTimers[safePrefix] === timerId) detailInputSaveTimers[safePrefix] = null;
                    saveData(false, safePrefix, true);
                });
            }, debounceMs);
            detailInputSaveTimers[safePrefix] = timerId;
        }

async function publishActiveDetailInputDraft(prefix, inputId) {
    if (!canEditRowDetails(prefix,activeItem)) return;
    const snapshot = captureConfirmedRowEvaluation(activeItem,prefix);
    const key = getDetailEvaluationDraftIdentity(snapshot.source);
    const prior = snapshot.source.__detailEvaluationDraft;
    const values = prior?.key === key && prior.scope === snapshot.scope && prior.prefix === prefix ? {...prior.values} : {};
    const input = document.getElementById(inputId);
    if (input) values[inputId] = String(input.value ?? '');
    snapshot.source.__detailEvaluationDraft = snapshot.row.__detailEvaluationDraft = {key,scope:snapshot.scope,prefix,values};
    const receiptKey = snapshot.isSuspend ? getDockSuspendCompletionKey(snapshot.source) : '';
    const result = await saveData(false,prefix,true,snapshot.row,{markDoneSnapshot:snapshot});
    acknowledgeSavedSuspendDetailDraft(snapshot,receiptKey);
    return result;
}

/** @param {object} item Physical request row. @returns {object} Identity fields for the effective viewer. */
function visibleRequestIdentity(item) {
    const restricted = isBloomscapesDriveTour();
    if (restricted && !effectiveSalesRepOwnsRequest(item)) return {salesRepName:'',customerConsignee:'',visible:false};
    const salesRepName = String(firstNonEmptyValue(item.REQUESTED_BY, item.requested_by, item.UPDATED_BY, item.updated_by, item.SALESREPNAME, item.SALESREP, item.SALESREPID, '') || '').trim();
    const customerConsignee = typeof getRequestCustomerConsigneeLabelForItem === 'function'
        ? getRequestCustomerConsigneeLabelForItem(item)
        : String(firstNonEmptyValue(item.REQ_CUSTOMER, item.req_customer, item.CUSTOMERNAME, item.CONSIGNEENAME, '') || '').trim();
    return {salesRepName:restricted ? getLockedRequestRepNameForCurrentUser() : salesRepName,customerConsignee,visible:true};
}

function desiredRowNote(item,isManagerApprovalDetail) {
    return isManagerApprovalDetail
        ? String(firstNonEmptyValue(
            typeof getNcrApprovalMessageFromItem === 'function' ? getNcrApprovalMessageFromItem(item) : '',
            getRequestRowNoteValue(item),
            item && item.SALES_NOTE,
            item && item.sales_note,
            item && item.LOCATIONNOTE,
            item && item.locationnote,
            ''
        ) || '').trim()
        : getRequestRowNoteValue(item);
}

/** @param {object} [item] Active detail row. @param {string} [detailSourceView] Origin view. @returns {void} Renders the request detail fields. */
function renderRequestDesiredPanel(item = activeItem, detailSourceView = '') {
    const panel = document.getElementById('det-request-desired-panel');
    if (!panel) return;
    const safeDetailSourceView = String(detailSourceView || activeDetailSourceView || lastView || '').trim().toLowerCase();
    const isManagerApprovalDetail = isManagerApprovalDetailContext(safeDetailSourceView, activeTaskTab);
    const isEvalTaskDetail = safeDetailSourceView === 'tasks' && isEvalTaskItem(item) && !isManagerApprovalDetail;
    if (isEvalTaskDetail) return paintEvalRequestInstructions(panel,item);
    if (!item || (!isRequestDetailItem(item, detailSourceView) && !isManagerApprovalDetail)) {
        panel.classList.add('hidden');
        panel.innerHTML = '';
        return;
    }
    paintDesiredRequestFields(panel,item,detailSourceView,isManagerApprovalDetail);
}

function paintEvalRequestInstructions(panel,item) {
    const taskType = normalizeEvalTaskType(firstNonEmptyValue(item && item.EVAL_TASK_TYPE, item && item.eval_task_type, ''));
    const typeLabel = getEvalTaskTypeLabel(taskType);
    const typeIcon = getEvalTaskTypeIcon(taskType);
    const instructions = getEvalTaskInstructions(item) || getEvalTaskDefaultInstructions(taskType);
    const assignedTo = String(firstNonEmptyValue(item && item.ASSIGNEDTO, item && item.assignedto, '') || '').trim();
    const priorityValue = String(firstNonEmptyValue(item && item.PRIORITY, item && item.priority, '--') || '--').trim();
    const ptrValue = getCardPtrOnHandValue(item);
    const ptrReviewedValue = getCardPtrReviewedValue(item);
    const ptrAvailableValue = getCardPtrAvailableValue(item);
    const sLtsValue = getCardOpenStockValue(item);
    const linkedMasterRow = typeof findLinkedMasterRow === 'function' ? findLinkedMasterRow(item) : null;
    const sourceCandidate = (value) => {
        const text = String(value || '').trim();
        const lower = text.toLowerCase();
        return text && lower !== EVAL_TASK_ASSIGNMENT && lower !== ACTIVE_REQUEST_TABLE ? text : '';
    };
    const sourceValue = String(firstNonEmptyValue(
        sourceCandidate(item && item.SOURCE),
        sourceCandidate(item && item.source),
        sourceCandidate(item && item.MASTER_SOURCE),
        sourceCandidate(item && item.master_source),
        sourceCandidate(item && item.SOURCECODE),
        sourceCandidate(item && item.sourcecode),
        sourceCandidate(linkedMasterRow && linkedMasterRow.SOURCE),
        sourceCandidate(linkedMasterRow && linkedMasterRow.source),
        sourceCandidate(linkedMasterRow && linkedMasterRow.SOURCECODE),
        sourceCandidate(linkedMasterRow && linkedMasterRow.sourcecode),
        '--'
    ) || '--').trim();
    const stat = (label, value) => `<div class="min-w-0 rounded-lg border border-black bg-white px-2 py-1.5 shadow-sm sm:rounded-xl sm:px-3 sm:py-2"><div class="truncate text-[8px] font-black uppercase tracking-[0.12em] text-[#007a4d] sm:text-[9px] sm:tracking-[0.14em]">${escapeShareHtml(label)}</div><div class="mt-0.5 truncate text-[12px] font-black text-slate-900 sm:mt-1 sm:text-sm">${escapeShareHtml(value)}</div></div>`;
    panel.innerHTML = `<div class="rounded-xl border-2 border-black bg-emerald-50/80 p-2 shadow-sm sm:rounded-2xl sm:p-3">
        <div class="mb-2 grid grid-cols-2 gap-1.5 sm:mb-3 sm:grid-cols-6 sm:gap-2">${stat('Priority', priorityValue)}${stat('On hand', ptrValue)}${stat('Review', ptrReviewedValue)}${stat('Available', ptrAvailableValue)}${stat('Open Stock', sLtsValue)}${stat('Source', sourceValue)}</div>
        <div class="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-black bg-white px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#007a4d] sm:mb-2 sm:gap-2 sm:px-3 sm:text-[10px] sm:tracking-[0.14em]"><i class="ph-bold ${typeIcon} text-xs sm:text-sm"></i><span>${escapeShareHtml(typeLabel)} Eval Task</span></div>
        ${assignedTo ? `<div class="mb-1.5 rounded-lg border border-black bg-white px-2 py-1.5 shadow-sm sm:mb-2 sm:rounded-xl sm:px-3 sm:py-2"><div class="text-[8px] font-black uppercase tracking-[0.12em] text-[#007a4d] sm:text-[9px] sm:tracking-[0.14em]">Assigned To</div><div class="mt-0.5 text-[12px] font-black text-slate-900 sm:mt-1 sm:text-sm">${escapeShareHtml(assignedTo)}</div></div>` : ''}
        <div class="rounded-lg border border-black bg-white px-2 py-2 text-[13px] font-black leading-4 text-slate-900 sm:rounded-xl sm:px-3 sm:py-3 sm:text-sm sm:leading-5">${escapeShareHtml(instructions)}</div>
    </div>`;
    panel.classList.remove('hidden');
}

function desiredRequestManagerFields(item,detailSourceView) {
    const managerSubmittedSpec = String(firstNonEmptyValue(item && item.SPEC, item && item.spec, item && item.REQ_SPEC, item && item.req_spec, '') || '').trim();
    const managerSubmittedCaliper = String(firstNonEmptyValue(item && item.CALIPER, item && item.caliper, item && item.REQ_CALIPER, item && item.req_caliper, '') || '').trim();
    const managerLocMatchPercent = String(firstNonEmptyValue(item && item.LOC_MATCH_PERCENT, item && item.loc_match_percent, item && item.LOC_MATCH_PCT, item && item.loc_match_pct, item && item.LOC_MATCH, item && item.loc_match, '') || '').trim();
    const managerLocMatchQty = getManagerLocPhotoMatchQtyValue(item, detailSourceView);
    const managerAvNote = String(firstNonEmptyValue(
        item ? getItemDisplayValue(item, 'AV_NOTE', '') : '',
        item && item.AV_NOTE,
        item && item.av_note,
        ''
    ) || '').trim();
    const managerPickNote = String(firstNonEmptyValue(item && item.PICK_NOTE, item && item.pick_note, item && item.PICKNOTE, item && item.picknote, '') || '').trim();
    const managerComments = String(firstNonEmptyValue(item && item.COMMENTS, item && item.comments, item && item.NOTES, item && item.notes, '') || '').trim();
    return {managerSubmittedSpec, managerSubmittedCaliper, managerLocMatchPercent, managerLocMatchQty, managerAvNote, managerPickNote, managerComments};
}

function paintDesiredRequestFields(panel,item,detailSourceView,isManagerApprovalDetail) {
    const {managerSubmittedSpec, managerSubmittedCaliper, managerLocMatchPercent, managerLocMatchQty, managerAvNote, managerPickNote, managerComments} = desiredRequestManagerFields(item,detailSourceView);
    const desiredSpec = isManagerApprovalDetail ? (managerSubmittedSpec || getRequestDesiredSpecValue(item)) : getRequestDesiredSpecValue(item);
    const desiredCaliper = isManagerApprovalDetail ? (managerSubmittedCaliper || getRequestDesiredCaliperValue(item)) : getRequestDesiredCaliperValue(item);
    const requestQty = String(resolveRequestCardQuantity(item) ?? '').trim();
    const {salesRepName,customerConsignee,visible} = visibleRequestIdentity(item);
    const requestNote = visible ? desiredRowNote(item,isManagerApprovalDetail) : '';
    const priorityValue = String(firstNonEmptyValue(item && item.PRIORITY, item && item.priority, '--') || '--').trim();
    const ptrValue = getCardPtrOnHandValue(item);
    const ptrReviewedValue = getCardPtrReviewedValue(item);
    const ptrAvailableValue = getCardPtrAvailableValue(item);
    const sLtsValue = getCardOpenStockValue(item);
    const reserveValue = normalizeRequestReserveValue(firstNonEmptyValue(item && item.REQ_RESERVE, item && item.req_reserve, 'NO'));
    const displayValue = (value, fallback = 'N/A') => {
        const text = String(value || '').trim();
        return text || fallback;
    };
    const chip = (label, value) => `<div class="request-desired-chip"><span class="request-desired-label">${escapeShareHtml(label)}</span><span class="request-desired-value">${escapeShareHtml(displayValue(value, '--'))}</span></div>`;
    const reserveChip = isManagerApprovalDetail
        ? chip('Reserve', reserveValue)
        : `<label class="request-desired-chip" for="req-reserve-summary"><span class="request-desired-label">Reserve</span><select id="req-reserve-summary" class="request-desired-reserve-select" onchange="return syncRequestSummaryReserve(this.value)"><option value="NO"${reserveValue === 'NO' ? ' selected' : ''}>NO</option><option value="YES"${reserveValue === 'YES' ? ' selected' : ''}>YES</option></select></label>`;
    const cell = (label, value, extraClass = '') => `<div class="request-desired-cell ${escapeShareHtml(extraClass)}"><span class="request-desired-label">${escapeShareHtml(label)}</span><span class="request-desired-value"${label === 'Loc Photo Match' ? ' data-manager-loc-photo-match-value' : ''}>${escapeShareHtml(displayValue(value))}</span></div>`;
    const rowNoteClass = requestNote ? 'request-desired-cell--wide request-desired-cell--row-note-data' : 'request-desired-cell--wide';
    const managerSubmittedInfoHtml = isManagerApprovalDetail ? `<div class="request-desired-grid mt-2">
        ${cell('Submitted Spec', managerSubmittedSpec || desiredSpec)}
        ${cell('Submitted Caliper', managerSubmittedCaliper || desiredCaliper)}
        ${cell('Loc Match %', managerLocMatchPercent || 'N/A')}
        ${cell('Loc Photo Match', managerLocMatchQty)}
        ${cell('AV Note', managerAvNote || 'N/A', 'request-desired-cell--wide')}
        ${cell('Pick Note', managerPickNote || 'N/A')}
        ${cell('Comments', managerComments || 'N/A')}
    </div>` : '';
    panel.innerHTML = `<div class="request-desired-summary">
        <div class="request-desired-chips">${chip('Pri', priorityValue)}${chip('On hand', ptrValue)}${chip('Review', ptrReviewedValue)}${chip('Available', ptrAvailableValue)}${chip('Open Stock', sLtsValue)}${chip('Qty', requestQty || '0')}${reserveChip}</div>
        <div class="request-desired-grid">
            ${cell('Sales Rep', salesRepName || 'Unknown Rep')}
            ${cell('Customer / Consignee', customerConsignee || 'Unknown Customer')}
            ${cell('Row Note', requestNote || 'N/A', rowNoteClass)}
            ${cell('Required Spec', desiredSpec)}
            ${cell('Required Caliper', desiredCaliper)}
        </div>
        ${managerSubmittedInfoHtml}
    </div>`;
    panel.classList.remove('hidden');
}
