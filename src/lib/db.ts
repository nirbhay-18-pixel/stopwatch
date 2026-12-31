/* ---------------------------------------------------------------------------
   IndexedDB layer — the app's primary offline store.

   Stores
   ---------------------------------------------------------------------------
   v1: sessions (history), categories (subjects/custom), meta (key/value)
   v2 (additive, backward-compatible):
       tasks          — Task Manager tasks (activity embedded, append-only)
       garden         — single garden document (plants + applied credits)
       pomodoro       — Pomodoro phase log (breaks never touch sessions)
       growthEvents   — applied garden reward events (audit trail)

   Account isolation
   ---------------------------------------------------------------------------
   The signed-out ("guest") workspace keeps using the original database name
   `tempo-tracker`, so existing local data is never lost. Every signed-in
   signed-in cloud account gets its own database (`tempo-tracker-u-<user id>`); the
   app switches scope before loading state, so one account can never see or
   upload another account's local data.

   The upgrade only creates missing stores. No existing store is dropped,
   cleared or rewritten, so upgrading can never delete user history.
   --------------------------------------------------------------------------- */
import { defaultGarden, mergeGarden, type GardenState } from "./garden";
import type { Category, Session } from "./core";
import type { PomodoroLog } from "./pomodoro";
import type { Task } from "./tasks";

const GUEST_DB_NAME = "tempo-tracker";
const DB_VERSION = 3;

export type StoreName =
  | "sessions"
  | "categories"
  | "meta"
  | "tasks"
  | "garden"
  | "pomodoro"
  | "growthEvents"
  | "studySources"
  | "approvedVideos"
  | "activityRecords";

const STORES: StoreName[] = [
  "sessions",
  "categories",
  "meta",
  "tasks",
  "garden",
  "pomodoro",
  "growthEvents",
  "studySources",
  "approvedVideos",
  "activityRecords",
];

export function dbNameForUser(userId: string): string {
  return `tempo-tracker-u-${userId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

let dbName = GUEST_DB_NAME;
let dbPromise: Promise<IDBDatabase> | null = null;
let closing: Promise<void> = Promise.resolve();

function upgrade(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains("sessions")) {
    const s = db.createObjectStore("sessions", { keyPath: "id" });
    s.createIndex("startedAt", "startedAt");
  }
  if (!db.objectStoreNames.contains("categories")) {
    db.createObjectStore("categories", { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains("meta")) {
    db.createObjectStore("meta", { keyPath: "key" });
  }
  if (!db.objectStoreNames.contains("tasks")) {
    const t = db.createObjectStore("tasks", { keyPath: "id" });
    t.createIndex("updatedAt", "updatedAt");
  }
  if (!db.objectStoreNames.contains("garden")) {
    db.createObjectStore("garden", { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains("pomodoro")) {
    const p = db.createObjectStore("pomodoro", { keyPath: "id" });
    p.createIndex("startedAt", "startedAt");
  }
  if (!db.objectStoreNames.contains("growthEvents")) {
    db.createObjectStore("growthEvents", { keyPath: "id" });
  }
  /* v3 additive stores — Intelligent Study Activity Monitoring */
  if (!db.objectStoreNames.contains("studySources")) {
    db.createObjectStore("studySources", { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains("approvedVideos")) {
    const v = db.createObjectStore("approvedVideos", { keyPath: "id" });
    v.createIndex("videoId", "videoId");
  }
  if (!db.objectStoreNames.contains("activityRecords")) {
    const a = db.createObjectStore("activityRecords", { keyPath: "id" });
    a.createIndex("startedAt", "startedAt");
  }
}

function openNamed(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open database."));
    req.onblocked = () => reject(new Error("Database open was blocked."));
  });
}

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = openNamed(dbName);
  return dbPromise;
}

/**
 * Switch the active local database. Guest (null) uses the original database
 * that holds pre-login local data; a signed-in user gets a private database.
 * Closing the previous connection is awaited by purgeUserDb() before deletion.
 */
export function setDbScope(userId: string | null): void {
  const next = userId ? dbNameForUser(userId) : GUEST_DB_NAME;
  if (next === dbName) return;
  const prev = dbPromise;
  dbPromise = null;
  dbName = next;
  closing = prev
    ? prev
        .then(
          (db) =>
            new Promise<void>((resolve) => {
              try {
                db.close();
              } catch {
                /* already closed */
              }
              resolve();
            }),
        )
        .catch(() => {})
    : Promise.resolve();
}

/** Delete a signed-in account's local database (used on sign-out). */
export async function purgeUserDb(userId: string): Promise<void> {
  const name = dbNameForUser(userId);
  if (dbName === name) {
    const p = dbPromise;
    dbPromise = null;
    dbName = GUEST_DB_NAME;
    if (p) {
      await p
        .then(
          (db) =>
            new Promise<void>((resolve) => {
              try {
                db.close();
              } catch {
                /* ignore */
              }
              resolve();
            }),
        )
        .catch(() => {});
    }
  }
  await closing.catch(() => {});
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

function tx<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("Database request failed."));
      }),
  );
}

export const dbAll = <T,>(store: StoreName): Promise<T[]> => tx(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);

export const dbGet = <T,>(store: StoreName, key: IDBValidKey): Promise<T | undefined> =>
  tx(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>);

export const dbPut = <T,>(store: StoreName, value: T): Promise<IDBValidKey> =>
  tx(store, "readwrite", (s) => s.put(value as unknown as Record<string, unknown>));

export function dbPutAll<T>(store: StoreName, values: T[]): Promise<void> {
  if (values.length === 0) return Promise.resolve();
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(store, "readwrite");
        const s = t.objectStore(store);
        for (const v of values) s.put(v as unknown as Record<string, unknown>);
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error ?? new Error("Bulk write failed."));
        t.onabort = () => reject(t.error ?? new Error("Bulk write aborted."));
      }),
  );
}

export const dbDelete = (store: StoreName, key: string): Promise<undefined> =>
  tx(store, "readwrite", (s) => s.delete(key));

export const dbClear = (store: StoreName): Promise<undefined> =>
  tx(store, "readwrite", (s) => s.clear());

/* meta helpers — stored as { key, value } */
export async function dbGetMeta<T>(key: string): Promise<T | undefined> {
  const row = await tx<{ key: string; value: T } | undefined>("meta", "readonly", (s) =>
    s.get(key),
  );
  return row ? row.value : undefined;
}
export const dbSetMeta = <T,>(key: string, value: T): Promise<IDBValidKey> =>
  dbPut("meta", { key, value });
export const dbDeleteMeta = (key: string): Promise<undefined> => dbDelete("meta", key);

/* ---------------------------------------------------------------------------
   Guest → account adoption
   The signed-out database is read directly, copied into the signed-in user's
   database, and only cleared after the copy completes. This lets an existing
   local-only user move their history into their account without any data loss.
   --------------------------------------------------------------------------- */

export interface GuestSummary {
  sessions: number;
  tasks: number;
  customCategories: number;
  plants: number;
  pomodoroLogs: number;
  hasData: boolean;
}

interface MetaRow {
  key: string;
  value: unknown;
}

function getAllFrom<T>(db: IDBDatabase, store: StoreName): Promise<T[]> {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(store)) {
      resolve([]);
      return;
    }
    const t = db.transaction(store, "readonly");
    const req = t.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error ?? new Error("Read failed."));
  });
}

function writeAllTo(db: IDBDatabase, store: StoreName, values: unknown[]): Promise<void> {
  if (values.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, "readwrite");
    const s = t.objectStore(store);
    for (const v of values) s.put(v as Record<string, unknown>);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error ?? new Error("Write failed."));
    t.onabort = () => reject(t.error ?? new Error("Write aborted."));
  });
}

export async function readGuestSummary(): Promise<GuestSummary> {
  let guest: IDBDatabase | null = null;
  try {
    /* Avoid creating an empty guest database just to check whether one
       exists (some browsers expose indexedDB.databases()). */
    if (typeof indexedDB.databases === "function") {
      const existing = await indexedDB.databases().catch(() => []);
      if (!existing.some((d) => d.name === GUEST_DB_NAME)) {
        return { sessions: 0, tasks: 0, customCategories: 0, plants: 0, pomodoroLogs: 0, hasData: false };
      }
    }
    guest = await openNamed(GUEST_DB_NAME);
    const [sessions, tasks, cats, gardens, logs] = await Promise.all([
      getAllFrom<Session>(guest, "sessions"),
      getAllFrom<Task>(guest, "tasks"),
      getAllFrom<Category>(guest, "categories"),
      getAllFrom<GardenState>(guest, "garden"),
      getAllFrom<PomodoroLog>(guest, "pomodoro"),
    ]);
    const customCategories = cats.filter((c) => c.isCustom).length;
    const plants = (gardens[0]?.plants ?? []).length;
    return {
      sessions: sessions.length,
      tasks: tasks.length,
      customCategories,
      plants,
      pomodoroLogs: logs.length,
      hasData: sessions.length > 0 || tasks.length > 0 || customCategories > 0 || plants > 0 || logs.length > 0,
    };
  } catch {
    return { sessions: 0, tasks: 0, customCategories: 0, plants: 0, pomodoroLogs: 0, hasData: false };
  } finally {
    try {
      guest?.close();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Copy all guest data into the currently active (signed-in user's) database.
 * Guest data is cleared only after the copy succeeds. Returns the summary of
 * what was moved.
 */
export async function adoptGuestData(): Promise<GuestSummary> {
  const guest = await openNamed(GUEST_DB_NAME);
  try {
    const [guestSessions, guestTasks, guestCats, guestGardens, guestLogs, guestEvents, guestMeta] =
      await Promise.all([
        getAllFrom<Session>(guest, "sessions"),
        getAllFrom<Task>(guest, "tasks"),
        getAllFrom<Category>(guest, "categories"),
        getAllFrom<GardenState>(guest, "garden"),
        getAllFrom<PomodoroLog>(guest, "pomodoro"),
        getAllFrom<unknown>(guest, "growthEvents"),
        getAllFrom<MetaRow>(guest, "meta"),
      ]);

    const summary: GuestSummary = {
      sessions: guestSessions.length,
      tasks: guestTasks.length,
      customCategories: guestCats.filter((c) => c.isCustom).length,
      plants: (guestGardens[0]?.plants ?? []).length,
      pomodoroLogs: guestLogs.length,
      hasData: false,
    };
    summary.hasData =
      summary.sessions > 0 ||
      summary.tasks > 0 ||
      summary.customCategories > 0 ||
      summary.plants > 0 ||
      summary.pomodoroLogs > 0;

    /* 1. Copy records into the account database (same ids → idempotent retry). */
    await dbPutAll("sessions", guestSessions);
    await dbPutAll("tasks", guestTasks);
    await dbPutAll("pomodoro", guestLogs);
    await dbPutAll("growthEvents", guestEvents as Array<{ id: string }>);

    /* Categories: keep the account's built-ins, add guest custom categories. */
    const existingCats = await dbAll<Category>("categories");
    const existingKeys = new Set(existingCats.map((c) => `${c.mode}:${c.name.toLowerCase()}`));
    const customToAdd = guestCats.filter(
      (c) => c.isCustom && !existingKeys.has(`${c.mode}:${c.name.toLowerCase()}`),
    );
    await dbPutAll("categories", customToAdd);

    /* Garden: merge monotonically so neither side loses progress. */
    if (guestGardens[0]) {
      const currentGarden = await dbGet<GardenState>("garden", "garden");
      const nextGarden = currentGarden
        ? mergeGarden(currentGarden, guestGardens[0])
        : { ...guestGardens[0], id: "garden" as const };
      await dbPut("garden", nextGarden);
    }

    /* Meta: only fill gaps in the account database. */
    for (const row of guestMeta) {
      if (!row || typeof row.key !== "string") continue;
      if (!["goalConfig", "pomodoroConfig", "streakRecord", "activeTimer"].includes(row.key)) continue;
      const existing = await dbGetMeta(row.key);
      if (existing === undefined) await dbSetMeta(row.key, row.value);
    }

    /* 2. Verify the copy before touching the guest database. */
    const [copiedSessions, copiedTasks] = await Promise.all([
      dbAll<Session>("sessions"),
      dbAll<Task>("tasks"),
    ]);
    const copiedSessionIds = new Set(copiedSessions.map((s) => s.id));
    const copiedTaskIds = new Set(copiedTasks.map((t) => t.id));
    for (const s of guestSessions) {
      if (!copiedSessionIds.has(s.id)) throw new Error("Could not copy all sessions.");
    }
    for (const t of guestTasks) {
      if (!copiedTaskIds.has(t.id)) throw new Error("Could not copy all tasks.");
    }

    /* 3. Copy verified — clear guest stores so no data lingers outside the account. */
    await new Promise<void>((resolve, reject) => {
      const t = guest.transaction(["sessions", "tasks", "pomodoro", "growthEvents"], "readwrite");
      for (const store of ["sessions", "tasks", "pomodoro", "growthEvents"]) {
        t.objectStore(store).clear();
      }
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error ?? new Error("Could not clear guest data."));
      t.onabort = () => reject(t.error ?? new Error("Could not clear guest data."));
    });
    /* Remove only guest custom categories; keep the built-in ones for local use. */
    await new Promise<void>((resolve, reject) => {
      const t = guest.transaction("categories", "readwrite");
      const store = t.objectStore("categories");
      const req = store.getAll();
      req.onsuccess = () => {
        for (const c of req.result as Category[]) {
          if (c.isCustom) store.delete(c.id);
        }
      };
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error ?? new Error("Could not clear guest categories."));
      t.onabort = () => reject(t.error ?? new Error("Could not clear guest categories."));
    });
    /* Reset the guest garden and meta so nothing personal remains. */
    await new Promise<void>((resolve, reject) => {
      const t = guest.transaction(["garden", "meta"], "readwrite");
      t.objectStore("garden").put(defaultGarden());
      const meta = t.objectStore("meta");
      for (const key of ["activeTimer", "goalConfig", "pomodoroConfig", "streakRecord"]) {
        meta.delete(key);
      }
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error ?? new Error("Could not reset guest data."));
      t.onabort = () => reject(t.error ?? new Error("Could not reset guest data."));
    });

    return summary;
  } finally {
    try {
      guest.close();
    } catch {
      /* ignore */
    }
  }
}

export { STORES };
