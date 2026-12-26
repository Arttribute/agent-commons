/** Short-lived per-process or origin-local state, never a source of truth. */
export interface RealtimeBuffer<T> {
  put(key: string, value: T): Promise<void>;
  get(key: string): Promise<T | undefined>;
  remove(key: string): Promise<void>;
  /** Delete expired entries, for example when a worker starts. */
  sweep(): Promise<void>;
  clear(): Promise<void>;
}
export type RealtimeBufferOptions = {
  /** Time since last put, in milliseconds. Reads never extend this time. */
  ttlMs: number;
  /** Maximum number of keys. Keep individual payloads small. */
  capacity: number;
  /** Opt in to IndexedDB across page or service worker restarts. Use a
   * dedicated, stable name and the same limits for all writers. */
  database?: string;
};

type Entry<T> = { value: T; expires: number };

/**
 * Stage pending events locally until acknowledged. The default in-memory
 * store keeps references. IndexedDB uses structured clones and serializes
 * eviction with the write. Expiry is logical, with cleanup on access/write
 * or sweep, not a secure deletion timer.
 */
export function createRealtimeBuffer<T>({
  ttlMs,
  capacity,
  database,
}: RealtimeBufferOptions): RealtimeBuffer<T> {
  if (
    !Number.isSafeInteger(ttlMs) ||
    ttlMs < 1 ||
    ttlMs > 0x7fffffff ||
    !Number.isSafeInteger(capacity) ||
    capacity < 1 ||
    capacity > 100000
  )
    throw new RangeError("Invalid realtime buffer lifetime or capacity.");
  if (database === undefined) {
    const items = new Map<string, Entry<T>>();
    function sweep() {
      const now = Date.now();
      for (const [key, item] of items)
        if (item.expires <= now) items.delete(key);
    }
    return {
      async put(key, value) {
        sweep();
        items.delete(key);
        if (items.size >= capacity) items.delete(items.keys().next().value!);
        items.set(key, { value, expires: Date.now() + ttlMs });
      },
      async get(key) {
        const item = items.get(key);
        if (item && item.expires > Date.now()) return item.value;
        items.delete(key);
      },
      async remove(key) {
        items.delete(key);
      },
      async sweep() {
        sweep();
      },
      async clear() {
        items.clear();
      },
    };
  }

  if (!database.trim()) throw new RangeError("Provide a buffer database name.");
  let connection: Promise<IDBDatabase> | undefined;
  function connect() {
    return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("commons.realtime." + database, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore("entries");
        store.createIndex("expiry", "expires");
      };
      req.onerror = () => {
        connection = undefined;
        reject(req.error);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = db.onclose = () => {
          db.close();
          connection = undefined;
        };
        resolve(db);
      };
    }));
  }
  async function transaction<R = void>(
    run: (store: IDBObjectStore, result: (value: R) => void) => void,
  ): Promise<R> {
    const db = await connect();
    return new Promise<R>((resolve, reject) => {
      let result: R;
      const tx = db.transaction("entries", "readwrite");
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(tx.error ?? new Error("Realtime buffer write aborted."));
      try {
        run(tx.objectStore("entries"), (value) => {
          result = value;
        });
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }
  // Keys only. Never deserialize frame data to evict old frames.
  function prune(store: IDBObjectStore, now: number, keep?: string) {
    const expiry = store.index("expiry");
    const expired = expiry.getAllKeys(IDBKeyRange.upperBound(now));
    expired.onsuccess = () => {
      for (const key of expired.result) store.delete(key);
      const count = store.count();
      count.onsuccess = () => {
        const extra = count.result - capacity;
        if (extra <= 0) return;
        const oldest = expiry.getAllKeys(null, extra + 1);
        oldest.onsuccess = () => {
          for (const key of oldest.result
            .filter((k) => k !== keep)
            .slice(0, extra))
            store.delete(key);
        };
      };
    };
  }
  return {
    put(key, value) {
      return transaction((store) => {
        const now = Date.now();
        store.put({ value, expires: now + ttlMs }, key);
        prune(store, now, key);
      });
    },
    get(key) {
      return transaction<T | undefined>((store, result) => {
        const request = store.get(key);
        request.onsuccess = () => {
          const item: Entry<T> | undefined = request.result;
          if (!item) return;
          if (item.expires <= Date.now()) store.delete(key);
          else result(item.value);
        };
      });
    },
    remove(key) {
      return transaction((store) => {
        store.delete(key);
      });
    },
    sweep() {
      return transaction((store) => prune(store, Date.now()));
    },
    clear() {
      return transaction((store) => {
        store.clear();
      });
    },
  };
}
