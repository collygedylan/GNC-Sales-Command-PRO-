'use strict';

'use strict';
{

  const MARKER = '__agMetricBoundedSnapshotCacheV1';
  const INTERNAL_KEY_PREFIX = '__agmetric_bounded_snapshot_cache_v1__';
  const ROW_CHUNK_SIZE = 128;
  const LARGE_SNAPSHOT_ROW_COUNT = 128;
  const MAX_CHUNK_COUNT = 100000;
  const MANIFEST_FIELDS = new Set([MARKER, 'metadata', 'arrays', 'arrayField', 'generation', 'chunkCount', 'rowCount']);
  const writeTailsByDatabase = new WeakMap();

  function chunkKey(cacheKey, generation, index) {
    // Array keys are separate from the application's string cache keys.
    return [INTERNAL_KEY_PREFIX, cacheKey, generation, index];
  }

  function generationId() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }

  function transactionCompletion(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted.'));
      transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed.'));
    });
  }

  function readManifest(value) {
    if (!value || typeof value !== 'object' || value[MARKER] !== true
      || !value.metadata || typeof value.metadata !== 'object' || Array.isArray(value.metadata)) {
      return null;
    }
    // Accept manifests written by the first version, whose only chunked field
    // was rawRows, as well as manifests that preserve multiple top-level arrays.
    const arrays = Array.isArray(value.arrays) ? value.arrays
      : [{ field: String(value.arrayField || 'rawRows'), generation: value.generation,
        chunkCount: value.chunkCount, rowCount: value.rowCount }];
    if (!arrays.length) return null;
    const fields = new Set();
    const normalizedArrays = [];
    for (const descriptor of arrays) {
      const field = String(descriptor && descriptor.field || '');
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(field) || MANIFEST_FIELDS.has(field) || fields.has(field)
        || typeof descriptor.generation !== 'string' || !descriptor.generation
        || !Number.isSafeInteger(descriptor.chunkCount) || descriptor.chunkCount < 1 || descriptor.chunkCount > MAX_CHUNK_COUNT
        || !Number.isSafeInteger(descriptor.rowCount) || descriptor.rowCount <= LARGE_SNAPSHOT_ROW_COUNT
        || descriptor.chunkCount !== Math.ceil(descriptor.rowCount / ROW_CHUNK_SIZE)
        || Object.prototype.hasOwnProperty.call(value.metadata, field)) return null;
      fields.add(field);
      normalizedArrays.push({ field, generation: descriptor.generation,
        chunkCount: descriptor.chunkCount, rowCount: descriptor.rowCount });
    }
    return { ...value, arrays: normalizedArrays };
  }

  function previousChunkKeys(value, cacheKey) {
    const manifest = readManifest(value);
    if (!manifest) return [];
    return manifest.arrays.flatMap(array => Array.from({ length: array.chunkCount }, (_, index) =>
      chunkKey(cacheKey, array.generation, index)));
  }

  function enqueueWrite(db, storeName, cacheKey, operation) {
    let tails = writeTailsByDatabase.get(db);
    if (!tails) {
      tails = new Map();
      writeTailsByDatabase.set(db, tails);
    }
    const token = `${storeName}\u0000${cacheKey}`;
    const previous = tails.get(token) || Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    tails.set(token, current);
    return current.finally(() => {
      if (tails.get(token) === current) tails.delete(token);
    });
  }

  async function putChunk(db, storeName, key, rows) {
    const transaction = db.transaction(storeName, 'readwrite');
    const completed = transactionCompletion(transaction);
    try {
      transaction.objectStore(storeName).put(rows, key);
    } catch (error) {
      try { transaction.abort(); } catch { /* The transaction may already be inactive. */ }
      await completed.catch(() => {});
      throw error;
    }
    await completed;
  }

  async function cleanupKeys(db, storeName, keys) {
    if (!keys.length) return;
    const transaction = db.transaction(storeName, 'readwrite');
    const completed = transactionCompletion(transaction);
    const store = transaction.objectStore(storeName);
    keys.forEach(key => store.delete(key));
    await completed;
  }

  function farmErpRevision(value) {
    return (readManifest(value)?.metadata || value)?.lastSyncRevisionAt?.erp_sync_max_updated_at;
  }

  async function publish(db, storeName, cacheKey, value) {
    const transaction = db.transaction(storeName, 'readwrite');
    const completed = transactionCompletion(transaction);
    const store = transaction.objectStore(storeName);
    const previousRequest = store.get(cacheKey);
    let accepted = false;
    previousRequest.onsuccess = () => {
      try {
        const previousRevision = farmErpRevision(previousRequest.result);
        const nextRevision = farmErpRevision(value);
        if (Number.isSafeInteger(previousRevision) && (!Number.isSafeInteger(nextRevision) || nextRevision < previousRevision)) return;
        previousChunkKeys(previousRequest.result, cacheKey).forEach(key => store.delete(key));
        store.put(value, cacheKey);
        accepted = true;
      } catch {
        try { transaction.abort(); } catch { /* The transaction may already be inactive. */ }
      }
    };
    previousRequest.onerror = () => {
      try { transaction.abort(); } catch { /* The transaction may already be inactive. */ }
    };
    await completed;
    return accepted;
  }

  async function storeGenerationChunks(db, storeName, cacheKey, descriptors, writtenKeys) {
    for (const descriptor of descriptors) {
      for (let index = 0; index < descriptor.chunkCount; index += 1) {
        const key = chunkKey(cacheKey, descriptor.generation, index);
        const chunk = descriptor.rows.slice(index * ROW_CHUNK_SIZE, (index + 1) * ROW_CHUNK_SIZE);
        await putChunk(db, storeName, key, chunk);
        writtenKeys.push(key);
        // Let rendering and input handlers run between bounded clone operations.
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  }

  async function writeSnapshot(db, storeName, cacheKey, value) {
    const largeArrays = value && typeof value === 'object' && !Array.isArray(value)
      ? Object.entries(value).filter(([field, rows]) => !MANIFEST_FIELDS.has(field) && Array.isArray(rows) && rows.length > LARGE_SNAPSHOT_ROW_COUNT)
      : [];
    if (!largeArrays.length) {
      return publish(db, storeName, cacheKey, value);
    }

    const writtenKeys = [];
    const metadata = { ...value };
    const descriptors = largeArrays.map(([field, rows]) => {
      delete metadata[field];
      return { field, rows, generation: generationId(), chunkCount: Math.ceil(rows.length / ROW_CHUNK_SIZE), rowCount: rows.length };
    });
    const manifest = {
      [MARKER]: true,
      arrays: descriptors.map(({ field, generation, chunkCount, rowCount }) => ({ field, generation, chunkCount, rowCount })),
      metadata
    };
    if (descriptors.length === 1 && descriptors[0].field === 'rawRows') {
      const only = descriptors[0];
      Object.assign(manifest, { arrayField: only.field, generation: only.generation,
        chunkCount: only.chunkCount, rowCount: only.rowCount });
    }

    try {
      await storeGenerationChunks(db, storeName, cacheKey, descriptors, writtenKeys);
      const accepted = await publish(db, storeName, cacheKey, manifest);
      if (!accepted) await cleanupKeys(db, storeName, writtenKeys);
      return accepted;
    } catch {
      try { await cleanupKeys(db, storeName, writtenKeys); } catch { /* Failed generations are never published. */ }
      return false;
    }
  }

  async function readSnapshot(db, storeName, cacheKey) {
    try {
      const transaction = db.transaction(storeName, 'readonly');
      const completed = transactionCompletion(transaction);
      const store = transaction.objectStore(storeName);
      let result = null;
      let readFailed = false;
      const manifestRequest = store.get(cacheKey);
      manifestRequest.onsuccess = () => {
        const storedValue = manifestRequest.result;
        const manifest = readManifest(storedValue);
        if (!manifest) {
          if (storedValue && typeof storedValue === 'object' && storedValue[MARKER] === true) readFailed = true;
          else result = storedValue ?? null;
          return;
        }
        const reconstructed = { ...manifest.metadata };
        let remaining = manifest.arrays.reduce((count, array) => count + array.chunkCount, 0);
        manifest.arrays.forEach(array => {
          const chunks = new Array(array.chunkCount);
          let remainingForArray = array.chunkCount;
          for (let index = 0; index < array.chunkCount; index += 1) {
            const request = store.get(chunkKey(cacheKey, array.generation, index));
            request.onsuccess = () => {
              if (!Array.isArray(request.result)) readFailed = true;
              else chunks[index] = request.result;
              remainingForArray -= 1;
              remaining -= 1;
              if (remainingForArray === 0 && !readFailed) {
                const rows = chunks.flat();
                if (rows.length !== array.rowCount) readFailed = true;
                else reconstructed[array.field] = rows;
              }
              if (remaining === 0 && !readFailed) {
                if (manifest.arrays.every(descriptor => Object.prototype.hasOwnProperty.call(reconstructed, descriptor.field))) result = reconstructed;
                else readFailed = true;
              }
            };
            request.onerror = () => { readFailed = true; };
          }
        });
      };
      manifestRequest.onerror = () => { readFailed = true; };
      await completed;
      return readFailed ? null : result;
    } catch {
      return null;
    }
  }

  const api = Object.freeze({
    write(db, storeName, cacheKey, value) {
      if (!db || typeof storeName !== 'string' || !storeName || typeof cacheKey !== 'string' || !cacheKey) {
        return Promise.resolve(false);
      }
      return enqueueWrite(db, storeName, cacheKey, () => writeSnapshot(db, storeName, cacheKey, value).catch(() => false));
    },
    read(db, storeName, cacheKey) {
      if (!db || typeof storeName !== 'string' || !storeName || typeof cacheKey !== 'string' || !cacheKey) {
        return Promise.resolve(null);
      }
      return readSnapshot(db, storeName, cacheKey);
    }
  });

  Object.defineProperty(globalThis, 'AgMetricBoundedSnapshotCache', {
    configurable: true,
    enumerable: false,
    value: api
  });
}

;
function startFarmSnapshotWorker() {
    if (!self.AgMetricBoundedSnapshotCache) return false;
    self.onmessage = ({data}) => { void runFarmSnapshotOperation(data); };
    return true;
}

const FARM_SNAPSHOT_DATABASE = 'GNC_DDC_DB_V2';
const FARM_SNAPSHOT_STORE = 'inventory_cache';
let farmSnapshotDatabase;

function openFarmSnapshotDatabase() {
    farmSnapshotDatabase ??= new Promise((resolve,reject) => {
        const request = indexedDB.open(FARM_SNAPSHOT_DATABASE);
        request.onupgradeneeded = () => request.transaction.abort();
        request.onblocked = () => reject(new Error('Snapshot database is blocked.'));
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const database = request.result;
            database.onversionchange = () => {
                database.close();
                farmSnapshotDatabase = null;
            };
            resolve(database);
        };
    }).catch(error => {
        farmSnapshotDatabase = null;
        throw error;
    });
    return farmSnapshotDatabase;
}

async function runFarmSnapshotOperation({id,operation,key,value}) {
    if (!Number.isSafeInteger(id) || typeof key !== 'string' || !key.startsWith('bloomscapes-farm-v3154:')) return;
    const database = await openFarmSnapshotDatabase().catch(() => null);
    if (!database) {
        self.postMessage({id,result:"unavailable"});
        return;
    }
    try {
        const cache = self.AgMetricBoundedSnapshotCache;
        const result = operation === 'write'
            ? await cache.write(database,FARM_SNAPSHOT_STORE,key,value)
            : await cache.read(database,FARM_SNAPSHOT_STORE,key);
        self.postMessage({id,result});
    } catch {
        self.postMessage({id,result:undefined});
    }
}

self.postMessage({ready:startFarmSnapshotWorker()});
