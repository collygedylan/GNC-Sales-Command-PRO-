/** @param {object} item Active order. @param {object} plan Plan date. @returns {object} Docks card fields. */
function dockOrderFields(item,plan) {
    const metrics = readDockOrderMetrics(item);
    const display = dockMetricDisplay(dockPullDisplay(item),metrics.inventory);
    return formatDockOrderCardFields(buildPullTagCardFields(display,{...metrics,dock:true,
        position:item.__pullStopPosition,plan,status:item.__pullDockStatus}),item);
}

/** @param {object} item Display row. @returns {object} Only authorized pull fields, without changing order or stock. */
function dockPullDisplay(item) {
    const evidence = item.__dockPullEvidence;
    if (!evidence) return item;
    const display = {...item};
    for (const key of ['picknote','descriptorcode','wingdingunits','qacode','printedcontainercode','generalloadinstr','okloadinstructions']) {
        const value = String(evidence[key] ?? '').trim();
        if (value) display[key.toUpperCase()] = value;
    }
    return display;
}

/** @param {string} user Evaluation username. @returns {string} Two initials or an empty assignment marker. */
function dockOwnerInitials(user) {
    const parts = String(user || '').toUpperCase().match(/[A-Z]+/g) || [];
    if (!parts.length || parts.join('')==='UNASSIGNED') return '—';
    return parts[0][0]+(parts.length>1 ? parts.at(-1)[0] : parts[0][1] || parts[0][0]);
}

/** @param {object} fields Pull facts. @param {object} item Order. @returns {object} Dock presentation. */
function formatDockOrderCardFields(fields,item={}) {
    const size = String(item.CONTSIZE || item.contsize || fields.size || fields.values[4][1] || '').split(/[·/]/)[0].trim();
    const rep = item.SALESREPNUMBER || item.salesrepnumber || item.SALESREPID || item.salesrepid;
    const values = [...fields.values.slice(0,3),['SPEC',fields.values[3][1]],['CONTSIZE',size]];
    return {...fields,values,size,rep:rep ? 'Rep #'+rep : ''};
}

/** @param {object} row SOC order. @returns {object} Canonical inventory evidence for the four existing Docks tiles. */
function readDockOrderMetrics(row) {
    if (!usesScopedProductionSoc()) return readPullCardInventory(row);
    if (row.__dockChoosingLocation || !isMasterFullProjectionReady()) return {};
    const item = String(row.ITEMCODE || row.itemcode || '').trim().replace(/^(\d+\.\d+)\.$/,'$1.1');
    const key = getInventoryCardItemLocationKey({...row,ITEMCODE:item});
    if (!key) return {};
    const [code,location] = JSON.parse(key);
    const group = masterInventoryLookup.byItemLoc.get(JSON.stringify([code,location]));
    if (!group?.rows.length) return {};
    const year = row.SALEYEAR || row.saleyear || row.SALESYEAR || row.salesyear || getConfiguredCurrentSalesYearCode();
    const lot = canonicalInventoryLot({LOTCODE:String(row.LOTCODE || row.lotcode || "").split("/")[0].trim(),SALEYEAR:year});
    const candidates = dockMetricCohort(code,location,lot,group.rows);
    const exact = masterInventoryById.get(row.__dockInventoryUid || row.MASTER_UNIQUE_ID || row.master_unique_id);
    const sameLot = exact && (!lot || canonicalInventoryLot(exact) === lot);
    const linked = exact && getInventoryCardItemLocationKey(exact) === key;
    const match = linked && (sameLot || candidates===group.rows) ? exact : candidates[0];
    if (!match || getInventoryCardItemLocationKey(match) !== key) return {};
    const resolved = resolveCanonicalInventoryRow(match);
    if (!resolved || getInventoryCardItemLocationKey(resolved) !== key) return {};
    const inventory = {...resolved,SPEC:resolved.SPEC || resolved.spec || resolved.DOCK_SPEC || resolved.dock_spec
        || resolved.ITEMSPEC || resolved.itemspec};
    const physical = linked && match===exact || candidates.length===1;
    return {inventory,available:group.available,captureUid:physical ? inventory.UNIQUE_ID : null};
}

/** @param {string} code Normalized item. @param {string} location Canonical location.
 * @param {string} lot Requested lot. @param {Array} fallback Same-location rows. @returns {Array} Best indexed display cohort. */
function dockMetricCohort(code,location,lot,fallback) {
    const find = value=>masterInventoryLookup.byItemLocLot.get(JSON.stringify([code,location,value]));
    const season = lot.replace(/^\d{2,4}\./,'');
    return find(lot) || find(season) || fallback;
}

/** @param {object} row Original order. @param {object} inventory Display evidence. @returns {object} Display-only pot and lot. */
function dockMetricDisplay(row,inventory) {
    if (!inventory) return row;
    return {...row,printedcontainercode:row.PRINTEDCONTAINERCODE || row.printedcontainercode
        || inventory.PRINTEDCONTAINERCODE || inventory.printedcontainercode || inventory.CONTSIZE || inventory.contsize,
        lotcode:row.LOTCODE || row.lotcode || inventory.LOTCODE || inventory.lotcode};
}

/** @param {object} item Order. @param {object} fields Card facts. @returns {string} Sheet entry. */
function dockSheetEntry(item,fields) {
    const uid = getDockSuspendDcRequestSourceUid(item);
    if (!uid || !resolveCanonicalRowAccess(currentUser,item).canManageLocations) return '';
    return `data-dock-sheet-id="${escapeHtml(uid)}" data-dock-rep="${escapeHtml(fields.rep)}" tabindex="0"
        aria-haspopup="dialog" aria-label="Order locations and rep" data-fast-press-ignore
        onclick="${openDockOrderSheet.name}(event,this)" onkeydown="${openDockOrderSheet.name}(event,this)"`;
}

/** @param {Event} event Card activation. @param {HTMLElement} card Current order. @returns {void} Open authorized commands. */
function openDockOrderSheet(event,card) {
    if (event.type==='keydown' && (event.target!==card || !['Enter',' '].includes(event.key))) return;
    if (event.target.closest('button,input,select,textarea,a,label,.app-drive-card-photo,.card-eval-owner,.pull-card-checks')) return;
    event.preventDefault();
    const uid = card.dataset.dockSheetId;
    const owner = getSupabaseReadIdentityScope();
    const farm = getBloomscapesFarm();
    const dialog = document.createElement('dialog');
    dialog.className = 'dock-order-sheet';
    dialog.setAttribute('aria-label','Dock order');
    dialog.innerHTML = '<header><div role="tablist"><button role="tab" aria-selected="true">Loc / Sub</button>'
        +'<button role="tab" aria-selected="false">Rep</button></div><button data-close>Close</button></header>'
        +'<section role="tabpanel"><p></p><button>Change location or substitute</button></section>'
        +'<section role="tabpanel" hidden><p></p><button>Review drop for rep</button></section>';
    const panels = dialog.querySelectorAll('section');
    panels[0].querySelector('p').textContent = card.querySelector('.app-drive-card-itemcode').textContent;
    panels[1].querySelector('p').textContent = [card.dataset.dockRep,card.querySelector('.pull-card-route').textContent].filter(Boolean).join(' · ');
    dialog.querySelectorAll('[role=tab]').forEach((tab,index,tabs)=>{
        tab.onclick = ()=>selectDockOrderTab(tabs,panels,index);
        tab.onkeydown = key=>{
            if (['ArrowLeft','ArrowRight'].includes(key.key)) selectDockOrderTab(tabs,panels,1-index);
        };
    });
    dialog.querySelector('[data-close]').onclick = ()=>dialog.close();
    panels.forEach((panel,index)=>{
        panel.querySelector('button').onclick = ()=>{
            dialog.close();
            if (!card.isConnected || farm!==getBloomscapesFarm() || owner!==getSupabaseReadIdentityScope()) return;
            if (index) void reviewEvaluatedDrop(uid);
            else openCompactDockOrderLocation(uid);
        };
    });
    dialog.onclose = ()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
}

/** @param {NodeList} tabs Tab buttons. @param {NodeList} panels Workspaces. @param {number} index Selection. @returns {void} Switch workspace. */
function selectDockOrderTab(tabs,panels,index) {
    tabs.forEach((tab,i)=>{
        tab.setAttribute('aria-selected',String(i===index));
        panels[i].hidden = i!==index;
    });
    tabs[index].focus();
}

/** @param {object} item Order. @returns {string} Authorized assignment picker or read-only initials. */
function dockOwnerPill(item) {
    const code = String(item.ITEMCODE || item.itemcode || '').trim().replace(/^(\d+\.\d+)\.$/,'$1.1');
    const current = getSuspendEvalOwner({...item,ITEMCODE:code});
    const owner = current && current!=='Unassigned' ? current : item.evaluser || item.EVALUSER || '';
    const label = 'EVAL: '+dockOwnerInitials(owner);
    if (!code || !canManageEvalItemcodeAssignments()) return `<span class="card-eval-owner">${label}</span>`;
    return `<button type="button" class="card-eval-owner" data-fast-press-ignore data-owner-item="${escapeHtml(code)}"
        data-owner-value="${escapeHtml(owner)}" onclick="event.stopPropagation();${openEligibleItemOwnerPicker.name}(this)">${label}</button>`;
}

/** @param {string} kind Highlight purpose. @param {string} value Display text. @returns {string} Nonempty annotation. */
function dockHighlight(kind,value) {
    const text = String(value || '').trim();
    if (!text || /^[-—]+$/.test(text)) return '';
    return '<strong data-pull-highlight="'+kind+'">'+escapeHtml(text)+'</strong>';
}

/** @param {object} fields Prepared order. @returns {string} Inline quality and packaging codes. */
function dockQualityLabels(fields) {
    const codes = new Set(fields.pull?.qaPackBadges || []);
    return [...codes].map(code=>dockHighlight('qa',code)).join('');
}

/** @param {object} fields Prepared order. @returns {string} Physical field identification and optional pick instruction. */
function dockFieldTags(fields) {
    return '<div class="pull-card-badges"><span data-pull-field-tag="'+escapeHtml(fields.tone)+'">FIELD TAG: '
        +escapeHtml(fields.color)+'</span>'+dockHighlight('pick',fields.pull?.pickHoldDisplay)+'</div>';
}

/** @param {object} fields Prepared order. @returns {string} Plant and location lines. */
function dockPlantLines(fields) {
    const tag = fields.pull;
    const pot = tag?.brandPotCallout==='PW-Pot' ? ' • PW-Pot' : '';
    const qty = fields.pulling && tag.qtyContainerCallout
        ? '<b class="wingding-quantity">'+escapeHtml(tag.qtyContainerCallout+pot)+'</b>' : '';
    const location = fields.pulling ? dockHighlight('location',tag.locationDisplay) : '';
    const info = fields.pulling ? [fields.item,tag.shippingOrder,tag.repStateHold,tag.locPtn1 && 'Loc PTN1 '+tag.locPtn1]
        : [fields.identity,fields.item];
    return '<div class="app-drive-card-title"><span class="app-drive-card-title-size">'+escapeHtml(fields.size)
        +'</span> '+escapeHtml(fields.title)+(qty?' '+qty:'')+'</div><div class="app-drive-card-itemcode">'+(location?location+' ':'')
        +escapeHtml(info.filter(Boolean).join(fields.pulling ? ' • ' : ' · '))+'</div>';
}

/** @param {object} model Prepared order content. @returns {string} Shared order layout, metrics and authorized controls. */
function renderDockOrderLayout({fields,photo,badges='',owner,actions,details=''}) {
    const party = '<strong>'+escapeHtml(fields.party)+dockQualityLabels(fields)+'</strong>';
    const rep = fields.rep ? '<span>'+escapeHtml(fields.rep)+'</span>' : '';
    const hold = fields.held && !fields.pulling ? '<strong>HOLD</strong>' : '';
    return '<div class="dock-order-body"><div class="app-drive-card-photo">'+(photo || 'NO PHOTO')+'</div>'
        +'<div class="dock-order-head"><div data-compact-order-strip>'+party+rep+owner+'</div>'
        +dockPlantLines(fields)+'<div class="pull-card-route">'+escapeHtml(fields.route)+'</div>'
        +'<div class="dock-order-tags">'+dockFieldTags(fields)+hold+badges+'</div></div>'
        +renderPullCardFacts({values:fields.values})+details
        +(actions ? '<div class="bloomscapes-order-card-actions">'+actions+'</div>' : '')+'</div>';
}

// Shared SOC formatting exports live in this ordered classic-script owner.
/** @param {object} row Order or exact inventory. @param {...string} names Accepted aliases.
 * @returns {string} First printable value, including numeric zero. */
function tagText(row,...names) {
    for (const name of names) {
        const upper = String(row?.[name.toUpperCase()] ?? '').trim();
        const value = (upper || String(row?.[name] ?? '').trim()).replace(/\s+/g,' ');
        if (value && !/^(?:null|undefined|n\/a|--?)$/i.test(value)) return value;
    }
    return '';
}

/** @param {object} row Physical order. @param {...string} names SOC field aliases.
 * @returns {string} Prefer current SOC fields over the optional import projection. */
function socText(row,...names) {
    return tagText(row,...names) || tagText(row.SUSPEND_PULL_TAG ?? row.suspend_pull_tag,...names);
}

/** @param {object[]} rows Lines belonging to one drop.
 * @returns {string[]} Distinct general and Oklahoma instructions in first-seen order. */
function collectDropLoadInstructions(rows) {
    const notes = new Map();
    for (const row of rows) {
        const general = socText(row,'generalloadinstr','general_load_instr');
        const ok = socText(row,'okloadinstructions','oklahomaloadinginstructions');
        for (const note of [general,ok]) {
            const key = note.toUpperCase();
            notes.set(key,notes.get(key) ?? note);
        }
    }
    return [...notes.values()].filter(Boolean);
}

/** @param {object} row Order line. @returns {string[]} QA and packaging labels. */
function tagBadges(row) {
    const quality = tagText(row,'qualitycode').toUpperCase();
    const explicit = socText(row,'qa_code','qacode','qa code','customer_qa_code').toUpperCase();
    const code = explicit || (/^(?:MTA|QA!?|RR|!)$/.test(quality) ? quality : '');
    const shipper = collectDropLoadInstructions([row]).some(note=>/\bEZ SHIPPER\b/i.test(note));
    return [code,shipper && code !== 'ESP' && 'ESP'].filter(Boolean);
}

/** @param {object} row Physical order. @returns {object} Printed lot and pull location. */
function tagLocation(row) {
    const descriptor = socText(row,'descriptorcode');
    const direction = descriptor.match(/(?:^|[.\s])(NORTH|SOUTH|EAST|WEST|CENTER|OUTSIDE|INSIDE)$/i)?.[1];
    const location = tagText(row,'locationcode','location');
    const lot = tagText(row,'lotcode','lot').replace(/\.+$/,'');
    const token = descriptor.split('.')[0];
    return {
        locationDisplay: location && [location,direction?.toUpperCase()].filter(Boolean).join(' '),
        lotDescriptor: [lot,token && token+'..'].filter(Boolean).join('.')
    };
}

/** @param {string} pick Order note. @param {string} reason Current reason.
 * @returns {string} Pick text plus any new reason tokens. */
function tagPickHold(pick,reason) {
    const words = pick ? pick.split(' ') : [];
    const seen = new Set(words.map(word=>word.toLowerCase()));
    for (const word of reason.split(' ')) {
        const key = word.toLowerCase();
        if (!key || seen.has(key)) continue;
        words.push(word);
        seen.add(key);
    }
    return words.join(' ');
}

/** @param {object} row Order. @param {string} quantity Ordered quantity.
 * @returns {string} Route, dock, stop and rounded handling units. */
function tagLogistics(row,quantity) {
    const dock = tagText(row,'dock_num','dock').replace(/^dock\s*/i,'');
    const stop = tagText(row,'stopnumber','stop','drop_number');
    const unit = Number(socText(row,'wingdingunits'));
    const units = Math.round(Number(quantity)*unit);
    return [socText(row,'carrier','mode'),tagText(row,'tripnumber','trip'),dock && 'Dock '+dock,
        stop && 'STOP ('+stop+')',quantity && unit>0 && Number.isFinite(units) && 'UNITS '+units]
        .filter(Boolean).join(' • ');
}

/** @param {object} row Order. @param {object} inventory Exact hydrated master row.
 * @returns {object} Field identification and plant specifications. */
function tagPlant(row,inventory) {
    const color = tagText(inventory,'fieldtagcolor','field_tag_color') || tagText(row,'fieldtagcolor','field_tag_color');
    const tone = color.replace(/\s+field id$/i,'').toLowerCase();
    const brand = socText(row,'brand') || tagText(inventory,'brand');
    return {
        brandPotCallout: /^pw$/i.test(brand) ? 'PW-Pot' : brand,
        fieldTag: tone && !/^(no|none|no i\.?d\.?)$/.test(tone) ? tone[0].toUpperCase()+tone.slice(1)+' Field ID' : 'No Field ID',
        spec: tagText(inventory,'spec','itemspec') || tagText(row,'req_spec','dock_spec','spec','itemspec'),
        locPtn1: tagText(inventory,'loc_ptn1','locationptn1','locptn1') || tagText(row,'loc_ptn1','locationptn1','locptn1')
    };
}

/** @param {object} row Physical SOC line. @param {object} inventory Matching canonical inventory.
 * @param {object} hold Current display state, where explicit empty values are authoritative.
 * @returns {object} Plain text pull-tag fields with no mutation or additional reads. */
function normalizeSocPullTag(row,inventory={},hold={}) {
    const code = hold.cleanHoldCode ?? tagText(row,'holdstopcode','hold_stop_code');
    const active = !hold.holdReleaseOverrideActive && /^(?:H|S|HOLD|STOP)$/i.test(code);
    const reason = active ? hold.holdReasonText ?? tagText(row,'holdstopreason','hold_stop_reason') : '';
    const pick = socText(row,'picknote') || tagText(row,'pick_note','req_pick','pic_note');
    const tag = tagText(row,'tagcode');
    const order = tagText(row,'transactionnumber');
    const quantity = tagText(row,'quantityordered','ordered_qty','order_qty');
    const container = tagText(row,'printedcontainercode','contsize') || tagText(inventory,'contsize');
    const suspended = /^(?:suspend|y|yes|true|1)$/i.test(tagText(row,'suspend'));
    const rep = [tagText(row,'salesrepid'),tagText(row,'consigneestate'),active && /^H$/i.test(code) && 'Hold'];
    return {
        ...tagLocation(row),
        ...tagPlant(row,inventory),
        pickHoldDisplay: tagPickHold(pick,reason),
        qaPackBadges: tagBadges(row),
        suspendBanner: suspended ? ('SUSPEND '+tagText(row,'suspend_to','suspendto')).trim() : '',
        shippingOrder: order && 'Shipping '+order,
        tagCodeFormatted: /^\d+$/.test(tag) ? tag.padStart(4,'0') : tag,
        repStateHold: rep.filter(Boolean).join(' '),
        qtyContainerCallout: quantity && (quantity+' EA '+container).trim(),
        logisticsStrip: tagLogistics(row,quantity),
        holdReason: reason
    };
}

const tagOrderKeys = [
    'locationcode','location','descriptorcode','lotcode','lot','tagcode','transactionnumber',
    'quantityordered','ordered_qty','order_qty','printedcontainercode','contsize','suspend','suspend_to','suspendto',
    'salesrepid','consigneestate','carrier','mode','tripnumber','trip','dock_num','dock','stopnumber','stop',
    'drop_number','wingdingunits','brand','picknote','pick_note','req_pick','pic_note','qualitycode','qa_code',
    'qacode','qa code','customer_qa_code','generalloadinstr','general_load_instr','okloadinstructions',
    'oklahomaloadinginstructions','holdstopcode','hold_stop_code','holdstopreason','hold_stop_reason',
    'req_spec','dock_spec','spec','itemspec','fieldtagcolor','field_tag_color','loc_ptn1','locationptn1','locptn1'
];
const tagMasterKeys = ['brand','fieldtagcolor','field_tag_color','spec','itemspec','loc_ptn1','locationptn1','locptn1','contsize'];

/** @param {string[]} names Printable scalar fields. @returns {string[]} Wire and display aliases. */
function tagAliases(names) {
    return names.flatMap(name=>[name,name.toUpperCase()]);
}

const tagOrderAliases = tagAliases(tagOrderKeys);
const tagMasterAliases = tagAliases(tagMasterKeys);

/** @param {object} row Rendered order. @param {object|null} inventory Canonical inventory.
 * @param {object} hold Canonical hold overlay. @param {object} projection The eight permitted source fields.
 * @returns {string} Value signature covering in-place edits and newly hydrated fields. */
function suspendPullSignature(row,inventory,hold,projection) {
    return JSON.stringify([tagOrderAliases.map(key=>row[key]),tagMasterAliases.map(key=>inventory?.[key]),
        hold.cleanHoldCode,hold.holdReasonText,hold.holdReleaseOverrideActive,projection]);
}

/** @param {object} row Order mirror. @param {object|null} inventory Current physical master.
 * @param {object} hold Current hold overlay. @returns {object} Formatted fields for this snapshot. */
function suspendPullFields(row,inventory,hold) {
    const entry = suspendPullTagEntry(row);
    if (!entry) return normalizeSocPullTag(row,inventory,hold);
    const projection = entry.source.SUSPEND_PULL_TAG ?? entry.source.suspend_pull_tag;
    const signature = suspendPullSignature(row,inventory,hold,projection);
    if (entry.signature === signature) return entry.fields;
    const fields = normalizeSocPullTag({...row,SUSPEND_PULL_TAG:projection},inventory,hold);
    entry.signature = signature;
    entry.fields = fields;
    return fields;
}

/** @param {string} label Printed field name. @param {string} value Plain text.
 * @returns {string} Optional yellow scanner callout. */
function suspendTagHighlight(label,value) {
    return value ? '<strong data-pull-highlight="'+label+'">'+esc(value)+'</strong>' : '';
}

/** @param {object} fields Normalized pull tag. @returns {string} Compact supporting chips. */
function suspendTagStrip(fields) {
    const highlights = [
        suspendTagHighlight('location',fields.locationDisplay),
        suspendTagHighlight('pick',fields.pickHoldDisplay),
        ...fields.qaPackBadges.map(code=>suspendTagHighlight('qa',code))
    ].join('');
    const facts = [fields.suspendBanner,fields.shippingOrder,fields.tagCodeFormatted && 'Tag '+fields.tagCodeFormatted,
        fields.lotDescriptor,fields.repStateHold,fields.qtyContainerCallout,fields.brandPotCallout,fields.fieldTag,
        fields.spec && 'Spec '+fields.spec,
        fields.locPtn1 && 'Loc PTN1 '+fields.locPtn1];
    const chips = facts.filter(Boolean).map(value=>'<span>'+esc(value)+'</span>').join('');
    const route = fields.logisticsStrip ? '<div class="suspend-pull-route">'+esc(fields.logisticsStrip)+'</div>' : '';
    return '<div class="suspend-pull-strip">'+highlights+chips+route+'</div>';
}

/** @param {object} context Canonical card data. @param {object} details Display helpers. @returns {string} Compact Suspend card. */
function renderCompactSuspendQueueCard(context,details) {
    const {item,nestedDockActionPressAttrs,cleanHoldCode,inlineThumbHtml,isSuspendTagRequestCard,
        seasonCardShellClass,requestCardToneClass,requestBorderClass,suspendTagPlanstartToneDataAttr,isChecked,
        safeCardSourceViewKey,historyBadge,reserve,reserveBadge,dockSuspendCardDataHtml,inventoryEditActionHtml,actionBadge} = context;
    const {requestCustomer,requestConsignee,requestCaliper,requestMetaChip,renderMetrics} = details;
    const suspendSalesRep = String(firstNonEmptyValue(item.REQUESTED_BY, item.SALESREPNAME, item.SALESREP, item.SALESREPID, '') || '').trim();
    const suspendOperationalMetaHtml = `<div class="app-operational-card-meta app-request-card-meta">${requestMetaChip('Consignee', requestConsignee)}${requestMetaChip('Sales Rep', suspendSalesRep || 'N/A')}${requestCaliper ? requestMetaChip('Caliper', requestCaliper) : ''}</div>`;
    const falseBlock = isFalseBlockLocation(item.LOCATIONCODE || item.locationcode);
    const inventory = falseBlock ? null : getQueueCardInventoryRow(item,'request');
    const fields = suspendPullFields(item,inventory,context);
    const reclass = falseBlock ? '' : buildSuspendTagReclassActionHtml(item, nestedDockActionPressAttrs);
    const dockSuspendTagActionHtml = buildSuspendTagActions(item, nestedDockActionPressAttrs);
    const suspendOrderField = (label, value) => `<span class="app-suspend-tag-order-field"><span>${esc(label)}: </span><strong>${escapeQueueNoteText(value || '—')}</strong></span>`;
    const suspendDock = String(firstNonEmptyValue(item.DOCK_NUM, item.dock_num, item.DOCK, item.dock, '') || '').replace(/^dock\s*/i, '').trim();
    const suspendOrderStripHtml = `<div class="app-suspend-tag-order-strip">${suspendOrderField('Dock', suspendDock)}${suspendOrderField('Drop', getDockStopOrDropValue(item))}${suspendOrderField('Qty', formatDockDisplayQty(getDockDisplayQty(item)))}${suspendOrderField('Consignee', requestConsignee)}${suspendOrderField('Sales Rep', suspendSalesRep || 'N/A')}</div>`;
    const suspendHoldstopCode = String(firstNonEmptyValue(cleanHoldCode, '') || '').trim();
    const suspendHoldstopReason = fields.holdReason;
    const suspendHoldstopHtml = suspendHoldstopCode || suspendHoldstopReason || isSuspendTagRequestCard
        ? `<div class="app-suspend-tag-holdstop-row"><span><b>Hold Stop Code</b><strong>${esc(suspendHoldstopCode || 'N/A')}</strong></span><span><b>Reason</b><strong data-queue-metric="reason">${escapeQueueNoteText(suspendHoldstopReason || 'N/A')}</strong></span></div>`
        : '';
    return `<article class="flex items-start w-full mb-3 item-row app-smart-card app-smart-card--inventory app-drive-compact-card app-inventory-card-overhaul app-shared-drive-layout app-suspend-tag-compact-card ${reclass ? 'app-drive-card-with-reclass' : ''} ${seasonCardShellClass} relative ${requestCardToneClass} p-4 rounded-xl border shadow-sm active:scale-[0.99] transition-transform cursor-pointer overflow-hidden ${requestBorderClass}" data-suspend-tag-card="true" data-dom-id="${esc(item.DOM_ID)}" data-request-uid="${esc(item.UNIQUE_ID)}" data-watchdog-foreign-owner="${watchdogQueueOwnerMismatch(item)}" data-request-history="${item.REQUEST_HISTORY ? 'true' : 'false'}"${suspendTagPlanstartToneDataAttr} oncontextmenu="return handleCardContextMenu(event, '${escJsAttrValue(item.DOM_ID)}')" ${buildExactInventoryCardActivationAttrs(item, 'request', 'Open Suspend Tag photo and spec editor', getDockSuspendDcRequestSourceUid(item))}><div class="card-checkbox-container flex-shrink-0"><input type="checkbox" aria-label="Select request for ${esc(requestCustomer)}" class="card-checkbox w-6 h-6 rounded border-gray-300 text-[#007a4d] focus:ring-[#007a4d] shadow-sm" ${isChecked} onclick="event.stopPropagation(); toggleGlobalItem('${escJsAttrValue(item.DOM_ID)}', this.checked, '${safeCardSourceViewKey}')"></div>${buildSharedInventoryCardLayout(item, { operational: true, compactSuspend: true, operationalMetaHtml: suspendOperationalMetaHtml, orderStripHtml: suspendTagStrip(fields) + suspendOrderStripHtml, operationalMissingValue: 'N/A', actionsHtml: reclass + buildEvalOwnerBadge(item), quantity: formatDockDisplayQty(getDockDisplayQty(item)), spec: fields.spec, photoHtml: inlineThumbHtml, headerHtml: `${orderEvaluationButton(item)}${renderBloomscapesDockUrgency(item)}<span class="suspend-planstart-badge">SUSPEND TAG · Plan Start ${esc(formatDockCardPlanStartValue(getDockSuspendDcRequestPlanstartValue(item)))}</span>${historyBadge}${reserve === 'YES' ? reserveBadge : ''}`, metricsHtml: renderMetrics(item, falseBlock), detailsHtml: `${dockSuspendCardDataHtml}${inventoryEditActionHtml}${suspendHoldstopHtml}<div class="app-request-card-bottom">${dockSuspendTagActionHtml}${actionBadge}</div>` })}</article>`;
}

async function removeSuspendTagLocationFromCard(uniqueId) {
    if (getBloomscapesFarm()!=='10-PH' || !usesScopedProductionSoc()) {
        return changeSuspendPullLocation(uniqueId,'','remove_location');
    }
    const source = findDockSuspendDcRequestMirrorRowByUniqueId(uniqueId);
    if (!source) return;
    const scope = getSupabaseReadIdentityScope();
    try {
        const receipt = await submitSuspendCandidateRemoval(source);
        if (receipt && scope===getSupabaseReadIdentityScope()) showToast('Location Removed');
    } catch (error) {
        if (scope===getSupabaseReadIdentityScope()) showToast('Location Not Removed',suspendTagErrorMessage(error),true);
    }
}

/** @param {MouseEvent} event Existing delegated Queue click. @returns {void} */
function dispatchSuspendTagCardAction(event) {
    const target = event?.target;
    const button = target?.closest?.('#request-content .app-suspend-tag-actions .app-suspend-tag-action[data-action]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
    if (button.disabled || button.getAttribute('aria-disabled')==='true') return;
    const {uniqueId,action} = button.dataset;
    if (!uniqueId) return;
    if (action==='email-tag') emailSuspendTagFromCard(uniqueId,button);
    if (action==='complete-tag') closeDockSuspendDcRequestFromCard(uniqueId,button);
    if (action==='remove-location') void removeSuspendTagLocationFromCard(uniqueId);
    if (action==='final-location') selectSuspendFulfillmentLocation(uniqueId);
    if (action==='sub-itemcode') openSuspendFulfillmentPicker(findDockSuspendDcRequestMirrorRowByUniqueId(uniqueId),{sub:true});
    if (action==='fill-tag') openSuspendPullPicker(uniqueId);
}

/** @param {object} context @returns {object} Card display content. */
function createRequestInventoryCardModel(context) {
    const { item } = context;
    const reqQty = String(resolveRequestCardQuantity(item) ?? '—');
    let cust = item.REQ_CUSTOMER || 'Unknown';

    let reserve = item.REQ_RESERVE || 'NO';
    let loc = item.LOCATIONCODE || 'No Loc';

    let lot = item.LOTCODE || '-';
    let priority = item.PRIORITY || '-';

    const dockSuspendCardDataHtml = isDockSuspendDcRequestMirrorRow(item) && activeReqTab === 'suspend-tag'
        ? buildDockSuspendDcRequestCardDataHtml(item)
        : '';
    const requestDone = isRequestComplete(item);
    const requestDeliverySending = requestDone && isRequestDeliverySending(item);
    const requestDeliveryNeedsAttention = requestDone && isRequestDeliveryNeedsAttention(item);
    const statusChip = requestDeliveryNeedsAttention
        ? `<span class="bg-red-50 text-red-700 px-1.5 py-0.5 rounded border border-red-200">Delivery Needs Attention</span>`
        : (requestDeliverySending
            ? `<span class="bg-sky-50 text-sky-700 px-1.5 py-0.5 rounded border border-sky-200">Completed &mdash; Sending</span>`
            : (requestDone
                ? `<span class="bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded border border-emerald-200">Complete</span>`
                : `<span class="bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded border border-amber-200">Pending</span>`));
    const reserveBadge = reserve === 'YES'
        ? `<span class="bg-red-100 text-red-700 px-1.5 py-0.5 rounded border border-red-200">Reserve: YES</span>`
        : `<span class="bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded border border-gray-200">Reserve: NO</span>`;
    const historyBadge = item.REQUEST_HISTORY
        ? `<span class="bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200">History</span>`
        : '';
    const nestedDockActionPressAttrs = 'data-fast-press-ignore onpointerdown="return stopNestedCardActionPress(event)" ontouchstart="return stopNestedCardActionPress(event)" onmousedown="return stopNestedCardActionPress(event)"';
    return { reqQty, cust, reserve, loc, lot, priority, dockSuspendCardDataHtml, statusChip, reserveBadge, historyBadge, actionBadge:'', nestedDockActionPressAttrs };
}

/** @param {object} item @returns {string} Card display content. */
function formatPendingRequestCardAge(item) {
    const createdAt = getRequestRowSortMs(item);
    if (!createdAt) return '—';
    const days = Math.floor(Math.max(0,Date.now()-createdAt)/86400000);
    if (days === 0) return 'Today';
    return days === 1 ? '1 day' : days+' days';
}
/** @param {object} context @returns {string} Card display content. */
function renderRequestInventoryCardMarkup(context) {
    const { item, cust, cleanHoldCode, holdReasonText, inlineThumbHtml, seasonCardShellClass, requestCardToneClass, requestBorderClass, isChecked, safeCardSourceViewKey, historyBadge, reserveBadge, dockSuspendCardDataHtml, inventoryEditActionHtml, renderMeta, sourceView, statusChip, reqQty, loc, lot, priority } = context;
    const requestCustomer = normalizeRequestCardCustomer(firstNonEmptyValue(item.CUSTOMERNAME, item.customername, item.REQ_CUSTOMER, item.req_customer, item.CUSTOMER_NAME, cust, 'Unknown'));
    const requestConsignee = String(firstNonEmptyValue(item.CONSIGNEENAME, item.consigneename, item.REQ_CONSIGNEE, item.req_consignee, item.CONSIGNEE_NAME, '') || '').trim();
    const requestSalesRep = String(getRequestAssignedRep(item) || 'Unknown').trim();
    const requestCaliper = String(firstNonEmptyValue(item.REQUEST_CALIPER, item.request_caliper, item.REQ_CALIPER, item.req_caliper, item.CALIPER, item.caliper, item.DESIRED_CALIPER, item.desired_caliper, '') || '').trim();
    const requestMetaChip = (label, value) => `<span class="app-request-card-meta-chip"><span>${label}</span><strong>${escapeQueueNoteText(value || '—')}</strong></span>`;
    if (isDockSuspendDcRequestMirrorRow(item) && activeReqTab === 'suspend-tag') {
        return renderCompactSuspendQueueCard(context,{requestCustomer,requestConsignee,requestCaliper,requestMetaChip,
            renderMetrics:renderSuspendCardMetrics});
    }
    const requestSubmitter = String(firstNonEmptyValue(item.SUBMITTED_BY, item.submitted_by, item.REQUEST_CREATED_BY_DISPLAY, item.request_created_by_display, item.REQUEST_CREATED_BY_USERNAME, item.request_created_by_username, item.REQUESTED_BY, item.requested_by, item.CREATED_BY_DISPLAY, item.created_by_display, item.CREATED_BY, item.created_by, requestSalesRep));
    const meaningfulRequestDetail = value => value && !/^(?:N\/?A|GENERAL|-)$/i.test(String(value).trim());
    const requestDetail = firstNonEmptyValue(item.REQUEST_SPEC, item.request_spec, item.DESIRED_SPEC, item.desired_spec, '');
    const requestNote = firstNonEmptyValue(item.REQUEST_NOTE, item.request_note, item.REQ_NOTE, item.req_note, '');
    const displayEvidence = getQueueDisplayEvidenceRow(item);
    const displayText = displayEvidence ? [getItemDisplayValue(displayEvidence, 'SPEC', 'drive'), getItemDisplayValue(displayEvidence, 'AV_NOTE', 'drive')].filter(Boolean).join(' · ') : '';

    const requestMetaHtml = `<div class="app-request-card-metadata">${displayText ? '<div>' + escapeQueueNoteText(displayText) + '</div>' : ''}<div>${requestMetaChip('Customer', requestCustomer)}${requestMetaChip('Consignee', requestConsignee)}</div><div>${requestMetaChip('Sales Rep', requestSalesRep)}${requestMetaChip('Requested By', requestSubmitter)}${requestMetaChip('Age', formatPendingRequestCardAge(item))}</div>${meaningfulRequestDetail(requestDetail) || meaningfulRequestDetail(requestCaliper) ? `<div class="app-request-card-note">${escapeQueueNoteText('Desired Spec: '+[requestDetail, requestCaliper].filter(meaningfulRequestDetail).join(' · '))}</div>` : ''}${meaningfulRequestDetail(requestNote) ? '<div class="app-request-card-note">'+escapeQueueNoteText(requestNote)+'</div>' : ''}</div>`;
    const requestHoldBar = cleanHoldCode || holdReasonText ? `<div class="app-request-card-hold" title="${esc(holdReasonText || '')}">${esc(cleanHoldCode || 'Hold/Stop')} · ${esc(holdReasonText || '—')}</div>` : '';
    const requestMetricsHtml = window.AgMetricQueueInventory ? buildQueueInventoryMetricsHtml(item, 'request', { layout: 'row', compact: true }) : buildInventoryQuantityChipsHtml(item, { layout: 'row', compact: true, sourceView: 'request' });
    const pendingPhoto = activeReqTab === 'pending' && !item.REQUEST_HISTORY;
    const detail = buildExactInventoryCardActivationAttrs(item, renderMeta.originView || sourceView, 'Open request row');
    const gallery = pendingPhoto && globalThis.AgMetricLineGallery?.requestGalleryMarkup(item,displayEvidence,detail);
    const requestPhotoCellHtml = gallery?.cover || (inlineThumbHtml ? `<div class="app-drive-card-photo">${pendingPhoto
        ? '<div inert>'+inlineThumbHtml+'</div>' : inlineThumbHtml}</div>` : '');
    const requestGridClass = `app-drive-card-grid--no-actions ${requestPhotoCellHtml ? '' : 'app-drive-card-grid--no-photo'}`.trim();

    return `<article class="flex items-start w-full mb-3 item-row app-smart-card app-smart-card--inventory app-drive-compact-card app-request-compact-card app-inventory-card-overhaul ${seasonCardShellClass} relative ${requestCardToneClass} p-4 rounded-xl border shadow-sm active:scale-[0.99] transition-transform cursor-pointer overflow-hidden ${requestBorderClass}" data-dom-id="${esc(item.DOM_ID)}" data-request-uid="${esc(item.UNIQUE_ID)}" data-watchdog-foreign-owner="${watchdogQueueOwnerMismatch(item)}" data-request-history="${item.REQUEST_HISTORY ? 'true' : 'false'}" oncontextmenu="return handleCardContextMenu(event, '${escJsAttrValue(item.DOM_ID)}')" ${gallery?.activation || detail}><div class="card-checkbox-container flex-shrink-0"><input type="checkbox" aria-label="Select request for ${esc(requestCustomer)}" class="card-checkbox w-6 h-6 rounded border-gray-300 text-[#007a4d] focus:ring-[#007a4d] shadow-sm" ${isChecked} onclick="event.stopPropagation(); toggleGlobalItem('${escJsAttrValue(item.DOM_ID)}', this.checked, '${safeCardSourceViewKey}')"></div><div class="app-drive-card-grid ${requestGridClass} flex-grow">${requestPhotoCellHtml}<div class="app-drive-card-main"><div class="app-drive-card-header"><div class="app-drive-card-title-row"><div class="app-drive-card-title">${esc(item.COMMONNAME || 'Unknown')} <span class="app-drive-card-title-size">${esc(item.CONTSIZE || '-')}</span></div><div class="app-request-card-status-row">${historyBadge}${statusChip}${reserveBadge}${buildEvalOwnerBadge(item)}</div></div><div class="app-drive-card-itemcode"><span class="app-request-qty-badge">Qty ${esc(reqQty)}</span> · ${esc(item.ITEMCODE || '-')}</div><div class="app-drive-card-meta">${esc(loc)} · ${esc(lot)} · PRI ${esc(priority)}</div></div></div>${requestMetaHtml}${requestHoldBar}<div class="app-request-card-extra">${dockSuspendCardDataHtml}${gallery?.edit || ''}${inventoryEditActionHtml}</div><div class="app-drive-card-quantity-band">${requestMetricsHtml}</div></div></article>`;
}
/** @param {object} context @returns {string} */
function renderRequestInventoryCard(context) {
    return renderRequestInventoryCardMarkup({ ...context, ...createRequestInventoryCardModel(context) });
}

/** @param {object} context @returns {string} */
function renderEvalWorkInventoryCard(context) {
    let { item, holdBorderClass, buildInventoryToplineHtml, buildInventorySecondarylineHtml, compactCardFieldChipsHtml, inlineThumbHtml } = context;
    const workId = String(item.EVAL_WORK_ID || '');
    const originUid = String(item.EVAL_WORK_ORIGIN_UID || item.UNIQUE_ID || '');
    const statusValue = String(item.EVAL_WORK_STATUS || 'open').trim().toLowerCase();
    const statusLabel = statusValue.replaceAll('_', ' ') || 'open';
    const statusTone = statusValue === 'submitted'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : (statusValue === 'cancelled'
            ? 'bg-slate-100 text-slate-700 border-slate-200'
            : 'bg-amber-50 text-amber-700 border-amber-200');
    const delivery = item.EVAL_WORK_DELIVERY && typeof item.EVAL_WORK_DELIVERY === 'object' ? item.EVAL_WORK_DELIVERY : {};
    const deliveryEntry = statusValue === 'submitted' ? delivery.completion : delivery.assignment;
    const deliveryStatus = String(firstNonEmptyValue(deliveryEntry && deliveryEntry.status, statusValue === 'cancelled' ? 'cancelled' : 'queued') || 'queued').replaceAll('_', ' ');
    const location = String(item.LOCATIONCODE || 'No Loc');
    const lot = String(item.LOTCODE || '-');
    const block = [item.EVAL_WORK_BLOCK_ALPHA, item.EVAL_WORK_BLOCK_NUMBER].filter(Boolean).join(' / ') || 'No block';
    const assignee = String(item.EVAL_WORK_ASSIGNEE || 'Unassigned');
    const reportLabel = String(item.EVAL_WORK_REPORT_LABEL || 'Eval Work');
    const safeWorkId = escJsAttrValue(workId);
    const safeOriginUid = escJsAttrValue(encodeURIComponent(originUid));
    const openAttrs = `role="button" tabindex="0" aria-label="Open Eval Work row" onclick="return openEvalWorkDetail('${safeWorkId}','${safeOriginUid}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();return openEvalWorkDetail('${safeWorkId}','${safeOriginUid}')}"`;
    return `<div class="flex items-center w-full mb-3 item-row app-smart-card app-smart-card--inventory relative app-request-card-surface border-purple-200 p-4 rounded-xl border shadow-sm active:scale-[0.99] transition-transform cursor-pointer overflow-hidden ${holdBorderClass}" data-dom-id="${esc(item.DOM_ID)}" data-eval-work-origin-row="true" data-eval-work-id="${esc(workId)}" data-eval-work-origin-uid="${esc(originUid)}" ${openAttrs}><div class="flex flex-col w-full min-w-0"><div class="flex justify-between items-start w-full"><div class="app-card-main flex-grow min-w-0 pr-2">${buildInventoryToplineHtml(item.COMMONNAME || 'Eval Work', item.CONTSIZE || '-', item)}${buildInventorySecondarylineHtml(location, reportLabel)}<div class="app-card-meta-grid grid grid-cols-2 gap-x-2 gap-y-1 mb-2 text-[11px] font-bold text-gray-600"><div class="truncate"><i class="ph-bold ph-user mr-1"></i>${esc(assignee)}</div><div class="truncate"><i class="ph-bold ph-map-pin mr-1"></i>Block ${esc(block)}</div></div><div class="app-card-chip-row flex flex-wrap gap-x-2 gap-y-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-600"><span class="px-1.5 py-0.5 rounded border ${statusTone}">${esc(statusLabel)}</span><span class="bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded border border-purple-100">${esc(item.ITEMCODE || '-')}</span><span class="bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded border border-blue-100">Loc: ${esc(location)}</span><span class="bg-gray-100 px-1.5 py-0.5 rounded border border-gray-200">Lot: ${esc(lot)}</span><span class="bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded border border-emerald-100">Email: ${esc(deliveryStatus)}</span>${compactCardFieldChipsHtml}</div></div>${inlineThumbHtml}</div></div></div>`;
}

/** @param {HTMLButtonElement} button Docks card action. @returns {boolean} Keep the current order open. */
function dispatchDockCardAction(button) {
    void toggleDockItemState(button.dataset.orderId,button.dataset.dockAction);
    return false;
}

/** @param {object} item SOC row. @param {object} progress Display state. @param {string} action Stage or issue. @param {string} label Caption. @returns {string} Tappable even when a guard must explain a restriction. */
function dockCardAction(item,progress,action,label) {
    const id = escapeHtml(dockStageUid(item));
    const status = action === 'flag' ? 'data-pull-flag-issue' : `aria-pressed="${Boolean(progress[action])}"`;
    const caption = action === progress.pending ? 'Saving…' : label;
    return `<button type="button" data-fast-press-ignore data-order-id="${id}" data-dock-action="${action}" ${status}
        onclick="event.stopPropagation();return ${dispatchDockCardAction.name}(this)">${caption}</button>`;
}

/** @param {object} item Order. @param {object} progress Stage state. @param {string} action Command. @param {string} label Caption. @returns {string} Pull workspace control. */
function compactDockStageButton(item,progress,action,label) {
    const flag = action === 'flag';
    const uid = escJsAttrValue((flag && item.DOCK_ISSUE_SOURCE_UID) || item.UNIQUE_ID || item.unique_id);
    const complete = Boolean(progress[action]);
    const disabled = complete || !dockStageAllowed(item,flag ? 'inspector' : action);
    const command = flag ? `openDockItemMistakeModal('${uid}')` : `${toggleDockItemState.name}('${uid}','${action}')`;
    const status = flag ? 'data-pull-flag-issue' : `aria-pressed="${complete}"`;
    return `<button type="button" data-fast-press-ignore ${status} ${disabled ? 'disabled' : ''}
        onclick="event.stopPropagation();return ${command}">${label}</button>`;
}

/** @param {object} item Exact order. @param {object} progress Display state. @param {boolean} standalone Include pull commands. @returns {string} Order controls. */
function renderCompactDockOrderActions(item,progress = getDockItemProgress(item.UNIQUE_ID ?? item.unique_id),standalone=true) {
    const orderActions = standalone ? compactDockOrderActions(item) : '';
    if (standalone && getRoleAccessState().isRep && !dockStageAllowed(item,'checker') && !dockStageAllowed(item,'inspector')) return orderActions;
    const button = standalone ? compactDockStageButton : dockCardAction;
    return orderActions + '<div class="pull-card-checks">'
        + button(item,progress,'checker','VERIFIED')
        + button(item,progress,'inspector','INSPECT')
        + button(item,progress,'flag','FLAG ISSUE') + '</div>';
}

/** @param {string} id @returns {boolean} */
function openCompactDockOrderLocation(id) {
    const tag = findDockSuspendDcRequestMirrorRowByUniqueId(getDockSuspendDcRequestMirrorUidForRow({UNIQUE_ID:id}));
    if (tag && getBloomscapesFarm() === '10-PH') openSuspendFulfillmentPicker(tag);
    else void chooseOrderEvaluationLocation(id);
    return false;
}

/** @param {object} item @param {object} fields @param {string} inventoryEditActionHtml @returns {string} Card display content. */
function compactDockCardDetails(item,fields,inventoryEditActionHtml) {
    const note = firstNonEmptyValue(item.DOCK_ISSUE_NOTE,item.DOCK_NOTE,'');
    const noteHtml = note ? `<p class="bloomscapes-order-card-note">${escapeHtml(note)}</p>` : '';
    return renderPullCardNotes(fields) + noteHtml + buildDocksCreditAction(item) + inventoryEditActionHtml;
}

/** @param {object} context @returns {string} */
function renderDockInventoryCard(context) {
    const { item, isChecked, safeCardSourceViewKey, inlineThumbHtml, inventoryEditActionHtml } = context;
    const dockPlanstartInfo = getDockSuspendDcRequestPlanstartInfo(item);
    const dockPlanstartClass = dockPlanstartInfo.valid ? `app-operational-planstart-card ${dockPlanstartInfo.className} ${dockPlanstartInfo.legacyClassName}` : '';
    const dockPlanstartData = ` data-checker-copy-card data-docks-stop-card="${escapeHtml(item.DOM_ID || item.UNIQUE_ID || '')}" data-docks-inventory-uid="${escapeHtml(item.__dockInventoryUid || '')}"` + (dockPlanstartInfo.valid ? ` data-planstart-value="${escapeHtml(dockPlanstartInfo.value)}" data-planstart-tone="${escapeHtml(dockPlanstartInfo.tone)}" data-planstart-valid="true"` : '');
    const checkState = dockDisplayProgress(dockStageUid(item));
    const issueState = String(firstNonEmptyValue(item.DOCK_ISSUE_STATE,'')).trim().toLowerCase();
    const issueBadgeHtml = issueState === 'open'
        ? `<span class="bg-red-50 text-red-700 px-2 py-1 rounded border border-red-200">Issue Open</span>`
        : (issueState === 'resolved' ? `<span class="bg-amber-50 text-amber-700 px-2 py-1 rounded border border-amber-200">Issue Resolved</span>` : '');
    const syntheticBadgeHtml = item.IS_SYNTHETIC_DOCK_ROW
        ? `<span class="bg-blue-50 text-blue-700 px-2 py-1 rounded border border-blue-200">Alt Loc</span>`
        : '';
    const fields = dockOrderFields(item,dockPlanstartInfo);
    const choosingBadge = item.__dockChoosingLocation ? '<span data-dock-suspend-choosing>SUSPEND / Choosing Location</span>' : '';
    const layout = renderDockOrderLayout({
        fields,owner:dockOwnerPill(item),photo:dockPhotoSlot(item,inlineThumbHtml),
        badges:choosingBadge + issueBadgeHtml + syntheticBadgeHtml,
        actions:renderCompactDockOrderActions(item,checkState,false),
        details:compactDockCardDetails(item,fields,inventoryEditActionHtml)
    });
    return `<div class="flex items-start w-full item-row app-smart-card app-smart-card--inventory app-drive-compact-card app-shared-drive-layout bloomscapes-order-card ${dockPlanstartClass}"
        data-dom-id="${escapeHtml(item.DOM_ID)}"${dockPlanstartData} oncontextmenu="return handleCardContextMenu(event, '${escJsAttrValue(item.DOM_ID)}')"
        ${dockSheetEntry(item,fields)}>
        <div class="card-checkbox-container flex-shrink-0 mt-1"><input type="checkbox" aria-label="Select dock order" class="card-checkbox w-6 h-6 rounded border-gray-300 text-[#007a4d] focus:ring-[#007a4d] shadow-sm" ${isChecked}
            onclick="event.stopPropagation(); toggleGlobalItem('${escJsAttrValue(item.DOM_ID)}', this.checked, '${safeCardSourceViewKey}')"></div>${layout}</div>`;
}

/** @param {object} item @param {boolean} falseBlock @returns {string} Card display content. */
function renderSuspendCardMetrics(item, falseBlock) {
    const layout = { layout: 'row', compact: true };
    if (!falseBlock && window.AgMetricQueueInventory) return buildQueueInventoryMetricsHtml(item, 'request', layout);
    const row = falseBlock ? getSuspendTagMetricDisplayFallback(item, true)?.row : getOperationalCardInventoryRow(item);
    const source = falseBlock ? { ...row, LOC_ON_HAND: 0, LOC_PHOTO_MATCH: 0 } : row || {};
    const tiles = buildInventoryQuantityChipsHtml(source, { ...layout, sourceView: 'request',
        canonical: true, preserveUnknown: true, missingValue: 'N/A', queueMetricTelemetry: true,
        knownLocationOnHand: falseBlock ? 0 : item.suspend_tag_metrics?.LOC_ON_HAND,
        knownLocationPhotoMatch: falseBlock ? 0 : undefined });
    return falseBlock
        ? '<p class="app-suspend-tag-data-note" data-false-block="true">0.00.111 · False Block · Add a location to fill this tag</p>' + tiles
        : tiles;
}

/** @param {object} item @param {*} targeted @param {Function} helper @returns {*} */
function resolveTargetedSuspendMetricFallback(item, targeted, helper) {
    const source = findDockSuspendDcRequestSourceRow(item) || item;
    const wanted = helper.identity(getSuspendTagInventoryIdentity(item, source));
    const found = targeted.index.resolveSuspendTagDisplay(wanted);
    if (!found?.row || found.matchLevel !== 'item-location') return found;
    const representative = (targeted.rows || []).filter(row => {
        const actual = helper.identity(row);
        return actual.itemCode === wanted.itemCode && actual.locationCode === wanted.locationCode
            && (!wanted.source || actual.source === wanted.source);
    }).reduce((best, row) => !best || Number(row.PTRONHAND) > Number(best.PTRONHAND) ? row : best, null);
    if (!representative) return found;
    const row = { ...found.row };
    for (const key of ['PTRONHAND', 'PTRREVIEWED', 'PTRAVAILABLE']) {
        row[key] = firstNonEmptyValue(representative[key], representative[key.toLowerCase()], row[key]);
    }
    return { ...found, row };
}
/** @param {object} item @param {string} [pressAttrs] @returns {string} */
function buildSuspendTagActions(item, pressAttrs = '') {
    initializeSuspendTagCardActionDelegation();
    const status = getSuspendTagStatus(item), uid = esc(item.UNIQUE_ID || '');
    const sourceUid = getDockSuspendDcRequestSourceUid(item);
    const actionBusy = !!sourceUid && suspendTagCompletionActions.has(getSupabaseReadIdentityScope() + '|' + sourceUid);
    const labels = { pending:'Pending',completed:'Completed — Ready to Email',awaiting_rep:'Awaiting Rep',approved:'Approved',denied:'Denied / Needs Changes' };
    const action = (label,actionName) => '<button type="button" ' + pressAttrs + ' class="app-suspend-tag-action rounded-xl border border-emerald-200 text-xs font-bold" style="flex:1 1 8rem;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;text-overflow:clip" data-action="' + actionName + '" data-unique-id="' + uid + '"' + (actionBusy ? ' disabled aria-disabled="true" data-suspend-action-busy="' + esc(getSupabaseReadIdentityScope() + '|' + sourceUid) + '" title="This Suspend Tag action is already in progress."' : '') + '>' + label + '</button>';
    return '<div class="app-suspend-tag-status border-t" data-suspend-tag-status="' + esc(status) + '">' + (status === 'pending' ? '' : '<div class="app-suspend-tag-status-label font-bold">' + esc(labels[status] || status) + '</div>') + '<div class="app-suspend-tag-actions" style="display:flex;flex-wrap:wrap;min-width:0;max-width:100%;box-sizing:border-box">'
        + action('Change / Add Location','fill-tag')
        + (!isFalseBlockLocation(item.LOCATIONCODE || item.locationcode) ? action('Pull From ' + esc(item.LOCATIONCODE || item.locationcode), 'final-location') : '')
        + (isFalseBlockLocation(item.LOCATIONCODE || item.locationcode)
            ? '<span class="app-suspend-tag-data-note">Add a real location first to replace False Block 0.00.111</span>'
            : action('Remove Location','remove-location'))
        + (['pending','denied','completed'].includes(status) ? action('Email Rep','email-tag') : '')
        + (status === 'awaiting_rep' && (item.suspend_tag_delivery_status || item.SUSPEND_TAG_DELIVERY_STATUS) === 'failed' ? action('Retry Delivery','email-tag') : '')
        + (typeof usesScopedProductionSoc === 'function' && usesScopedProductionSoc() && getBloomscapesFarm()==='10-PH' ? action('Split Locations','complete-tag') : '')
        + action('Complete Tag','complete-tag') + '</div></div>';
}
