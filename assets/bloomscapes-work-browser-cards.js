/** @param {string} [search] Inventory search terms. @param {object} [filters] Exact identity fields. @returns {object[]} Visible source rows. */
function bloomscapesWorkBrowserRows(search='',filters={}) {
    const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const source = bloomscapesWorkBrowserDataset();
    const rows = typeof rowsInBloomscapesPersonalScope === 'function'
        ? rowsInBloomscapesPersonalScope(source.rows) : source.rows;
    if (!terms.length && !Object.values(filters).some(Boolean)) return rows;
    return rows.filter(row=>{
        const values = bloomscapesWorkBrowserIdentity(row);
        return Object.entries(filters).every(([key,value])=>!value || values[key]===value)
            && terms.every(term=>Object.values(values).join(' ').toLowerCase().includes(term));
    });
}

/** @param {object} row Inventory source row. @returns {object} Fields for filtering and grouping. */
function bloomscapesWorkBrowserIdentity(row) {
    return {common:row.COMMONNAME || row.commonname || '',size:row.CONTSIZE || row.contsize || '',
        season:row.SEASON || row.season || '',location:row.LOCATIONCODE || row.locationcode || '',
        item:row.ITEMCODE || row.itemcode || '',lot:row.LOTCODE || row.lotcode || '',
        year:String(row.SALEYEAR || row.saleyear || ''),hold:String(row.HOLDSTOPCODE || row.holdstopcode || 'None')};
}

/** @param {object} row Physical inventory row. @param {Function} onSelect Choice handler. @param {object} [options] Browse-only mode. @returns {HTMLElement} Source card. */
function bloomscapesWorkSourceCard(row,onSelect,options={}) {
    const card=document.createElement('article');
    if (options.browseOnly) {
        card.innerHTML=generateCard(row,'drive','status-green',{originView:getCurrentVisibleViewId()});
        return card;
    }
    card.innerHTML=bloomscapesWorkIdentityMarkup(row,{summary:true});
    const button=card.appendChild(document.createElement('button'));
    button.type='button';button.dataset.workSourceRow=String(row.UNIQUE_ID || row.unique_id);
    button.textContent='Select this physical row';
    button.addEventListener('click',()=>onSelect(row));
    card.addEventListener('click',event=>{
        if (!event.target.closest('button,a,input,select,textarea,form,[data-work-row-editor]')) onSelect(row);
    });
    appendBloomscapesStudioRowActions(card,row,onSelect);
    return card;
}

/** @param {HTMLElement} card Source card. @param {object} row Physical inventory row. @param {Function} onSelect Studio action handler. @returns {void} */
function appendBloomscapesStudioRowActions(card,row,onSelect) {
    const controls=card.appendChild(document.createElement('div'));controls.dataset.workRowActions='true';
    for (const [action,title] of [['Bunch & Tie','🌿 Bunch'],['Shift Grading','📏 Grade (Shift Grading)'],
        ['Consolidate','🔗 Consolidate'],['Haul','🚜 Haul'],['Bunch Count','🔢 Count / Poly / Spread']]) {
        const button=controls.appendChild(document.createElement('button'));button.type='button';button.dataset.workRowAction=action;
        button.textContent=title;button.addEventListener('click',()=>onSelect(row,'SINGLE_ROW',action));
    }
}

/** @param {object} source Current physical row. @returns {object[]} Same-item destinations eligible for the sales year. */
function bloomscapesConsolidationCandidates(source) {
    const setting=typeof getCurrentAppSeasonSettings==='function'?getCurrentAppSeasonSettings().salesYear:null;
    const year=bloomscapesStudioSaleYear(setting);
    const sourceYear=bloomscapesStudioSaleYear(source.SALEYEAR ?? source.saleyear);
    if (year===null || sourceYear===null || sourceYear>year) return [];
    const item=source.ITEMCODE || source.itemcode,location=source.LOCATIONCODE || source.locationcode;
    return bloomscapesWorkBrowserRows().map(row=>resolveCanonicalInventoryRow(row)).filter(row=>{
        const candidateYear=bloomscapesStudioSaleYear(row.SALEYEAR ?? row.saleyear);
        return (row.ITEMCODE || row.itemcode)===item && (row.LOCATIONCODE || row.locationcode)!==location
            && candidateYear!==null && candidateYear<=year;
    }).sort((a,b)=>String(a.LOCATIONCODE || a.locationcode).localeCompare(String(b.LOCATIONCODE || b.locationcode),undefined,{numeric:true}));
}

function bloomscapesStudioSaleYear(value) {
    const text=String(value ?? '').trim();
    if (!/^(?:20)?[0-9]{2}$/.test(text)) return null;
    return Number(text.length===2?'20'+text:text);
}

/** @param {object} row Destination row. @returns {string} Physical location, lot, quantities and capacity label. */
function bloomscapesConsolidationDestinationLabel(row) {
    const value=key=>String(row[key] ?? row[key.toLowerCase()] ?? 'Not recorded');
    const beds=row.OPENBEDS ?? row.open_beds ?? 'Not recorded';
    const space=row.CANSPACE ?? row.can_space ?? 'Not recorded';
    return 'LOCATIONCODE '+value('LOCATIONCODE')+' · LOTCODE '+value('LOTCODE')+' · PTRAVAILABLE '+value('PTRAVAILABLE')
        +' · PTRREVIEW '+value('PTRREVIEW')+' · PTRONHAND '+value('PTRONHAND')+' · Open Beds / Can Space '+beds+' beds / '+space+' cans';
}

function bloomscapesWorkBrowserDataset() {
    const owner = getSupabaseReadIdentityScope();
    const farm = getBloomscapesFarm();
    const epoch = typeof resolvedViewStateEpoch === 'number' ? resolvedViewStateEpoch : 0;
    const prior = bloomscapesWorkBrowserDataset.cached;
    if (prior?.source===fullInventory && prior.owner===owner && prior.farm===farm && prior.epoch===epoch) return prior;
    const rows = (fullInventory || []).filter(bloomscapesFarmRowIsVisible);
    return bloomscapesWorkBrowserDataset.cached = {source:fullInventory,owner,farm,epoch,rows,options:new Map()};
}

/** @param {string} key Inventory identity field. @returns {string[]} Distinct visible values. */
function bloomscapesWorkBrowserFilterOptions(key) {
    const dataset=bloomscapesWorkBrowserDataset();
    if (!dataset.options.has(key)) {
        const values=new Set();
        for (const row of dataset.rows) {
            const value=bloomscapesWorkBrowserIdentity(row)[key];
            if (value) values.add(value);
        }
        dataset.options.set(key,[...values].sort());
    }
    return dataset.options.get(key);
}

/** @param {string} [value] Block alpha key. @returns {string} Display label including the missing-block fallback. */
function getDriveBlockAlphaLabel(value = '') {
    return String(value || '') === DRIVE_NO_BLOCK_ALPHA ? 'No Block Alpha' : String(value || '').trim();
}

/** @param {string} [value] Block number key. @returns {string} Display label including the missing-block fallback. */
function getDriveBlockNumberLabel(value = '') {
    return String(value || '') === DRIVE_NO_BLOCK_NUMBER ? 'No Block Number' : String(value || '').trim();
}


/** @param {object|null} row Inventory row. @param {string[]} fields Ordered quantity fields. @returns {number|null} Recorded quantity or unknown. */
function bloomscapesGrowerQuantity(row,fields) {
    const raw = firstNonEmptyValue(...fields.map((field) => row && row[field]), null);
    if (raw === null || String(raw).trim() === '') return null;
    const parsed = Number(String(raw).replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : null;
}

function sumBloomscapesGrowerQuantity(values) {
    return values.some((value) => value === null)
    ? 'Unknown'
    : formatShearDecisionNumber(values.reduce((total, value) => total + value, 0));
}

/** @param {object} group Inventory rows grouped by item. @returns {string} Item summary and current drill markup. */
function renderBloomscapesGrowerInventoryGroup(group) {
    const expanded = growerScoutExpandedItem === group.key;
    const availableText = sumBloomscapesGrowerQuantity(group.rows.map((row) => bloomscapesGrowerQuantity(row, ['PTRAVAILABLE', 'ptravailable', 'PRTAVAILABLE', 'prtavailable'])));
    const onHandText = sumBloomscapesGrowerQuantity(group.rows.map((row) => bloomscapesGrowerQuantity(row, ['PTRONHAND', 'ptronhand', 'PTR_ON_HAND', 'ptr_on_hand'])));
    const photoRow = group.rows.find((row) => getPhotoUrlList(getRowPhotoLink(row, 'drive')).length > 0);
    const photoUrl = photoRow ? getPhotoUrlList(getRowPhotoLink(photoRow, 'drive'))[0] : '';
    const photoHtml = photoUrl
        ? buildDeferredCardPhotoImg(getDirectImageUrl(photoUrl, 'card-corner'), { className: 'grower-item-photo', alt: `${group.commonName} inventory photo` })
        : '<span class="grower-item-photo-placeholder" aria-hidden="true"><i class="ph-bold ph-image"></i></span>';
    const locations = new Map();
    group.rows.forEach((row) => {
        const name = String(firstNonEmptyValue(row.LOCATIONCODE, row.locationcode, 'No location'));
        if (!locations.has(name)) locations.set(name, []);
        locations.get(name).push(row);
    });
    const locationHtml = Array.from(locations.entries()).map(([name, locationRows]) => `<section class="grower-location-group"><div class="grower-location-total"><strong>Loc ${escapeHtml(name)}</strong><span>Avail ${escapeHtml(sumBloomscapesGrowerQuantity(locationRows.map((row) => bloomscapesGrowerQuantity(row, ['PTRAVAILABLE', 'ptravailable', 'PRTAVAILABLE', 'prtavailable']))))} · OH ${escapeHtml(sumBloomscapesGrowerQuantity(locationRows.map((row) => bloomscapesGrowerQuantity(row, ['PTRONHAND', 'ptronhand', 'PTR_ON_HAND', 'ptr_on_hand']))))}</span></div>${locationRows.map(renderGrowerInventoryRow).join('')}</section>`).join('');
    return `<article class="grower-inventory-item" data-grower-item-key="${escapeHtml(group.key)}"><button type="button" class="grower-item-toggle" aria-expanded="${expanded}" onclick="return toggleGrowerScoutItem('${escJsAttrValue(encodeURIComponent(group.key))}')">${photoHtml}<span><strong>${escapeHtml(group.commonName)}</strong><small>${escapeHtml(group.contSize)} · ${escapeHtml(group.itemCode)} · ${group.locations.size} locations · ${group.rows.length} rows</small></span><span class="grower-quantity-total">Avail ${escapeHtml(availableText)}<br>OH ${escapeHtml(onHandText)}</span></button>${expanded ? `<div class="grower-location-list">${locationHtml}</div>` : ''}</article>`;
}


function renderGrowerInventoryRow(row = null) {
    const uid = getShearDriveRowUid(row);
    const encoded = escJsAttrValue(encodeURIComponent(uid));
    const expanded = growerScoutExpandedRow === uid;
    const draft = growerScoutRowDrafts.get(uid) || { pestCode: '', sev: '', notes: '' };
    const location = String(firstNonEmptyValue(row.LOCATIONCODE, row.locationcode, '-'));
    const lot = String(firstNonEmptyValue(row.LOTCODE, row.lotcode, '-'));
    const available = bloomscapesGrowerQuantity(row,['PTRAVAILABLE', 'ptravailable', 'PRTAVAILABLE', 'prtavailable']);
    const hand = bloomscapesGrowerQuantity(row,['PTRONHAND', 'ptronhand', 'PTR_ON_HAND', 'ptr_on_hand']);
    const availableText = available === null ? 'Unknown' : formatShearDecisionNumber(available);
    const handText = hand === null ? 'Unknown' : formatShearDecisionNumber(hand);
    return `<section class="grower-inventory-row" data-grower-row-uid="${escapeHtml(uid)}"><button type="button" class="grower-row-toggle" aria-expanded="${expanded}" onclick="return toggleGrowerScoutRow('${encoded}')"><span>Loc ${escapeHtml(location)} · Lot ${escapeHtml(lot)}</span><strong>Avail ${escapeHtml(availableText)} · OH ${escapeHtml(handText)}</strong></button>${expanded ? `<div class="grower-row-details"><div class="grower-scout-input-grid"><label>Pest Code / ID<input data-grower-draft-field="pestCode" value="${escapeHtml(draft.pestCode)}" maxlength="80" oninput="return updateGrowerScoutDraft(this)"></label><label>Sev (0–50)<input type="number" min="0" max="50" step="1" inputmode="numeric" data-grower-draft-field="sev" value="${escapeHtml(draft.sev)}" oninput="return updateGrowerScoutDraft(this)"></label></div><label class="grower-scout-notes">Notes<textarea data-grower-draft-field="notes" rows="2" oninput="return updateGrowerScoutDraft(this)">${escapeHtml(draft.notes)}</textarea></label><button type="button" class="grower-scout-save" onclick="return saveGrowerScoutRowLog('${encoded}', this)">Save scouting log</button></div>` : ''}</section>`;
}

/** @param {object} row Inventory source row. @returns {[string,string]} The block alpha and normalized block labels. */
function bloomscapesWorkLocationParts(row) {
    const location=LocationCode.normalize(row.LOCATIONCODE || row.locationcode);
    const block=LocationCode.base(location);
    const alpha=block.includes('.') ? block.split('.')[0] : getDriveBlockAlphaLabel(getDriveBlockAlphaValue(row));
    return [alpha,block || 'No location'];
}

/** @param {object} row Inventory source row. @param {string} mode Current browse grouping. @returns {string[]} Ordered drill labels. */
function bloomscapesWorkBrowseParts(row,mode) {
    const identity=bloomscapesWorkBrowserIdentity(row);
    if (mode!=='block') return [identity.common,identity.size,identity.lot || identity.season];
    const [alpha,base]=bloomscapesWorkLocationParts(row);
    const number=base.startsWith(alpha+'.') ? base.slice(alpha.length+1) : base;
    return [alpha,number,identity.location];
}

function blockWalkInput({key,label,choices,value}) {
    const escaped = escapeHtml(String(value));
    if (choices === false) return `<label>${label}<input name="${key}" aria-label="${label}" readonly value="${escaped}"></label>`;
    if (!choices) return `<label>${label}<input name="${key}" aria-label="${label}" value="${escaped}" maxlength="500"></label>`;
    const options = ['',...choices].map(choice=>`<option value="${choice}" ${choice===value?'selected':''}>${choice||'—'}</option>`);
    return `<label>${label}<select name="${key}" aria-label="${label}">${options.join('')}</select></label>`;
}
function blockWalkEvidenceInput(label,key,row,inputmode = '') {
    const value = escapeHtml(String(blockWalkRowValue(row,key) || ''));
    return `<label>${label}<input name="${key}" value="${value}" inputmode="${inputmode}"></label>`;
}
function blockWalkRowSplits(prior,identity) {
    return (prior.length ? prior : [{target_season:identity.season,target_salesyear:identity.year,eval_pct:0}])
        .map(split=>`<div data-bw-split><label>SEASON<input name="target_season" value="${escapeHtml(split.target_season)}" maxlength="3" required></label>
            <label>SALESYEAR<input name="target_salesyear" inputmode="numeric" value="${escapeHtml(String(split.target_salesyear))}" required></label>
            <label>Eval %<input name="eval_pct" type="number" min="0" max="100" step="0.01" value="${split.eval_pct}" required></label>
            <output aria-label="Reclass quantity"></output></div>`).join('');
}
function blockWalkDetailMarkup(row,identity,fields,receipt,splits) {
    return `<form method="dialog"><header><strong>${escapeHtml(identity.name)} · ${escapeHtml(identity.location)}</strong>
        <span class="bw-badge">EVAL</span><button type="button" data-bw-close data-secondary-back aria-label="Close">×</button></header>
        ${buildInventoryQuantityChipsHtml(row,{layout:'row',compact:true,locationMetricItem:row,sourceView:'drive',preserveUnknown:true})}
        <fieldset ${receipt.locked?'disabled':''}>
        <div class="bw-field-grid">${blockWalkEvidenceInput('SPEC','spec',row,'decimal')}
        ${blockWalkEvidenceInput('CALIPER','caliper',row,'decimal')}${blockWalkEvidenceInput('LOC MATCH %','match',row,'decimal')}
        ${blockWalkEvidenceInput('AV NOTE','av_note',row)}${blockWalkEvidenceInput('COMMENTS','locationnote',row)}
        ${fields.map(blockWalkInput).join('')}</div>
        <label>Photos<input type="file" accept="image/*" multiple data-bw-photo></label>
        <output data-bw-photo-result aria-live="polite"></output>
        <div data-bw-splits>${blockWalkRowSplits(splits,identity)}</div>
        <button type="button" data-bw-add-split>Add split</button><button type="submit">Save evaluation</button>
        </fieldset><output data-bw-result aria-live="polite"></output></form>`;
}
function readBlockWalkSplits(form) {
    return [...form.querySelectorAll('[data-bw-split]')].map(split=>({
        target_season:split.querySelector('[name=target_season]').value.trim().toUpperCase(),
        target_salesyear:Number(split.querySelector('[name=target_salesyear]').value),
        eval_pct:Number(split.querySelector('[name=eval_pct]').value)
    }));
}
function paintBlockWalkQuantities(form,row) {
    const slots = [...form.querySelectorAll('[data-bw-splits] output')];
    try {
        const quantities = blockWalkSplitQuantities(row,readBlockWalkSplits(form).map(split=>split.eval_pct));
        slots.forEach((slot,index)=>{ slot.value = String(quantities[index]); });
    } catch (error) {
        slots.forEach(slot=>{ slot.value = '—'; });
        form.querySelector('[data-bw-result]').value = error.message;
    }
}
function blockWalkEvidenceChanges(form,row) {
    const data = new FormData(form);
    return Object.fromEntries(['spec','caliper','match','av_note','locationnote']
        .filter(key=>data.get(key)!==String(blockWalkRowValue(row,key) ?? ''))
        .map(key=>[key,data.get(key)]));
}
async function saveBlockWalkDetail(form,context) {
    const {row,identity,fields,receipt,settled,splits} = context;
    const result = form.querySelector('[data-bw-result]');
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
        const nextSplits = readBlockWalkSplits(form);
        blockWalkSplitQuantities(row,nextSplits.map(split=>split.eval_pct));
        const scopedFields = blockWalkFieldChanges(new FormData(form),fields);
        const evidence = blockWalkEvidenceChanges(form,row);
        const changedSplits = JSON.stringify(splits.map(({target_season,target_salesyear,eval_pct}) =>
            ({target_season,target_salesyear,eval_pct})))!==JSON.stringify(nextSplits);
        const next = await runBlockWalkCommand('save',identity,{p_row_id:identity.uid,p_fields:scopedFields,
            p_splits:changedSplits ? nextSplits : null});
        if (Object.keys(evidence).length) {
            const published = await publishRowEvaluationToMasterAndNotes(row,evidence,{prefix:'lsn-',complete:false});
            if (!published) throw Error('Block Walk fields saved. Retry the evaluation publication.');
        }
        form.closest('dialog').close();
        settled(next || receipt);
    } catch (error) { result.value = error.message; }
    finally { submit.disabled = false; }
}
async function sendBlockWalkPhotos(input,row) {
    const status = input.form.querySelector('[data-bw-photo-result]');
    const files = [...input.files];
    const queued = files.map(file=>queueDetailRowPhoto(row,'lsn-',file));
    if (!queued.length) return;
    status.value = 'Uploading…';
    try {
        await Promise.all(getDetailRowPhotoUploadPromises(row,'lsn-'));
        status.value = queued.every(Boolean) && !hasUnsettledDetailRowPhotos(row,'lsn-') ? '✓ UPLOADED' : 'Photo upload pending';
    } catch (error) { status.value = error.message; }
}
function bindBlockWalkDetail(dialog,context) {
    const {row,identity} = context;
    const form = dialog.querySelector('form');
    dialog.querySelector('[data-bw-close]').addEventListener('click',()=>dialog.close());
    form.addEventListener('submit',event=>{ event.preventDefault(); void saveBlockWalkDetail(form,context); });
    form.addEventListener('input',event=>{ if (event.target.name==='eval_pct') paintBlockWalkQuantities(form,row); });
    form.querySelector('[data-bw-add-split]').addEventListener('click',()=>{
        const group = form.querySelector('[data-bw-splits]');
        if (group.children.length===8) return;
        group.insertAdjacentHTML('beforeend',blockWalkRowSplits([],identity));
        paintBlockWalkQuantities(form,row);
    });
    form.querySelector('[data-bw-photo]').addEventListener('change',event=>void sendBlockWalkPhotos(event.target,row));
    dialog.addEventListener('close',()=>{
        updateGlobalBackButton();
        dialog.remove();
    },{once:true});
    paintBlockWalkQuantities(form,row);
}

/** @param {object} row Exact Drive stock row. @param {object} identity Row and block keys. @param {object} receipt Current authorized review state. @param {Function} settled On confirmed save. @returns {void} Opens the Block Walk detail. */
function openBlockWalkDetail(row,identity,receipt,settled) {
    const dialog = document.createElement('dialog');
    dialog.className = 'block-walk-dialog';
    dialog.setAttribute('aria-label','Block Walk Item Detail');
    const overrides = receipt.overrides.find(entry=>entry.row_unique_id===identity.uid)?.fields;
    const fields = blockWalkEditableFields(row,overrides);
    const splits = receipt.splits.filter(entry=>entry.row_unique_id===identity.uid);
    dialog.innerHTML = blockWalkDetailMarkup(row,identity,fields,receipt,splits);
    bindBlockWalkDetail(dialog,{row,identity,fields,receipt,settled,splits});
    document.body.append(dialog);
    dialog.showModal();
    updateGlobalBackButton();
}

/** @param {object} receipt Authorized split readback. @param {string} id Physical row identity. @param {Array} missing Unset finish gates. @returns {string} Executive review controls. */
function blockWalkSplitReviewHtml(receipt,id,missing) {
    if (!receipt.executive) return '';
    const rowSplits = receipt.splits.filter(item=>item.row_unique_id===id);
    return rowSplits.map(split=>`<fieldset data-bw-gate="review_decision" data-bw-split-id="${split.split_index}" data-bw-row-id="${escapeHtml(id)}"
        ${!split.review_decision && missing.includes('review_decision')?'aria-invalid="true"':''} ${receipt.locked?'disabled':''}>
        <legend>${escapeHtml(split.target_season)} · ${split.target_salesyear} · Eval ${split.eval_pct}%</legend>
        <button type="button" data-bw-split-review="agree" aria-pressed="${split.review_decision==='agree'}">✓ Agree</button>
        <label>Override % <input type="number" min="0" max="100" step=".01" value="${split.override_pct??''}" data-bw-override></label>
        <button type="button" data-bw-split-review="override" aria-pressed="${split.review_decision==='override'}">✎ Override %</button></fieldset>`).join('');
}

const blockWalkExecutiveNames = new Set(['dylan_collyge','megan_kelly']);
const blockWalkFilters = [['season','SEASON'],['year','SALESYEAR'],['alpha','BLOCKALPHA'],['number','BLOCKNUMBER'],['owner','EVAL USER']];
const blockWalkPanels = new WeakMap();

/** @returns {boolean} Whether the current identity may enter its Park Hill Block Walks workspace. */
function canOpenBlockWalksView() {
    const actor = String(currentUser || '').toLowerCase();
    return usesScopedProductionSoc() && getBloomscapesFarm()==='10-PH' && !borrowedHelpPreview()
        && (blockWalkExecutiveNames.has(actor) || ['eval','evaluator'].includes(getCurrentRoleAccessValue()));
}
function blockWalkRows(owners) {
    return bloomscapesWorkBrowserRows().filter(row=>bloomscapesRowFarm(row)==='10-PH' && row.present_in_drive!==false)
        .map(row=>{
            const identity = blockWalkIdentity(row);
            if (identity && owners) identity.owner = resolveExactOwnerForRow(row,owners,'10-PH') || identity.owner;
            return {row,identity};
        }).filter(entry=>entry.identity);
}
function blockWalkFilterHtml(entries,[key,label],selected) {
    const values = [...new Set(entries.map(({identity})=>identity[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const options = values.map(value=>`<option value="${escapeHtml(value)}" ${selected===value?'selected':''}>${escapeHtml(value)}</option>`);
    return `<label>${label}<select data-bw-filter="${key}"><option value="">All</option>${options.join('')}</select></label>`;
}
function blockWalkGroup(entries) {
    const groups = new Map();
    for (const entry of entries) {
        const {alpha,number} = entry.identity;
        const key = alpha+'.'+number;
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(entry);
    }
    return groups;
}
function blockWalkFlagsText(name) {
    return {house_writing:'House Writing',priority:'Priority',regrade:'Regrade',shotgun_space:'Shotgun Space',
        review_decision:'Split review',split_percentage:'Split percentages',empty_block:'Inventory'}[name] || name;
}
function blockWalkFlagMarkup(key,value,item,missing,locked) {
    const choices = [true,false].map(option=>`<button type="button" data-bw-review="${key}" data-bw-item="${escapeHtml(item)}"
        data-bw-value="${option}" aria-pressed="${value===option}" ${locked?'disabled':''}>${option?'Y':'N'}</button>`);
    return `<fieldset data-bw-gate="${key}" ${value==null && missing.includes(key)?'aria-invalid="true"':''}><legend>${blockWalkFlagsText(key)}</legend>${choices.join('')}</fieldset>`;
}
function blockWalkReviewsHtml(receipt,entries,missing) {
    if (!receipt.executive) return '';
    const names = [...new Set(entries.map(entry=>entry.identity.item))];
    const flags = names.map(item=>{
        const recorded = receipt.flags?.find(flag=>flag.itemcode===item) || {};
        return `<article class="bw-item-flags"><strong>${escapeHtml(item)}</strong>${
            ['priority','regrade','shotgun_space'].map(key=>blockWalkFlagMarkup(key,recorded[key],item,missing,receipt.locked)).join('')}</article>`;
    });
    return blockWalkFlagMarkup('house_writing',receipt.house_writing,'',missing,receipt.locked)+flags.join('')+
        '<button type="button" data-bw-finish '+(receipt.locked?'disabled':'')+'>Finish Block &amp; Send Reclass PDF</button>';
}
function blockWalkRowMarkup({row,identity},state) {
    const {receipt,missing} = state;
    return `<article><button type="button" data-bw-row="${escapeHtml(identity.uid)}"><strong>${escapeHtml(identity.name)}</strong>
        <span>${escapeHtml([identity.location,identity.item,identity.year,identity.season].join(' · '))}</span>
        <span>Available ${escapeHtml(String(blockWalkRowValue(row,'ptravailable')??'—'))}</span></button>
        ${blockWalkSplitReviewHtml(receipt,identity.uid,missing)}</article>`;
}
function renderBlockWalkGroup(state) {
    const block = state.entries.get(state.block);
    const selected = state.allEntries.get(state.block);
    const counts = block?.length ?? 0;
    const body = state.panel.querySelector('[data-bw-result]');
    if (!counts || !state.receipt) {
        body.textContent = counts ? (state.status || 'Loading block evidence…') : 'Choose a block';
        return;
    }
    const clear = state.receipt.locked ? '<strong>Finished · Locked</strong>' : '';
    const items = block.slice(state.page*40,state.page*40+40).map(entry=>blockWalkRowMarkup(entry,state));
    const flags = blockWalkReviewsHtml(state.receipt,selected,state.missing);
    body.innerHTML = `<p role="status">${escapeHtml(state.status || state.missing.map(blockWalkFlagsText).join(' · '))} ${clear}</p>${flags}
        <section class="bw-rows">${items.join('')}</section><nav aria-label="Block rows">
        <button type="button" data-bw-page="-1" ${state.page===0?'disabled':''}>Previous</button>
        <span>${state.page*40+1}–${Math.min(counts,(state.page+1)*40)} of ${counts}</span>
        <button type="button" data-bw-page="1" ${(state.page+1)*40>=counts?'disabled':''}>Next</button></nav>`;
}
function renderBlockWalkFilters(state) {
    const options = blockWalkFilters.map(filter=>blockWalkFilterHtml(state.rows,filter,state.filters[filter[0]]));
    if (state.executive) options.push(`<label>Walk Status<select data-bw-filter="status"><option value="">All</option>
        <option value="open" ${state.filters.status==='open'?'selected':''}>Open</option>
        <option value="locked" ${state.filters.status==='locked'?'selected':''}>Finished</option></select></label>`);
    const blocks = [...state.entries.keys()].filter(key=>!state.filters.status || (state.statusByBlock.get(key) || 'open')===state.filters.status);
    blocks.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    options.push('<label>Block <select data-bw-block><option value="">Choose a block</option>'+
        blocks.map(key=>`<option value="${key}" ${key===state.block?'selected':''}>${key}</option>`).join('')+'</select></label>');
    state.panel.querySelector('[data-bw-filters]').innerHTML = options.join('');
}
function currentBlockWalkVisit(state,block) {
    return blockWalkViewIsCurrent(state) && state.block===block;
}
async function selectBlockWalkGroup(state,block) {
    state.block = block;
    state.page = 0;
    state.receipt = null;
    state.status = '';
    state.missing = [];
    renderBlockWalkGroup(state);
    if (!state.entries.has(block)) return;
    try {
        const receipt = await runBlockWalkCommand('read',state.entries.get(block)[0].identity);
        if (!currentBlockWalkVisit(state,block)) return;
        state.receipt = receipt;
        state.statusByBlock.set(block,receipt.locked?'locked':'open');
    } catch (error) { state.status = error.message; }
    if (currentBlockWalkVisit(state,block)) renderBlockWalkGroup(state);
}
function applyBlockWalkFilters(state) {
    state.entries = blockWalkGroup(state.rows.filter(({identity})=>blockWalkFilters.every(([name])=>
        !state.filters[name] || identity[name]===state.filters[name])));
    if (state.filters.status) {
        for (const key of state.entries.keys()) {
            if ((state.statusByBlock.get(key) || 'open')!==state.filters.status) state.entries.delete(key);
        }
    }
}
function blockWalkChange(state,target) {
    if (target.matches('[data-bw-block]')) return void selectBlockWalkGroup(state,target.value);
    const key = target.dataset.bwFilter;
    if (!key) return;
    state.filters[key] = target.value;
    applyBlockWalkFilters(state);
    renderBlockWalkFilters(state);
    if (!state.entries.has(state.block)) void selectBlockWalkGroup(state,'');
    else renderBlockWalkGroup(state);
}
function blockWalkReviewPayload(button) {
    if (button.dataset.bwReview==='house_writing') return {house_writing:button.dataset.bwValue==='true'};
    if (button.dataset.bwReview) return {itemcode:button.dataset.bwItem,flag:button.dataset.bwReview,value:button.dataset.bwValue==='true'};
    const {bwSplitId,bwRowId} = button.closest('[data-bw-split-id]').dataset;
    const percentage = button.parentElement.querySelector('[data-bw-override]').value;
    if (button.dataset.bwSplitReview==='override' && !percentage) throw Error('Enter the override percentage.');
    return {row_unique_id:bwRowId,split_index:Number(bwSplitId),review_decision:button.dataset.bwSplitReview,override_pct:percentage || null};
}
async function blockWalkExecutiveCommand(state,button) {
    const {block} = state;
    const identity = state.entries.get(block)?.[0]?.identity;
    if (state.busy || !identity || !state.receipt?.executive || state.receipt.locked) return;
    state.busy = true;
    button.disabled = true;
    try {
        if (button.matches('[data-bw-finish]')) {
            const result = await runBlockWalkCommand('finish',identity);
            if (!currentBlockWalkVisit(state,block)) return;
            state.missing = result.missing || [];
            if (result.locked) {
                state.receipt = {...state.receipt,locked:true};
                state.status = 'Block locked. One Reclass PDF queued.';
                state.statusByBlock.set(block,'locked');
            }
        } else {
            const receipt = await runBlockWalkCommand('review',identity,{p_action:blockWalkReviewPayload(button)});
            if (currentBlockWalkVisit(state,block)) state.receipt = receipt;
        }
    } catch (error) { state.status = error.message; }
    finally { state.busy = false; }
    if (currentBlockWalkVisit(state,block)) renderBlockWalkGroup(state);
}
function editBlockWalkRow(state,id) {
    const block = state.block;
    const item = state.entries.get(block)?.find(entry=>entry.identity.uid===id);
    if (!item) return;
    openBlockWalkDetail(resolveCanonicalInventoryRow(item.row) || item.row,item.identity,state.receipt,receipt=>{
        if (!currentBlockWalkVisit(state,block)) return;
        state.receipt = receipt;
        renderBlockWalkGroup(state);
    });
}
function blockWalkClick(state,target) {
    const button = target.closest('button');
    if (!button || !state.receipt) return;
    if (button.dataset.bwPage) {
        state.page += Number(button.dataset.bwPage);
        renderBlockWalkGroup(state);
        return;
    }
    if (button.dataset.bwRow) return editBlockWalkRow(state,button.dataset.bwRow);
    if (button.matches('[data-bw-finish],[data-bw-review],[data-bw-split-review]')) void blockWalkExecutiveCommand(state,button);
}
async function readBlockWalkStatuses(state) {
    try {
        const statuses = await runBlockWalkCommand('status');
        if (!blockWalkViewIsCurrent(state)) return;
        state.statusByBlock = new Map(statuses.map(({alpha,number,locked})=>[alpha+'.'+number,locked?'locked':'open']));
        renderBlockWalkFilters(state);
    } catch (error) {
        window.GncRuntimeWatchdog?.capture?.(error,{action:'block_walk_status'});
    }
}
async function hydrateBlockWalkOwners(state,visit) {
    try {
        const receipt = await readEvalReportsScope('10-PH');
        if (!blockWalkViewIsCurrent(state) || state.visit!==visit) return;
        const owners = new Map(receipt.evaluators.flatMap(({username,row_ids})=>row_ids.map(uid=>[uid,username])));
        state.rows = blockWalkRows(owners);
        state.allEntries = blockWalkGroup(state.rows);
        applyBlockWalkFilters(state);
        renderBlockWalkFilters(state);
        if (state.block && !state.entries.has(state.block)) void selectBlockWalkGroup(state,'');
        else renderBlockWalkGroup(state);
    } catch (error) {
        if (blockWalkViewIsCurrent(state) && state.visit===visit) window.GncRuntimeWatchdog?.capture?.(error,{action:'block_walk_owners'});
    }
}
function blockWalkViewIsCurrent(state) {
    return state.panel.isConnected && getCurrentVisibleViewId()==='block-walks'
        && state.owner===getSupabaseReadIdentityScope() && canAccessView('block-walks');
}

async function hydrateBlockWalkWorkspace(state) {
    if (state.visit===navTransitionSeq) return;
    const visit = state.visit = navTransitionSeq;
    try {
        await ensureDatasetLoaded('master','full');
        if (!blockWalkViewIsCurrent(state) || state.visit!==visit) return;
        await hydrateBlockWalkOwners(state,visit);
    } catch (error) {
        if (blockWalkViewIsCurrent(state) && state.visit===visit) window.GncRuntimeWatchdog?.capture?.(error,{action:'block_walk_inventory'});
    }
}

/** @param {HTMLElement} panel Authorized workspace root. @returns {void} Mounts a signed-in Block Walks list. */
function renderBlockWalksView(panel) {
    const owner = getSupabaseReadIdentityScope();
    const previous = blockWalkPanels.get(panel);
    if (previous?.owner===owner) { void hydrateBlockWalkWorkspace(previous); return; }
    previous?.controller.abort();
    const controller = new AbortController();
    const state = {panel,owner,controller,filters:{},statusByBlock:new Map(),
        executive:blockWalkExecutiveNames.has(String(currentUser || '').toLowerCase())};
    blockWalkPanels.set(panel,state);
    panel.innerHTML = '<div data-bw-filters></div><div data-bw-result></div>';
    panel.addEventListener('change',event=>blockWalkChange(state,event.target),{signal:controller.signal});
    panel.addEventListener('click',event=>blockWalkClick(state,event.target),{signal:controller.signal});
    state.rows = blockWalkRows();
    state.entries = blockWalkGroup(state.rows);
    state.allEntries = state.entries;
    renderBlockWalkFilters(state);
    void selectBlockWalkGroup(state,'');
    if (state.executive) void readBlockWalkStatuses(state);
    void hydrateBlockWalkWorkspace(state);
}

const inventoryHubModules = [
    ['inventory-office','Inventory Office','ph-buildings',()=>canAccessView('moves')],
    ['block-walks','Block Walks','ph-map-trifold',canOpenBlockWalksView]
];

/** @param {string} view Requested route. @returns {boolean} Whether the active account can open the route. */
function canOpenInventoryHubRoute(view) {
    if (!usesScopedProductionSoc() || !nativeAuthSessionActive || !getNavigationVisibilityIdentity()) return false;
    return view === 'inventory' ? inventoryHubModules.some(([, , , allowed])=>allowed()) : canOpenBlockWalksView();
}

function createInventoryHubButton(documentRef,route,label,icon) {
    const button = documentRef.createElement('button');
    button.type = 'button';
    button.dataset.inventoryHubRoute = route;
    const mark = documentRef.createElement('i');
    mark.className = 'ph-duotone '+icon;
    mark.setAttribute('aria-hidden','true');
    const title = documentRef.createElement('span');
    title.textContent = label;
    button.append(mark,title);
    bindFastPressTarget(button,'invoke','switchView',[route],label);
    return button;
}

/** @param {HTMLElement} drawer Menu business-area container. @returns {void} Updates its Inventory destination. */
function mountInventoryHubMenu(drawer) {
    if (!usesScopedProductionSoc() || !drawer) return;
    let button = drawer.querySelector('#drawer-inventory-btn');
    if (!canAccessView('inventory')) { button?.remove(); return; }
    if (button) return;
    button = createInventoryHubButton(drawer.ownerDocument,'inventory','Inventory','ph-buildings');
    button.id = 'drawer-inventory-btn';
    button.className = 'inventory-hub-menu-link ui-action';
    drawer.prepend(button);
}

/** @param {string} view Primary view. @returns {void} Creates its root before the shared router displays it. */
function mountInventoryHubRoute(view) {
    if (!['inventory','block-walks'].includes(view) || getViewElementById(view)) return;
    const wrapper = document.getElementById('view-wrapper');
    if (!wrapper) return;
    const section = document.createElement('section');
    section.id = 'view-'+view;
    section.className = 'hidden';
    section.setAttribute('aria-label',view==='inventory' ? 'Inventory' : 'Block Walks');
    wrapper.append(section);
}

/** @param {string} view Primary view. @returns {boolean} Whether the Inventory renderer owns this route. */
function renderInventoryHubRoute(view) {
    if (!['inventory','block-walks'].includes(view)) return false;
    const root = getViewElementById(view);
    if (!root || !canAccessView(view)) return true;
    if (view==='block-walks') { renderBlockWalksView(root); return true; }
    const visible = inventoryHubModules.filter(([, , , allowed])=>allowed());
    const signature = visible.map(([route])=>route).join('|');
    if (root.dataset.inventoryHubChoices === signature) return true;
    root.dataset.inventoryHubChoices = signature;
    root.replaceChildren(...visible.map(([route,label,icon])=>createInventoryHubButton(root.ownerDocument,route,label,icon)));
    return true;
}

/** @param {object[]} modules Home tile definitions. @returns {object[]} AgMetric Home tiles with Inventory in the Office slot. */
function withInventoryHubHomeTile(modules) {
    return modules.filter(({view})=>view!=='reports').map(module=>module.view==='inventory-office'
        ? {...module,view:'inventory',label:'Inventory',action:"switchView('inventory')"} : module);
}

/** @param {HTMLElement} section Legacy Inventory browse surface. @returns {void} Links to Block Walks from existing routes. */
function mountBlockWalksTab(section) {
    if (!canAccessView('block-walks') || section.querySelector('[data-block-walks-tab]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.blockWalksTab = '';
    button.textContent = 'Block Walks';
    section.querySelector('[data-main-browse-filters]').append(button);
    bindFastPressTarget(button,'invoke','switchView',['block-walks'],'Block Walks');
}
