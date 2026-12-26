/* ---------------------------------------------------------------------------
   Entertainment Tracker — completely separate IndexedDB database.

   Guest DB:   `tempo-entertainment`
   Account DB: `tempo-entertainment-u-<userId>`

   Never touches or shares object stores with `tempo-tracker`, so existing
   productivity timers, sessions, tasks, and garden data are 100% isolated.
--------------------------------------------------------------------------- */

const GUEST_ENT_DB = "tempo-entertainment";
const ENT_DB_VERSION = 1;

export type EntStoreName =
  | "items"
  | "seasons"
  | "episodes"
  | "sessions"
  | "timers"
  | "customStopwatches"
  | "laps"
  | "meta";

export const ENT_STORES: EntStoreName[] = [
  "items",
  "seasons",
  "episodes",
  "sessions",
  "timers",
  "customStopwatches",
  "laps",
  "meta",
];

export function entDbNameForUser(userId: string): string {
  return `tempo-entertainment-u-${userId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

let activeDbName = GUEST_ENT_DB;
let activeDbPromise: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains("items")) {
    const s = db.createObjectStore("items", { keyPath: "id" });
    s.createIndex("kind", "kind");
    s.createIndex("status", "status");
    s.createIndex("updatedAt", "updatedAt");
  }
  if (!db.objectStoreNames.contains("seasons")) {
    const s = db.createObjectStore("seasons", { keyPath: "id" });
    s.createIndex("itemId", "itemId");
  }
  if (!db.objectStoreNames.contains("episodes")) {
    const s = db.createObjectStore("episodes", { keyPath: "id" });
    s.createIndex("itemId", "itemId");
    s.createIndex("seasonId", "seasonId");
  }
  if (!db.objectStoreNames.contains("sessions")) {
    const s = db.createObjectStore("sessions", { keyPath: "id" });
    s.createIndex("startedAt", "startedAt");
    s.createIndex("itemId", "itemId");
    s.createIndex("episodeId", "episodeId");
  }
  if (!db.objectStoreNames.contains("timers")) {
    db.createObjectStore("timers", { keyPath: "targetKey" });
  }
  if (!db.objectStoreNames.contains("customStopwatches")) {
    db.createObjectStore("customStopwatches", { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains("laps")) {
    const s = db.createObjectStore("laps", { keyPath: "id" });
    s.createIndex("sessionId", "sessionId");
    s.createIndex("targetKey", "targetKey");
  }
  if (!db.objectStoreNames.contains("meta")) {
    db.createObjectStore("meta", { keyPath: "key" });
  }
}

function openNamed(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available."));
      return;
    }
    const req = indexedDB.open(name, ENT_DB_VERSION);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open entertainment DB."));
    req.onblocked = () => reject(new Error("Entertainment DB open blocked."));
  });
}

function openDB(): Promise<IDBDatabase> {
  if (activeDbPromise) return activeDbPromise;
  activeDbPromise = openNamed(activeDbName);
  return activeDbPromise;
}

export function setEntDbScope(userId: string | null): void {
  const next = userId ? entDbNameForUser(userId) : GUEST_ENT_DB;
  if (next === activeDbName) return;
  const prev = activeDbPromise;
  activeDbPromise = null;
  activeDbName = next;
  if (prev) {
    void prev
      .then((db) => {
        try {
          db.close();
        } catch {
          /* ignore */
        }
      })
      .catch(() => {});
  }
}

function tx<T>(
  store: EntStoreName,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("Entertainment DB request failed."));
      }),
  );
}

export const entAll = <T,>(store: EntStoreName): Promise<T[]> =>
  tx(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);

export const entGet = <T,>(store: EntStoreName, key: IDBValidKey): Promise<T | undefined> =>
  tx(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>);

export const entPut = <T,>(store: EntStoreName, value: T): Promise<IDBValidKey> =>
  tx(store, "readwrite", (s) => s.put(value as unknown as Record<string, unknown>));

export function entPutAll<T>(store: EntStoreName, values: T[]): Promise<void> {
  if (values.length === 0) return Promise.resolve();
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(store, "readwrite");
        const s = t.objectStore(store);
        for (const v of values) s.put(v as unknown as Record<string, unknown>);
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error ?? new Error("Entertainment bulk write failed."));
        t.onabort = () => reject(t.error ?? new Error("Entertainment bulk write aborted."));
      }),
  );
}

export const entDelete = (store: EntStoreName, key: IDBValidKey): Promise<undefined> =>
  tx(store, "readwrite", (s) => s.delete(key));

export const entClear = (store: EntStoreName): Promise<undefined> =>
  tx(store, "readwrite", (s) => s.clear());

export async function entGetMeta<T>(key: string): Promise<T | undefined> {
  const row = await tx<{ key: string; value: T } | undefined>("meta", "readonly", (s) =>
    s.get(key),
  );
  return row ? row.value : undefined;
}

export const entSetMeta = <T,>(key: string, value: T): Promise<IDBValidKey> =>
  entPut("meta", { key, value });

export const entDeleteMeta = (key: string): Promise<undefined> => entDelete("meta", key);

export async function entClearAll(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(ENT_STORES, "readwrite");
    for (const store of ENT_STORES) t.objectStore(store).clear();
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error ?? new Error("Failed to clear entertainment data."));
    t.onabort = () => reject(t.error ?? new Error("Clear aborted."));
  });
}
