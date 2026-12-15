'use strict';
{
  const root = window;
  /** @param {object} source Storage owner. @param {string} key Account key.
   * @param {Map} confirmed Acknowledged versions. @returns {void} */
  function restoreReceipts(source, key, confirmed) {
    try {
      const storage = source === root ? root.sessionStorage : source;
      const saved = JSON.parse(storage?.getItem(key) || '[]');
      if (!Array.isArray(saved)) return;
      for (const entry of saved) {
        const [id, version] = Array.isArray(entry) ? entry : [entry, 0];
        if (typeof id !== 'string' || id.length >= 512) continue;
        confirmed.set(id, Math.max(confirmed.get(id) || 0, Number(version) || 0));
      }
    } catch (error) {
      globalThis.GncRuntimeWatchdog?.capture?.(error, 'queue_receipt_read');
    }
  }

  /** @param {string} key Scoped key. @param {string} value Version receipts. @returns {boolean} Saved in this tab. */
  function saveTabReceipts(key, value) {
    try {
      if (!root.sessionStorage) return false;
      root.sessionStorage.setItem(key, value);
      return true;
    } catch (error) {
      globalThis.GncRuntimeWatchdog?.capture?.(error, 'queue_receipt_session');
      return false;
    }
  }

  /** @param {Storage} storage Local receipt store. @param {string} key Account key.
   * @param {Map} confirmed Acknowledged versions. @returns {void} */
  function persistReceipts(storage, key, confirmed) {
    const value = JSON.stringify([...confirmed]);
    try {
      storage?.setItem(key, value);
      root.sessionStorage?.removeItem(key);
    } catch (error) {
      if ((error?.name === 'QuotaExceededError' || error?.code === 22) && saveTabReceipts(key, value)) return;
      globalThis.GncRuntimeWatchdog?.capture?.(error, 'queue_receipt_storage');
    }
  }

  /** @param {{scope:string, storage?:Pick<Storage, 'getItem'|'setItem'>}} options @returns {object} Account receipt tracker. */
  function create({ scope, storage }) {
    const key = `agmetric:queue-completions:v1:${scope}`;
    const pending = new Set();
    const confirmed = new Map();
    restoreReceipts(storage, key, confirmed);
    restoreReceipts(root, key, confirmed);
    return Object.freeze({
      // An editor save can advance the revision while a physical tag is closing.
      completedSuspendTagKeys: new Set(),
      /** @param {string} id @param {number} [version] */
      begin(id, version = 0) {
        if (!id || pending.has(id) || (confirmed.has(id) && !(version > confirmed.get(id) && confirmed.get(id) > 0))) return false;
        confirmed.delete(id);
        pending.add(id); return true;
      },
      /** A later server version can explicitly reopen work; stale reads cannot.
       * @param {string} id @param {number} [version] */
      has(id, version = 0) {
        if (pending.has(id)) return true;
        const acknowledged = confirmed.get(id);
        return acknowledged !== undefined && !(version > acknowledged && acknowledged > 0);
      },
      /** @param {string} id */
      confirmedVersion(id) { return confirmed.get(id) ?? null; },
      /** @param {string} id @param {number} [version] */
      confirm(id, version = 0) {
        if (!id) return;
        pending.delete(id); confirmed.set(id, Number(version) || 0);
        // Only confirmed identities are durable. No row data or unfinished writes.
        persistReceipts(storage, key, confirmed);
      },
      /** @param {string} id */
      rollback(id) { pending.delete(id); }
    });
  }
  root.AgMetricQueueCompletion = Object.freeze({ create });
}
