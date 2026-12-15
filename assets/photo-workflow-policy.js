/** @param {string} prefix Detail scope. @param {string} [sourceView] Active view. @returns {boolean} Whether photo edits are allowed here. */
function isPhotoMutationSurface(prefix, sourceView = '') {
    const source = String(sourceView || activeDetailSourceView || lastView || '').trim().toLowerCase();
    if (prefix === 'req-') return source === 'request';
    return ['ssn-','lsn-','na-','global-'].includes(prefix) && source === 'drive';
}

/** @param {string} prefix Detail scope. @param {string} [sourceView] Active view. @returns {void} Requires a photo edit surface. */
function assertPhotoMutationSurface(prefix, sourceView = '') {
    if (!isPhotoMutationSurface(prefix, sourceView)) throw new Error('Open Drive Mode or Que to update photos.');
}

/** @param {Date} [at] Capture time. @returns {string} Local date for the photo record. */
function rowPhotoCaptureDate(at = new Date()) {
    return [at.getMonth()+1,at.getDate(),String(at.getFullYear()).slice(-2)]
        .map(value=>String(value).padStart(2,'0')).join('/');
}

function pendingMatchPhotos(row,pairs,captured) {
    const entered = [row.MATCH,row.match,row.LOC_MATCH_PCT,row.loc_match_pct]
        .some(value => value != null && String(value).trim() !== '');
    if (entered || !pairs.photoCsv) return {};
    const names = pairs.photoNameCsv.split(',');
    const urls = [], retainedNames = [];
    parsePhotoCsvValues(pairs.photoCsv).forEach((url,index) => {
        const stamp = getPhotoEntryDateMs(url,row,{name:names[index]});
        if (!Number.isFinite(stamp) || rowPhotoCaptureDate(new Date(stamp)) !== captured) return;
        urls.push(url);
        retainedNames.push(names[index]);
    });
    return {photoCsv:urls.join(','),photoNameCsv:retainedNames.join(',')};
}

/** @param {object} job Scoped upload. @param {string} captured Local capture date. @returns {object} Retained URL and name pairs. */
function priorUploadPhotos(job,captured) {
    const {commandRow:row,baseline} = job;
    if (!baseline.photo_link) return {};
    if (job.prefix === 'dock-' || String(row.SOURCE_TABLE || row.source_table || '').toLowerCase() === 'ph_dock_assignments') {
        return {photoCsv:baseline.photo_link,photoNameCsv:baseline.photo_name};
    }
    if (isPhotoDateMsExpired(getPhotoRetentionFallbackDateMs(row))) return {};
    const match = String(row.loc_photo_match ?? '').trim() === '' ? row.LOC_PHOTO_MATCH : row.loc_photo_match;
    const numeric = typeof match === 'number' || (typeof match === 'string' && match.trim() !== '');
    const saved = {csv:baseline.photo_link, namesCsv:baseline.photo_name, item:row};
    const pairs = mergePhotoCsvPairsByRetention([saved],row);
    if (!numeric || !Number.isFinite(Number(match)) || Number(match) > 0) return pairs;
    return pendingMatchPhotos(row,pairs,captured);
}
