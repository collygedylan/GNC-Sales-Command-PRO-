
function pullDocumentRows(tags) {
    return tags.flatMap(tag => pullPrintLines(tag).map(line => ({...line,itemcode:tag.itemcode, id:tag.id})));
}

/** @param {object[]} tags Authorized pull tags. @returns {string} Printable document rows. */
function renderBloomscapesDockDocumentRows(tags) {
    const rows = pullDocumentRows(tags).map(line => `<tr><td>${pullHtml(line.itemcode)}</td><td>${pullHtml(line.locationcode)}</td><td>${pullHtml(line.quantity)}</td></tr>`).join('');
    if (!rows) return '<p>No authorized order lines are available for this drop.</p>';
    return `<table class="w-full text-left text-sm"><thead><tr><th scope="col">Item</th><th scope="col">Location</th><th scope="col">Qty</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function pullDocumentKey(button) {
    return [button.dataset.dock,button.dataset.trip,button.dataset.drop].join('\u001f');
}

/** @param {HTMLButtonElement} button Authorized pull drop or archive action. @returns {void} Prints the selected copy. */
function printBloomscapesCheckerCopy(button) {
    const board = currentBloomscapesDockBoard();
    const key = pullDocumentKey(button);
    const archive = button.dataset.archive === 'true';
    const drops = archive ? trafficReceiptDrops(board?.traffic.find(receipt => receipt.dock === button.dataset.dock)) : board?.drops;
    const drop = drops?.find(candidate => pullKey(candidate) === key);
    if (!drop) return;
    const tags = archive ? drop.tags : board.tags.filter(candidate => pullKey(candidate) === key);
    const title = `Drop manifest · Dock ${drop.dock} · STOPNUMBER ${drop.drop}`;
    const content = `<p>${pullHtml([drop.trip,drop.customer,drop.consignee,drop.rep].filter(Boolean).join(' · '))}</p>
        ${renderBloomscapesDockDocumentRows(tags)}`;
    printDockCheckerDocument(title,content);
}

function printDockCheckerDocument(title,content) {
    const popup = window.open('','_blank');
    if (!popup) {
        showToast('Drop manifest','Allow pop-ups to print this document.',true);
        return;
    }
    popup.opener = null;
    popup.document.title = title;
    popup.document.body.innerHTML = `<style>
        body{font:12pt/1.45 system-ui,sans-serif;margin:24px;color:#111}
        table{border-collapse:collapse;width:100%;text-align:left}.dock-split-short{background:#ffdbad;color:#572700}
        th,td{border:1px solid #aaa;padding:5px 8px;vertical-align:top}
        thead{display:table-header-group}tr{break-inside:avoid}th{background:#eee}
        </style><h1>${pullHtml(title)}</h1>${content}`;
    popup.focus();
    popup.print();
}

/** @param {HTMLButtonElement} button Selected drop print action. @returns {void} Prints the visible copy. */
function printDockBrowseCheckerCopy(button) {
    const content = button.closest('[data-dock-checker-copy]')?.querySelector('[data-dock-checker-document]');
    if (content) printDockCheckerDocument(content.getAttribute('aria-label'),content.innerHTML);
}

const checkerCopyColumns = ['Item','Container','Location','Lot','Qty','Pick note'];

function renderDockCheckerRow(row,splits) {
    const item = [row.ITEMCODE,row.COMMONNAME].filter(Boolean).join(' · ');
    const location = row.__dockChoosingLocation ? 'SUSPEND / Choosing Location' : row.LOCATIONCODE;
    const cells = [item,row.CONTSIZE,location,row.LOTCODE,getDockOrderedQtyDisplay(row),row.PICKNOTE];
    const allocation = formatDockSplitQuantity(splits.get(getDockSuspendDcRequestSourceUid(row)));
    const restriction=typeof renderSmartSalesRestrictionBadge==='function' ? renderSmartSalesRestrictionBadge(row,pullHtml) : '';
    return '<tr>' + cells.map((value,index) =>
        `<td data-label="${checkerCopyColumns[index]}">${index===4 && allocation || pullHtml(value === '' ? '—' : value ?? '—')}${index===0 ? restriction : ''}</td>`).join('') + '</tr>';
}

function renderDockCheckerTrip(rows,splits) {
    const first = rows[0];
    const route = [first.TRIPNUMBER && 'Trip '+first.TRIPNUMBER,first.CUSTOMERNAME,first.CONSIGNEENAME,first.SALESREPNAME];
    return `<section><h3>${pullHtml([...new Set(route.filter(Boolean))].join(' · ') || 'Order lines')}</h3>
        <table><thead><tr>${checkerCopyColumns.map(name => `<th scope="col">${name}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row=>renderDockCheckerRow(row,splits)).join('')}</tbody></table></section>`;
}

/** @param {string} label Dock label. @param {string} drop Stop number. @param {object[]} rows Authorized order rows. @param {Map} splits Receipts by physical SOC ID. @returns {string} Complete drop document. */
function renderDockBrowseCheckerCopy(label,drop,rows,splits=new Map()) {
    if (!rows.length) return '';
    const trips = new Map();
    for (const row of rows) {
        const key = JSON.stringify([row.TRIPNUMBER,row.CUSTOMERNAME,row.CONSIGNEENAME,row.SALESREPNAME]);
        if (!trips.has(key)) trips.set(key,[]);
        trips.get(key).push(row);
    }
    const title = `Drop manifest · ${label} · Drop ${drop}`;
    return `<details data-dock-checker-copy ontoggle="typeof loadSmartSalesCheckerRestrictions===&apos;function&apos; &amp;&amp; loadSmartSalesCheckerRestrictions(this)"><summary>Drop manifest</summary>
        <div data-dock-checker-document aria-label="${pullHtml(title)}">
        <p>${pullHtml(label)} · Drop ${pullHtml(drop)} · ${rows.length} order rows</p>
        ${Array.from(trips.values(),rows=>renderDockCheckerTrip(rows,splits)).join('')}</div>
        <button type="button" class="${pullWorkspacePill}" data-pull-click="print-browse">Print Drop manifest</button></details>`;
}

function pullCheckerCopyButton(drop, archive = false) {
    return `<button type="button" class="${pullWorkspacePill}" data-pull-click="print" data-archive="${archive}" data-dock="${pullHtml(drop.dock)}" data-trip="${pullHtml(drop.trip)}" data-drop="${pullHtml(drop.drop)}">Drop manifest</button>`;
}

/** @param {object} row Pull issue. @param {object} board Authorized board. @param {boolean} open Disclosure state. @returns {string} Issue card. */
function renderPullMistakeCard(row, board, open=false) {
    const actions=pullAllowed(row,'fix_mistake') || (board.can_borrow && board.people.length);
    return `<article class="${pullWorkspaceCard}">${pullTagHeader(row)}${pullTagLocationList(row)}
        <p>${pullHtml(row.mistake_remaining)} to replace · ${pullHtml(row.mistake_reason)}</p>
        ${actions ? renderPullDisclosure('mistake',row.id,'Mistake Fix actions',open) : ''}</article>`;
}

/** @param {object} row Pull issue. @param {object} board Authorized board. @returns {string} Eligible issue actions. */
function renderPullMistakeActions(row,board) {
    const max = pullHtml(row.mistake_remaining);
    const fields = `<label>Replacement location <input name="locationcode" required maxlength="40"></label>
        <label>Qty <input name="quantity" required type="number" min="1" step="1" max="${max}" value="${max}"></label>`;
    return (pullAllowed(row,'fix_mistake') ? pullForm('fix_mistake',{id:row.id},fields) : '')
        + renderPullBorrowPicker(board,row,['fix_mistake'],true);
}

/** @param {object} drop Archived drop. @returns {string} Completed drop card. */
function renderPullTrafficDrop(drop) {
    return `<details class="${pullWorkspaceCard}"><summary class="cursor-pointer text-sm font-semibold">
        STOPNUMBER ${pullHtml(drop.drop)} · ${pullHtml(drop.trip)} · ${pullHtml(drop.consignee)} · Qty ${pullHtml(drop.quantity)}</summary>
        ${renderBloomscapesDockDocumentRows(drop.tags)}${pullCheckerCopyButton(drop,true)}</details>`;
}

/** @param {object[]} tags Authorized pull tags. @returns {Map} Tags indexed by exact drop identity. */
function pullTagsByDrop(tags) {
    const index = new Map();
    for (const tag of tags) {
        const key = pullKey(tag);
        if (!index.has(key)) index.set(key,[]);
        index.get(key).push(tag);
    }
    return index;
}

/** @param {object} receipt Completed Dock receipt. @returns {string} Receipt identity. */
function pullTrafficKey(receipt) {
    return String(receipt.id ?? JSON.stringify([receipt.dock,receipt.completed_at]));
}

/** @param {object} receipt Completed Dock receipt. @param {boolean} open Disclosure state. @returns {string} Receipt card. */
function renderPullTrafficReceipt(receipt,open=false) {
    return `<article class="${pullWorkspaceCard}"><h3 class="font-bold">Dock ${pullHtml(receipt.dock)} · Loaded / Done</h3>
        <p class="text-xs">${pullHtml(receipt.completed_at ? new Date(receipt.completed_at).toLocaleString() : '')}</p>
        ${renderPullDisclosure('traffic',pullTrafficKey(receipt),'Completed drops',open)}</article>`;
}

/** @param {HTMLElement} content Receipt body. @param {object} receipt Completed Dock receipt. @returns {void} Mounts completed drops. */
function mountPullTrafficReceipt(content,receipt) {
    const drops=trafficReceiptDrops(receipt);
    renderBloomscapesScrollCards(content,drops,drop=>bloomscapesListNode(renderPullTrafficDrop(drop)),{empty:'No completed STOPNUMBERs.',size:3,estimate:200});
}

function trafficReceiptDrops(receipt) {
    if (!Array.isArray(receipt?.documents)) return [];
    const byDrop = pullTagsByDrop(receipt.documents.map(tag => ({...tag,dock:receipt.dock})));
    return Array.from(byDrop.values(),tags => ({
        ...tags[0],tags,quantity:tags.reduce((sum,tag) => sum + Number(tag.quantity || 0),0)
    })).sort((a,b) => Number(b.drop) - Number(a.drop));
}

function dockDropInstruction(drop) {
    const instruction = String(drop.instruction || '');
    if (/palletize/i.test(instruction)) return '🧱 PALLETIZE NOW';
    if (/ready.to.load/i.test(instruction)) return `🟢 READY TO LOAD (Dock #${drop.dock} · STOPNUMBER ${drop.drop})`;
    return instruction;
}

function renderPullReportMistake(tag) {
    if (!pullAllowed(tag,'report_mistake') || !tag.mistake_phases?.length) return '';
    const labels = {inspection:'Inspector mistake',tagging:'Tagging shortage'};
    const options = tag.mistake_phases.map(phase => [phase,labels[phase]]);
    const available = pullPrintLines(tag).find(line => line.locationcode === tag.locationcode)?.quantity || 0;
    const fields = pullSelect('phase','Reason type',options,options[0][0])
        + `<label>Qty <input type="number" name="quantity" min="1" max="${pullHtml(available)}" required></label>
        <label>Reason <input name="reason" maxlength="300" required></label>`;
    return `<details><summary class="cursor-pointer">${pullHtml(tag.itemcode)} · Report mistake or shortage</summary>
        ${pullForm('report_mistake',{id:tag.id},fields,'Send to Mistake Fix')}</details>`;
}

/** @param {object} drop Active drop. @param {object} board Authorized board. @param {boolean} includePrint Whether to show the board copy.
 * @param {boolean} browse Docks browse keeps only the workflow actions. @returns {string} Drop controls. */
function renderPullDropWork(drop, board, includePrint = true, browse = false) {
    const input = {dock:drop.dock,trip:drop.trip,drop:drop.drop};
    const tasks = ['checked','inspected','tagged','loaded'];
    const instruction = dockDropInstruction(drop);
    return `<article class="${pullWorkspaceCard}" data-pull-drop>
        <h3 class="font-bold">${pullHtml(drop.trip)} · STOPNUMBER ${pullHtml(drop.drop)} · ${pullHtml(drop.status)}</h3>
        ${instruction ? `<p class="rounded bg-emerald-950 px-2 py-1 font-bold text-white">${pullHtml(instruction)}</p>` : ''}
        <div class="flex flex-wrap gap-2">${tasks.filter(task => pullAllowed(drop,task)).map(task => pullForm(task,input)).join('')}${includePrint ? pullCheckerCopyButton(drop) : ''}</div>
        ${browse ? '' : renderPullDisclosure('drop',pullKey(drop),'Location, quantity and mistake reports')}
        ${browse ? '' : renderPullBorrowPicker(board,drop,tasks,false)}</article>`;
}

/** @param {HTMLElement} content Drop body. @param {object[]} tags Authorized pull tags. @returns {void} Mounts drop evidence. */
function mountPullDropEvidence(content,tags) {
    renderBloomscapesScrollCards(content,tags,tag=>bloomscapesListNode(`<article class="${pullWorkspaceCard}">
        ${pullTagHeader(tag)}${pullTagLocationList(tag)}${renderPullReportMistake(tag)}</article>`),
        {empty:'No matching Pull Tags.',size:8,afterMount:restoreBloomscapesDockDrafts});
}

/** @param {string} dock Dock number. @param {string} drop Stop number. @param {boolean} hasBrowseCopy Whether browse already shows a copy. @returns {string} Drop tools. */
function renderBloomscapesDockDropTools(dock, drop, hasBrowseCopy = false) {
    const board = currentBloomscapesDockBoard();
    if (!board) return '';
    const normalizedDock = normalizeDockViewDockKey(dock);
    const normalizedDrop = normalizeDockViewStopKey(drop);
    const selected = board.drops.filter(entry => normalizeDockViewDockKey(entry.dock) === normalizedDock
        && normalizeDockViewStopKey(entry.drop) === normalizedDrop);
    if (!selected.length) return '';
    return `<section class="mb-3 space-y-2">${selected.map(entry => renderPullDropWork(entry,board,!hasBrowseCopy,true)).join('')}</section>`;
}
