/* ---------------------------------------------------------------------------
   Entertainment Tracker — independent React context & wall-clock timer engine.
   Zero dependency on MyTimer's AppContext, productivity timer, or garden.
--------------------------------------------------------------------------- */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isSupabaseConfigured } from "../lib/supabase";
import {
  entAll,
  entClearAll,
  entDelete,
  entGetMeta,
  entPut,
  entPutAll,
  entSetMeta,
  setEntDbScope,
} from "./db";
import {
  emptyEntTombstones,
  mergeEntSnapshots,
  normalizeEntTombstones,
  sanitizeEntSnapshot,
  syncEntertainmentWithCloud,
} from "./sync";
import {
  DEFAULT_ENTERTAINMENT_CATEGORIES,
  DEFAULT_ENTERTAINMENT_SETTINGS,
  ENTERTAINMENT_ACTIVE_TIMERS_MIRROR_KEY,
  type EntertainmentCategory,
  type EntertainmentCustomStopwatch,
  type EntertainmentEpisode,
  type EntertainmentItem,
  type EntertainmentKind,
  type EntertainmentLap,
  type EntertainmentSeason,
  type EntertainmentSettings,
  type EntertainmentSnapshot,
  type EntertainmentTimerState,
  type EntertainmentToast,
  type EntertainmentTombstones,
  type EntertainmentWatchSession,
  type WatchStatus,
} from "./types";
import {
  MAIN_STOPWATCH_KEY,
  customTimerKey,
  detectDeviceInfo,
  entSegmentsOf,
  entUid,
  episodeTimerKey,
  fmtEntDur,
  fmtEpisodeCode,
  getEntElapsed,
  getEntPausedMs,
  movieTimerKey,
  seriesTimerKey,
  normalizeEntSettings,
  sanitizeTimerState,
} from "./utils";

/* --------------------------- helper tick hook ---------------------------- */
export function useEntNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    const onVis = () => setNow(Date.now());
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [active, intervalMs]);
  return now;
}

/* ----------------------------- input shapes ------------------------------ */
export interface AddItemInput {
  kind: EntertainmentKind;
  title: string;
  categoryId: string;
  posterUrl?: string;
  releaseYear?: number;
  genre?: string;
  rating?: number;
  description?: string;
  notes?: string;
  status?: WatchStatus;
  runtimeMinutes?: number;
  plannedSeasons?: number;
  plannedEpisodesPerSeason?: number;
  plannedTotalEpisodes?: number;
  autoCreateSeasons?: boolean;
  defaultEpisodeDuration?: number;
}

export interface AddEpisodeInput {
  itemId: string;
  seasonId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  durationMinutes?: number;
}

export interface StartTimerOptions {
  timerMode?: "stopwatch" | "countdown";
  countdownMs?: number;
  notes?: string;
}

export interface EntSyncStatus {
  syncing: boolean;
  lastSyncAt: number | null;
  error: string | null;
  revision: number | null;
}

interface EntertainmentContextValue {
  ready: boolean;
  items: EntertainmentItem[];
  seasons: EntertainmentSeason[];
  episodes: EntertainmentEpisode[];
  sessions: EntertainmentWatchSession[];
  timers: Record<string, EntertainmentTimerState>;
  customStopwatches: EntertainmentCustomStopwatch[];
  laps: EntertainmentLap[];
  categories: EntertainmentCategory[]; // built-in + custom
  customCategories: EntertainmentCategory[];
  settings: EntertainmentSettings;
  toasts: EntertainmentToast[];
  syncStatus: EntSyncStatus;

  // Derived helpers
  getCategoryLabel: (categoryId?: string) => string;
  getItemSessions: (itemId: string) => EntertainmentWatchSession[];
  getEpisodeSessions: (episodeId: string) => EntertainmentWatchSession[];
  getItemWatchMs: (itemId: string, now?: number) => number;
  getEpisodeWatchMs: (episodeId: string, now?: number) => number;
  getSeasonsForItem: (itemId: string) => EntertainmentSeason[];
  getEpisodesForSeason: (seasonId: string) => EntertainmentEpisode[];
  getEpisodesForItem: (itemId: string) => EntertainmentEpisode[];
  activeTimersList: EntertainmentTimerState[];
  hasRunningTimer: boolean;

  // Categories
  addCustomCategory: (label: string, defaultKind: EntertainmentKind) => Promise<void>;
  deleteCustomCategory: (id: string) => Promise<void>;

  // Items (Movies & Series)
  addItem: (input: AddItemInput) => Promise<EntertainmentItem>;
  updateItem: (id: string, patch: Partial<EntertainmentItem>) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  markMovieCompleted: (itemId: string) => Promise<void>;
  rewatchMovie: (itemId: string) => Promise<void>;

  // Seasons & Episodes
  addSeason: (itemId: string, seasonNumber: number, title?: string, notes?: string) => Promise<EntertainmentSeason>;
  updateSeason: (seasonId: string, patch: Partial<EntertainmentSeason>) => Promise<void>;
  deleteSeason: (seasonId: string) => Promise<void>;
  addEpisode: (input: AddEpisodeInput) => Promise<EntertainmentEpisode>;
  bulkAddEpisodes: (itemId: string, seasonId: string, seasonNumber: number, count: number, durationMinutes?: number) => Promise<void>;
  updateEpisode: (episodeId: string, patch: Partial<EntertainmentEpisode>) => Promise<void>;
  deleteEpisode: (episodeId: string) => Promise<void>;
  markEpisodeCompleted: (episodeId: string) => Promise<void>;
  rewatchEpisode: (episodeId: string) => Promise<void>;
  rewatchSeason: (seasonId: string) => Promise<void>;
  restartSeries: (itemId: string) => Promise<void>;

  // Timers (Movie, Series, Episode, Stopwatch, Custom)
  startMovieTimer: (itemId: string, opts?: StartTimerOptions) => Promise<void>;
  startSeriesTimer: (itemId: string, opts?: StartTimerOptions) => Promise<void>;
  startEpisodeTimer: (episodeId: string, opts?: StartTimerOptions) => Promise<void>;
  continueWatchSession: (sessionId: string) => Promise<string | null>;
  startStopwatch: () => Promise<void>;
  startCustomStopwatch: (customId: string) => Promise<void>;
  pauseTimer: (targetKey: string) => Promise<void>;
  resumeTimer: (targetKey: string) => Promise<void>;
  stopTimer: (targetKey: string, opts?: { complete?: boolean }) => Promise<void>;
  resetTimer: (targetKey: string) => Promise<void>;
  recordLap: (targetKey: string, label?: string) => Promise<void>;

  // Custom stopwatches CRUD
  addCustomStopwatch: (title: string, categoryId: string, description?: string) => Promise<EntertainmentCustomStopwatch>;
  updateCustomStopwatch: (id: string, patch: Partial<EntertainmentCustomStopwatch>) => Promise<void>;
  deleteCustomStopwatch: (id: string) => Promise<void>;

  // Sessions
  deleteSession: (sessionId: string) => Promise<void>;
  updateSessionNotes: (sessionId: string, notes: string) => Promise<void>;
  updateWatchSession: (
    sessionId: string,
    patch: Partial<Pick<EntertainmentWatchSession, "startedAt" | "endedAt" | "durationMs" | "status" | "notes" | "subtitleSnapshot">>,
  ) => Promise<void>;

  // Settings / Data / Sync
  updateSettings: (patch: Partial<EntertainmentSettings>) => Promise<void>;
  exportSnapshot: () => EntertainmentSnapshot;
  importSnapshot: (raw: unknown, mode: "merge" | "replace") => Promise<void>;
  clearAllEntertainmentData: () => Promise<void>;
  syncNow: () => Promise<void>;

  // Toasts
  pushToast: (kind: EntertainmentToast["kind"], msg: string) => void;
  dismissToast: (id: string) => void;
}

const EntertainmentContext = createContext<EntertainmentContextValue | null>(null);

function mirrorKeyForScope(userId: string | null): string {
  return `${ENTERTAINMENT_ACTIVE_TIMERS_MIRROR_KEY}.${userId ?? "guest"}`;
}

function writeMirror(userId: string | null, timers: Record<string, EntertainmentTimerState>): void {
  try {
    localStorage.setItem(mirrorKeyForScope(userId), JSON.stringify(Object.values(timers)));
  } catch {
    /* ignore storage quota */
  }
}

function readMirror(userId: string | null): EntertainmentTimerState[] {
  try {
    const raw = localStorage.getItem(mirrorKeyForScope(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeTimerState).filter((t): t is EntertainmentTimerState => t !== null);
  } catch {
    return [];
  }
}

export function EntertainmentProvider({
  userId,
  children,
}: {
  userId: string | null;
  children: ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<EntertainmentItem[]>([]);
  const [seasons, setSeasons] = useState<EntertainmentSeason[]>([]);
  const [episodes, setEpisodes] = useState<EntertainmentEpisode[]>([]);
  const [sessions, setSessions] = useState<EntertainmentWatchSession[]>([]);
  const [timers, setTimers] = useState<Record<string, EntertainmentTimerState>>({});
  const [customStopwatches, setCustomStopwatches] = useState<EntertainmentCustomStopwatch[]>([]);
  const [laps, setLaps] = useState<EntertainmentLap[]>([]);
  const [customCategories, setCustomCategories] = useState<EntertainmentCategory[]>([]);
  const [settings, setSettings] = useState<EntertainmentSettings>(DEFAULT_ENTERTAINMENT_SETTINGS);
  const [toasts, setToasts] = useState<EntertainmentToast[]>([]);
  const [syncStatus, setSyncStatus] = useState<EntSyncStatus>({
    syncing: false,
    lastSyncAt: null,
    error: null,
    revision: null,
  });

  const tombstonesRef = useRef<EntertainmentTombstones>(emptyEntTombstones());
  const resetAtRef = useRef<number>(0);
  const syncTimerRef = useRef<number | null>(null);
  const autoCompleteFiredRef = useRef<Set<string>>(new Set());

  // Refs for latest values inside async callbacks
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const seasonsRef = useRef(seasons);
  seasonsRef.current = seasons;
  const episodesRef = useRef(episodes);
  episodesRef.current = episodes;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const timersRef = useRef(timers);
  timersRef.current = timers;
  const customSwRef = useRef(customStopwatches);
  customSwRef.current = customStopwatches;
  const lapsRef = useRef(laps);
  lapsRef.current = laps;
  const customCatsRef = useRef(customCategories);
  customCatsRef.current = customCategories;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const toastsRef = useRef<EntertainmentToast[]>([]);
  toastsRef.current = toasts;

  const pushToast = useCallback((kind: EntertainmentToast["kind"], msg: string) => {
    if (toastsRef.current.some((t) => t.kind === kind && t.msg === msg)) return;
    const id = entUid();
    const next = [...toastsRef.current.slice(-3), { id, kind, msg }];
    toastsRef.current = next;
    setToasts(next);
    window.setTimeout(() => {
      setToasts((cur) => {
        const filtered = cur.filter((t) => t.id !== id);
        toastsRef.current = filtered;
        return filtered;
      });
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const buildSnapshot = useCallback((): EntertainmentSnapshot => {
    return {
      version: 1,
      resetAt: resetAtRef.current,
      items: itemsRef.current,
      seasons: seasonsRef.current,
      episodes: episodesRef.current,
      sessions: sessionsRef.current,
      timers: Object.values(timersRef.current),
      customStopwatches: customSwRef.current,
      laps: lapsRef.current,
      categories: customCatsRef.current,
      settings: settingsRef.current,
      deleted: tombstonesRef.current,
    };
  }, []);

  const applySnapshotToStateAndDb = useCallback(
    async (snap: EntertainmentSnapshot) => {
      resetAtRef.current = snap.resetAt;
      tombstonesRef.current = snap.deleted;
      const timerMap: Record<string, EntertainmentTimerState> = {};
      for (const t of snap.timers) timerMap[t.targetKey] = t;

      await entClearAll();
      await Promise.all([
        entPutAll("items", snap.items),
        entPutAll("seasons", snap.seasons),
        entPutAll("episodes", snap.episodes),
        entPutAll("sessions", snap.sessions),
        entPutAll("timers", snap.timers),
        entPutAll("customStopwatches", snap.customStopwatches),
        entPutAll("laps", snap.laps),
        entSetMeta("customCategories", snap.categories),
        entSetMeta("settings", snap.settings),
        entSetMeta("tombstones", snap.deleted),
        entSetMeta("resetAt", snap.resetAt),
      ]);

      setItems(snap.items);
      setSeasons(snap.seasons);
      setEpisodes(snap.episodes);
      setSessions(snap.sessions);
      setTimers(timerMap);
      writeMirror(userId, timerMap);
      setCustomStopwatches(snap.customStopwatches);
      setLaps(snap.laps);
      setCustomCategories(snap.categories);
      setSettings(snap.settings);
    },
    [userId],
  );

  const syncInFlightRef = useRef(false);
  const syncAgainRef = useRef(false);

  const runSync = useCallback(
    async (silent = true) => {
      if (!userId || !isSupabaseConfigured()) return;
      if (syncInFlightRef.current) {
        syncAgainRef.current = true;
        return;
      }
      syncInFlightRef.current = true;
      setSyncStatus((s) => ({ ...s, syncing: true, error: null }));
      try {
        const res = await syncEntertainmentWithCloud(userId, buildSnapshot());
        if (res.changed) {
          await applySnapshotToStateAndDb(res.merged);
        }
        await entSetMeta("lastSyncAt", res.syncedAt);
        setSyncStatus({ syncing: false, lastSyncAt: res.syncedAt, error: null, revision: res.revision });
        if (!silent) {
          pushToast(
            "success",
            res.changed || res.pushed ? "Entertainment data synced" : "Entertainment data is up to date",
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Entertainment sync failed";
        setSyncStatus((s) => ({ ...s, syncing: false, error: message }));
        if (!silent) pushToast("error", message);
      } finally {
        syncInFlightRef.current = false;
        if (syncAgainRef.current) {
          syncAgainRef.current = false;
          window.setTimeout(() => {
            void runSync(true);
          }, 800);
        }
      }
    },
    [userId, buildSnapshot, applySnapshotToStateAndDb, pushToast],
  );

  const scheduleSync = useCallback(() => {
    if (!userId || !isSupabaseConfigured()) return;
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      void runSync(true);
    }, 2500);
  }, [userId, runSync]);

  /* -------------------------- initial load ------------------------------- */
  useEffect(() => {
    let alive = true;
    setEntDbScope(userId);
    setReady(false);

    (async () => {
      try {
        const [
          dbItems,
          dbSeasons,
          dbEpisodes,
          dbSessions,
          dbTimers,
          dbCustomSw,
          dbLaps,
          dbCats,
          dbSettings,
          dbTombstones,
          dbResetAt,
          dbLastSyncAt,
        ] = await Promise.all([
          entAll<EntertainmentItem>("items"),
          entAll<EntertainmentSeason>("seasons"),
          entAll<EntertainmentEpisode>("episodes"),
          entAll<EntertainmentWatchSession>("sessions"),
          entAll<EntertainmentTimerState>("timers"),
          entAll<EntertainmentCustomStopwatch>("customStopwatches"),
          entAll<EntertainmentLap>("laps"),
          entGetMeta<EntertainmentCategory[]>("customCategories"),
          entGetMeta<EntertainmentSettings>("settings"),
          entGetMeta<EntertainmentTombstones>("tombstones"),
          entGetMeta<number>("resetAt"),
          entGetMeta<number>("lastSyncAt"),
        ]);

        if (!alive) return;

        // Reconcile IndexedDB timers with localStorage mirror (newest updatedAt wins)
        const finalizedIds = new Set(
          dbSessions.filter((s) => s.status === "completed" || s.status === "stopped").map((s) => s.id),
        );
        const timerMap: Record<string, EntertainmentTimerState> = {};
        for (const t of [...dbTimers, ...readMirror(userId)]) {
          if (finalizedIds.has(t.sessionId)) continue;
          const prev = timerMap[t.targetKey];
          if (!prev || t.updatedAt >= prev.updatedAt) {
            timerMap[t.targetKey] = t;
          }
        }
        // Persist reconciled timers back to IDB if mirror was newer
        const mergedTimers = Object.values(timerMap);
        if (mergedTimers.length > 0) {
          await entPutAll("timers", mergedTimers);
        }

        tombstonesRef.current = normalizeEntTombstones(dbTombstones);
        resetAtRef.current = typeof dbResetAt === "number" ? dbResetAt : 0;

        // Idempotent backfill: ensure episodes/movies marked completed via click
        // BEFORE manual-session logging was added appear in Watch History with
        // their exact saved completion date & time (respecting user deletions).
        const delSess = tombstonesRef.current.sessions;
        const sessionIds = new Set(dbSessions.map((s) => s.id));
        const epsWithSession = new Set(
          dbSessions.filter((s) => s.episodeId).map((s) => s.episodeId as string),
        );
        const moviesWithCompletedSession = new Set(
          dbSessions
            .filter((s) => s.sessionKind === "movie" && s.itemId && s.status === "completed")
            .map((s) => s.itemId as string),
        );
        const itemsById = new Map(dbItems.map((it) => [it.id, it]));
        const backfilled: EntertainmentWatchSession[] = [];

        for (const ep of dbEpisodes) {
          if (ep.status !== "completed" && ep.completionHistory.length === 0) continue;
          if (epsWithSession.has(ep.id)) continue;
          const parent = itemsById.get(ep.itemId);
          const code = fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber);
          const historyEntries =
            ep.completionHistory.length > 0
              ? ep.completionHistory
              : [{ id: `legacy-${ep.id}`, cycle: 1, completedAt: ep.completedAt ?? ep.lastWatchedAt ?? ep.updatedAt, durationMs: 0 }];
          for (const h of historyEntries) {
            const bid = `manual-ep-${ep.id}-${h.cycle}`;
            if (sessionIds.has(bid) || delSess[bid]) continue;
            const ts = h.completedAt || ep.completedAt || ep.lastWatchedAt || ep.updatedAt;
            const dur = Math.max(0, h.durationMs || 0);
            backfilled.push({
              id: bid,
              sessionKind: "episode",
              itemId: ep.itemId,
              episodeId: ep.id,
              titleSnapshot: parent?.title ?? "Series",
              subtitleSnapshot: `${code} · ${ep.title}`,
              categoryId: parent?.categoryId,
              rewatchCycle: h.cycle,
              startedAt: ts,
              endedAt: ts,
              pauseTimestamps: [],
              resumeTimestamps: [],
              durationMs: dur,
              pausedMs: 0,
              segments: [{ startedAt: ts, endedAt: ts, durationMs: dur, pausedMs: 0 }],
              status: "completed",
              deviceInfo: detectDeviceInfo(),
              notes: "Marked completed manually",
              createdAt: ts,
              updatedAt: ts,
            });
            sessionIds.add(bid);
          }
        }

        for (const item of dbItems) {
          if (item.kind !== "movie") continue;
          if (item.status !== "completed" && item.completionHistory.length === 0) continue;
          if (moviesWithCompletedSession.has(item.id)) continue;
          const historyEntries =
            item.completionHistory.length > 0
              ? item.completionHistory
              : [{ id: `legacy-${item.id}`, cycle: 1, completedAt: item.completedAt ?? item.lastWatchedAt ?? item.updatedAt, durationMs: 0 }];
          for (const h of historyEntries) {
            const bid = `manual-movie-${item.id}-${h.cycle}`;
            if (sessionIds.has(bid) || delSess[bid]) continue;
            const ts = h.completedAt || item.completedAt || item.lastWatchedAt || item.updatedAt;
            backfilled.push({
              id: bid,
              sessionKind: "movie",
              itemId: item.id,
              titleSnapshot: item.title,
              subtitleSnapshot: h.cycle > 1 ? `Rewatch #${h.cycle - 1} · Manual` : "Manual completion",
              categoryId: item.categoryId,
              rewatchCycle: h.cycle,
              startedAt: ts,
              endedAt: ts,
              pauseTimestamps: [],
              resumeTimestamps: [],
              durationMs: Math.max(0, h.durationMs || 0),
              pausedMs: 0,
              segments: [{ startedAt: ts, endedAt: ts, durationMs: Math.max(0, h.durationMs || 0), pausedMs: 0 }],
              status: "completed",
              deviceInfo: detectDeviceInfo(),
              notes: "Marked completed manually",
              createdAt: ts,
              updatedAt: ts,
            });
            sessionIds.add(bid);
          }
        }

        let finalSessions = dbSessions;
        if (backfilled.length > 0) {
          finalSessions = [...backfilled, ...dbSessions];
          await entPutAll("sessions", backfilled);
        }

        setItems(dbItems);
        setSeasons(dbSeasons);
        setEpisodes(dbEpisodes);
        setSessions(finalSessions);
        setTimers(timerMap);
        writeMirror(userId, timerMap);
        setCustomStopwatches(dbCustomSw);
        setLaps(dbLaps);
        setCustomCategories(Array.isArray(dbCats) ? dbCats : []);
        setSettings(normalizeEntSettings(dbSettings));
        if (typeof dbLastSyncAt === "number") {
          setSyncStatus((s) => ({ ...s, lastSyncAt: dbLastSyncAt }));
        }
        setReady(true);

        // Background sync on load when signed in
        if (userId && isSupabaseConfigured()) {
          window.setTimeout(() => {
            if (alive) void runSync(true);
          }, 800);
        }
      } catch (err) {
        console.error("Entertainment DB init failed:", err);
        if (alive) setReady(true);
      }
    })();

    return () => {
      alive = false;
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save timer mirror immediately on beforeunload so browser close never loses state
  useEffect(() => {
    const onUnload = () => writeMirror(userId, timersRef.current);
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [userId]);

  // Helper to commit timer map to state + IDB + localStorage mirror
  const commitTimer = useCallback(
    async (t: EntertainmentTimerState) => {
      setTimers((prev) => {
        const next = { ...prev, [t.targetKey]: t };
        writeMirror(userId, next);
        return next;
      });
      await entPut("timers", t);
    },
    [userId],
  );

  const removeTimer = useCallback(
    async (targetKey: string) => {
      setTimers((prev) => {
        const next = { ...prev };
        delete next[targetKey];
        writeMirror(userId, next);
        return next;
      });
      await entDelete("timers", targetKey);
    },
    [userId],
  );

  const recordTombstone = useCallback(
    async (bucket: keyof EntertainmentTombstones, id: string, at = Date.now()) => {
      tombstonesRef.current = {
        ...tombstonesRef.current,
        [bucket]: { ...tombstonesRef.current[bucket], [id]: at },
      };
      await entSetMeta("tombstones", tombstonesRef.current);
    },
    [],
  );

  /* -------------------------- categories --------------------------------- */
  const categories = useMemo(
    () => [...DEFAULT_ENTERTAINMENT_CATEGORIES, ...customCategories],
    [customCategories],
  );

  const getCategoryLabel = useCallback(
    (categoryId?: string) => {
      if (!categoryId) return "Other";
      return categories.find((c) => c.id === categoryId)?.label ?? categoryId;
    },
    [categories],
  );

  const addCustomCategory = useCallback(
    async (label: string, defaultKind: EntertainmentKind) => {
      const clean = label.trim().slice(0, 60);
      if (!clean) return;
      const dup = categories.some((c) => c.label.toLowerCase() === clean.toLowerCase());
      if (dup) {
        pushToast("warn", "That category already exists");
        return;
      }
      const cat: EntertainmentCategory = {
        id: `custom-${entUid().slice(0, 8)}`,
        label: clean,
        defaultKind,
        isCustom: true,
        createdAt: Date.now(),
      };
      const next = [...customCatsRef.current, cat];
      setCustomCategories(next);
      await entSetMeta("customCategories", next);
      pushToast("success", `Added category "${clean}"`);
      scheduleSync();
    },
    [categories, pushToast, scheduleSync],
  );

  const deleteCustomCategory = useCallback(
    async (id: string) => {
      const next = customCatsRef.current.filter((c) => c.id !== id);
      setCustomCategories(next);
      await entSetMeta("customCategories", next);
      await recordTombstone("categories", id);
      pushToast("info", "Custom category removed");
      scheduleSync();
    },
    [recordTombstone, pushToast, scheduleSync],
  );

  /* -------------------------- derived queries ---------------------------- */
  const getItemSessions = useCallback(
    (itemId: string) =>
      sessions
        .filter((s) => s.itemId === itemId)
        .sort((a, b) => b.startedAt - a.startedAt),
    [sessions],
  );

  const getEpisodeSessions = useCallback(
    (episodeId: string) =>
      sessions
        .filter((s) => s.episodeId === episodeId)
        .sort((a, b) => b.startedAt - a.startedAt),
    [sessions],
  );

  const getItemWatchMs = useCallback(
    (itemId: string, now?: number) => {
      const t = now ?? Date.now();
      let total = 0;
      const activeSessionIds = new Set<string>();
      for (const timer of Object.values(timers)) {
        if (timer.itemId === itemId) {
          activeSessionIds.add(timer.sessionId);
          total += getEntElapsed(timer, t);
        }
      }
      for (const s of sessions) {
        if (s.itemId === itemId && !activeSessionIds.has(s.id)) {
          total += s.durationMs;
        }
      }
      return total;
    },
    [sessions, timers],
  );

  const getEpisodeWatchMs = useCallback(
    (episodeId: string, now?: number) => {
      const t = now ?? Date.now();
      let total = 0;
      const activeSessionIds = new Set<string>();
      const timer = timers[episodeTimerKey(episodeId)];
      if (timer) {
        activeSessionIds.add(timer.sessionId);
        total += getEntElapsed(timer, t);
      }
      for (const s of sessions) {
        if (s.episodeId === episodeId && !activeSessionIds.has(s.id)) {
          total += s.durationMs;
        }
      }
      return total;
    },
    [sessions, timers],
  );

  const getSeasonsForItem = useCallback(
    (itemId: string) =>
      seasons
        .filter((s) => s.itemId === itemId)
        .sort((a, b) => a.seasonNumber - b.seasonNumber),
    [seasons],
  );

  const getEpisodesForSeason = useCallback(
    (seasonId: string) =>
      episodes
        .filter((e) => e.seasonId === seasonId)
        .sort((a, b) => a.episodeNumber - b.episodeNumber),
    [episodes],
  );

  const getEpisodesForItem = useCallback(
    (itemId: string) =>
      episodes
        .filter((e) => e.itemId === itemId)
        .sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber),
    [episodes],
  );

  const activeTimersList = useMemo(
    () => Object.values(timers).sort((a, b) => b.updatedAt - a.updatedAt),
    [timers],
  );

  const hasRunningTimer = useMemo(
    () => activeTimersList.some((t) => t.status === "running"),
    [activeTimersList],
  );

  /* -------------------------- items CRUD --------------------------------- */
  const addItem = useCallback(
    async (input: AddItemInput): Promise<EntertainmentItem> => {
      const now = Date.now();
      const item: EntertainmentItem = {
        id: entUid(),
        kind: input.kind,
        title: input.title.trim(),
        categoryId: input.categoryId,
        posterUrl: (input.posterUrl ?? "").trim(),
        releaseYear: input.releaseYear,
        genre: (input.genre ?? "").trim(),
        rating: input.rating,
        description: (input.description ?? "").trim(),
        notes: (input.notes ?? "").trim(),
        status: input.status ?? "planned",
        dateAdded: now,
        runtimeMinutes: input.runtimeMinutes,
        plannedSeasons: input.plannedSeasons,
        plannedEpisodesPerSeason: input.plannedEpisodesPerSeason,
        plannedTotalEpisodes:
          input.plannedTotalEpisodes ??
          (input.plannedSeasons && input.plannedEpisodesPerSeason
            ? input.plannedSeasons * input.plannedEpisodesPerSeason
            : undefined),
        rewatchCount: 0,
        completionHistory: [],
        createdAt: now,
        updatedAt: now,
      };
      setItems((prev) => [item, ...prev]);
      await entPut("items", item);

      // Auto-create seasons & episodes for a new series if requested
      if (input.kind === "series" && input.autoCreateSeasons !== false) {
        const sCount = Math.max(0, Math.min(30, input.plannedSeasons ?? 1));
        const eCount = Math.max(0, Math.min(100, input.plannedEpisodesPerSeason ?? 0));
        const newSeasons: EntertainmentSeason[] = [];
        const newEpisodes: EntertainmentEpisode[] = [];
        for (let sn = 1; sn <= sCount; sn++) {
          const season: EntertainmentSeason = {
            id: entUid(),
            itemId: item.id,
            seasonNumber: sn,
            title: `Season ${sn}`,
            notes: "",
            createdAt: now,
            updatedAt: now,
          };
          newSeasons.push(season);
          for (let en = 1; en <= eCount; en++) {
            newEpisodes.push({
              id: entUid(),
              itemId: item.id,
              seasonId: season.id,
              seasonNumber: sn,
              episodeNumber: en,
              title: `Episode ${en}`,
              durationMinutes: input.defaultEpisodeDuration,
              status: "not_started",
              totalWatchMs: 0,
              currentCycleMs: 0,
              watchCount: 0,
              completionHistory: [],
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        if (newSeasons.length > 0) {
          setSeasons((prev) => [...prev, ...newSeasons]);
          await entPutAll("seasons", newSeasons);
        }
        if (newEpisodes.length > 0) {
          setEpisodes((prev) => [...prev, ...newEpisodes]);
          await entPutAll("episodes", newEpisodes);
        }
      }

      pushToast("success", `Added "${item.title}"`);
      scheduleSync();
      return item;
    },
    [pushToast, scheduleSync],
  );

  const updateItem = useCallback(
    async (id: string, patch: Partial<EntertainmentItem>) => {
      const existing = itemsRef.current.find((i) => i.id === id);
      if (!existing) return;
      const updated: EntertainmentItem = { ...existing, ...patch, id, updatedAt: Date.now() };
      setItems((prev) => prev.map((i) => (i.id === id ? updated : i)));
      await entPut("items", updated);
      scheduleSync();
    },
    [scheduleSync],
  );

  const deleteItem = useCallback(
    async (id: string) => {
      const now = Date.now();
      const targetSeasons = seasonsRef.current.filter((s) => s.itemId === id);
      const targetEpisodes = episodesRef.current.filter((e) => e.itemId === id);
      const targetTimers = Object.values(timersRef.current).filter((t) => t.itemId === id);

      for (const t of targetTimers) await removeTimer(t.targetKey);

      setItems((prev) => prev.filter((i) => i.id !== id));
      setSeasons((prev) => prev.filter((s) => s.itemId !== id));
      setEpisodes((prev) => prev.filter((e) => e.itemId !== id));

      await entDelete("items", id);
      await recordTombstone("items", id, now);
      for (const s of targetSeasons) {
        await entDelete("seasons", s.id);
        await recordTombstone("seasons", s.id, now);
      }
      for (const e of targetEpisodes) {
        await entDelete("episodes", e.id);
        await recordTombstone("episodes", e.id, now);
      }
      // Keep historical watch sessions intact unless individually deleted, OR mark item deleted.
      pushToast("info", "Removed from library (watch history preserved)");
      scheduleSync();
    },
    [removeTimer, recordTombstone, pushToast, scheduleSync],
  );

  /* -------------------------- seasons & episodes ------------------------- */
  const addSeason = useCallback(
    async (itemId: string, seasonNumber: number, title?: string, notes = "") => {
      const now = Date.now();
      const season: EntertainmentSeason = {
        id: entUid(),
        itemId,
        seasonNumber: Math.max(1, seasonNumber),
        title: title?.trim() || `Season ${Math.max(1, seasonNumber)}`,
        notes: notes.trim(),
        createdAt: now,
        updatedAt: now,
      };
      setSeasons((prev) => [...prev, season]);
      await entPut("seasons", season);
      scheduleSync();
      return season;
    },
    [scheduleSync],
  );

  const updateSeason = useCallback(
    async (seasonId: string, patch: Partial<EntertainmentSeason>) => {
      const existing = seasonsRef.current.find((s) => s.id === seasonId);
      if (!existing) return;
      const updated = { ...existing, ...patch, id: seasonId, updatedAt: Date.now() };
      setSeasons((prev) => prev.map((s) => (s.id === seasonId ? updated : s)));
      await entPut("seasons", updated);
      scheduleSync();
    },
    [scheduleSync],
  );

  const deleteSeason = useCallback(
    async (seasonId: string) => {
      const now = Date.now();
      const eps = episodesRef.current.filter((e) => e.seasonId === seasonId);
      for (const e of eps) {
        const key = episodeTimerKey(e.id);
        if (timersRef.current[key]) await removeTimer(key);
        await entDelete("episodes", e.id);
        await recordTombstone("episodes", e.id, now);
      }
      setEpisodes((prev) => prev.filter((e) => e.seasonId !== seasonId));
      setSeasons((prev) => prev.filter((s) => s.id !== seasonId));
      await entDelete("seasons", seasonId);
      await recordTombstone("seasons", seasonId, now);
      scheduleSync();
    },
    [removeTimer, recordTombstone, scheduleSync],
  );

  const addEpisode = useCallback(
    async (input: AddEpisodeInput) => {
      const now = Date.now();
      const ep: EntertainmentEpisode = {
        id: entUid(),
        itemId: input.itemId,
        seasonId: input.seasonId,
        seasonNumber: input.seasonNumber,
        episodeNumber: input.episodeNumber,
        title: input.title.trim() || `Episode ${input.episodeNumber}`,
        durationMinutes: input.durationMinutes,
        status: "not_started",
        totalWatchMs: 0,
        currentCycleMs: 0,
        watchCount: 0,
        completionHistory: [],
        createdAt: now,
        updatedAt: now,
      };
      setEpisodes((prev) => [...prev, ep]);
      await entPut("episodes", ep);
      scheduleSync();
      return ep;
    },
    [scheduleSync],
  );

  const bulkAddEpisodes = useCallback(
    async (itemId: string, seasonId: string, seasonNumber: number, count: number, durationMinutes?: number) => {
      const existing = episodesRef.current.filter((e) => e.seasonId === seasonId);
      const startNum = existing.reduce((max, e) => Math.max(max, e.episodeNumber), 0) + 1;
      const now = Date.now();
      const created: EntertainmentEpisode[] = [];
      for (let i = 0; i < Math.min(100, Math.max(1, count)); i++) {
        const num = startNum + i;
        created.push({
          id: entUid(),
          itemId,
          seasonId,
          seasonNumber,
          episodeNumber: num,
          title: `Episode ${num}`,
          durationMinutes,
          status: "not_started",
          totalWatchMs: 0,
          currentCycleMs: 0,
          watchCount: 0,
          completionHistory: [],
          createdAt: now,
          updatedAt: now,
        });
      }
      setEpisodes((prev) => [...prev, ...created]);
      await entPutAll("episodes", created);
      pushToast("success", `Added ${created.length} episode${created.length === 1 ? "" : "s"}`);
      scheduleSync();
    },
    [pushToast, scheduleSync],
  );

  const updateEpisode = useCallback(
    async (episodeId: string, patch: Partial<EntertainmentEpisode>) => {
      const existing = episodesRef.current.find((e) => e.id === episodeId);
      if (!existing) return;
      const updated = { ...existing, ...patch, id: episodeId, updatedAt: Date.now() };
      setEpisodes((prev) => prev.map((e) => (e.id === episodeId ? updated : e)));
      await entPut("episodes", updated);
      scheduleSync();
    },
    [scheduleSync],
  );

  const deleteEpisode = useCallback(
    async (episodeId: string) => {
      const key = episodeTimerKey(episodeId);
      if (timersRef.current[key]) await removeTimer(key);
      setEpisodes((prev) => prev.filter((e) => e.id !== episodeId));
      await entDelete("episodes", episodeId);
      await recordTombstone("episodes", episodeId);
      scheduleSync();
    },
    [removeTimer, recordTombstone, scheduleSync],
  );

  /* --------------------- series completion helper ------------------------ */
  const syncSeriesCompletionStatus = useCallback(
    async (itemId: string, now: number) => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item || item.kind !== "series") return;
      const eps = episodesRef.current.filter((e) => e.itemId === itemId);
      if (eps.length === 0) return;
      const allCompleted = eps.every((e) => e.status === "completed");
      if (allCompleted && item.status !== "completed") {
        const cycle = item.completionHistory.length + 1;
        const totalMs = sessionsRef.current
          .filter((s) => s.itemId === itemId)
          .reduce((acc, s) => acc + s.durationMs, 0);
        const updated: EntertainmentItem = {
          ...item,
          status: "completed",
          completedAt: now,
          lastWatchedAt: now,
          rewatchCount: cycle > 1 ? cycle - 1 : item.rewatchCount,
          completionHistory: [
            ...item.completionHistory,
            { id: entUid(), cycle, completedAt: now, durationMs: totalMs },
          ],
          updatedAt: now,
        };
        setItems((prev) => prev.map((i) => (i.id === itemId ? updated : i)));
        await entPut("items", updated);
        pushToast("success", `Series completed: ${item.title}`);
      }
    },
    [pushToast],
  );

  /* --------------------------- timer engine ------------------------------ */
  const createOrOpenSession = useCallback(
    async (session: EntertainmentWatchSession) => {
      setSessions((prev) => {
        if (prev.some((s) => s.id === session.id)) return prev;
        return [session, ...prev];
      });
      await entPut("sessions", session);
    },
    [],
  );

  const updateSession = useCallback(async (session: EntertainmentWatchSession) => {
    setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)));
    await entPut("sessions", session);
  }, []);

  const startMovieTimer = useCallback(
    async (itemId: string, opts?: StartTimerOptions) => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item) return;
      const key = movieTimerKey(itemId);
      const existing = timersRef.current[key];

      // Duplicate prevention: resume if paused, ignore if already running
      if (existing) {
        if (existing.status === "running") {
          pushToast("info", `"${item.title}" timer is already running`);
          return;
        }
        const now = Date.now();
        const resumedPaused = existing.pausedAt ? Math.max(0, now - existing.pausedAt) : 0;
        const nextTimer: EntertainmentTimerState = {
          ...existing,
          status: "running",
          resumeAt: now,
          pausedAt: null,
          totalPausedMs: existing.totalPausedMs + resumedPaused,
          resumeTimestamps: [...existing.resumeTimestamps, now],
          updatedAt: now,
        };
        await commitTimer(nextTimer);
        const sess = sessionsRef.current.find((s) => s.id === existing.sessionId);
        if (sess) {
          await updateSession({
            ...sess,
            status: "running",
            pausedMs: nextTimer.totalPausedMs,
            resumeTimestamps: nextTimer.resumeTimestamps,
            updatedAt: now,
          });
        }
        await updateItem(itemId, { status: "watching", lastWatchedAt: now });
        pushToast("success", `Resumed "${item.title}"`);
        return;
      }

      const now = Date.now();
      const cycle = item.completionHistory.length + 1;
      const sessionId = entUid();
      const timerMode = opts?.timerMode === "countdown" && opts.countdownMs ? "countdown" : "stopwatch";
      const session: EntertainmentWatchSession = {
        id: sessionId,
        sessionKind: "movie",
        itemId,
        titleSnapshot: item.title,
        subtitleSnapshot: cycle > 1 ? `Rewatch #${cycle - 1}` : undefined,
        categoryId: item.categoryId,
        rewatchCycle: cycle,
        startedAt: now,
        pauseTimestamps: [],
        resumeTimestamps: [],
        durationMs: 0,
        pausedMs: 0,
        segments: [{ startedAt: now, endedAt: null, durationMs: 0, pausedMs: 0 }],
        status: "running",
        deviceInfo: detectDeviceInfo(),
        notes: opts?.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      const timer: EntertainmentTimerState = {
        targetKey: key,
        targetType: "movie",
        sessionId,
        itemId,
        title: item.title,
        subtitle: cycle > 1 ? `Rewatch #${cycle - 1}` : "Movie",
        categoryId: item.categoryId,
        rewatchCycle: cycle,
        status: "running",
        startedAt: now,
        resumeAt: now,
        accumulatedMs: 0,
        pausedAt: null,
        totalPausedMs: 0,
        pauseTimestamps: [],
        resumeTimestamps: [],
        targetDurationMs:
          timerMode === "countdown" && opts?.countdownMs
            ? opts.countdownMs
            : item.runtimeMinutes
              ? item.runtimeMinutes * 60_000
              : undefined,
        currentSegmentStartedAt: now,
        previousSegmentsMs: 0,
        previousSegmentsPausedMs: 0,
        timerMode,
        countdownMs: timerMode === "countdown" ? opts?.countdownMs : undefined,
        updatedAt: now,
      };

      await createOrOpenSession(session);
      await commitTimer(timer);
      await updateItem(itemId, { status: "watching", lastWatchedAt: now });
      pushToast("success", `Started watching "${item.title}"`);
      scheduleSync();
    },
    [commitTimer, createOrOpenSession, updateSession, updateItem, pushToast, scheduleSync],
  );

  const startSeriesTimer = useCallback(
    async (itemId: string, opts?: StartTimerOptions) => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item) return;
      const key = seriesTimerKey(itemId);
      const existing = timersRef.current[key];

      // Duplicate prevention: resume if paused, ignore if already running
      if (existing) {
        if (existing.status === "running") {
          pushToast("info", `"${item.title}" timer is already running`);
          return;
        }
        const now = Date.now();
        const resumedPaused = existing.pausedAt ? Math.max(0, now - existing.pausedAt) : 0;
        const nextTimer: EntertainmentTimerState = {
          ...existing,
          status: "running",
          resumeAt: now,
          pausedAt: null,
          totalPausedMs: existing.totalPausedMs + resumedPaused,
          resumeTimestamps: [...existing.resumeTimestamps, now],
          updatedAt: now,
        };
        await commitTimer(nextTimer);
        const sess = sessionsRef.current.find((s) => s.id === existing.sessionId);
        if (sess) {
          await updateSession({
            ...sess,
            status: "running",
            pausedMs: nextTimer.totalPausedMs,
            resumeTimestamps: nextTimer.resumeTimestamps,
            updatedAt: now,
          });
        }
        await updateItem(itemId, { status: "watching", lastWatchedAt: now });
        pushToast("success", `Resumed "${item.title}"`);
        return;
      }

      const now = Date.now();
      const cycle = item.completionHistory.length + 1;
      const sessionId = entUid();
      const timerMode = opts?.timerMode === "countdown" && opts.countdownMs ? "countdown" : "stopwatch";
      const session: EntertainmentWatchSession = {
        id: sessionId,
        sessionKind: "series",
        itemId,
        titleSnapshot: item.title,
        subtitleSnapshot: cycle > 1 ? `Rewatch #${cycle - 1}` : undefined,
        categoryId: item.categoryId,
        rewatchCycle: cycle,
        startedAt: now,
        pauseTimestamps: [],
        resumeTimestamps: [],
        durationMs: 0,
        pausedMs: 0,
        segments: [{ startedAt: now, endedAt: null, durationMs: 0, pausedMs: 0 }],
        status: "running",
        deviceInfo: detectDeviceInfo(),
        notes: opts?.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      const timer: EntertainmentTimerState = {
        targetKey: key,
        targetType: "series",
        sessionId,
        itemId,
        title: item.title,
        subtitle: cycle > 1 ? `Rewatch #${cycle - 1}` : "Series",
        categoryId: item.categoryId,
        rewatchCycle: cycle,
        status: "running",
        startedAt: now,
        resumeAt: now,
        accumulatedMs: 0,
        pausedAt: null,
        totalPausedMs: 0,
        pauseTimestamps: [],
        resumeTimestamps: [],
        targetDurationMs: timerMode === "countdown" ? opts?.countdownMs : undefined,
        currentSegmentStartedAt: now,
        previousSegmentsMs: 0,
        previousSegmentsPausedMs: 0,
        timerMode,
        countdownMs: timerMode === "countdown" ? opts?.countdownMs : undefined,
        updatedAt: now,
      };

      await createOrOpenSession(session);
      await commitTimer(timer);
      await updateItem(itemId, { status: "watching", lastWatchedAt: now });
      pushToast("success", `Started watching "${item.title}"`);
      scheduleSync();
    },
    [commitTimer, createOrOpenSession, updateSession, updateItem, pushToast, scheduleSync],
  );

  const startEpisodeTimer = useCallback(
    async (episodeId: string, opts?: StartTimerOptions) => {
      const ep = episodesRef.current.find((e) => e.id === episodeId);
      if (!ep) return;
      const item = itemsRef.current.find((i) => i.id === ep.itemId);
      const key = episodeTimerKey(episodeId);
      const existing = timersRef.current[key];
      const code = fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber);

      if (existing) {
        if (existing.status === "running") {
          pushToast("info", `${code} timer is already running`);
          return;
        }
        const now = Date.now();
        const extraPause = existing.pausedAt ? Math.max(0, now - existing.pausedAt) : 0;
        const nextTimer: EntertainmentTimerState = {
          ...existing,
          status: "running",
          resumeAt: now,
          pausedAt: null,
          totalPausedMs: existing.totalPausedMs + extraPause,
          resumeTimestamps: [...existing.resumeTimestamps, now],
          updatedAt: now,
        };
        await commitTimer(nextTimer);
        const sess = sessionsRef.current.find((s) => s.id === existing.sessionId);
        if (sess) {
          await updateSession({
            ...sess,
            status: "running",
            pausedMs: nextTimer.totalPausedMs,
            resumeTimestamps: nextTimer.resumeTimestamps,
            updatedAt: now,
          });
        }
        await updateEpisode(episodeId, { status: "watching", lastWatchedAt: now });
        if (item) await updateItem(item.id, { status: "watching", lastWatchedAt: now });
        pushToast("success", `Resumed ${code}`);
        return;
      }

      const now = Date.now();
      const cycle = ep.completionHistory.length + 1;
      const sessionId = entUid();
      const subtitle = `${code} · ${ep.title}${cycle > 1 ? ` (Rewatch #${cycle - 1})` : ""}`;
      const session: EntertainmentWatchSession = {
        id: sessionId,
        sessionKind: "episode",
        itemId: ep.itemId,
        episodeId: ep.id,
        titleSnapshot: item?.title ?? "Series",
        subtitleSnapshot: subtitle,
        categoryId: item?.categoryId,
        rewatchCycle: cycle,
        startedAt: now,
        pauseTimestamps: [],
        resumeTimestamps: [],
        durationMs: 0,
        pausedMs: 0,
        segments: [{ startedAt: now, endedAt: null, durationMs: 0, pausedMs: 0 }],
        status: "running",
        deviceInfo: detectDeviceInfo(),
        notes: opts?.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      const timerMode = opts?.timerMode === "countdown" && opts.countdownMs ? "countdown" : "stopwatch";
      const remainingMs = ep.durationMinutes
        ? Math.max(0, ep.durationMinutes * 60_000 - ep.currentCycleMs)
        : undefined;
      const timer: EntertainmentTimerState = {
        targetKey: key,
        targetType: "episode",
        sessionId,
        itemId: ep.itemId,
        episodeId: ep.id,
        title: item?.title ?? "Series",
        subtitle,
        categoryId: item?.categoryId,
        rewatchCycle: cycle,
        status: "running",
        startedAt: now,
        resumeAt: now,
        accumulatedMs: 0,
        pausedAt: null,
        totalPausedMs: 0,
        pauseTimestamps: [],
        resumeTimestamps: [],
        targetDurationMs:
          timerMode === "countdown" && opts?.countdownMs
            ? opts.countdownMs
            : remainingMs && remainingMs > 0
              ? remainingMs
              : ep.durationMinutes
                ? ep.durationMinutes * 60_000
                : undefined,
        currentSegmentStartedAt: now,
        previousSegmentsMs: 0,
        previousSegmentsPausedMs: 0,
        timerMode,
        countdownMs: timerMode === "countdown" ? opts?.countdownMs : undefined,
        updatedAt: now,
      };

      await createOrOpenSession(session);
      await commitTimer(timer);
      await updateEpisode(episodeId, {
        status: "watching",
        firstWatchedAt: ep.firstWatchedAt ?? now,
        lastWatchedAt: now,
      });
      if (item) await updateItem(item.id, { status: "watching", lastWatchedAt: now });
      pushToast("success", `Started ${code} · ${ep.title}`);
      scheduleSync();
    },
    [commitTimer, createOrOpenSession, updateSession, updateEpisode, updateItem, pushToast, scheduleSync],
  );

  /** Continue any previously stopped/saved session from its exact saved duration,
   *  appending a new start→stop segment so every date & time is preserved permanently. */
  const continueWatchSession = useCallback(
    async (sessionId: string): Promise<string | null> => {
      const sess = sessionsRef.current.find((s) => s.id === sessionId);
      if (!sess) {
        pushToast("error", "Session not found");
        return null;
      }
      const targetKey =
        sess.sessionKind === "episode" && sess.episodeId
          ? episodeTimerKey(sess.episodeId)
          : sess.sessionKind === "series" && sess.itemId
            ? seriesTimerKey(sess.itemId)
            : sess.sessionKind === "movie" && sess.itemId
              ? movieTimerKey(sess.itemId)
              : sess.customStopwatchId
                ? customTimerKey(sess.customStopwatchId)
                : MAIN_STOPWATCH_KEY;

      const existing = timersRef.current[targetKey];
      if (existing) {
        if (existing.sessionId === sessionId) {
          pushToast("info", `"${sess.titleSnapshot}" is already active`);
          return targetKey;
        }
        pushToast("warn", `Another timer for "${sess.titleSnapshot}" is currently active. Stop or save it first.`);
        return null;
      }

      const now = Date.now();
      const prevSegments = entSegmentsOf(sess).map((sg) => ({
        ...sg,
        endedAt: sg.endedAt ?? sess.endedAt ?? now,
      }));
      const nextSegments = [
        ...prevSegments,
        { startedAt: now, endedAt: null, durationMs: 0, pausedMs: 0 },
      ];
      const targetType: EntertainmentTimerState["targetType"] =
        sess.sessionKind === "episode"
          ? "episode"
          : sess.sessionKind === "series"
            ? "series"
            : sess.sessionKind === "movie"
              ? "movie"
              : sess.customStopwatchId
                ? "custom"
                : "stopwatch";

      const timer: EntertainmentTimerState = {
        targetKey,
        targetType,
        sessionId: sess.id,
        itemId: sess.itemId,
        episodeId: sess.episodeId,
        customStopwatchId: sess.customStopwatchId,
        title: sess.titleSnapshot,
        subtitle: sess.subtitleSnapshot,
        categoryId: sess.categoryId,
        rewatchCycle: sess.rewatchCycle,
        status: "running",
        startedAt: sess.startedAt,
        resumeAt: now,
        accumulatedMs: sess.durationMs,
        pausedAt: null,
        totalPausedMs: sess.pausedMs,
        pauseTimestamps: [...sess.pauseTimestamps],
        resumeTimestamps: [...sess.resumeTimestamps, now],
        continuesSessionId: sess.id,
        currentSegmentStartedAt: now,
        previousSegmentsMs: sess.durationMs,
        previousSegmentsPausedMs: sess.pausedMs,
        timerMode: "stopwatch",
        updatedAt: now,
      };

      await updateSession({
        ...sess,
        status: "running",
        segments: nextSegments,
        resumeTimestamps: timer.resumeTimestamps,
        updatedAt: now,
      });
      await commitTimer(timer);

      if (sess.itemId) {
        await updateItem(sess.itemId, { status: "watching", lastWatchedAt: now });
      }
      if (sess.episodeId) {
        await updateEpisode(sess.episodeId, { status: "watching", lastWatchedAt: now });
      }

      pushToast("success", `Continuing "${sess.titleSnapshot}" from ${fmtEntDur(sess.durationMs)}`);
      scheduleSync();
      return targetKey;
    },
    [commitTimer, updateSession, updateItem, updateEpisode, pushToast, scheduleSync],
  );

  const startStopwatch = useCallback(async () => {
    const existing = timersRef.current[MAIN_STOPWATCH_KEY];
    if (existing) {
      if (existing.status === "running") return;
      const now = Date.now();
      const extraPause = existing.pausedAt ? Math.max(0, now - existing.pausedAt) : 0;
      const next: EntertainmentTimerState = {
        ...existing,
        status: "running",
        resumeAt: now,
        pausedAt: null,
        totalPausedMs: existing.totalPausedMs + extraPause,
        resumeTimestamps: [...existing.resumeTimestamps, now],
        updatedAt: now,
      };
      await commitTimer(next);
      return;
    }
    const now = Date.now();
    const sessionId = entUid();
    const session: EntertainmentWatchSession = {
      id: sessionId,
      sessionKind: "custom",
      titleSnapshot: "Entertainment Stopwatch",
      categoryId: settingsRef.current.defaultCategoryId,
      rewatchCycle: 1,
      startedAt: now,
      pauseTimestamps: [],
      resumeTimestamps: [],
      durationMs: 0,
      pausedMs: 0,
      status: "running",
      deviceInfo: detectDeviceInfo(),
      createdAt: now,
      updatedAt: now,
    };
    const timer: EntertainmentTimerState = {
      targetKey: MAIN_STOPWATCH_KEY,
      targetType: "stopwatch",
      sessionId,
      title: "Entertainment Stopwatch",
      categoryId: settingsRef.current.defaultCategoryId,
      rewatchCycle: 1,
      status: "running",
      startedAt: now,
      resumeAt: now,
      accumulatedMs: 0,
      pausedAt: null,
      totalPausedMs: 0,
      pauseTimestamps: [],
      resumeTimestamps: [],
      updatedAt: now,
    };
    await createOrOpenSession(session);
    await commitTimer(timer);
    scheduleSync();
  }, [commitTimer, createOrOpenSession, scheduleSync]);

  const startCustomStopwatch = useCallback(
    async (customId: string) => {
      const cw = customSwRef.current.find((c) => c.id === customId);
      if (!cw) return;
      const key = customTimerKey(customId);
      const existing = timersRef.current[key];
      if (existing) {
        if (existing.status === "running") return;
        const now = Date.now();
        const extraPause = existing.pausedAt ? Math.max(0, now - existing.pausedAt) : 0;
        const next: EntertainmentTimerState = {
          ...existing,
          status: "running",
          resumeAt: now,
          pausedAt: null,
          totalPausedMs: existing.totalPausedMs + extraPause,
          resumeTimestamps: [...existing.resumeTimestamps, now],
          updatedAt: now,
        };
        await commitTimer(next);
        return;
      }
      const now = Date.now();
      const sessionId = entUid();
      const session: EntertainmentWatchSession = {
        id: sessionId,
        sessionKind: "custom",
        customStopwatchId: customId,
        titleSnapshot: cw.title,
        subtitleSnapshot: cw.description || "Custom Stopwatch",
        categoryId: cw.categoryId,
        rewatchCycle: 1,
        startedAt: now,
        pauseTimestamps: [],
        resumeTimestamps: [],
        durationMs: 0,
        pausedMs: 0,
        status: "running",
        deviceInfo: detectDeviceInfo(),
        createdAt: now,
        updatedAt: now,
      };
      const timer: EntertainmentTimerState = {
        targetKey: key,
        targetType: "custom",
        sessionId,
        customStopwatchId: customId,
        title: cw.title,
        subtitle: "Custom Stopwatch",
        categoryId: cw.categoryId,
        rewatchCycle: 1,
        status: "running",
        startedAt: now,
        resumeAt: now,
        accumulatedMs: 0,
        pausedAt: null,
        totalPausedMs: 0,
        pauseTimestamps: [],
        resumeTimestamps: [],
        updatedAt: now,
      };
      await createOrOpenSession(session);
      await commitTimer(timer);
      pushToast("success", `Started "${cw.title}"`);
      scheduleSync();
    },
    [commitTimer, createOrOpenSession, pushToast, scheduleSync],
  );

  const pauseTimer = useCallback(
    async (targetKey: string) => {
      const existing = timersRef.current[targetKey];
      if (!existing || existing.status !== "running") return;
      const now = Date.now();
      const accumulatedMs = getEntElapsed(existing, now);
      const next: EntertainmentTimerState = {
        ...existing,
        status: "paused",
        accumulatedMs,
        resumeAt: null,
        pausedAt: now,
        pauseTimestamps: [...existing.pauseTimestamps, now],
        updatedAt: now,
      };
      await commitTimer(next);
      const sess = sessionsRef.current.find((s) => s.id === existing.sessionId);
      if (sess) {
        await updateSession({
          ...sess,
          status: "paused",
          durationMs: accumulatedMs,
          pauseTimestamps: next.pauseTimestamps,
          pausedMs: next.totalPausedMs,
          updatedAt: now,
        });
      }
      if ((existing.targetType === "movie" || existing.targetType === "series") && existing.itemId) {
        const item = itemsRef.current.find((i) => i.id === existing.itemId);
        if (item && item.status === "watching") {
          await updateItem(item.id, { status: "paused", lastWatchedAt: now });
        }
      }
      pushToast("info", `Paused "${existing.title}" at ${fmtEntDur(accumulatedMs)}`);
      scheduleSync();
    },
    [commitTimer, updateSession, updateItem, pushToast, scheduleSync],
  );

  const resumeTimer = useCallback(
    async (targetKey: string) => {
      const existing = timersRef.current[targetKey];
      if (!existing || existing.status === "running") return;
      const now = Date.now();
      const extraPause = existing.pausedAt ? Math.max(0, now - existing.pausedAt) : 0;
      const next: EntertainmentTimerState = {
        ...existing,
        status: "running",
        resumeAt: now,
        pausedAt: null,
        totalPausedMs: existing.totalPausedMs + extraPause,
        resumeTimestamps: [...existing.resumeTimestamps, now],
        updatedAt: now,
      };
      await commitTimer(next);
      const sess = sessionsRef.current.find((s) => s.id === existing.sessionId);
      if (sess) {
        await updateSession({
          ...sess,
          status: "running",
          pausedMs: next.totalPausedMs,
          resumeTimestamps: next.resumeTimestamps,
          updatedAt: now,
        });
      }
      if ((existing.targetType === "movie" || existing.targetType === "series") && existing.itemId) {
        await updateItem(existing.itemId, { status: "watching", lastWatchedAt: now });
      }
      pushToast("success", `Resumed "${existing.title}"`);
      scheduleSync();
    },
    [commitTimer, updateSession, updateItem, pushToast, scheduleSync],
  );

  const stopTimer = useCallback(
    async (targetKey: string, opts?: { complete?: boolean }) => {
      const existing = timersRef.current[targetKey];
      if (!existing) return;
      const now = Date.now();
      const durationMs = getEntElapsed(existing, now);
      const pausedMs = getEntPausedMs(existing, now);
      const isComplete = Boolean(opts?.complete);

      // Finalize session (preserve exact start/stop segments and pause/resume timestamps)
      const sess = sessionsRef.current.find((s) => s.id === existing.sessionId);
      const prevSegMs = existing.previousSegmentsMs ?? 0;
      const prevSegPausedMs = existing.previousSegmentsPausedMs ?? 0;
      const deltaMs = Math.max(0, durationMs - prevSegMs);
      const deltaPausedMs = Math.max(0, pausedMs - prevSegPausedMs);
      const segStart = existing.currentSegmentStartedAt ?? existing.startedAt;

      let nextSegments = sess ? entSegmentsOf(sess) : [];
      if (nextSegments.length > 0 && nextSegments[nextSegments.length - 1].endedAt === null) {
        nextSegments = [
          ...nextSegments.slice(0, -1),
          { startedAt: segStart, endedAt: now, durationMs: deltaMs, pausedMs: deltaPausedMs },
        ];
      } else {
        nextSegments = [
          ...nextSegments,
          { startedAt: segStart, endedAt: now, durationMs: deltaMs, pausedMs: deltaPausedMs },
        ];
      }

      const finalized: EntertainmentWatchSession = {
        ...(sess ?? {
          id: existing.sessionId,
          sessionKind:
            existing.targetType === "movie"
              ? "movie"
              : existing.targetType === "series"
                ? "series"
                : existing.targetType === "episode"
                  ? "episode"
                  : "custom",
          itemId: existing.itemId,
          episodeId: existing.episodeId,
          customStopwatchId: existing.customStopwatchId,
          titleSnapshot: existing.title,
          subtitleSnapshot: existing.subtitle,
          categoryId: existing.categoryId,
          rewatchCycle: existing.rewatchCycle,
          startedAt: existing.startedAt,
          createdAt: existing.startedAt,
          deviceInfo: detectDeviceInfo(),
        }),
        endedAt: now,
        pauseTimestamps: existing.pauseTimestamps,
        resumeTimestamps: existing.resumeTimestamps,
        durationMs,
        pausedMs,
        segments: nextSegments,
        status: isComplete ? "completed" : "stopped",
        updatedAt: now,
      };
      await updateSession(finalized);
      if (!sess) {
        await createOrOpenSession(finalized);
      }
      await removeTimer(targetKey);
      autoCompleteFiredRef.current.delete(targetKey);

      // Roll up movie / series / episode / custom stopwatch state (use deltaMs so continuing never double-counts)
      if ((existing.targetType === "movie" || existing.targetType === "series") && existing.itemId) {
        const item = itemsRef.current.find((i) => i.id === existing.itemId);
        if (item) {
          if (isComplete) {
            const cycle = item.completionHistory.length + 1;
            const cycleTotal =
              sessionsRef.current
                .filter((s) => s.itemId === item.id && s.rewatchCycle === cycle)
                .reduce((acc, s) => acc + (s.id === finalized.id ? finalized.durationMs : s.durationMs), 0) ||
              durationMs;
            const updated: EntertainmentItem = {
              ...item,
              status: "completed",
              completedAt: now,
              lastWatchedAt: now,
              rewatchCount: cycle > 1 ? cycle - 1 : item.rewatchCount,
              completionHistory: [
                ...item.completionHistory,
                { id: entUid(), cycle, completedAt: now, durationMs: cycleTotal },
              ],
              updatedAt: now,
            };
            setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
            await entPut("items", updated);
            pushToast("success", `Completed "${item.title}" (${fmtEntDur(durationMs)} total)`);
          } else {
            await updateItem(item.id, { status: "paused", lastWatchedAt: now });
            pushToast(
              "info",
              `Saved ${fmtEntDur(durationMs)}${existing.continuesSessionId ? ` (+${fmtEntDur(deltaMs)})` : ""} for "${item.title}"`,
            );
          }
        }
      } else if (existing.targetType === "episode" && existing.episodeId) {
        const ep = episodesRef.current.find((e) => e.id === existing.episodeId);
        if (ep) {
          const newTotal = ep.totalWatchMs + deltaMs;
          const newCycleMs = ep.currentCycleMs + deltaMs;
          const hitAuto =
            !isComplete &&
            settingsRef.current.autoCompleteEpisode &&
            Boolean(ep.durationMinutes) &&
            newCycleMs >= (ep.durationMinutes as number) * 60_000;
          const finishEp = isComplete || hitAuto;

          const updatedEp: EntertainmentEpisode = {
            ...ep,
            totalWatchMs: newTotal,
            currentCycleMs: newCycleMs,
            status: finishEp ? "completed" : "watching",
            firstWatchedAt: ep.firstWatchedAt ?? existing.startedAt,
            lastWatchedAt: now,
            completedAt: finishEp ? now : ep.completedAt,
            watchCount: finishEp ? ep.watchCount + 1 : ep.watchCount,
            completionHistory: finishEp
              ? [
                  ...ep.completionHistory,
                  { id: entUid(), cycle: ep.completionHistory.length + 1, completedAt: now, durationMs: newCycleMs },
                ]
              : ep.completionHistory,
            updatedAt: now,
          };
          setEpisodes((prev) => prev.map((e) => (e.id === ep.id ? updatedEp : e)));
          await entPut("episodes", updatedEp);
          if (finishEp) {
            await syncSeriesCompletionStatus(ep.itemId, now);
            pushToast(
              "success",
              `Completed ${fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber)} · ${fmtEntDur(durationMs)}`,
            );
          } else {
            pushToast("info", `Saved ${fmtEntDur(durationMs)} for ${fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber)}`);
          }
        }
      } else if (existing.targetType === "custom" && existing.customStopwatchId) {
        const cw = customSwRef.current.find((c) => c.id === existing.customStopwatchId);
        if (cw) {
          const updatedCw: EntertainmentCustomStopwatch = {
            ...cw,
            totalDurationMs: cw.totalDurationMs + deltaMs,
            sessionCount: existing.continuesSessionId ? cw.sessionCount : cw.sessionCount + 1,
            lastUsedAt: now,
            updatedAt: now,
          };
          setCustomStopwatches((prev) => prev.map((c) => (c.id === cw.id ? updatedCw : c)));
          await entPut("customStopwatches", updatedCw);
          pushToast("success", `Saved "${cw.title}" (${fmtEntDur(durationMs)})`);
        }
      } else {
        pushToast("success", `Saved stopwatch session (${fmtEntDur(durationMs)})`);
      }

      scheduleSync();
    },
    [
      updateSession,
      createOrOpenSession,
      removeTimer,
      updateItem,
      syncSeriesCompletionStatus,
      pushToast,
      scheduleSync,
    ],
  );

  const resetTimer = useCallback(
    async (targetKey: string) => {
      const existing = timersRef.current[targetKey];
      if (!existing) return;
      await removeTimer(targetKey);
      // Remove the discarded in-progress session so no empty duplicate sits in history
      setSessions((prev) => prev.filter((s) => s.id !== existing.sessionId));
      await entDelete("sessions", existing.sessionId);
      await recordTombstone("sessions", existing.sessionId);
      autoCompleteFiredRef.current.delete(targetKey);
      pushToast("info", `Reset timer for "${existing.title}"`);
      scheduleSync();
    },
    [removeTimer, recordTombstone, pushToast, scheduleSync],
  );

  const recordLap = useCallback(
    async (targetKey: string, label?: string) => {
      const t = timersRef.current[targetKey];
      if (!t) return;
      const now = Date.now();
      const totalElapsedMs = getEntElapsed(t, now);
      const sessionLaps = lapsRef.current
        .filter((l) => l.sessionId === t.sessionId)
        .sort((a, b) => a.lapNumber - b.lapNumber);
      const prevTotal = sessionLaps.length > 0 ? sessionLaps[sessionLaps.length - 1].totalElapsedMs : 0;
      const lap: EntertainmentLap = {
        id: entUid(),
        targetKey,
        sessionId: t.sessionId,
        customStopwatchId: t.customStopwatchId,
        lapNumber: sessionLaps.length + 1,
        timestamp: now,
        lapDurationMs: Math.max(0, totalElapsedMs - prevTotal),
        totalElapsedMs,
        label: label?.trim() || undefined,
        createdAt: now,
      };
      setLaps((prev) => [...prev, lap]);
      await entPut("laps", lap);
      scheduleSync();
    },
    [scheduleSync],
  );

  // Auto-complete episode watcher when configured episode duration is reached
  useEffect(() => {
    if (!ready || !settings.autoCompleteEpisode) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      for (const t of Object.values(timersRef.current)) {
        if (
          t.targetType === "episode" &&
          t.status === "running" &&
          t.targetDurationMs &&
          !autoCompleteFiredRef.current.has(t.targetKey)
        ) {
          if (getEntElapsed(t, now) >= t.targetDurationMs) {
            autoCompleteFiredRef.current.add(t.targetKey);
            void stopTimer(t.targetKey, { complete: true });
          }
        }
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [ready, settings.autoCompleteEpisode, stopTimer]);

  /* ---------------------- manual completion & rewatch -------------------- */
  const markMovieCompleted = useCallback(
    async (itemId: string) => {
      const key = movieTimerKey(itemId);
      if (timersRef.current[key]) {
        await stopTimer(key, { complete: true });
        return;
      }
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item) return;
      const now = Date.now();
      const cycle = item.completionHistory.length + 1;
      const cycleTotal = sessionsRef.current
        .filter((s) => s.itemId === itemId && s.rewatchCycle === cycle)
        .reduce((acc, s) => acc + s.durationMs, 0);
      const updated: EntertainmentItem = {
        ...item,
        status: "completed",
        completedAt: now,
        lastWatchedAt: now,
        rewatchCount: cycle > 1 ? cycle - 1 : item.rewatchCount,
        completionHistory: [
          ...item.completionHistory,
          { id: entUid(), cycle, completedAt: now, durationMs: cycleTotal },
        ],
        updatedAt: now,
      };
      setItems((prev) => prev.map((i) => (i.id === itemId ? updated : i)));
      await entPut("items", updated);

      // Record manual completion in Watch History with the exact click timestamp
      const manualSession: EntertainmentWatchSession = {
        id: entUid(),
        sessionKind: "movie",
        itemId: item.id,
        titleSnapshot: item.title,
        subtitleSnapshot: cycle > 1 ? `Rewatch #${cycle - 1} · Manual` : "Manual completion",
        categoryId: item.categoryId,
        rewatchCycle: cycle,
        startedAt: now,
        endedAt: now,
        pauseTimestamps: [],
        resumeTimestamps: [],
        durationMs: 0,
        pausedMs: 0,
        segments: [{ startedAt: now, endedAt: now, durationMs: 0, pausedMs: 0 }],
        status: "completed",
        deviceInfo: detectDeviceInfo(),
        notes: "Marked completed manually",
        createdAt: now,
        updatedAt: now,
      };
      await createOrOpenSession(manualSession);

      pushToast("success", `Marked "${item.title}" as completed`);
      scheduleSync();
    },
    [stopTimer, createOrOpenSession, pushToast, scheduleSync],
  );

  const rewatchMovie = useCallback(
    async (itemId: string) => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item) return;
      await updateItem(itemId, { status: "watching", lastWatchedAt: Date.now() });
      await startMovieTimer(itemId);
    },
    [updateItem, startMovieTimer],
  );

  const markEpisodeCompleted = useCallback(
    async (episodeId: string) => {
      const key = episodeTimerKey(episodeId);
      if (timersRef.current[key]) {
        await stopTimer(key, { complete: true });
        return;
      }
      const ep = episodesRef.current.find((e) => e.id === episodeId);
      if (!ep) return;
      const now = Date.now();
      const updatedEp: EntertainmentEpisode = {
        ...ep,
        status: "completed",
        firstWatchedAt: ep.firstWatchedAt ?? now,
        lastWatchedAt: now,
        completedAt: now,
        watchCount: ep.watchCount + 1,
        completionHistory: [
          ...ep.completionHistory,
          {
            id: entUid(),
            cycle: ep.completionHistory.length + 1,
            completedAt: now,
            durationMs: ep.currentCycleMs,
          },
        ],
        updatedAt: now,
      };
      setEpisodes((prev) => prev.map((e) => (e.id === episodeId ? updatedEp : e)));
      await entPut("episodes", updatedEp);

      // Record manual episode completion in Watch History with the exact click timestamp
      const parentItem = itemsRef.current.find((i) => i.id === ep.itemId);
      const code = fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber);
      const cycle = ep.completionHistory.length + 1;
      const manualSession: EntertainmentWatchSession = {
        id: entUid(),
        sessionKind: "episode",
        itemId: ep.itemId,
        episodeId: ep.id,
        titleSnapshot: parentItem?.title ?? "Series",
        subtitleSnapshot: `${code} · ${ep.title}`,
        categoryId: parentItem?.categoryId,
        rewatchCycle: cycle,
        startedAt: now,
        endedAt: now,
        pauseTimestamps: [],
        resumeTimestamps: [],
        durationMs: 0,
        pausedMs: 0,
        segments: [{ startedAt: now, endedAt: now, durationMs: 0, pausedMs: 0 }],
        status: "completed",
        deviceInfo: detectDeviceInfo(),
        notes: "Marked completed manually",
        createdAt: now,
        updatedAt: now,
      };
      await createOrOpenSession(manualSession);

      await syncSeriesCompletionStatus(ep.itemId, now);
      pushToast("success", `Completed ${code}`);
      scheduleSync();
    },
    [stopTimer, createOrOpenSession, syncSeriesCompletionStatus, pushToast, scheduleSync],
  );

  const rewatchEpisode = useCallback(
    async (episodeId: string) => {
      const ep = episodesRef.current.find((e) => e.id === episodeId);
      if (!ep) return;
      // Preserve totalWatchMs & completionHistory; only reset currentCycleMs for new cycle!
      await updateEpisode(episodeId, { status: "watching", currentCycleMs: 0, lastWatchedAt: Date.now() });
      await startEpisodeTimer(episodeId);
    },
    [updateEpisode, startEpisodeTimer],
  );

  const rewatchSeason = useCallback(
    async (seasonId: string) => {
      const now = Date.now();
      const eps = episodesRef.current.filter((e) => e.seasonId === seasonId);
      const updated = eps.map((e) => ({
        ...e,
        status: "not_started" as const,
        currentCycleMs: 0,
        updatedAt: now,
      }));
      setEpisodes((prev) => prev.map((e) => updated.find((u) => u.id === e.id) ?? e));
      await entPutAll("episodes", updated);
      const itemId = eps[0]?.itemId;
      if (itemId) await updateItem(itemId, { status: "watching", lastWatchedAt: now });
      pushToast("success", "Season reset for rewatch (past history preserved)");
      scheduleSync();
    },
    [updateItem, pushToast, scheduleSync],
  );

  const restartSeries = useCallback(
    async (itemId: string) => {
      const now = Date.now();
      const eps = episodesRef.current.filter((e) => e.itemId === itemId);
      const updated = eps.map((e) => ({
        ...e,
        status: "not_started" as const,
        currentCycleMs: 0,
        updatedAt: now,
      }));
      setEpisodes((prev) => prev.map((e) => updated.find((u) => u.id === e.id) ?? e));
      await entPutAll("episodes", updated);
      await updateItem(itemId, { status: "watching", lastWatchedAt: now });
      pushToast("success", "Series restarted for rewatch (past history preserved)");
      scheduleSync();
    },
    [updateItem, pushToast, scheduleSync],
  );

  /* ----------------------- custom stopwatches CRUD ----------------------- */
  const addCustomStopwatch = useCallback(
    async (title: string, categoryId: string, description = "") => {
      const now = Date.now();
      const cw: EntertainmentCustomStopwatch = {
        id: entUid(),
        title: title.trim() || "Custom Session",
        categoryId,
        description: description.trim(),
        totalDurationMs: 0,
        sessionCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      setCustomStopwatches((prev) => [cw, ...prev]);
      await entPut("customStopwatches", cw);
      pushToast("success", `Created "${cw.title}"`);
      scheduleSync();
      return cw;
    },
    [pushToast, scheduleSync],
  );

  const updateCustomStopwatch = useCallback(
    async (id: string, patch: Partial<EntertainmentCustomStopwatch>) => {
      const existing = customSwRef.current.find((c) => c.id === id);
      if (!existing) return;
      const updated = { ...existing, ...patch, id, updatedAt: Date.now() };
      setCustomStopwatches((prev) => prev.map((c) => (c.id === id ? updated : c)));
      await entPut("customStopwatches", updated);
      scheduleSync();
    },
    [scheduleSync],
  );

  const deleteCustomStopwatch = useCallback(
    async (id: string) => {
      const key = customTimerKey(id);
      if (timersRef.current[key]) await removeTimer(key);
      setCustomStopwatches((prev) => prev.filter((c) => c.id !== id));
      await entDelete("customStopwatches", id);
      await recordTombstone("customStopwatches", id);
      pushToast("info", "Custom stopwatch removed");
      scheduleSync();
    },
    [removeTimer, recordTombstone, pushToast, scheduleSync],
  );

  /* --------------------------- session actions --------------------------- */
  const deleteSession = useCallback(
    async (sessionId: string) => {
      const s = sessionsRef.current.find((x) => x.id === sessionId);
      if (!s) return;
      // Ensure any open timer linked to this session is cleaned up
      for (const t of Object.values(timersRef.current)) {
        if (t.sessionId === sessionId) await removeTimer(t.targetKey);
      }
      setSessions((prev) => prev.filter((x) => x.id !== sessionId));
      await entDelete("sessions", sessionId);
      await recordTombstone("sessions", sessionId);

      // Recompute episode total watch time accurately if this was an episode session
      if (s.episodeId) {
        const ep = episodesRef.current.find((e) => e.id === s.episodeId);
        if (ep) {
          const remainingTotal = sessionsRef.current
            .filter((x) => x.episodeId === s.episodeId && x.id !== sessionId)
            .reduce((acc, x) => acc + x.durationMs, 0);
          await updateEpisode(ep.id, {
            totalWatchMs: remainingTotal,
            currentCycleMs: Math.max(0, ep.currentCycleMs - s.durationMs),
          });
        }
      }
      pushToast("info", "Watch session deleted");
      scheduleSync();
    },
    [removeTimer, recordTombstone, updateEpisode, pushToast, scheduleSync],
  );

  const updateSessionNotes = useCallback(
    async (sessionId: string, notes: string) => {
      const s = sessionsRef.current.find((x) => x.id === sessionId);
      if (!s) return;
      await updateSession({ ...s, notes: notes.trim(), updatedAt: Date.now() });
      scheduleSync();
    },
    [updateSession, scheduleSync],
  );

  const updateWatchSession = useCallback(
    async (
      sessionId: string,
      patch: Partial<Pick<EntertainmentWatchSession, "startedAt" | "endedAt" | "durationMs" | "status" | "notes" | "subtitleSnapshot">>,
    ) => {
      const s = sessionsRef.current.find((x) => x.id === sessionId);
      if (!s) return;
      const now = Date.now();
      const startedAt = patch.startedAt ?? s.startedAt;
      const endedAt = patch.endedAt !== undefined ? patch.endedAt : s.endedAt;
      const durationMs = patch.durationMs !== undefined ? Math.max(0, patch.durationMs) : s.durationMs;

      // Keep single-segment logs synchronized with edited start/end/duration
      const existingSegs = s.segments && s.segments.length > 0 ? s.segments : null;
      const segments =
        !existingSegs || existingSegs.length === 1
          ? [{ startedAt, endedAt: endedAt ?? null, durationMs, pausedMs: s.pausedMs }]
          : existingSegs;

      const updated: EntertainmentWatchSession = {
        ...s,
        ...patch,
        startedAt,
        endedAt,
        durationMs,
        segments,
        updatedAt: now,
      };
      await updateSession(updated);

      // Recompute episode totalWatchMs & completion date cleanly if linked to an episode
      if (updated.episodeId) {
        const ep = episodesRef.current.find((e) => e.id === updated.episodeId);
        if (ep) {
          const allForEp = sessionsRef.current.map((x) => (x.id === updated.id ? updated : x)).filter((x) => x.episodeId === ep.id);
          const totalWatchMs = allForEp.reduce((acc, x) => acc + x.durationMs, 0);
          await updateEpisode(ep.id, {
            totalWatchMs,
            completedAt: updated.status === "completed" && updated.endedAt ? updated.endedAt : ep.completedAt,
          });
        }
      }

      pushToast("success", "Watch log updated");
      scheduleSync();
    },
    [updateSession, updateEpisode, pushToast, scheduleSync],
  );

  /* ------------------------ settings / data / sync ----------------------- */
  const updateSettings = useCallback(
    async (patch: Partial<EntertainmentSettings>) => {
      const next = normalizeEntSettings({ ...settingsRef.current, ...patch, updatedAt: Date.now() });
      setSettings(next);
      await entSetMeta("settings", next);
      scheduleSync();
    },
    [scheduleSync],
  );

  const exportSnapshot = useCallback((): EntertainmentSnapshot => buildSnapshot(), [buildSnapshot]);

  const importSnapshot = useCallback(
    async (raw: unknown, mode: "merge" | "replace") => {
      const incoming = sanitizeEntSnapshot(raw);
      if (mode === "replace") {
        incoming.resetAt = Date.now();
        await applySnapshotToStateAndDb(incoming);
        pushToast("success", "Entertainment backup restored");
      } else {
        const merged = mergeEntSnapshots(buildSnapshot(), incoming);
        await applySnapshotToStateAndDb(merged);
        pushToast("success", "Entertainment backup merged");
      }
      scheduleSync();
    },
    [applySnapshotToStateAndDb, buildSnapshot, pushToast, scheduleSync],
  );

  const clearAllEntertainmentData = useCallback(async () => {
    const now = Date.now();
    const empty: EntertainmentSnapshot = {
      version: 1,
      resetAt: now,
      items: [],
      seasons: [],
      episodes: [],
      sessions: [],
      timers: [],
      customStopwatches: [],
      laps: [],
      categories: [],
      settings: { ...DEFAULT_ENTERTAINMENT_SETTINGS, updatedAt: now },
      deleted: emptyEntTombstones(),
    };
    await applySnapshotToStateAndDb(empty);
    pushToast("info", "All entertainment data cleared");
    scheduleSync();
  }, [applySnapshotToStateAndDb, pushToast, scheduleSync]);

  const syncNow = useCallback(async () => {
    await runSync(false);
  }, [runSync]);

  const value = useMemo<EntertainmentContextValue>(
    () => ({
      ready,
      items,
      seasons,
      episodes,
      sessions,
      timers,
      customStopwatches,
      laps,
      categories,
      customCategories,
      settings,
      toasts,
      syncStatus,
      getCategoryLabel,
      getItemSessions,
      getEpisodeSessions,
      getItemWatchMs,
      getEpisodeWatchMs,
      getSeasonsForItem,
      getEpisodesForSeason,
      getEpisodesForItem,
      activeTimersList,
      hasRunningTimer,
      addCustomCategory,
      deleteCustomCategory,
      addItem,
      updateItem,
      deleteItem,
      markMovieCompleted,
      rewatchMovie,
      addSeason,
      updateSeason,
      deleteSeason,
      addEpisode,
      bulkAddEpisodes,
      updateEpisode,
      deleteEpisode,
      markEpisodeCompleted,
      rewatchEpisode,
      rewatchSeason,
      restartSeries,
      startMovieTimer,
      startSeriesTimer,
      startEpisodeTimer,
      continueWatchSession,
      startStopwatch,
      startCustomStopwatch,
      pauseTimer,
      resumeTimer,
      stopTimer,
      resetTimer,
      recordLap,
      addCustomStopwatch,
      updateCustomStopwatch,
      deleteCustomStopwatch,
      deleteSession,
      updateSessionNotes,
      updateWatchSession,
      updateSettings,
      exportSnapshot,
      importSnapshot,
      clearAllEntertainmentData,
      syncNow,
      pushToast,
      dismissToast,
    }),
    [
      ready,
      items,
      seasons,
      episodes,
      sessions,
      timers,
      customStopwatches,
      laps,
      categories,
      customCategories,
      settings,
      toasts,
      syncStatus,
      getCategoryLabel,
      getItemSessions,
      getEpisodeSessions,
      getItemWatchMs,
      getEpisodeWatchMs,
      getSeasonsForItem,
      getEpisodesForSeason,
      getEpisodesForItem,
      activeTimersList,
      hasRunningTimer,
      addCustomCategory,
      deleteCustomCategory,
      addItem,
      updateItem,
      deleteItem,
      markMovieCompleted,
      rewatchMovie,
      addSeason,
      updateSeason,
      deleteSeason,
      addEpisode,
      bulkAddEpisodes,
      updateEpisode,
      deleteEpisode,
      markEpisodeCompleted,
      rewatchEpisode,
      rewatchSeason,
      restartSeries,
      startMovieTimer,
      startSeriesTimer,
      startEpisodeTimer,
      continueWatchSession,
      startStopwatch,
      startCustomStopwatch,
      pauseTimer,
      resumeTimer,
      stopTimer,
      resetTimer,
      recordLap,
      addCustomStopwatch,
      updateCustomStopwatch,
      deleteCustomStopwatch,
      deleteSession,
      updateSessionNotes,
      updateWatchSession,
      updateSettings,
      exportSnapshot,
      importSnapshot,
      clearAllEntertainmentData,
      syncNow,
      pushToast,
      dismissToast,
    ],
  );

  return <EntertainmentContext.Provider value={value}>{children}</EntertainmentContext.Provider>;
}

export function useEntertainment(): EntertainmentContextValue {
  const ctx = useContext(EntertainmentContext);
  if (!ctx) throw new Error("useEntertainment must be used inside <EntertainmentProvider>");
  return ctx;
}
