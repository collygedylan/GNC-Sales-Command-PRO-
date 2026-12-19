/**
 * @param {string} attribute Delegated data attribute owned by the toolbar.
 * @param {string} action Value dispatched by its click handler.
 * @param {string} label Visible button text.
 * @param {boolean} [pressed] Current selection for toggle buttons.
 * @returns {string} Button markup for a compact operational toolbar.
 */
function renderCompactToolbarButton(attribute,action,label,pressed) {
    const active = pressed == null ? '' : ' aria-pressed="'+Boolean(pressed)+'"';
    return '<button type="button" '+attribute+'="'+esc(String(action))+'"'+active+'>'+esc(String(label))+'</button>';
}

/** @param {string|object|null} userOrState Signed-in username or profile. @returns {boolean} */
function canViewShippingTripTelemetry(userOrState) {
    const username = typeof userOrState === 'string' ? userOrState : userOrState?.username;
    if (typeof username !== 'string') return false;
    const name = username.trim().toLowerCase();
    return name === 'dylan_collyge' || name === 'jd_jones';
}

/** @returns {boolean} Whether the authenticated account and its effective identity can see trip telemetry. */
function phSignedInTripTelemetry() {
    if (typeof nativeAuthSessionActive === 'undefined' || !nativeAuthSessionActive
        || typeof nativeAuthProfile === 'undefined' || typeof nativeAuthSessionUserId === 'undefined'
        || !nativeAuthProfile?.id || nativeAuthProfile.id !== nativeAuthSessionUserId
        || typeof currentUser === 'undefined' || currentUser !== nativeAuthProfile.username
        || nativeAuthProfile.active === false || nativeAuthProfile.disabled_at || nativeAuthProfile.must_change_password
        || !canViewShippingTripTelemetry(nativeAuthProfile)) return false;
    const preview = typeof borrowedHelpPreview === 'function' && borrowedHelpPreview();
    return !preview || nativeAuthProfile.username === 'dylan_collyge' && canViewShippingTripTelemetry(preview);
}

/**
 * @param {object} state Current dispatch form.
 * @returns {object} Crew size and route origin.
 */
function phWorkChosenCrew(state) {
    const id = state.root.querySelector('[data-ph-dispatch-team]').value;
    const team = state.snapshot.teams.find(entry => entry.team_id === id);
    return {hasPartner:Boolean(team ? team.puller_helper : state.draft.helper),origin:team?.previous_dock_zone};
}

/**
 * @param {object|null} load Estimated route metrics.
 * @param {number} fuelDigits Decimal places shown for gallons.
 * @returns {string} Accessible metric pills, or empty markup without a load.
 */
function phBuggyMetricPills(load,fuelDigits = 3) {
    if (!load || !phSignedInTripTelemetry()) return '';
    const values = [
        ['Fuel','⛽ '+load.fuelGal.toFixed(fuelDigits)+' gal'],
        ['Get Load','⏱️ Get Load: '+load.getLoadMin+'m'],
        ['Unload','📦 Unload ('+load.dockLabel+'): '+load.unloadMin+'m'],
        ['Total cycle','🔄 Total: '+load.totalCycleMin+'m'],
        ['Road distance','📏 '+load.miles.toFixed(1)+' mi']
    ];
    return '<div class="ph-load-metrics" data-ph-load-metrics aria-label="Estimated load metrics">'
        +values.map(([label,value]) => '<span title="'+esc(label)+'">'+esc(value)+'</span>').join('')+'</div>';
}

/**
 * @param {object} state Current load selection.
 * @returns {void}
 */
function paintPhSelectedMetrics(state) {
    const output = state.root.querySelector('[data-ph-selected-metrics]');
    if (!phSignedInTripTelemetry()) {
        output.replaceChildren();
        return;
    }
    const rows = state.snapshot.rows.filter(row => state.selected.has(row.pull_tag_id));
    const load = rows.length && phEstimateBuggyLoad(rows,phWorkChosenCrew(state));
    output.innerHTML = phBuggyMetricPills(load,2);
    if (rows.length && !load) output.textContent = 'Estimate unavailable for this route.';
}

/**
 * @param {object} row Inventory row or pull tag.
 * @returns {string} Explicit pull side or the side specified in its pick note.
 */
function phPullSideLabel(row) {
    const explicit = row?.PULL_SIDE || row?.pull_side || row?.PULLSIDE || row?.pullside;
    if (explicit) return String(explicit).trim();
    const note = String(row?.PICK_NOTE || row?.PICKNOTE || row?.pick_note || row?.picknote || '');
    return note.match(/\bpull\s+side\s*[:=\-]\s*([^;|\r\n.]{1,64})/i)?.[1].trim() || '';
}

/**
 * @param {object} item Displayed inventory row.
 * @returns {string} Pull side for the active Park Hill row.
 */
function phInventoryPullSide(item) {
    if (typeof getBloomscapesFarm !== 'function' || getBloomscapesFarm() !== '10-PH') return '';
    const farm = item?.WAREHOUSEID || item?.WAREHOUSE_ID || item?.warehouse_id || item?.warehouse || item?.FARM_CODE;
    if (farm && farm !== '10-PH') return '';
    return phPullSideLabel(item);
}

const pullTagCollator = new Intl.Collator('en-US',{numeric:true,sensitivity:'base'});

/** @param {unknown} status Confirmed truck or dock status. @returns {number} Dock urgency, with live drivers first. */
function pullTagDockUrgency(status) {
    const normalized = String(status ?? '').trim().toLowerCase();
    if (normalized === 'live' || normalized === 'live driver') return 0;
    if (['trailer','drop trailer','hold trailer'].includes(normalized)) return 1;
    return 2;
}

/** @param {object} left Pull tag. @param {object} right Pull tag.
 * @returns {number} Operational order by urgency, location, descending stop and exact tag ID. */
function comparePullTagLocations(left,right) {
    return pullTagDockUrgency(left.dock_status)-pullTagDockUrgency(right.dock_status)
        || pullTagCollator.compare(String(left.locationcode ?? ''),String(right.locationcode ?? ''))
        || pullTagCollator.compare(String(right.stopnumber ?? ''),String(left.stopnumber ?? ''))
        || pullTagCollator.compare(String(left.pull_tag_id ?? ''),String(right.pull_tag_id ?? ''));
}

const pullText = (row, key) => String(row?.[key] ?? row?.[key.toUpperCase()] ?? '').trim();
const pullJoin = (values, delimiter = ' · ') => values.filter(Boolean).join(delimiter);
const pullFieldTones = new Set(['red','orange','yellow','green','blue','purple','pink','white','black']);
const pullNoteNames = {picknote:'Pick',pulltagnote1:'Pull Tag 1',pulltagnote2:'Pull Tag 2',tagdeptnote:'Tag Dept',salesnote:'Sales'};

/** @param {object} line Shipping, pipeline or load row. @param {Map} orders Scoped physical SOC lines.
 * @returns {object} Printable source with the assigned location and per-piece handling factor. */
function orderPullSource(line,orders) {
    const key = line.order_line_key ?? line.soc_row_key ?? line.unique_id ?? line.UNIQUE_ID ?? line.pull_tag_id;
    const order = orders.get(String(key)) || {};
    const projection = typeof suspendPullTagEntry === 'function' && suspendPullTagEntry(order)?.source;
    const row = {...order,...line};
    const transaction = line.order_key !== key ? line.order_key : '';
    const factor = line.wingding_units_per_qty ?? (line.pull_tag_id ? pullText(order,'wingdingunits') : pullText(row,'wingdingunits'));
    const location = line.locationcode || pullText(order,'locationcode');
    return {...row,
        SUSPEND_PULL_TAG:row.SUSPEND_PULL_TAG ?? row.suspend_pull_tag ?? projection?.SUSPEND_PULL_TAG ?? projection?.suspend_pull_tag,
        LOCATIONCODE:location || pullText(row,'locationcode'),
        QUANTITYORDERED:line.ordered_qty ?? line.orderedqty ?? line.qty_ordered ?? pullText(row,'quantityordered'),
        TRANSACTIONNUMBER:pullText(row,'transactionnumber') || transaction,
        PRINTEDCONTAINERCODE:pullText(row,'printedcontainercode') || line.container_size,
        TRIPNUMBER:line.trip_number ?? pullText(row,'tripnumber'),
        DOCK_NUM:line.dock_number ?? pullText(row,'dock_num'),
        STOPNUMBER:line.stop_number ?? pullText(row,'stopnumber'),
        WINGDINGUNITS:factor,
        wingdingunits:factor
    };
}

/** @param {object} row Physical line. @param {object} inventory Exact hydrated evidence.
 * @returns {object} Normalized card and current hold status. */
function currentOrderTag(row,inventory) {
    const released = typeof isHoldReleaseOverrideActiveForItem === 'function' &&
        (isHoldReleaseOverrideActiveForItem(row) || isHoldReleaseOverrideActiveForItem(inventory));
    const cleanHoldCode = pullText(row,'holdstopcode') || pullText(row,'hold_stop_code') || pullText(inventory,'holdstopcode');
    const holdReasonText = pullText(row,'holdstopreason') || pullText(row,'hold_stop_reason') || pullText(inventory,'holdstopreason');
    const hold = {cleanHoldCode,holdReasonText,holdReleaseOverrideActive:released};
    const tag = typeof suspendPullFields === 'function' && !row.SUSPEND_PULL_TAG
        ? suspendPullFields(row,inventory,hold) : normalizeSocPullTag(row,inventory,hold);
    return {tag,held:!released && /^(?:H|S|HOLD|STOP)$/i.test(cleanHoldCode)};
}

/** @param {object} tag Normalized SOC fields. @param {Function} encode HTML text encoder.
 * @param {boolean} showTag Include a tag number outside the existing checker header.
 * @returns {string} Read-only wrap-safe order annotations. */
function orderTagStrip(tag,encode,showTag) {
    const flags = [['location',tag.locationDisplay],['pick',tag.pickHoldDisplay],
        ...tag.qaPackBadges.map(value=>['qa',value])];
    const highlights = flags.filter(([,value])=>value).map(([name,value])=>
        '<strong data-pull-highlight="'+name+'">'+encode(value)+'</strong>').join('');
    const facts = [tag.suspendBanner,tag.shippingOrder,showTag && tag.tagCodeFormatted && 'TAG '+tag.tagCodeFormatted,
        tag.repStateHold,tag.qtyContainerCallout,tag.brandPotCallout,tag.locPtn1 && 'Loc PTN1 '+tag.locPtn1];
    const chips = facts.filter(Boolean).map(value=>'<span>'+encode(value)+'</span>').join('');
    const route = tag.logisticsStrip ? '<small>'+encode(tag.logisticsStrip)+'</small>' : '';
    const content = highlights+chips+route;
    return content ? '<div class="order-pull-strip">'+content+'</div>' : '';
}

/** @param {object} row Enriched line. @returns {string} Compact tag using the same lot evidence as Docks. */
function renderOrderPullLine(row) {
    const metrics = typeof readDockOrderMetrics === 'function' ? readDockOrderMetrics(row) : {};
    return orderTagStrip(currentOrderTag(row,metrics.inventory).tag,esc,true);
}

/** @returns {Map} One scoped physical-line lookup per visible batch. */
function orderPullIndex() {
    const source = typeof getBloomscapesDockBrowseSource === 'function' ? getBloomscapesDockBrowseSource() : [];
    return new Map(source.map(row=>[String(row.UNIQUE_ID ?? row.unique_id),row]));
}

/** @param {unknown} value SOC item identifier. @returns {string} Printable item code. */
function displayPullItemCode(value) {
    return String(value ?? '').trim().replace(/^(\d+\.\d+)\.$/,'$1.1');
}

/** @param {object} row Live order. @returns {boolean} Whether the source canceled this line. */
function pullOrderCanceled(row) {
    return Boolean(pullText(row,'cancel_reason')) || /^cancel(?:ed|led)$/i.test(pullText(row,'status'));
}

/** @param {object[]} rows Source rows in deterministic stop order. @returns {Map} Stop-local tag positions keyed by physical SOC UID. */
function pullStopLineIndex(rows) {
    const groups = new Map(), lines = new Map();
    for (const row of rows) {
        const uid = pullText(row,'unique_id') || pullText(row,'soc_row_key') || pullText(row,'pull_tag_id');
        if (!uid || lines.has(uid)) continue;
        const key = JSON.stringify([pullText(row,'warehouseid') || pullText(row,'warehouse'),
            pullText(row,'dock_num') || pullText(row,'dock'),pullText(row,'stopnumber')]);
        if (!groups.has(key)) groups.set(key,[]);
        const group = groups.get(key);
        group.push(uid);
        lines.set(uid,{line:group.length,group});
    }
    return lines;
}

function pullPartyLine(row) {
    const customer = pullText(row,'customername');
    const consignee = pullText(row,'consigneename') || pullText(row,'consignee');
    const location = pullJoin([pullText(row,'consigneecity'),pullText(row,'consigneestate')],', ');
    const names = customer && consignee && customer.toLowerCase() === consignee.toLowerCase()
        ? customer : pullJoin([customer,consignee],' → ');
    return pullJoin([names,location && '('+location+')'],' ');
}

/** @param {object} row Order. @param {string} status Dock status. @param {boolean} dockOnly Compact route.
 * @returns {string} Route text for the selected workspace. */
function pullRouteLine(row, status, dockOnly) {
    const repId = pullText(row,'salesrepid');
    const dock = pullText(row,'dock_num') || pullText(row,'dock');
    const stop = pullText(row,'stopnumber');
    const label = dock && (/^dock\b/i.test(dock) ? dock : 'Dock '+dock);
    const route = [pullJoin([label,status && '('+status+')'],' '),pullText(row,'tripnumber'),stop && 'Drop '+stop];
    if (dockOnly) return pullJoin(route);
    const mta = /^MTA$/i.test(pullText(row,'qa_code') || pullText(row,'qualitycode'));
    return pullJoin([repId && 'Rep #'+repId,pullText(row,'salesrepname'),
        ...route,mta && 'QA: MTA',pullText(row,'generalloadinstr') || pullText(row,'okloadinstructions')]);
}

function pullTagValues(row,inventory,available,plan) {
    const live = key => pullText(inventory,key);
    return [
        ['ORDERED',pullText(row,'quantityordered') || pullText(row,'orderedqty')],
        ['LOC AVAIL',available == null ? '' : String(available)],
        ['LOT / SRC',pullJoin([pullText(row,'lotcode'),live('source') || pullText(row,'source')],' / ')],
        ['FT. SPEC',live('spec') || pullText(row,'dock_spec') || pullText(row,'spec') || pullText(row,'itemspec')],
        ['POT / PULL',pullJoin([pullText(row,'printedcontainercode'),live('specialpuller') || live('pullerresponsibility')],' / ')],
        ['BEG DT',plan?.value || pullText(row,'planstart') || pullText(row,'plan_start_date')]
    ];
}

/** @param {object} row Order row. @param {object} evidence Existing canonical inventory, plan, route and position.
 * @returns {object} Printable checker-copy fields. */
function buildPullTagCardFields(row,{inventory,available,status,position,plan,dock=false}={}) {
    const {tag,held} = currentOrderTag(row,inventory);
    const color = pullText(inventory,'fieldtagcolor') || pullText(inventory,'field_tag_color') || pullText(row,'fieldtagcolor');
    const noteEntries = Object.entries(pullNoteNames).map(([key,label]) => [label,pullText(row,key) || pullText(inventory,key)]);
    return {
        pull:tag,tag:tag.tagCodeFormatted ? 'TAG '+tag.tagCodeFormatted : position ? '#'+position.line+'/'+position.group.length : '',
        color:color || 'No I.D',tone:pullFieldTones.has(color.toLowerCase()) ? color.toLowerCase() : '',
        item:displayPullItemCode(pullText(row,'itemcode_canonical') || pullText(row,'itemcode')),
        identity:pullJoin([pullText(row,'locationcode'),pullText(inventory,'desigloc') || pullText(row,'desigloc'),
            (pullText(inventory,'bay') || pullText(row,'bay_number')) && 'BAY '+(pullText(inventory,'bay') || pullText(row,'bay_number'))]),
        title:pullText(row,'commonname') || pullText(row,'common_name'),
        size:pullJoin([pullText(row,'contsize') || pullText(row,'container_size'),pullText(row,'pr'),pullText(row,'add_on')]),
        party:pullPartyLine(row),route:pullRouteLine(row,status,dock),
        values:pullTagValues(row,inventory,available,plan),day:plan?.tone || '',
        held,
        notes:noteEntries.filter(([,value])=>value)
    };
}

/** @param {object} inventory Authorized physical inventory. @returns {string} Existing source photo thumbnail. */
function renderPullCardPhoto(inventory) {
    if (!inventory) return '';
    const photo = getPhotoUrlList(getRowPhotoLink(inventory,'drive'))[0];
    if (!photo) return '';
    return '<img class="rounded object-cover shrink-0" width="38" height="38" style="width:38px;height:38px;object-fit:cover" src="'+escapeHtml(getDirectImageUrl(photo,'card-thumb'))+'" alt="" loading="lazy" decoding="async">';
}

/** @param {object} row Order row. @returns {object} Canonical exact-row metadata and complete-location Available. */
function readPullCardInventory(row) {
    const itemKey = getInventoryCardItemLocationKey(row);
    const projected = row.__dockInventoryUid && masterInventoryById.get(row.__dockInventoryUid);
    const exact = projected || getQueueDisplayEvidenceRow({...row,SOURCE_TABLE:'ph_soc_master'});
    const resolved = exact && resolveCanonicalInventoryRow(exact);
    const inventory = resolved && getInventoryCardItemLocationKey(resolved) === itemKey ? resolved : null;
    const rows = itemKey && isMasterFullProjectionReady() ? masterInventoryByNormalizedItemLocation.get(itemKey) || [] : null;
    const counts = rows?.map(source => parseAppNumber(source.PTRAVAILABLE ?? source.ptravailable));
    const available = counts?.every(Number.isFinite) ? counts.reduce((total,value)=>total+value,0) : null;
    return {inventory,available};
}

/** @param {object} fields Checker-copy fields. @returns {string} Distinct order and field-tag badges. */
function renderPullCardBadges(fields) {
    const tag = fields.tag ? '<span data-pull-tag-code>'+escapeHtml(fields.tag)+'</span>' : '';
    return '<div class="pull-card-badges">'+tag+'<span data-pull-field-tag="'+escapeHtml(fields.tone)
        +'">FIELD TAG: '+escapeHtml(fields.color)+'</span></div>';
}

/** @param {object} fields Checker-copy fields. @returns {string} Accessible six-field quantity and production strip. */
function renderPullCardFacts(fields) {
    const strip = fields.pull ? orderTagStrip(fields.pull,escapeHtml,false) : '';
    return strip+'<dl class="pull-card-facts">'+fields.values.map(([label,value],index) => {
        const day = index === 5 ? ' data-pull-start-day="'+escapeHtml(fields.day)+'"' : '';
        const hold = index === 5 && fields.held ? ' <span class="pull-card-hold">HOLD</span>' : '';
        return '<div'+day+'><dt>'+label+'</dt><dd>'+escapeHtml(value || '—')+hold+'</dd></div>';
    }).join('')+'</dl>';
}

/** @param {object} fields Checker-copy fields. @returns {string} Optional customer and route lines. */
function renderPullCardParty(fields) {
    return [fields.party,fields.route].filter(Boolean).map(value =>
        '<div class="pull-card-party">'+escapeHtml(value)+'</div>').join('');
}

/** @param {object} fields Checker-copy fields. @returns {string} Expandable, nonempty source notes. */
function renderPullCardNotes(fields) {
    if (!fields.notes.length) return '';
    return '<details class="pull-card-notes" onclick="event.stopPropagation()"><summary>Notes</summary>'
        +fields.notes.map(([label,value])=>'<div><strong>'+label+'</strong> '+escapeHtml(value)+'</div>').join('')+'</details>';
}

const phWorkButtonClass = 'rounded-lg border border-emerald-600 px-3 py-2 text-sm font-semibold';
const phWorkSelectClass = 'input-field w-full';

/** @returns {string} Order Pulling workspace markup. */
function phWorkMarkup() {
    return '<div class="space-y-3" data-ph-pull-work data-drive-layout-active>'
        +'<input type="search" data-ph-work-search hidden aria-label="Search unassigned pull tags">'
        +'<div class="flex flex-wrap gap-2 items-end"><label>View<select data-ph-view class="'+phWorkSelectClass+'">'
        +'<option value="pull-tags">Pull Tags & Teams</option><option value="teams">Teams</option></select></label>'
        +'<button type="button" data-ph-action="refresh" class="'+phWorkButtonClass+'">Refresh</button></div>'
        +'<p data-ph-status role="status"></p><output class="ph-water-override" data-ph-wet-paused hidden></output><section data-ph-teams></section>'
        +'<section data-ph-pool class="space-y-3"><div class="flex flex-wrap gap-2 items-end">'
        +'<button type="button" data-ph-action="auto" class="'+phWorkButtonClass+'">Auto-Group Full Buggy (≤ '+PH_PULL_CAP+' WDU)</button>'
        +'<button type="button" data-ph-action="auto-dispatch" class="'+phWorkButtonClass+'">⚡ Auto-Assign Ready Teams</button>'
        +'<output data-ph-total aria-live="polite"></output><label>Assign Batch to Team (Unit #)'
        +'<select data-ph-dispatch-team class="'+phWorkSelectClass+'"></select></label>'
        +'<button type="button" data-ph-action="dispatch" class="'+phWorkButtonClass+'">Assign Batch to Team</button>'
        +'</div><div data-ph-selected-metrics></div><div data-ph-rows class="grid gap-2 md:grid-cols-2 xl:grid-cols-3"></div></section></div>';
}

function phWorkOptions(options, selected = '') {
    return options.map(value => '<option'+(value === selected ? ' selected' : '')+'>'+esc(value)+'</option>').join('');
}

function phWorkTeamCard(team) {
    const id = esc(team.team_id);
    return '<article class="rounded-lg border border-emerald-700 p-3 space-y-2">'
        +'<strong>Unit '+esc(team.unit_number)+' · '+esc(team.puller_primary)
        +(team.puller_helper ? ' + '+esc(team.puller_helper) : '')+'</strong><p>'+(team.batch_open ? 'Active load' : 'Standby / Ready')+'</p>'
        +'<div class="flex flex-wrap gap-2">'
        +'<button type="button" class="'+phWorkButtonClass+'" data-ph-action="edit" data-team-id="'+id+'">Change Unit / Partner</button>'
        +'<button type="button" class="'+phWorkButtonClass+'" data-ph-action="release" data-team-id="'+id+'">Release</button>'
        +'</div></article>';
}

/** @param {object} state Current Order Pulling state. @returns {void} Renders team controls. */
function paintPhWorkTeams(state) {
    const {snapshot,draft,root} = state;
    const choices = phPullTeamChoices(snapshot,draft.id,draft.primary);
    const select = (label,name,options,value,prompt) => '<label>'+label+'<select data-ph-field="'+name
        +'" class="'+phWorkSelectClass+'"><option value="">'+prompt+'</option>'+phWorkOptions(options,value)+'</select></label>';
    root.querySelector('[data-ph-teams]').innerHTML = '<div class="flex flex-wrap gap-2 items-end">'
        +select('Unit #','unit',choices.units,draft.unit,'Select a unit')
        +select('Puller 1','primary',choices.primary,draft.primary,'Select a puller')
        +select('Puller Helper (Puller 2)','helper',choices.helper,draft.helper,'None')
        +'<button type="button" class="'+phWorkButtonClass+'" data-ph-action="save">'
        +(draft.id ? 'Save Changes' : 'Assign Team')+'</button>'
        +(draft.id ? '<button type="button" class="'+phWorkButtonClass+'" data-ph-action="cancel">Cancel Edit</button>' : '')
        +'</div><div class="grid gap-2 my-3 sm:grid-cols-2 xl:grid-cols-3">'+snapshot.teams.map(phWorkTeamCard).join('')+'</div>';
}

/** @param {object} row Pull assignment. @param {Set} selected Checked tags. @param {Map} orders Scoped lines.
 * @param {object} position Stop position. @returns {HTMLElement} One manager queue card. */
function phWorkTagCard(row,selected,orders,position) {
    const order = orders.get(String(row.soc_row_key ?? row.pull_tag_id));
    const id = esc(row.pull_tag_id);
    const source = orderPullSource(row,orders);
    const evidence = readPullCardInventory(source);
    const fields = buildPullTagCardFields(source,{...evidence,position,status:phPullDockLabel(row.dock_status)});
    if (row.locationcode) fields.identity = fields.identity.replace(row.locationcode,()=>phQrPullLocation(row));
    const actions = order && canAccessView('docks') && !borrowedHelpPreview() ? renderCompactDockOrderActions(order) : '';
    const side = phPullSideLabel(row);
    const trip = row.trip_total > 1 ? ' · Trip '+esc(row.trip_index)+'/'+esc(row.trip_total) : '';
    return bloomscapesListNode(`<article class="pull-work-card" data-checker-copy-card>
        <div class="pull-work-header">${renderPullCardPhoto(evidence.inventory)}<label><input type="checkbox" data-ph-tag="${id}"
        ${selected.has(row.pull_tag_id) ? 'checked' : ''}> <strong>${esc(fields.title || fields.item)}</strong> ${esc(fields.size)}
        <span>${esc(fields.item)} · ${esc(fields.identity)}</span></label>${renderPullCardBadges(fields)}${order ? buildEvalOwnerBadge(order) : ''}</div>
        ${renderPullCardParty(fields)}${renderPullCardFacts(fields)}${renderPullCardNotes(fields)}
        <div class="pull-card-party">${esc(String(row.wingdingunits))} WDU${trip}${side ? ' · Pull Side: '+esc(side) : ''}</div>
        ${actions ? '<div class="bloomscapes-order-card-actions">'+actions+'</div>' : ''}</article>`);
}

/** @param {object} state Current Order Pulling state. @param {object[]} rows Visible tags. @returns {void} Renders current tags. */
function paintPhWorkRows(state,rows) {
    const {root,selected,snapshot} = state;
    const source = getBloomscapesDockBrowseSource();
    const orders = new Map(source.map(row=>[String(row.UNIQUE_ID ?? row.unique_id),row]));
    const stops = pullStopLineIndex(source);
    const fallback = pullStopLineIndex(snapshot.rows);
    mountChunkedList(root.querySelector('[data-ph-rows]'),rows,row => {
        const key = String(row.soc_row_key ?? row.pull_tag_id);
        return phWorkTagCard(row,selected,orders,stops.get(key) || fallback.get(key));
    });
    paintPhWorkSelection(state);
}

/** @param {object} state Current Order Pulling state. @returns {void} Updates selected quantities and command controls. */
function paintPhWorkSelection(state) {
    const {root,selected,snapshot,pending} = state;
    const total = phPullSelectedWdu(snapshot.rows,selected)/1e12;
    root.querySelector('[data-ph-total]').textContent = 'Selected: '+phLoadMeter(total);
    paintPhSelectedMetrics(state);
    const team = root.querySelector('[data-ph-dispatch-team]');
    root.querySelector('[data-ph-action="dispatch"]').disabled = Boolean(pending || !selected.size || !team.value);
}

/** @param {object} state Current Order Pulling state. @param {object[]} rows Visible tags. @returns {void} Renders the workspace snapshot. */
function paintPhWorkState(state, rows) {
    const {root,snapshot,pending} = state;
    const dispatch = root.querySelector('[data-ph-dispatch-team]');
    const current = dispatch.value;
    dispatch.replaceChildren(new Option('Select a team',''),...snapshot.teams
        .filter(team => !team.batch_open).map(team => new Option('Unit '+team.unit_number,team.team_id)));
    if (snapshot.teams.some(team => team.team_id === current && !team.batch_open)) dispatch.value = current;
    paintPhWorkTeams(state);
    paintPhWorkRows(state,rows);
    for (const control of root.querySelectorAll('[data-ph-action]:not([data-ph-action="dispatch"])')) {
        control.disabled = Boolean(pending);
    }
}

let bloomscapesStudioEntry = '';

/** @param {string} phase Optional work type.
 * @returns {unknown} Studio navigation result. */
function openBloomscapesFieldWorkStudio(phase='') {
    const productionStudio=globalThis.document?.documentElement?.hasAttribute('data-agmetric-shadow') && getBloomscapesFarm()==='10-PH';
    const parkHillStudio=canUseBloomscapesWorkStudio()
        && (productionStudio || typeof canBuildPhOrderPullWork==='function' && canBuildPhOrderPullWork());
    return switchView('field-work-studio',{studioPhase:phase,parkHillStudio});
}

/** @param {string} requested Requested route. @param {object} options Navigation context.
 * @returns {void} Selects the requested workspace. */
function prepareBloomscapesStudioNavigation(requested,options) {
    const route=requested==='production-workflow' ? productionWorkflowActive : requested;
    const phase=route==='field-work-studio' ? options?.studioPhase || '' : bloomscapesStudioRoute(route);
    delete BLOOMSCAPES_DEPARTMENT_DEFAULTS.production;
    const key=bloomscapesDepartmentKey('production');
    if (phase!==undefined) selectBloomscapesStudioEntry(key,phase);
    else if (!options?.fromHistory && bloomscapesDepartmentTabs.delete(key)) markViewDirty('production');
}

function selectBloomscapesStudioEntry(key,phase) {
    bloomscapesDepartmentTabs.set(key,'bloomscapes-studio');
    const frame=bloomscapesDepartmentFrames.get(key+':bloomscapes-studio');
    const panel=frame?.querySelector('[data-studio-module]');
    if (!frame) bloomscapesStudioEntry=phase;
    else if (!phase) panel?.querySelector('[data-module-back]')?.click();
    else if (phase && phase!==panel?.dataset.studioPhase) {
        frame.querySelector('[data-open-module="'+phase+'"]')?.click();
    }
    markViewDirty('production');
}

function syncStudioTileFilter(menu) {
    const query = menu.querySelector('[data-studio-menu-search]').value;
    let count = 0;
    for (const control of menu.querySelectorAll('[data-open-module]')) {
        control.hidden = !canDisplayFieldWorkSubview(control.dataset.openModule);
        const matches = matchesBloomscapesModuleSearch(query,[control.textContent]);
        control.classList.toggle('studio-filtered-out', !matches);
        if (!control.hidden && matches) count++;
    }
    menu.querySelector('[data-studio-empty]').hidden = count > 0;
}

/** @returns {string} Studio landing markup. */
function renderBloomscapesWorkStudio() {
    if (!canUseBloomscapesWorkStudio()) return '';
    return '<section data-bloomscapes-studio><nav data-studio-modules aria-label="Work types">'
        +'<input type="search" data-studio-menu-search placeholder="Search work types…" aria-label="Search work types">'
        +BLOOMSCAPES_STUDIO_PHASES.map(([key,label,kind,,description])=>renderStudioTile(key,label,kind,description)).join('')
        +(typeof canCreateBloomscapesTreeGrading==='function' && canCreateBloomscapesTreeGrading()
            ? renderStudioTile('tree-grading','Tree Grading') : '')
        +(typeof phWaterMayOpen==='function' && phWaterMayOpen() ? renderStudioTile('water','Water') : '')
        +'<p role="status" data-studio-empty hidden>No matching work types.</p>'
        +'</nav><div data-studio-module></div></section>';
}

/** @param {Element} host Mounted Studio frame.
 * @returns {void} Binds work type selection. */
function mountBloomscapesWorkStudio(host) {
    const menu=host.querySelector('[data-studio-modules]');
    const panel=host.querySelector('[data-studio-module]');
    if (!menu || !panel || !canUseBloomscapesWorkStudio()) return;
    menu.addEventListener('click',event=>{
        const key=event.target.closest('[data-open-module]')?.dataset.openModule;
        if (key) void openBloomscapesStudioModule(menu,panel,key).catch(error=>studioFailure(panel,error));
    });
    const search = menu.querySelector('[data-studio-menu-search]');
    search.oninput = () => syncStudioTileFilter(menu);
    syncStudioTileFilter(menu);
    syncGlobalHeaderChrome({reason:'studio-module-search',force:true});
    const entry=bloomscapesStudioEntry;
    bloomscapesStudioEntry='';
    if (entry) menu.querySelector('[data-open-module="'+entry+'"]')?.click();
}

function backStudioTileWorkspace() {
    const frame = document.querySelector('#view-production > [data-department-workspace]');
    const back = frame?.querySelector('[data-module-back], [data-studio-return]:not([hidden])');
    if (!back) return false;
    back.click();
    return true;
}

async function openBloomscapesStudioModule(menu,panel,key) {
    if (!canUseBloomscapesWorkStudio()) return;
    if (!canDisplayFieldWorkSubview(key)) return;
    panel.dataset.studioPhase=key;
    menu.hidden=true;
    const titles = {'tree-grading':'Tree Grading',water:'Water'};
    const title = titles[key] || BLOOMSCAPES_STUDIO_PHASES.find(([id])=>id===key)[1];
    panel.innerHTML='<header class="studio-breadcrumb"><button type="button" data-module-back>← Work Types</button><h3>'+title+'</h3><span data-module-summary></span></header><div data-module-body></div>';
    const body=panel.querySelector('[data-module-body]');
    panel.querySelector('[data-module-back]').addEventListener('click',()=>{panel.replaceChildren();delete panel.dataset.studioPhase;menu.hidden=false;syncGlobalHeaderChrome({reason:'studio-modules',force:true});});
    syncGlobalHeaderChrome({reason:'studio-module-open',force:true});
    if (key==='tree-grading') return mountBloomscapesTreeGrading(body);
    if (key==='water') return mountPhProductionWater(body);
    body.appendChild(document.createElement('div')).dataset.studioExcel='true';
    const browser=body.appendChild(document.createElement('section'));
    browser.dataset.workBrowser='true';
    const work=body.appendChild(document.createElement('section'));
    const owner=getSupabaseReadIdentityScope(),farm=getBloomscapesFarm();
    const enter=(row,selection)=>{
        if (!body.isConnected || owner!==getSupabaseReadIdentityScope() || farm!==getBloomscapesFarm()) return;
        const section=document.createElement('div');
        work.replaceChildren(section);
        void openBloomscapesScopedWork(section,panel,key,row,selection);
    };
    mountBloomscapesWorkBrowser(browser,enter,{locationDrill:true,studioScopes:true,onPathChange:()=>work.replaceChildren()});
    mountInventoryExcelFilters('studio');
    syncGlobalHeaderChrome({reason:'studio-work-search',force:true});
    if (!bloomscapesWorkBrowserRows().length) {
        await selectBloomscapesFarm(farm);
        if (body.isConnected && owner===getSupabaseReadIdentityScope() && farm===getBloomscapesFarm()) refreshBloomscapesWorkBrowser(browser);
    }
}

async function openBloomscapesScopedWork(body,panel,key,source,selection) {
    try {
        const owner=getSupabaseReadIdentityScope(),farm=getBloomscapesFarm();
        await ensureBloomscapesFieldQueue();
        if (!body.isConnected || owner!==getSupabaseReadIdentityScope() || farm!==getBloomscapesFarm()) return;
        const phase=BLOOMSCAPES_STUDIO_PHASES.find(([id])=>id===key);
        const work=bloomscapesFieldQueueState.rows.filter(row=>row.work_view===phase[2] && row.farm_code===farm);
        panel.querySelector('[data-module-summary]').textContent=work.length+' Lines · '+work.reduce((sum,row)=>sum+Number(row.quantity || 0),0).toLocaleString()+' Cans';
        if (!canEditBloomscapesStudioWork(key) || !bloomscapesCanChooseWork(phase[2])) return;
        body.innerHTML=renderBloomscapesWorkCreator('bloomscapes-field-jobs');
        await mountBloomscapesWorkCreator(body,{phase:key,quick:true,source,selection});
    } catch (error) { if (body.isConnected) body.textContent=error.message; }
}

function mountBloomscapesProductionShell(doc) {
    const root=doc.getElementById('view-production');
    if (root && !root.firstElementChild) root.innerHTML=bloomscapesProductionHub;
}

const bloomscapesProductionHub=`<div class="freeze-panel">
    <div class="flex items-center justify-between gap-3 mb-3">
        <div>
            <div class="text-xs font-bold text-[#007a4d] uppercase tracking-[0.16em]">Production</div>
            <div class="text-xl font-black text-slate-900">Production</div>
        </div>
        <div class="rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-[#007a4d]">Hub</div>
    </div>
</div>
<div id="production-hub-grid" class="grid gap-3 md:grid-cols-2">
    <button type="button" id="production-open-grower" class="rounded-2xl border border-emerald-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('grower')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#007a4d]"><i class="ph-bold ph-plant text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Grower</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Scouting notes</div>
    </button>
    <button type="button" id="production-open-take-back" class="rounded-2xl border border-emerald-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('take-back')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#007a4d]"><i class="ph-bold ph-arrow-u-up-left text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Take Back</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Open take backs</div>
    </button>
    <button type="button" id="production-open-84rd" class="rounded-2xl border border-emerald-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return open84RdInventoryView()">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#007a4d]"><i class="ph-bold ph-map-trifold text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">84 R.D</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Production inventory</div>
    </button>
    <button type="button" id="production-open-disease-pest" class="rounded-2xl border border-red-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('disease-pest')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-700"><i class="ph-bold ph-bug text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Disease &amp; Pest</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Scouting and notes</div>
    </button>
    <button type="button" id="production-open-tasks" class="rounded-2xl border border-emerald-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('tasks')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#007a4d]"><i class="ph-bold ph-clipboard-text text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Task</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Production task rows</div>
    </button>
    <button type="button" id="production-open-request" class="rounded-2xl border border-blue-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('request')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><i class="ph-bold ph-list-checks text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Que</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Que folders</div>
    </button>
    <button type="button" id="production-open-propagation" class="rounded-2xl border border-emerald-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return openProductionWorkflow('propagation')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#007a4d]"><i class="ph-bold ph-tree-structure text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Propagation</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Cuttings and starts</div>
    </button>
    <button type="button" id="production-open-planting" class="rounded-2xl border border-emerald-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return openProductionWorkflow('planting')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#007a4d]"><i class="ph-bold ph-potted-plant text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Planting</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Planting workflow</div>
    </button>
    <button type="button" id="production-open-weather-hold" class="rounded-2xl border border-sky-100 bg-white p-4 text-left shadow-sm active:scale-[0.99]" onclick="return switchView('weather-hold')">
        <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-700"><i class="ph-bold ph-cloud-sun text-2xl"></i></div>
        <div class="text-lg font-black text-slate-900">Weather &amp; Hold Risk</div>
        <div class="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">GDD and chill hours</div>
    </button>
</div>
<div id="production-workflow-panel" class="hidden mt-4"></div>
<div id="production-empty-state" class="hidden rounded-2xl border border-dashed border-slate-200 bg-white/80 p-8 text-center text-sm font-bold text-slate-400">No production modules are available for this login.</div>`;
if (typeof document!=='undefined') mountBloomscapesProductionShell(document);

function studioFailure(panel,error) {
    if (panel.isConnected) panel.textContent=error.message;
}
