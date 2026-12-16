const appFilterNumericCollator = new Intl.Collator(undefined, { numeric: true });

/** @param {Set|Array} value Selected options. @returns {string[]} Sorted filter keys. */
function appFilterSetToArray(value) {
    const source = value instanceof Set ? Array.from(value) : (Array.isArray(value) ? value : []);
    return source.map((entry) => String(entry || '').trim()).filter(Boolean).sort(appFilterNumericCollator.compare);
}

/** @returns {object} Current account filter snapshot. */
function captureAppFilterState() {
    let visibleView = currentPrimaryViewId || 'home';
    try { visibleView = getCurrentVisibleViewId() || visibleView; } catch { globalThis.reportHandledRuntimeIssue?.("captureAppFilterState", 'HANDLED_OPERATION_FAILURE'); }
    return {
        version: 1,
        savedAt: new Date().toISOString(),
        user: normalizeAppFilterStateUserKey(firstNonEmptyValue(currentUser, currentUserDisplay, 'anonymous')),
        visibleView,
        drive: captureDriveFilters(),
        tasks: captureTasksFilters(),
        av: captureAvFilters(),
        request: captureRequestViewState(),
        docks: captureDocksFilters(),
        ncr: captureNcrFilters(),
        moves: captureMovesFilters(),
        salesInventory: captureSalesInventoryFilters()
    };
}

/** @param {object} columns Current column map. @param {Function} read View-specific getter.
 * @returns {object} Active column filters for this account. */
function captureInventoryColumns(columns, read) {
    return Object.keys(columns || {}).reduce((acc, key) => {
        const safeKey = normalizeDriveColumnFilterKey(key);
        const filter = read(safeKey);
        if (!safeKey || !isDriveColumnFilterActive(filter)) return acc;
        acc[safeKey] = {
            mode: normalizeDriveColumnFilterMode(filter.mode || 'values'),
            values: Array.isArray(filter.values) ? filter.values.map(normalizeDriveColumnValue) : [],
            text: normalizeDriveColumnValue(filter.text)
        };
        return acc;
    }, {});
}

/** @returns {object} Drive quick filter values. */
function captureDriveQuickFilters() {
    return {
        driveQuickFilterName,
        driveQuickFilterLocation,
        driveQuickFilterLot,
        driveQuickFilterSize,
        driveQuickFilterPriority,
        driveQuickFilterLtsMode,
        driveQuickFilterLtsValue,
        driveQuickHoldStopOnly
    };
}

/** @returns {object} Drive navigation, report selection and filters. */
function captureDriveFilters() {
    return {
        activeDriveMode,
        activeDriveTab,
        activeDriveHoldStopReport,
        driveReportEvalUserFilter,
        driveOpenStockReportSeason,
        driveOpenStockReportSalesYear,
        driveOpenStockReportMaxSLts,
        selectedDriveBlock,
        selectedDriveLoc,
        ...captureDriveQuickFilters(),
        driveViewLevel,
        selectedDriveName,
        selectedDriveSize,
        selectedDriveSeason,
        selectedDriveProgram,
        selectedDriveCommonNames: appFilterSetToArray(selectedDriveCommonNames),
        driveCommonNameSearchTerm,
        selectedDriveGenusNames: appFilterSetToArray(selectedDriveGenusNames),
        driveGenusSearchTerm,
        driveGenusSelectionMode,
        selectedDriveContSizes: appFilterSetToArray(selectedDriveContSizes),
        driveContSizeSearchTerm,
        driveContSizeSelectionMode,
        selectedDriveLocationCodes: appFilterSetToArray(selectedDriveLocationCodes),
        driveLocationSearchTerm,
        driveLocationSelectionMode,
        selectedDriveLotCodes: appFilterSetToArray(selectedDriveLotCodes),
        driveLotSearchTerm,
        driveLotSelectionMode,
        driveSeasonSearchTerm,
        driveSelectedSeasons: appFilterSetToArray(driveSelectedSeasons),
        stockReports: globalThis.GncCustomDriveReports?.get().captureStock(),
        driveColumnFilters: captureInventoryColumns(driveColumnFilters, getDriveColumnFilterForField),
        driveColumnFilterFieldKey,
        driveColumnFilterMode,
        driveColumnFilterValueSearchTerm
    };
}

function captureTasksFilters() {
    return {
        activeTaskView,
        activeTaskFilter,
        activeTaskCustomerFilter,
        activeTaskReserveRepFilter,
        activeTaskReserveCustomerFilter,
        activeTaskReserveCustomerFilters: appFilterSetToArray(activeTaskReserveCustomerFilters),
        activeTaskReserveRowStatusMode,
        activeTaskReservePhotoMode,
        activeTaskSeasonReviewMode,
        activeTaskTab,
        activeTaskSubview,
        taskViewTargetUser,
        taskViewLevel,
        selectedTaskBlock,
        selectedTaskLoc,
        selectedEndCapFolder,
        selectedFlyerFolder,
        activeFlyerFolderTab,
        selectedColorWalkSearchTerm,
        selectedTaskGenusNames: appFilterSetToArray(selectedTaskGenusNames),
        taskGenusSearchTerm,
        selectedTaskContSizes: appFilterSetToArray(selectedTaskContSizes),
        taskContSizeSearchTerm,
        taskLocationDetailSearchTerm,
        selectedTaskLocationDetailGenus,
        selectedTaskLocationDetailLotCode,
        taskModeSearchTerm,
        taskEvalUserSearchTerm,
        taskSubviewSearchTerm,
        taskReserveCustomerSearchTerm,
        taskReserveCustomerDraftFilters: appFilterSetToArray(taskReserveCustomerDraftFilters)
    };
}

function captureAvFilters() {
    return {
        activeAVTab,
        activeAvOpenTab,
        activeAvHotPriceTab,
        avOpenLevel,
        selectedAvOpenName,
        selectedAvOpenSize,
        selectedAvOpenSeason,
        selectedAvOpenLot,
        avResLevel,
        selectedAvResRep,
        selectedAvResDriveUid,
        selectedAvResItemCode,
        selectedAvResName,
        selectedAvResSize,
        selectedAvResCustomerKey,
        activeAvReserveMode,
        activeAvReserveDetailTab,
        selectedAvReserveDetailCustomerKey,
        activeAvSalesBucket,
        activeAvPhotoMode,
        selectedAvSeasons: appFilterSetToArray(selectedAvSeasons),
        avSeasonSearchTerm,
        selectedAvGenusNames: appFilterSetToArray(selectedAvGenusNames),
        avGenusSearchTerm,
        avGenusSelectionMode,
        selectedAvContSizes: appFilterSetToArray(selectedAvContSizes),
        avContSizeSearchTerm,
        avContSizeSelectionMode,
        selectedAvSalesRepName,
        avSalesRepSearchTerm,
        selectedAvRepCustomerKey,
        avRepCustomerSearchTerm,
        avHoldFilterMode,
        avHoldStopOnly,
        avColumnFilters: captureInventoryColumns(avColumnFilters, getAvColumnFilterForField),
        avColumnFilterFieldKey,
        avColumnFilterMode,
        avColumnFilterValueSearchTerm,
        avPhotoOutreachMinSLts,
        avPhotoOutreachSelectedRepKeys: appFilterSetToArray(avPhotoOutreachSelectedRepKeys)
    };
}

function captureDocksFilters() {
    return {
        dockViewMode,
        dockViewLevel,
        selectedDockNum,
        selectedDockStop,
        selectedDockName,
        selectedDockSize,
        selectedDockItemCode,
        selectedDockCustomer,
        selectedDockTrip,
        selectedDockRep,
        selectedDockGenusNames: appFilterSetToArray(selectedDockGenusNames),
        dockGenusSearchTerm,
        selectedDockContSizes: appFilterSetToArray(selectedDockContSizes),
        dockContSizeSearchTerm,
        selectedDockLocationCodes: appFilterSetToArray(selectedDockLocationCodes),
        dockLocationSearchTerm,
        ...captureDockRepCustomerFilterState(),
        dockRepSearchTerm,
        dockCustomerSearchTerm,
        dockColumnFilters: cloneDockColumnFilters(dockColumnFilters)
    };
}

function captureNcrFilters() {
    return {
        reviewSearchTerm,
        moveUpSearchTerm,
        reviewBrowseMode,
        moveUpBrowseMode,
        review: captureNcrFilterState('review'),
        moveUp: captureNcrFilterState('move-up')
    };
}

function captureMovesFilters() {
    return {
        activeMovesTab,
        activeInventoryOfficeApprovalType,
        movesViewLevel,
        selectedMovesBlock,
        selectedMovesLocation,
        managerMoveCardSearchTerm,
        managerMoveCardSelectedCommonName,
        managerMoveCardSelectedContSize,
        managerMoveCardSelectedSalesYear,
        managerMoveInstructionText
    };
}

function captureSalesInventoryFilters() {
    return {
        notOnInventoryPanelOpen,
        notOnInventorySearchTerm,
        notOnInventorySelectedUid,
        notOnInventoryContSizeCode,
        notOnInventoryQualitySuffix,
        notOnInventoryLocationCode
    };
}
