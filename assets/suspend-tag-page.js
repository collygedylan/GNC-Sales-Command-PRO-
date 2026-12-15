/** @param {object[]} rows Authorized active Suspend rows. @returns {Map} Physical tag projections only. */
function indexSuspendPullTags(rows) {
    const entries = new Map();
    for (const row of rows) {
        const id = getDockSuspendDcRequestSourceUid(row);
        if (id) entries.set(id,{source:row});
    }
    return entries;
}

/** @param {object} item Physical order mirror. @returns {object|undefined} Account-bound tag entry. */
function suspendPullTagEntry(item) {
    if (typeof suspendTagInventory === 'undefined' || !suspendTagInventory.length
        || suspendTagInventoryScope !== getSupabaseReadIdentityScope() || getBloomscapesFarm() !== '10-PH') return;
    const rows = suspendTagInventory;
    const key = 'pull-tags:'+getDatasetLoadSignature('suspendTag');
    const index = getCanonicalDriveProjection(rows,key,()=>indexSuspendPullTags(rows));
    return index.get(getDockSuspendDcRequestSourceUid(item));
}

function deduplicateSuspendTagPageRows(rows) {
  const seen = new Set();
  return rows.filter(row => {
    const sourceUid = getDockSuspendDcRequestSourceUid(row);
    const candidateUid = getItemUniqueId(row);
    if (!sourceUid || !candidateUid) return true;
    const key = JSON.stringify([sourceUid, candidateUid]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @param {string[]} updatedCodes @returns {void} */
function refreshHydratedSuspendItemDetail(updatedCodes) {
    const code=getRequestItemCodeOptionItemCode(activeItem);
    if (!updatedCodes.includes(code)) return;
    renderSavedPhotos();
    renderRequestDetailInfo(activeItem,'request');
    if (!document.activeElement?.closest('#view-detail input,#view-detail textarea')) populateDetailInputsForPrefix('req-',activeItem);
    const state=ensureRequestItemCodeOptionState(activeItem);
    state.rows=suspendTagItemHydration.get(code).rows;
    state.rowsRevision++;
    state.cachedSignature='';
    renderRequestMatchingInventoryOptions(activeItem,'request',{skipLoad:true});
}

function prepareSuspendTagPageRows(plan, runtime) {
  const rows = plan.rows || [];
  runtime.rememberOperationalExport('request', plan.items || []);
  runtime.hydrateSuspendTagItemOptions(rows);
}

function prepareSuspendTagPageStage(input, runtime, renderSignature) {
  const { cardContainer, rootContainer } = input;
  const retainCards = !!(input.plan.rows?.length && cardContainer?.querySelector?.('[data-request-uid]')
    && runtime.getStableViewDom());
  const pendingStage = cardContainer?.__suspendPageStage;
  const pendingStageIsCurrent = !!(pendingStage && renderSignature
    && pendingStage.signature === renderSignature
    && Number(pendingStage.token) === runtime.getRequestToken()
    && cardContainer?.isConnected
    && !(rootContainer && rootContainer.isConnected === false));
  if (retainCards && pendingStageIsCurrent) return { reused: true, retainCards };
  if (pendingStage && cardContainer.__suspendPageStage === pendingStage) cardContainer.__suspendPageStage = null;
  const alreadyPublished = retainCards && runtime.getContainerRenderSignature(cardContainer) === renderSignature;
  const renderTarget = retainCards && !alreadyPublished ? runtime.createElement('div') : cardContainer;
  const generation = (Number(cardContainer?.__suspendPageGeneration) || 0) + 1;
  if (cardContainer) cardContainer.__suspendPageGeneration = generation;
  const stage = retainCards && !alreadyPublished
    ? { signature: renderSignature, generation, target: renderTarget, startedAt: Date.now() } : null;
  if (cardContainer) cardContainer.__suspendPageStage = stage;
  if (stage) cardContainer.__suspendPagePublicationReceipt = null;
  return { reused: false, retainCards, renderTarget, generation, stage };
}

function resolveSuspendTagPageRowRenderer(state, cardContainer, plan, runtime) {
  if (state.render) return state.render;
  if (typeof runtime.createSuspendTagPageRenderRow === 'function') {
    state.render = runtime.createSuspendTagPageRenderRow(cardContainer, plan);
  } else state.render = row => runtime.generateCard(row, 'request', 'status-red');
  return state.render;
}

function createSuspendTagPageRowRenderer(cardContainer, plan, runtime) {
  const state = { render: null };
  const water = typeof phSuspendWaterStatus === 'function' && phSuspendWaterStatus();
  return (item, index) => {
    runtime.getQueueCardInventoryState?.(item, 'request');
    const markup = resolveSuspendTagPageRowRenderer(state, cardContainer, plan, runtime)(item, index);
    return water && phWaterTagDisposition(item,water) === 'override' && typeof markup === 'string'
      ? markup.replace('</article>',phWetTagBadgeHtml()+'</article>') : markup;
  };
}

function publishRetainedSuspendTagPage(context, runtime) {
  if (!context.retainCards) return true;
  const { cardContainer, rootContainer, stage, generation, renderTarget, renderSignature } = context;
  const invalid = !cardContainer.isConnected || (rootContainer && rootContainer.isConnected === false)
    || cardContainer.__suspendPageGeneration !== generation
    || (stage && cardContainer.__suspendPageStage !== stage);
  if (invalid) {
    if (cardContainer.__suspendPageStage === stage) cardContainer.__suspendPageStage = null;
    return false;
  }
  if (stage) {
    runtime.preserveInventoryScrollPosition(() => runtime.getStableViewDom().apply(cardContainer, renderTarget));
    runtime.setContainerRenderSignature(cardContainer, renderSignature);
    cardContainer.__suspendPagePublicationReceipt = {
      generation, renderSignature, durationMs: Math.max(0, Date.now() - stage.startedAt),
    };
    cardContainer.__suspendPageStage = null;
  }
  runtime.scheduleDeferredCardPhotoHydration(cardContainer);
  return true;
}

function completeSuspendTagPage(context, runtime) {
  if (!runtime.isCurrentNavigationTransition(context.navigationSeq, 'request')) return;
  if (!publishRetainedSuspendTagPage(context, runtime)) return;
  if (runtime.shouldAuditRetainedChunkPage(context.retainCards)) {
    runtime.repairVisibleDockSuspendDcPlanstartCardTones(context.rootContainer);
  }
  if (runtime.isIOSDevice()) {
    runtime.closeAllRequestSwipes();
    runtime.releaseRequestSwipeMoveListener();
  } else runtime.decorateRequestRows();
  runtime.syncRequestBrowseFooter(context.footerContainer, context.plan.footerMarkup);
}

function buildSuspendTagPageOptions(context, runtime) {
  const emptyMessage = context.mirrorsPending ? 'Loading Suspend Tag rows…'
    : (context.hasFilters ? 'No suspend tag rows match these filters.' : 'No suspend tag rows.');
  return runtime.getPendingRequestChunkRenderOptions({
    _backgroundStage: !!context.retainCards,
    initialRows: Math.min(60, Math.max(1, context.plan.rows.length)),
    renderSignature: context.renderSignature,
    emptyHtml: `<div class="p-8 text-center text-gray-400">${emptyMessage}</div>`,
    onComplete: () => completeSuspendTagPage(context, runtime),
    onCompleteAfterInteractive: !context.retainCards,
    completionDeadlineMs: context.retainCards ? (runtime.isIOSDevice() ? 1 : 250) : 100,
    completionDeadlineDrainAll: true,
    onCompleteDelayMs: 140,
  });
}

/** @param {*} [input] @param {object} [runtime] @returns {*} */
function renderSuspendTagPage(input = {}, runtime = {}) {
  if (!runtime.isCurrentNavigationTransition(input.navigationSeq, 'request')) {
    runtime.paintFooterRequestBadgeOnly();
    return false;
  }
  const sourcePlan = input.plan || {};
  const plan = { ...sourcePlan, rows: deduplicateSuspendTagPageRows(sourcePlan.rows || []) };
  if (plan.renderSignature && typeof getDatasetLoadSignature === 'function') {
    plan.renderSignature += '|pull:'+getDatasetLoadSignature('suspendTag');
  }
  const renderSignature = String(plan.renderSignature || '');
  const stageContext = prepareSuspendTagPageStage({ ...input, plan }, runtime, renderSignature);
  if (stageContext.reused) {
    runtime.syncRequestBrowseFooter(input.footerContainer, plan.footerMarkup);
    return true;
  }
  prepareSuspendTagPageRows(plan, runtime);
  const context = { ...input, ...stageContext, plan, renderSignature };
  const renderRow = createSuspendTagPageRowRenderer(input.cardContainer, plan, runtime);
  const options = buildSuspendTagPageOptions(context, runtime);
  const didSchedule = runtime.renderMarkupChunkedByKey('request-main', context.renderTarget,
    input.crumb, plan.rows, input.crumbText, renderRow, options);
  if (context.stage && input.cardContainer.__suspendPageStage === context.stage) {
    context.stage.token = runtime.getRequestToken();
  }
  runtime.syncRequestBrowseFooter(input.footerContainer, plan.footerMarkup);
  return didSchedule;
}

/** @param {object} row @param {string} draftKey @param {object} savedDraft @param {boolean} applied @returns {void} */
function finishSavedSuspendDetailDraft(row, draftKey, savedDraft, applied) {
    if (applied && suspendTagFormDrafts.has(draftKey)) {
        const nextKey=getSuspendTagFormDraftKey();
        if (nextKey!==draftKey) { suspendTagFormDrafts.set(nextKey,suspendTagFormDrafts.get(draftKey)); suspendTagFormDrafts.delete(draftKey); }
    }
    restoreSuspendTagFormDraft();
    if (applied) {
        clearSavedRowEvaluationDraft(row,'req-',savedDraft);
        const key = getSuspendTagFormDraftKey(row);
        const remaining = readRowEvaluationDraft(row,'req-');
        if (Object.keys(remaining).length) suspendTagFormDrafts.set(key,remaining);
        else suspendTagFormDrafts.delete(key);
    }
}
