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

/** @param {object} tile Display fields. @param {string} attribute Drill target attribute. @param {Function} html Escape text. @returns {string} Module tile. */
/** @param {object} tile Display fields. @param {string} attribute Drill target attribute. @param {Function} html Escape text. @returns {string} Module tile. */
function drilldownTile({key,label,summary,badge,icon='ph-map-trifold'},attribute,html) {
    return '<button type="button" class="home-module-tile block-drilldown-tile" '+attribute+'="'+html(key)+'">'+
        '<i class="ph-duotone '+icon+'" aria-hidden="true"></i><strong>'+html(label)+'</strong>'+
        '<span>'+html(summary)+'</span>'+(badge ? '<span class="block-drilldown-badge">'+html(badge)+'</span>' : '')+'</button>';
}

/** @param {object} row Display fields. @param {string} attribute Drill target. @param {Function} html Escape text. @returns {string} Full-width drill row. */
function drilldownRow({key,label,marker=label,summary,badge},attribute,html) {
    const status = badge ? '<span class="block-drilldown-badge">'+html(badge)+'</span>' : '';
    return '<button type="button" class="block-drilldown-tile block-drilldown-row" '+attribute+'="'+html(key)+'">'+
        '<span class="block-drilldown-marker" aria-hidden="true">'+html(marker)+'</span>'+
        '<span class="block-drilldown-copy"><strong>'+html(label)+'</strong><small>'+html(summary)+'</small></span>'+
        status+'<i class="ph-bold ph-caret-right" aria-hidden="true"></i></button>';
}

/** @param {string} alpha Block alpha. @param {string} number Block number. @returns {string} Display location. */
/** @param {string} alpha Block alpha. @param {string} number Block number. @returns {string} Display location. */
function drilldownBlockLabel(alpha,number) {
    if (/^\d+[A-Z]+$/.test(number)) return number;
    if (alpha==='Unspecified' || number==='Unspecified') return 'Unspecified';
    return /^[A-Z]+$/.test(alpha) && /^\d+$/.test(number)
        ? alpha+'.'+number.padStart(2,'0')+'.000' : [alpha,number].join('.');
}

/** @param {Array} rows Source rows. @param {Function} groupKey Grouping function. @returns {Map} Naturally sorted groups. */
/** @param {Array} rows Source rows. @param {Function} groupKey Grouping function. @returns {Map} Naturally sorted groups. */
function drilldownGroups(rows,groupKey) {
    const groups = new Map();
    for (const row of rows) {
        const key = groupKey(row);
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(row);
    }
    return new Map([...groups].sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true})));
}

/** @param {unknown} raw Farm location or reverse field alias. @returns {string[]} Block alpha and number keys. */
/** @param {unknown} raw Farm location or reverse field alias. @returns {string[]} Block alpha and number keys. */
function locationDrillKeys(raw) {
    const value = String(raw ?? '').trim().toUpperCase();
    const reverse = /^(\d+)([A-Z]+)$/.exec(value);
    if (reverse) return [reverse[1],value];
    const match = /^([A-Z]+)[. -]?(\d+)(?:[. -]\d+)?$/.exec(value);
    if (match) return [match[1],match[2].replace(/^0+(?=\d)/,'')];
    return [/^[A-Z]+$/.test(value) ? value : 'Unspecified','Unspecified'];
}

/** @param {Array} entries Physical rows and identities. @returns {Map} Entries indexed by exact block. */
function blockWalkGroup(entries) {
    return drilldownGroups(entries,({identity})=>identity.alpha+'.'+identity.number);
}

function sourceValue(row,keys) {
    return keys.map(key=>blockWalkRowValue(row,key)).find(value=>value!=null && String(value).trim()!=='');
}

/** @param {object} row Canonical inventory row. @param {object} identity Row and lot identity. @returns {string} Normalized sales year. */
function blockWalkSaleYear(row,identity) {
    const year = String(sourceValue(row,['salesyear','saleyear','sale_year']) ?? identity.year ?? '').trim();
    return /^\d{2}$/.test(year) ? '20'+year : year;
}

/** @param {object} row Canonical inventory row. @returns {object} Individual metrics. */
function blockWalkMetrics(row) {
    return {
        available:sourceValue(row,['ptravailable']),
        onHand:sourceValue(row,['ptronhand']),
        review:sourceValue(row,['ptrreviewed','ptrreview']),
        openStock:sourceValue(row,['s_lts','open_stock','openstock','Open Stock'])
    };
}

function metricNumber(value) {
    const number = Number(String(value ?? '').replaceAll(',',''));
    return Number.isFinite(number) ? number : 0;
}

/** @param {Array} entries Physical rows and identities. @returns {object} Summed metrics and seasons. */
function blockWalkTotals(entries) {
    const totals = {available:0,onHand:0,review:0,openStock:0,count:entries.length,seasons:[]};
    const seasons = new Set();
    for (const {row,identity} of entries) {
        const metrics = blockWalkMetrics(row);
        for (const key of Object.keys(metrics)) totals[key] += metricNumber(metrics[key]);
        if (identity.season) seasons.add(identity.season);
    }
    totals.seasons = [...seasons].sort();
    return totals;
}

function aggregateItem(item,entries) {
    const ordered = entries.slice().sort((a,b)=>a.identity.location.localeCompare(b.identity.location,undefined,{numeric:true}));
    const first = ordered[0];
    const years = drilldownGroups(ordered,({row,identity})=>blockWalkSaleYear(row,identity) || 'Unspecified');
    return {item,entries:ordered,name:first.identity.name,sourceItem:first.identity.item,
        sizes:[...new Set(ordered.map(({row})=>blockWalkRowValue(row,'contsize')).filter(Boolean))],
        owners:[...new Set(ordered.map(({identity})=>identity.owner).filter(Boolean))],
        priority:entries.some(({identity})=>identity.season==='S1'),
        years:[...years].map(([year,rows])=>({year,...blockWalkTotals(rows)})),total:blockWalkTotals(entries)};
}

/** @param {Array} entries Physical rows from one block. @returns {Array} Items with all rows and rollups. */
function aggregateBlockWalkItems(entries) {
    const items = drilldownGroups(entries,({identity})=>identity.item.trim().toUpperCase());
    return [...items].map(([item,rows])=>aggregateItem(item,rows))
        .sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}) || a.item.localeCompare(b.item));
}

/** @param {string} name Receipt flag or finish gate. @returns {string} Display label. */
function blockWalkGateLabel(name) {
    return {house_writing:'House Writing',priority:'Priority',regrade:'Regrade',shotgun_space:'Shotgun Space',
        review_decision:'Split review',split_percentage:'Split percentages',empty_block:'Inventory'}[name] || name;
}

/** @param {string} key Flag name. @param {?boolean} value Acknowledged value. @param {string} item Source itemcode.
 * @param {Array} missing Missing finish gates. @param {boolean} locked Whether edits are closed. @returns {string} Flag controls. */
function blockWalkFlagMarkup(key,value,item,missing,locked) {
    const choices=[true,false].map(option=>`<button type="button" data-bw-review="${key}" data-bw-item="${escapeHtml(item)}"
        data-bw-value="${option}" aria-pressed="${value===option}" ${locked?'disabled':''}>${option?'Y':'N'}</button>`);
    return `<fieldset data-bw-gate="${key}" ${value==null && missing.includes(key)?'aria-invalid="true"':''}>
        <legend>${blockWalkGateLabel(key)}</legend>${choices.join('')}</fieldset>`;
}

/** @param {Array} entries Current block inventory. @param {string} itemcode Exact item. @returns {boolean} S1 Priority eligibility. */
function canSetBlockWalkPriority(entries,itemcode) {
    const item=itemcode.trim().toUpperCase();
    return entries?.some(({identity})=>identity.item.trim().toUpperCase()===item && identity.season==='S1') ?? false;
}

/** @param {object} identity Exact item within the selected block. @param {object} state Matching block receipt and finish gates.
 * @returns {string} Item-level flags displayed inside the card. */
function blockWalkItemFlags(identity,{receipt,missing=[],priority=false}) {
    if (!receipt?.executive) return '';
    const item=identity.item.trim().toUpperCase();
    const recorded=receipt.flags?.find(flag=>String(flag.itemcode ?? '').trim().toUpperCase()===item) ?? {};
    const keys=['priority','regrade','shotgun_space'];
    return keys.map(key=>blockWalkFlagMarkup(key,recorded[key],identity.item,missing,
        receipt.locked || key==='priority' && !priority)).join('');
}

/** @param {object} row Physical inventory row. @param {object} identity Walk identity. @returns {string} Canonical Drive card. */
function renderBlockWalkDriveCard(row,identity) {
    const canonical=resolveCanonicalInventoryRow(row) ?? row;
    const metadata=[identity.location,canonical.LOTCODE ?? canonical.lotcode,identity.season,identity.year && 'SY '+identity.year];
    const owner=identity.owner ? `<span class="bw-badge">EVAL: ${escapeHtml(identity.owner)}</span>` : '';
    return generateCard(canonical,'drive','status-green',{originView:'block-walks',workBuilder:true})+
        `<p class="bw-drive-meta">${escapeHtml(metadata.filter(Boolean).join(' · '))} ${owner}</p>`;
}

/** @param {object} row Physical row. @returns {string} Gallery from canonical Drive photo evidence. */
function renderBlockWalkGallery(row) {
    const urls=resolveCanonicalPhotoUrls(row,'drive');
    if (urls.length<2) return '';
    const photos=urls.slice(1).map(url=>getDirectImageUrl(url,'card-feature')).filter(url=>/^https?:|^blob:/.test(url))
        .map((url,index)=>`<img width="96" height="96" loading="lazy" decoding="async" src="${escapeHtml(url)}" alt="Photo ${index+2}">`);
    return photos.length ? '<div class="bw-drive-gallery" aria-label="Item photo gallery">'+photos.join('')+'</div>' : '';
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
function blockWalkDetailMarkup({row,identity,fields,receipt,splits,priority}) {
    return `<form method="dialog"><header><strong>Item Detail</strong>
        <button type="button" data-bw-close data-secondary-back aria-label="Close">×</button></header>
        ${renderBlockWalkDriveCard(row,identity)}${renderBlockWalkGallery(row)}
        <div class="bw-item-flags" data-bw-detail-flags>${blockWalkItemFlags(identity,{receipt,priority})}</div>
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
async function reviewBlockWalkDetailFlag(event,context) {
    const button=event.target.closest('[data-bw-review]');
    if (!button || button.disabled) return;
    event.stopPropagation();
    const {currentTarget}=event;
    const receipt=await context.review(button);
    if (!currentTarget.isConnected) return;
    if (!receipt) {
        currentTarget.closest('form').querySelector('[data-bw-result]').value='Review was not saved.';
        return;
    }
    context.receipt=receipt;
    currentTarget.innerHTML=blockWalkItemFlags(context.identity,context);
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
    dialog.querySelector('[data-bw-detail-flags]').addEventListener('click',event=>void reviewBlockWalkDetailFlag(event,context));
    paintBlockWalkQuantities(form,row);
}

/** @param {object} row Exact Drive stock row. @param {object} identity Row and block keys. @param {object} receipt Current authorized review state. @param {object} ports Review and save commands. @returns {void} Opens the Block Walk detail. */
function openBlockWalkDetail(row,identity,receipt,ports) {
    receipt=receipt ?? {overrides:[],splits:[],executive:false,locked:true};
    const dialog = document.createElement('dialog');
    dialog.className = 'block-walk-dialog';
    dialog.setAttribute('aria-label','Block Walk Item Detail');
    const overrides = receipt.overrides.find(entry=>entry.row_unique_id===identity.uid)?.fields;
    const fields = blockWalkEditableFields(row,overrides);
    const splits = receipt.splits.filter(entry=>entry.row_unique_id===identity.uid);
    const context={row,identity,fields,receipt,splits,...ports};
    dialog.innerHTML=blockWalkDetailMarkup(context);
    bindBlockWalkDetail(dialog,context);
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

const walkHierarchyNumbers=new Intl.NumberFormat('en-US');

/** @param {string} alpha Canonical alpha. @param {string} number Canonical number. @returns {string} Display block code. */
function blockWalkLocationLabel(alpha,number) {
    const normalized=String(Number(number));
    const parsed=parseCanonicalBlockKey(alpha+'.'+normalized,'route');
    return parsed?.block_code ?? alpha+'.'+String(number).padStart(2,'0');
}

function walkHierarchyBlockKey(identity) {
    return identity.alpha+'.'+identity.number;
}

function walkHierarchyStatus(status) {
    if (status==='locked') return 'Done';
    if (status==='progress') return 'In Progress';
    return 'Open';
}

function walkHierarchyAlphaRow(state,alpha,entries,quote) {
    const blocks=new Set(entries.map(entry=>walkHierarchyBlockKey(entry.identity)));
    const open=[...blocks].filter(key=>walkHierarchyStatus(state.statusByBlock.get(key))==='Open').length;
    const status=state.executive ? ' • '+open+'/'+blocks.size+' OPEN' : '';
    const summary=walkHierarchyNumbers.format(entries.length)+' ROWS • '+walkHierarchyNumbers.format(blocks.size)+' BLOCK NUMBERS'+status;
    return drilldownRow({key:alpha,label:alpha,marker:alpha,summary},'data-bw-alpha',quote);
}

function walkHierarchyLocationRow(state,key,entries,quote) {
    const {alpha,number}=entries[0].identity;
    const count=new Set(entries.map(({identity})=>identity.item.trim().toUpperCase())).size;
    const {available}=blockWalkTotals(entries);
    const summary=[entries.length+' ROWS',count+' ITEMS',walkHierarchyNumbers.format(available)+' AVAILABLE'].join(' • ');
    const badge=state.executive ? walkHierarchyStatus(state.statusByBlock.get(key)) : '';
    return drilldownRow({key,label:blockWalkLocationLabel(alpha,number),marker:'',summary,badge},'data-bw-block',quote);
}

/** @param {object} state Filtered block assignments and selected alpha. @param {Function} quote Escapes labels. @returns {string} The exact drill level. */
function renderBlockWalkHierarchy(state,quote) {
    const entries=[...state.entries.values()].flat();
    const rows=state.alpha ? [...state.entries].filter(([,items])=>items[0].identity.alpha===state.alpha)
        .map(([key,items])=>walkHierarchyLocationRow(state,key,items,quote))
        : [...drilldownGroups(entries,entry=>entry.identity.alpha)]
            .map(([key,items])=>walkHierarchyAlphaRow(state,key,items,quote));
    return rows.length ? '<div class="block-drilldown-list bw-hierarchy">'+rows.join('')+'</div>' : '<p>No matching blocks.</p>';
}

/** @param {object} entry Scoped inventory row and identity. @param {string} search Folded active query. @returns {boolean} Whether the row belongs to the visible search cohort. */
function matchesBlockWalkHierarchySearch({identity,row},search) {
    if (!search) return true;
    const values=[identity.alpha,blockWalkLocationLabel(identity.alpha,identity.number),identity.location,
        identity.item,identity.name,identity.owner,identity.season,identity.year,row?.lotcode ?? row?.LOTCODE];
    const haystack=values.map(value=>String(value ?? '').toLowerCase()).join(' ');
    return search.split(/\s+/).every(term=>haystack.includes(term));
}

function blockWalkMetricHtml(metrics) {
    const keys = [['available','Available'],['onHand','On Hand'],['review','Review'],['openStock','Open Stock']];
    return keys.map(([key,label])=>'<span>'+label+' <b>'+escapeHtml(String(metrics[key] ?? '—'))+'</b></span>').join('');
}
function blockWalkSummary({year,available,onHand,review,openStock,count,seasons}) {
    const label = year ? 'SY '+year : 'All sales years';
    return '<div class="bw-metrics" data-bw-salesyear="'+escapeHtml(year || 'all')+'"><strong>'+escapeHtml(label)+'</strong>'+
        blockWalkMetricHtml({available,onHand,review,openStock})+'<span>'+count+' rows</span>'+
        '<span>'+escapeHtml(seasons.join(' · '))+'</span></div>';
}
function blockWalkEvidence(identity,receipt) {
    const splits = (receipt?.splits || []).filter(split=>split.row_unique_id===identity.uid);
    const splitText = splits.map(split=>[split.target_season,'SY '+split.target_salesyear,
        (split.override_pct ?? split.eval_pct)+'%',split.reclass_qty+' Reclass'].join(' · '));
    const overrides = receipt?.overrides?.find(entry=>entry.row_unique_id===identity.uid)?.fields || {};
    const fields = Object.entries(overrides).map(([name,value])=>name.replaceAll('_',' ')+': '+(value ?? '—'));
    return [...splitText,...fields].map(value=>'<span>'+escapeHtml(value)+'</span>').join('');
}
function blockWalkRowMarkup({row,identity},state,priority) {
    const {receipt,missing}=state;
    const key=escapeHtml(identity.uid);
    return '<article class="bw-row" data-bw-card="'+key+'">'+renderBlockWalkDriveCard(row,identity)+
        '<div class="bw-item-flags">'+blockWalkItemFlags(identity,{receipt,missing,priority})+'</div>'+
        '<div class="bw-row-evidence">'+blockWalkEvidence(identity,receipt)+'</div>'+
        '<button type="button" data-bw-row="'+key+'">Open Item Detail</button>'+
        (receipt ? blockWalkSplitReviewHtml(receipt,identity.uid,missing) : '')+'</article>';
}
function blockWalkItemMarkup(item,state) {
    const priority=canSetBlockWalkPriority(state.allEntries.get(state.block),item.sourceItem);
    const meta=[item.item,item.sizes.join(', '),item.owners.join(', ')].filter(Boolean).join(' · ');
    return '<section class="bw-item" data-bw-item-group="'+escapeHtml(item.item)+'"><h3>'+escapeHtml(item.name)+'</h3>'+
        '<p>'+escapeHtml(meta)+'</p>'+item.years.map(blockWalkSummary).join('')+
        (item.years.length>1 ? blockWalkSummary(item.total) : '')+
        item.entries.map(entry=>blockWalkRowMarkup(entry,state,priority)).join('')+'</section>';
}
function blockWalkHeader(state,label) {
    const {receipt,missing} = state;
    const status = state.status || (receipt ? missing.map(blockWalkGateLabel).join(' · ') : 'Loading block evidence…');
    const executive = receipt?.executive ? blockWalkFlagMarkup('house_writing',receipt.house_writing,'',missing,receipt.locked)+
        '<button type="button" data-bw-finish '+(receipt.locked?'disabled':'')+'>Finish Block &amp; Send Reclass PDF</button>' : '';
    return '<header class="bw-block-header"><h2>'+escapeHtml(label)+'</h2><p role="status">'+escapeHtml(status)+
        (receipt?.locked?' · Finished · Locked':'')+'</p>'+executive+'</header>';
}
/** @param {object} state Current authorized Block Walks workspace. @returns {void} Paints its current drill level. */
function renderBlockWalkGroup(state) {
    const body = state.panel.querySelector('[data-bw-result]');
    const entries = state.entries.get(state.block);
    const back = state.panel.querySelector('[data-bw-back]');
    const hadBack=back.hasAttribute('data-module-back');
    const hasBack=Boolean(state.alpha);
    back.toggleAttribute('data-module-back',hasBack);
    if (hadBack!==hasBack) updateGlobalBackButton();
    if (!entries) {
        const tiles = renderBlockWalkHierarchy(state,escapeHtml);
        if (state.tileMarkup!==tiles) body.innerHTML = tiles;
        state.tileMarkup = tiles;
        return;
    }
    state.tileMarkup = null;
    const {alpha,number} = entries[0].identity;
    const visible=entries.map(entry=>({...entry,row:resolveCanonicalInventoryRow(entry.row) ?? entry.row}));
    const items = aggregateBlockWalkItems(visible);
    body.innerHTML = blockWalkHeader(state,blockWalkLocationLabel(alpha,number))+items.map(item=>blockWalkItemMarkup(item,state)).join('');
}

const blockWalkExecutiveNames = new Set(['dylan_collyge','megan_kelly']);
const blockWalkFilters = [['season','SEASON'],['year','SALESYEAR'],['owner','EVAL USER']];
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
            if (identity) identity.year = blockWalkSaleYear(row,identity);
            if (identity && owners) identity.owner = resolveExactOwnerForRow(row,owners,'10-PH') || identity.owner;
            return {row,identity};
        }).filter(entry=>entry.identity);
}
function blockWalkFilterHtml(entries,[key,label],selected) {
    const values = [...new Set(entries.map(({identity})=>identity[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const options = values.map(value=>`<option value="${escapeHtml(value)}" ${selected===value?'selected':''}>${escapeHtml(value)}</option>`);
    return `<label>${label}<select data-bw-filter="${key}"><option value="">All</option>${options.join('')}</select></label>`;
}
function renderBlockWalkFilters(state) {
    const options = blockWalkFilters.map(filter=>blockWalkFilterHtml(state.rows,filter,state.filters[filter[0]]));
    if (state.executive) options.push(`<label>Walk Status<select data-bw-filter="status"><option value="">All</option>
        <option value="open" ${state.filters.status==='open'?'selected':''}>Open</option>
        <option value="progress" ${state.filters.status==='progress'?'selected':''}>In Progress</option><option value="locked" ${state.filters.status==='locked'?'selected':''}>Done</option></select></label>`);
    state.panel.querySelector('[data-bw-filters]').innerHTML = options.join('');
}
function currentBlockWalkVisit(state,block) {
    return blockWalkViewIsCurrent(state) && state.block===block;
}
async function selectBlockWalkGroup(state,block) {
    Object.assign(state,{block,receipt:null,status:'',missing:[]});
    const selection = ++state.selection;
    renderBlockWalkGroup(state);
    if (!state.entries.has(block)) return;
    try {
        const receipt = await runBlockWalkCommand('read',state.entries.get(block)[0].identity,{},state.secondary.signal);
        if (!currentBlockWalkVisit(state,block) || selection!==state.selection) return;
        state.receipt = receipt;
        if (receipt.locked) state.statusByBlock.set(block,'locked');
    } catch (error) {
        if (currentBlockWalkVisit(state,block) && selection===state.selection) state.status = error.message;
    }
    if (currentBlockWalkVisit(state,block) && selection===state.selection) renderBlockWalkGroup(state);
}
function applyBlockWalkFilters(state) {
    state.entries = blockWalkGroup(state.rows.filter(entry=>matchesBlockWalkHierarchySearch(entry,state.search)
        && blockWalkFilters.every(([name])=>!state.filters[name] || entry.identity[name]===state.filters[name])));
    if (state.filters.status) {
        for (const key of state.entries.keys()) {
            if ((state.statusByBlock.get(key) || 'open')!==state.filters.status) state.entries.delete(key);
        }
    }
}
function refreshBlockWalkResults(state) {
    applyBlockWalkFilters(state);
    renderBlockWalkFilters(state);
    if (state.block && !state.entries.has(state.block)) void selectBlockWalkGroup(state,'');
    else renderBlockWalkGroup(state);
}

function rebuildBlockWalkInventory(state,owners) {
    state.rows=blockWalkRows(owners);
    state.allEntries=blockWalkGroup(state.rows);
    refreshBlockWalkResults(state);
}
function blockWalkChange(state,target) {
    const key = target.dataset.bwFilter;
    if (!key) return;
    state.filters[key] = target.value;
    refreshBlockWalkResults(state);
}
function blockWalkReviewPayload(button) {
    if (button.dataset.bwReview==='house_writing') return {house_writing:button.dataset.bwValue==='true'};
    if (button.dataset.bwReview) return {itemcode:button.dataset.bwItem,flag:button.dataset.bwReview,value:button.dataset.bwValue==='true'};
    const {bwSplitId,bwRowId} = button.closest('[data-bw-split-id]').dataset;
    const percentage = button.parentElement.querySelector('[data-bw-override]').value;
    if (button.dataset.bwSplitReview==='override' && !percentage) throw Error('Enter the override percentage.');
    return {row_unique_id:bwRowId,split_index:Number(bwSplitId),review_decision:button.dataset.bwSplitReview,override_pct:percentage || null};
}
function applyBlockWalkReview(state,receipt) {
    state.receipt = receipt;
    state.statusByBlock.set(state.block,receipt.locked?'locked':'progress');
}
async function finishBlockWalk(state,identity,block) {
    const result = await runBlockWalkCommand('finish',identity);
    if (!currentBlockWalkVisit(state,block)) return;
    state.missing = result.missing || [];
    if (!result.locked) return;
    applyBlockWalkReview(state,{...state.receipt,locked:true});
    state.status = 'Block locked. One Reclass PDF queued.';
}
async function blockWalkExecutiveCommand(state,button) {
    const {block} = state;
    const identity = state.entries.get(block)?.[0]?.identity;
    if (state.busy || !identity || !state.receipt?.executive || state.receipt.locked) return;
    const previous=state.receipt;
    state.busy = true;
    button.disabled = true;
    try {
        if (button.matches('[data-bw-finish]')) {
            await finishBlockWalk(state,identity,block);
        } else {
            const receipt = await runBlockWalkCommand('review',identity,{p_action:blockWalkReviewPayload(button)});
            if (currentBlockWalkVisit(state,block)) applyBlockWalkReview(state,receipt);
        }
    } catch (error) { state.status = error.message; }
    finally { state.busy = false; button.disabled = false; }
    if (!currentBlockWalkVisit(state,block)) return null;
    renderBlockWalkGroup(state);
    return state.receipt===previous ? null : state.receipt;
}
function editBlockWalkRow(state,id) {
    const block = state.block;
    const item = state.entries.get(block)?.find(entry=>entry.identity.uid===id);
    if (!item) return;
    const priority=canSetBlockWalkPriority(state.allEntries.get(block),item.identity.item);
    openBlockWalkDetail(resolveCanonicalInventoryRow(item.row) || item.row,item.identity,state.receipt,{
        priority,review:button=>blockWalkExecutiveCommand(state,button),
        settled:receipt=>{
            if (!currentBlockWalkVisit(state,block)) return;
            applyBlockWalkReview(state,receipt);
            renderBlockWalkGroup(state);
        }
    });
}
function blockWalkClick(state,event) {
    const target=event.target;
    const review=target.closest('[data-bw-review],[data-bw-split-review]');
    if (review) {
        event.stopPropagation();
        return void blockWalkExecutiveCommand(state,review);
    }
    const button=target.closest('button');
    const card=target.closest('[data-bw-card]');
    if (card && (!button || button.matches('[data-bw-row],.app-inline-thumb-column'))
        && !target.closest('input,select,a,fieldset')) {
        event.preventDefault();
        event.stopPropagation();
        return editBlockWalkRow(state,card.dataset.bwCard);
    }
    if (!button) return;
    if (button.hasAttribute('data-bw-back')) {
        if (!state.block) state.alpha = '';
        return void selectBlockWalkGroup(state,'');
    }
    if (button.dataset.bwAlpha) {
        state.alpha = button.dataset.bwAlpha;
        return renderBlockWalkGroup(state);
    }
    if (button.dataset.bwBlock) return void selectBlockWalkGroup(state,button.dataset.bwBlock);
    if (!state.receipt) return;
    if (button.matches('[data-bw-finish]')) void blockWalkExecutiveCommand(state,button);
}
async function readBlockWalkStatuses(state) {
    const signal=state.secondary.signal;
    try {
        const statuses = await runBlockWalkCommand('status',null,{},signal);
        if (signal.aborted || !blockWalkViewIsCurrent(state)) return;
        state.statusByBlock = new Map(statuses.map(({alpha,number,locked})=>[alpha+'.'+String(Number(number)),locked?'locked':'progress']));
        refreshBlockWalkResults(state);
    } catch (error) {
        if (!signal.aborted && blockWalkViewIsCurrent(state)) window.GncRuntimeWatchdog?.capture?.(error,{action:'block_walk_status'});
    }
}
async function hydrateBlockWalkOwners(state,visit) {
    try {
        const receipt = await readEvalReportsScope('10-PH');
        if (!blockWalkViewIsCurrent(state) || state.visit!==visit) return;
        const owners = new Map(receipt.evaluators.flatMap(({username,row_ids})=>row_ids.map(uid=>[uid,username])));
        rebuildBlockWalkInventory(state,owners);
    } catch (error) {
        if (blockWalkViewIsCurrent(state) && state.visit===visit) window.GncRuntimeWatchdog?.capture?.(error,{action:'block_walk_owners'});
    }
}
function blockWalkViewIsCurrent(state) {
    return !state.secondary.signal.aborted && state.panel.isConnected && getCurrentVisibleViewId()==='block-walks'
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

/** @param {HTMLElement} root Departing Block Walk shell. @returns {boolean} Whether its owned rows and read were released. */
function parkBlockWalkProjection(root) {
    const state=blockWalkPanels.get(root);
    if (!state || state.busy || state.secondary.signal.aborted) return false;
    state.secondary.abort();
    state.visit=null;
    state.selection+=1;
    Object.assign(state,{rows:[],entries:new Map(),allEntries:new Map(),receipt:null,tileMarkup:null,missing:[]});
    return true;
}

/** @param {HTMLElement} root Returning Block Walk shell. @returns {void} Rebuilds its filtered projection from shared inventory. */
function restoreBlockWalkProjection(root) {
    const state=blockWalkPanels.get(root);
    if (!state?.secondary.signal.aborted || state.owner!==getSupabaseReadIdentityScope()) return;
    state.secondary=new AbortController();
    rebuildBlockWalkInventory(state);
    if (state.block) void selectBlockWalkGroup(state,state.block);
}

/** @param {HTMLElement} panel Authorized workspace root. @returns {void} Mounts a signed-in Block Walks list. */
function renderBlockWalksView(panel) {
    const owner = getSupabaseReadIdentityScope();
    const previous = blockWalkPanels.get(panel);
    if (previous?.owner===owner) { void hydrateBlockWalkWorkspace(previous); return; }
    previous?.controller.abort();
    previous?.secondary.abort();
    const controller = new AbortController();
    const state = {panel,owner,controller,secondary:new AbortController(),filters:{},search:'',statusByBlock:new Map(),alpha:'',block:'',selection:0,
        executive:blockWalkExecutiveNames.has(String(currentUser || '').toLowerCase())};
    blockWalkPanels.set(panel,state);
    panel.innerHTML = '<div class="bw-drive-filters"><div data-bw-filters></div><label>Search Block Walks <input data-bw-search type="search"></label></div><button type="button" data-bw-back data-secondary-back hidden>Back</button><div data-bw-result></div>';
    panel.addEventListener('change',event=>blockWalkChange(state,event.target),{signal:controller.signal});
    panel.addEventListener('click',event=>blockWalkClick(state,event),{capture:true,signal:controller.signal});
    panel.querySelector('[data-bw-search]').addEventListener('input',event=>{
        state.search=event.target.value.trim().toLowerCase();
        refreshBlockWalkResults(state);
    },{signal:controller.signal});
    rebuildBlockWalkInventory(state);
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

const fieldTaggingPageSize=18;
let mountedFieldTagging;

/** @param {string} next Active route. @param {string} previous Departing route. @returns {void} Warms the bounded card read from the Tagging hub. */
function syncFieldTaggingPreviewRoute(next,previous) {
    if (next===fieldTaggingRoute) return;
    if (next!=='department-tagging') return releaseWarmedFieldTaggingEntry();
    if (previous!==fieldTaggingRoute && canOpenFieldTagging() && !bloomscapesWorkBrowserRows().length) warmFieldTaggingEntry();
}

function fieldTaggingInventory(farm,rows) {
    const lots=new Map();
    for (const row of rows) {
        if (row.present_in_drive===false || row.is_drive_row===false) continue;
        const key=fieldTaggingInventoryKey(row);
        if (key.farm_code!==farm || !key.itemcode || !key.locationcode || !key.lotcode) continue;
        const id=fieldTaggingKey(key);
        if (lots.has(id)) continue;
        const {common,season,year}=bloomscapesWorkBrowserIdentity(row);
        lots.set(id,{id,key,row,season,year:year || key.lotcode.split('.')[0],common,
            block:key.locationcode.split('.').slice(0,2).join('.')});
    }
    return [...lots.values()];
}

function fieldTaggingToolbar() {
    return `<h1>Field Tagging</h1><div class="field-tagging-toolbar">
      <label>Block<select data-field-tag-filter="block"><option value="">All</option></select></label>
      <label>SEASON<select data-field-tag-filter="season"><option value="">All</option></select></label>
      <label>SALESYEAR<select data-field-tag-filter="year"><option value="">All</option></select></label>
      <label>Tag Status<select data-field-tag-filter="status"><option value="needed">Needs Field Tag</option>
        <option value="tagged">Tagged</option><option value="all">All</option></select></label>
      <label>Search<input type="search" data-field-tag-filter="search" placeholder="Search Field Tagging"></label>
    </div><p data-field-tag-status role="status"></p><div data-field-tag-cards></div>
    <button type="button" data-field-tag-more hidden>Load more</button>`;
}

function fieldTaggingVisible(state) {
    const {block='',season='',year='',status='needed',search=''}=state.filters;
    const terms=search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return state.lots.filter(lot=>{
        const tagged=state.statuses.get(lot.id)===true;
        if (state.ready && status!=='all' && tagged!==(status==='tagged') && !state.pending.has(lot.id)) return false;
        if ((block && lot.block!==block) || (season && lot.season!==season) || (year && lot.year!==year)) return false;
        const text=[lot.common,lot.key.itemcode,lot.key.locationcode,lot.key.lotcode].join(' ').toLowerCase();
        return terms.every(term=>text.includes(term));
    });
}

function fieldTaggingCard(lot,index,state) {
    const {row:source,key,year}=lot;
    const row=state.preview ? source : resolveCanonicalInventoryRow(source) ?? source;
    const markup=state.preview ? renderFieldTaggingPreviewCard(lot)
        : generateCard(row,'drive','status-green',{originView:fieldTaggingRoute,workBuilder:true});
    const tagged=state.statuses.get(lot.id)===true;
    const tag=row.FORMATTEDUPC ?? row.formattedupc ?? row.TAGCODE ?? row.tagcode ?? '';
    return `<article class="field-tagging-card" data-field-tag-card>
      ${markup}<p>${escapeHtml(key.locationcode)} · ${escapeHtml(key.lotcode)} · SY ${escapeHtml(year)}
        ${tag ? ' · '+escapeHtml(String(tag)) : ''}</p>
      <div class="field-tagging-actions"><button type="button" data-field-tag-toggle="${index}"
        ${state.ready?'aria-pressed="'+tagged+'"':''} ${!state.ready || state.pending.has(lot.id)?'disabled':''}>
        ${!state.ready?'Loading tag status…':tagged?'✓ Field Tagged':'Mark Field Tagged'}</button>
        <button type="button" data-field-tag-detail="${index}">Open Item Detail</button></div></article>`;
}

function renderFieldTaggingPreviewCard({common,row,key}) {
    const item={COMMONNAME:common || key.itemcode,CONTSIZE:row.CONTSIZE ?? row.contsize,
        ITEMCODE:key.itemcode,LOCATIONCODE:key.locationcode,LOTCODE:key.lotcode};
    return '<div class="app-smart-card app-drive-compact-card app-shared-drive-layout">'+
        buildSharedInventoryCardLayout(item)+'</div>';
}

function paintFieldTagging(state) {
    const lots=fieldTaggingVisible(state);
    state.visible=lots.slice(0,state.limit);
    const host=state.root.querySelector('[data-field-tag-cards]');
    const more=state.root.querySelector('[data-field-tag-more]');
    if (!state.preview) releaseUnmountedDeferredCardPhotos(host);
    host.innerHTML=state.visible.map((lot,index)=>fieldTaggingCard(lot,index,state)).join('');
    if (!lots.length && state.ready) host.textContent='No matching inventory lots.';
    more.hidden=state.visible.length>=lots.length;
    if (!state.preview) scheduleDeferredCardPhotoHydration(host);
}

function refreshFieldTaggingInventory(state,rows=bloomscapesWorkBrowserRows()) {
    state.lots=fieldTaggingInventory(state.farm,rows);
    refreshFieldTaggingFilters(state);
    paintFieldTagging(state);
}

function refreshFieldTaggingFilters(state) {
    for (const key of ['block','season','year']) {
        const select=state.root.querySelector('[data-field-tag-filter="'+key+'"]');
        const options=[...new Set(state.lots.map(lot=>lot[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
        select.innerHTML='<option value="">All</option>'+options.map(value=>'<option>'+escapeHtml(value)+'</option>').join('');
        select.value=options.includes(state.filters[key]) ? state.filters[key] : '';
        state.filters[key]=select.value;
    }
}

function currentFieldTagging(state) {
    return mountedFieldTagging===state && canOpenFieldTagging() && state.key===getSupabaseReadIdentityScope()
        && state.farm===getBloomscapesFarm() && getCurrentVisibleViewId()===fieldTaggingRoute;
}

async function hydrateFieldTaggingInventory(state) {
    try {
        const loaded=await ensureDatasetLoaded('master','full');
        if (loaded && currentFieldTagging(state)) {
            state.preview=false;
            refreshFieldTaggingInventory(state);
        }
    } catch (error) {
        if (currentFieldTagging(state)) {
            state.root.querySelector('[data-field-tag-status]').textContent=error.message || 'More inventory could not load.';
        }
    }
}

async function loadFieldTagging(state) {
    const status=state.root.querySelector('[data-field-tag-status]');
    status.textContent='Loading field tagging status…';
    try {
        const readSignal=AbortSignal.any([state.controller.signal,AbortSignal.timeout(12000)]);
        const {scope,statuses,rows}=await takeFieldTaggingEntry({
            key:state.key,farm:state.farm,preview:!state.lots.length
        },readSignal);
        if (!currentFieldTagging(state)) return;
        Object.assign(state,{scope,statuses,ready:true});
        if (rows && !state.lots.length) {
            state.preview=true;
            state.lots=fieldTaggingInventory(state.farm,rows);
        }
        paintFieldTagging(state);
        status.textContent='';
        requestAnimationFrame(()=>finishFieldTaggingEntry(state));
    } catch (error) {
        if (currentFieldTagging(state)) status.textContent=error.message || 'Field tagging status could not load.';
    }
}

function finishFieldTaggingEntry(state) {
    if (!currentFieldTagging(state)) return;
    refreshFieldTaggingFilters(state);
    void hydrateFieldTaggingInventory(state);
}

async function toggleFieldTaggingLot(state,lot) {
    if (!lot || !state.ready || state.pending.has(lot.id) || !currentFieldTagging(state)) return;
    const prior=state.statuses.get(lot.id)===true;
    state.pending.add(lot.id);
    state.statuses.set(lot.id,!prior);
    paintFieldTagging(state);
    const status=state.root.querySelector('[data-field-tag-status]');
    status.textContent='';
    try {
        const tagged=await setFieldTaggingStatus(state.scope,lot.key,!prior);
        if (currentFieldTagging(state)) state.statuses.set(lot.id,tagged);
    } catch (error) {
        if (!currentFieldTagging(state)) return;
        state.statuses.set(lot.id,prior);
        status.textContent=error.message || 'Field tag status could not be saved.';
    } finally {
        state.pending.delete(lot.id);
        if (currentFieldTagging(state)) paintFieldTagging(state);
    }
}

async function openFieldTaggingDetail(state,lot) {
    if (!lot || !currentFieldTagging(state)) return;
    const row=resolveCanonicalInventoryRow(lot.row) ?? lot.row;
    const uid=getItemUniqueId(row);
    const identity=inventoryCardDetailIdentity(row);
    try {
        const exact=state.preview ? await loadExactMasterDetailRow(uid,{detached:true,signal:state.controller.signal}) : row;
        if (exact && currentFieldTagging(state)) {
            openDetail(uid,fieldTaggingRoute,{__masterDetailRow:exact,cardIdentity:identity});
        }
    } catch(error) {
        if (currentFieldTagging(state)) state.root.querySelector('[data-field-tag-status]').textContent=error.message;
    }
}

function handleFieldTaggingClick(state,event) {
    const button=event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-field-tag-more')) {
        state.limit+=fieldTaggingPageSize;
        return paintFieldTagging(state);
    }
    if (button.dataset.fieldTagDetail!==undefined) {
        return void openFieldTaggingDetail(state,state.visible[Number(button.dataset.fieldTagDetail)]);
    }
    if (button.dataset.fieldTagToggle!==undefined) {
        void toggleFieldTaggingLot(state,state.visible[Number(button.dataset.fieldTagToggle)]);
    }
}

/** @param {string} view Entering route. @returns {boolean} Whether the Field Tagging owner handled the view. */
function renderFieldTaggingView(view) {
    if (view!==fieldTaggingRoute) return false;
    const root=getViewElementById(view);
    if (!root || !canOpenFieldTagging()) return true;
    if (mountedFieldTagging?.root===root && currentFieldTagging(mountedFieldTagging)) return true;
    if (mountedFieldTagging) releaseFieldTaggingView(fieldTaggingRoute);
    const controller=new AbortController();
    const state={root,controller,farm:getBloomscapesFarm(),key:getSupabaseReadIdentityScope(),
        filters:{},statuses:new Map(),pending:new Set(),limit:fieldTaggingPageSize};
    mountedFieldTagging=state;
    root.innerHTML=fieldTaggingToolbar();
    root.addEventListener('input',event=>{
        const filter=event.target.dataset.fieldTagFilter;
        if (!filter) return;
        state.filters[filter]=event.target.value;
        state.limit=fieldTaggingPageSize;
        paintFieldTagging(state);
    },{signal:controller.signal});
    root.addEventListener('click',event=>handleFieldTaggingClick(state,event),{signal:controller.signal});
    refreshFieldTaggingInventory(state);
    void loadFieldTagging(state);
    return true;
}

/** @param {string} view Departing route. @returns {boolean} Whether its DOM and scoped reads were retired. */
function releaseFieldTaggingView(view) {
    if (view!==fieldTaggingRoute || !mountedFieldTagging) return false;
    const {root,controller}=mountedFieldTagging;
    mountedFieldTagging=null;
    controller.abort();
    releaseUnmountedDeferredCardPhotos(root);
    for (const image of root.querySelectorAll('img')) {
        image.removeAttribute('src');
        image.removeAttribute('srcset');
    }
    root.replaceChildren();
    return true;
}

function departmentButton(documentRef,label,route,options={}) {
    const button=documentRef.createElement('button');
    button.type='button';
    if (options.glyph) button.insertAdjacentHTML('afterbegin',options.glyph);
    else if (options.icon) {
        const icon=documentRef.createElement('i');
        icon.className='ph '+options.icon;
        icon.setAttribute('aria-hidden','true');
        button.append(icon);
    }
    const title=documentRef.createElement('span');
    title.textContent=label;
    button.append(title);
    if (options.command) button.onclick=options.command;
    else bindFastPressTarget(button,'invoke','switchView',[route],'Open '+label);
    return button;
}

/** @param {HTMLElement} grid Home tile host. @returns {boolean} Whether departments own this signed grid. */
function paintAgMetricDepartmentHome(grid) {
    if (!usesAgMetricDepartmentHubs()) return false;
    const departments=agMetricDepartmentHubs();
    const signature=departments.map(({id})=>id).join('|');
    if (grid.dataset.departmentLayout!==signature || grid.childElementCount!==departments.length
        || grid.querySelector('.home-module-tile.hidden,.home-module-tile[hidden]')) {
        grid.replaceChildren(...departments.map(department=>homeDepartmentTile(grid.ownerDocument,department)));
        grid.dataset.departmentLayout=signature;
    }
    grid.dataset.authorizedModuleCount=String(departments.length);
    grid.dataset.renderedModuleCount=String(departments.length);
    return true;
}

function homeDepartmentTile(documentRef,department) {
    const tile=departmentButton(documentRef,department.label,department.route,{icon:department.icon});
    tile.className='home-module-tile';
    tile.id='home-tile-'+department.id;
    tile.dataset.departmentHub=department.id;
    return tile;
}

/** @param {string} view Authorized primary route. @returns {void} Creates its shell before shared navigation mounts it. */
function mountAgMetricDepartmentHubRoute(view) {
    if (agMetricDepartmentRouteAccess(view)!==true) return;
    if (view==='department-tagging') syncFieldTaggingPreviewRoute(view,getCurrentVisibleViewId());
    if (getViewElementById(view)) return;
    const wrapper=document.getElementById('view-wrapper');
    if (!wrapper) return;
    const root=wrapper.appendChild(document.createElement('section'));
    root.id='view-'+view;
    root.className='hidden department-hub-view';
    renderAgMetricDepartmentHub(view);
}

function openAgMetricDepartmentLink([,view,section]) {
    if (view==='grower-inspections') return openHomeGrowerInspections({productionModule:section});
    if (view==='studio') return openBloomscapesFieldWorkStudio();
    if (view==='production-schedule') return openBloomscapesAreaManagerView('production-schedule');
    if (view==='hl-order') return openBloomscapesDepartmentModule('hl-order','bloomscapes-replenishment');
    switchView(view);
    if (!section || getCurrentVisibleViewId()!==view) return false;
    const selectors={traffic:'data-traffic-tab',tagging:'data-tag-mode',shipping:'data-shipping-action'};
    getViewElementById(view)?.querySelector('['+selectors[view]+'="'+section+'"]')?.click();
    return false;
}

/** @param {string} view Primary route. @returns {boolean} Whether the shared launcher handled that route. */
function renderAgMetricDepartmentHub(view) {
    if (agMetricDepartmentRouteAccess(view)===null) return false;
    const root=getViewElementById(view);
    if (!root) return true;
    const hub=agMetricDepartmentHubs().find(department=>department.route===view);
    if (!hub) { root.replaceChildren(); return true; }
    const signature=hub.links.map(link=>link.join(':')).join('|');
    if (root.dataset.departmentLinks===signature) return true;
    root.dataset.departmentLinks=signature;
    const heading=document.createElement('h1');
    heading.textContent=hub.label;
    const nav=document.createElement('nav');
    nav.className='department-hub-links';
    nav.setAttribute('aria-label',hub.label+' views');
    nav.append(...hub.links.map(link=>departmentViewTile(link,hub.id)));
    root.replaceChildren(heading,nav);
    return true;
}

const departmentGlyphs=Object.freeze({
    traffic:'M5 21V5h14l2 4-2 4H5m4 4h6',
    tagging:'M3 4h9l9 9-8 8-10-10zM7 8h.01',
    inventory:'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10',
    qc:'M12 22S4 18 4 9V5l8-3 8 3v4c0 9-8 13-8 13zm-4-11 3 3 5-5',
    shipping:'M2 17V6h12v11H2zm12-7h5l3 4v3h-8m-5 1a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm11 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
    sales:'M3 21V3m0 18h18M6 16l5-6 4 3 6-7m-5 0h5v5',
    production:'M12 22v-9m0 3C5 16 3 11 3 5c6 0 10 3 9 11Zm0-3c0-6 3-9 9-10 1 6-2 10-9 10Z',
    managers:'M4 20v-3a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3m-4-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
    calendar:'M3 5h18v16H3zm0 5h18M8 2v5m8-5v5M7 14h2m3 0h2m3 0h1M7 17h2m3 0h2',
    table:'M3 4h18v16H3zm0 5h18m-12 0v11m6-11v11m-12-5h18',
    time:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zm-10-6v6l4 2',
    message:'M3 4h18v13H9l-6 4zM7 9h10m-10 4h6'
});
const departmentGlyphKey={
    drive:'inventory',request:'message',docks:'shipping','hl-order':'table',studio:'production',
    'block-walks':'qc','field-work-consolidation':'inventory',
    'smart-moves':'sales','production-schedule':'calendar','table-management':'table','access-control':'qc',
    'eval-reports-2':'sales','time-cards':'time','borrowed-work':'managers',messages:'message','runtime-watchdog':'qc'
};

/** @param {string} route Canonical route or Manager module. @param {string} fallback Department icon.
 * @returns {string} Decorative SVG for a hub tile. */
function departmentHubIcon(route,fallback) {
    const path=departmentGlyphs[departmentGlyphKey[route]] || departmentGlyphs[fallback];
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" '+
        'stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"></path></svg>';
}

function departmentViewTile(link,department) {
    const [label,view]=link;
    const button=departmentButton(document,label,view,{
        glyph:departmentHubIcon(view,department),command:()=>openAgMetricDepartmentLink(link)
    });
    button.className='department-hub-tile';
    return button;
}

function renderDirectManagerTile(label,view) {
    if (!canShowBloomscapesHomeTile(view)) return '';
    const action=view==='production-schedule' ? 'onclick="return openBloomscapesAreaManagerView(\'production-schedule\')"'
        : buildFastInvokeAttrs('switchView',[view],label);
    return '<button type="button" class="department-hub-tile manager-module-card" data-hub-view="'+view+'" '+
        action+'>'+departmentHubIcon(view,'managers')+
        '<span class="manager-module-title">'+esc(label)+'</span></button>';
}

function renderRestoredManagerEvalTile(cards,renderCard,search) {
    const id='eval-reports';
    if (cards.some(card=>card.id===id) || !(typeof canViewManagerEvalReports==='function' && canViewManagerEvalReports())) return '';
    const meta=getManagerModuleMeta(id);
    return !search || managerTextMatchesSearch([meta.label,meta.description,id]) ? renderCard({id,...meta},true) : '';
}

function renderManagerAccessTile(label) {
    return '<button type="button" class="department-hub-tile manager-module-card" data-manager-module="access-control" '+
        'onclick="return openAgMetricManagerAccessTile()">'+departmentHubIcon('access-control','managers')+
        '<span class="manager-module-title">'+esc(label)+'</span></button>';
}

/** @returns {unknown} Opens the existing access matrix and records its dashboard origin. */
function openAgMetricManagerAccessTile() {
    const result=setHomeTab('access-control');
    if (activeHomeTab==='table-management' && managerTableManagementSelection==='user-role-access') {
        quickAccessNestedBackState={account:currentUser,origin:'managers',parent:'managers',tab:activeHomeTab,table:managerTableManagementSelection};
    }
    return result;
}
function renderManagerHubLink([label,view,section],cards,renderCard,search) {
    if (!section) return !search || label.toLowerCase().includes(search) ? renderDirectManagerTile(label,view) : '';
    const card=cards.find(option=>option.id===section);
    if (card && section==='access-control' && typeof setHomeTab==='function') return renderManagerAccessTile(label);
    return card ? renderCard({...card,label},true) : '';
}

/** @returns {boolean} Whether the retained Manager dashboard needs the current signed grants. */
function needsAgMetricManagerDashboardRender() {
    if (!usesAgMetricDepartmentHubs() || activeHomeTab!=='dashboard' || managersSearchTerm) return false;
    const dashboard=document.getElementById('managers-content');
    const mounted=dashboard?.querySelector('[data-agmetric-manager-hub]');
    const hasSchedule=!!mounted?.querySelector('[data-hub-view="production-schedule"]');
    return !mounted || hasSchedule!==canShowBloomscapesHomeTile('production-schedule');
}

function refreshMountedAgMetricManagerDashboard() {
    if (usesAgMetricDepartmentHubs() && activeHomeTab==='dashboard' && getCurrentVisibleViewId()==='managers') {
        scheduleManagersRender();
    }
}

globalThis.window?.addEventListener?.('gnc-user-access-change',refreshMountedAgMetricManagerDashboard);

/** @param {object[]} cards Granted Manager module options. @param {Function} renderCard Manager card renderer.
 * @param {string} search Current normalized filter. @returns {string} Authorized Home-style Manager hub. */
function renderAgMetricExecutiveDepartmentPicker(cards,renderCard,search) {
    const links=agMetricDepartmentHubs(()=>true).find(hub=>hub.id==='managers').links;
    const primary=links.map(link=>renderManagerHubLink(link,cards,renderCard,search)).join('');
    const evalReports=renderRestoredManagerEvalTile(cards,renderCard,search);
    const primaryIds=new Set(links.flatMap(([,view,section])=>[section ?? view]));
    const secondary=cards.filter(card=>!primaryIds.has(card.id)).map(card=>renderCard(card,true)).join('');
    const otherTools=evalReports+secondary;
    if (!primary && !otherTools) return '<p role="status">No manager modules match that search.</p>';
    const tiles=markup=>markup ? '<div class="manager-module-grid" data-agmetric-manager-hub>'+markup+'</div>' : '';
    return '<nav aria-label="Managers tools">'+tiles(primary)+tiles(otherTools)+'</nav>';
}


/** @param {HTMLElement} root Grower route. @param {HTMLElement} host Grower host.
 * @param {string} module Requested Production module. @returns {void} Opens the permission-rendered tile. */
function activateHomeProductionWorkspace(root,host,module) {
    host?.dispatchEvent(new Event('production-enter'));
    if (!['grower','pest'].includes(module)) return;
    const tile=host?.querySelector('[data-production-tile="'+module+'"]');
    if (!tile) return;
    const previous=host.querySelector('.grower-workspace-drill > [data-production-panel]:not([hidden])');
    if (previous?.dataset.productionPanel!==module) {
        previous?.querySelector(':scope > [data-secondary-back]')?.click();
        tile.click();
    }
    root.dataset.directProductionPanel=module;
}

/** @param {HTMLElement} root Grower route. @param {HTMLElement} secondary Active panel Back.
 * @returns {boolean} Whether the workspace consumed Back before shared history. */
function finishHomeProductionBack(root,secondary) {
    const direct=root?.dataset.directProductionPanel;
    const restoredDepartment=Boolean(direct) && secondary.parentElement?.dataset.productionPanel===direct;
    if (restoredDepartment) delete root.dataset.directProductionPanel;
    secondary.click();
    updateGlobalBackButton();
    return !restoredDepartment;
}
