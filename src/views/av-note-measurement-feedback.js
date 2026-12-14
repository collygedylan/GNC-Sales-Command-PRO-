function avMeasurementInput(prefix, event, fromPressStart) {
    if (!fromPressStart && avNotePlusLastPressPrefix === prefix && Date.now() - avNotePlusLastPressAt < 450) return null;
    if (fromPressStart) stopAvNotePressStartEvent(event);
    else {
        event?.preventDefault?.();
        event?.stopPropagation?.();
    }
    if (!canEditRowDetails(prefix)) {
        showRowEditRestrictedToast(prefix);
        return null;
    }
    return document.getElementById(prefix + 'av-note');
}

function retainAvMeasurementFocus(input, start, end, scroll, force) {
    preserveAvNoteTextFocus(input, start, end, {force});
    restoreAvNoteScrollState(scroll);
}

function saveAvNoteMeasurementInput(input, prefix, scroll, fromPressStart) {
    const caret = String(input.value || '').length;
    preserveAvNoteTextFocus(input, caret, caret, {force:fromPressStart});
    filterAvNotes(prefix);
    if (prefix === 'hold-release-' || prefix === 'ncr-') {
        input.dispatchEvent(new Event('input', {bubbles:true}));
        retainAvMeasurementFocus(input, caret, caret, scroll, true);
        return;
    }
    runAfterShellInteractive(() => saveAppendedAvNote(prefix, scroll), isIOSDevice() || fromPressStart ? 60 : 0);
    restoreAvNoteScrollState(scroll);
}

/** Keep the note append on its canonical save owner. Blank input is normal editing guidance. @param {string} prefix Editor field prefix. @param {Event} event Originating event. @param {object} options Operation options. @returns {*} Result of appendSpecCaliperToAvNote. */
export function appendSpecCaliperToAvNote(prefix = '', event = null, options = {}) {
    const key = String(prefix || '').trim();
    const fromPressStart = options?.fromPressStart === true;
    const input = avMeasurementInput(key, event, fromPressStart);
    if (!input) return false;
    const scroll = captureAvNoteScrollState(input);
    const start = input.selectionStart ?? String(input.value || '').length;
    const end = input.selectionEnd ?? start;
    if (isMobileTextEntryTarget(input)) {
        beginMobileTextEntryStability(input);
        extendMobileTextEntryStability(input, {skipVisibilitySettle:true});
    }
    const labels = avNoteMeasurementLabels(key);
    const updated = labels.length ? window.itemAvNotes.appendAvMeasurements(input.value, labels) : null;
    if (updated === null) {
        if (labels.length) showToast('Already Added', 'Spec and caliper are already in AV Note.', false);
        else showToast('Nothing To Add', 'Spec and caliper are blank for this row.', false, {requestInputGuidance:true});
        retainAvMeasurementFocus(input, start, end, scroll, fromPressStart);
        return false;
    }
    input.value = updated;
    saveAvNoteMeasurementInput(input, key, scroll, fromPressStart);
    return false;
}
