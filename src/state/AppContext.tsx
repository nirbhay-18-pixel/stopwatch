/* ---------------------------------------------------------------------------
   Global state + timer engine + study platform domains.

   Elapsed time is ALWAYS derived from wall-clock timestamps (Date.now()),
   so refreshes, tab throttling and sleep can never corrupt the duration.
   The active timer is persisted to IndexedDB on every state transition.

   Domains
   ---------------------------------------------------------------------------
   * Goal engine: pure calculation in lib/goals.ts (single source of truth).
   * Tasks: append-only activity, session focus deduplicated by session id.
   * Garden: credits are applied idempotently; progress never decreases.
   * Pomodoro: focus phases become normal study sessions; breaks never do.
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
import {
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  cleanText,
  dayKey,
  download,
  fmtDur,
  getElapsed,
  segmentsOf,
  sessionFingerprint,
  sessionsToCSV,
  uid,
  type ActiveTimer,
  type BackupPayload,
  type Category,
  type Lap,
  type Mode,
  type PomodoroPhaseMeta,
  type Segment,
  type Session,
  type Settings,
  type TimerType,
} from "../lib/core";
import {
  dbAll,
  dbClear,
  dbDelete,
  dbDeleteMeta,
  dbGet,
  dbGetMeta,
  dbPut,
  dbPutAll,
  dbSetMeta,
  adoptGuestData,
  readGuestSummary,
  type GuestSummary,
} from "../lib/db";
import { isSupabaseConfigured } from "../lib/supabase";
import {
  cancelCompletion,
  chimeKindForTimer,
  completeChime,
  scheduleCompletion,
  unlockAudio,
} from "../lib/sound";
import {
  canonicalSnapshotHash,
  countSnapshotDiff,
  emptyTombstones,
  mergeSnapshots,
  normalizeTombstones,
  syncWithCloud,
  type SyncErrorCode,
  type SyncSnapshot,
  type SyncTombstones,
} from "../lib/sync";
import {
  DEFAULT_GOAL_CONFIG,
  buildGoalTimeline,
  normalizeGoalConfig,
  type GoalConfig,
  type GoalTimeline,
} from "../lib/goals";
import {
  DEFAULT_POMODORO_CONFIG,
  nextPomodoroPhase,
  normalizePomodoroConfig,
  phaseDuration,
  phaseLabel,
  pomodoroStatsForDay,
  type PomodoroConfig,
  type PomodoroLog,
  type PomodoroPhase,
  type PomodoroStats,
} from "../lib/pomodoro";
import {
  activity,
  addSubtaskState,
  appendActivity,
  completeTaskState,
  createTask as makeTask,
  deleteSubtaskState,
  moveSubtaskState,
  pauseTaskState,
  removeSessionFocus,
  reopenTaskState,
  resumeTaskState,
  sanitizeTask,
  startTaskState,
  syncTaskFocus,
  toggleSubtaskState,
  updateSubtaskState,
  type Subtask,
  type Task,
  type TaskActivity,
  type TaskInput,
} from "../lib/tasks";
import {
  defaultGarden,
  getSpecies,
  goalLockInfo,
  mergeGarden,
  movePlant as movePlantState,
  plantSpecies as plantSpeciesState,
  reconcileGarden,
  removePlant as removePlantState,
  sanitizeGarden,
  updateGardenSettings as updateGardenSettingsState,
  type GardenSettings,
  type GardenState,
  type GoalLockInfo,
  type GrowthEvent,
  type Plant,
} from "../lib/garden";
import {
  DEFAULT_ACTIVITY_RULES,
  buildYouTubeSessionForKey,
  collectYouTubeSessionUpserts,
  defaultStudySources,
  emptyStudyActivityTombstones,
  makeApprovedVideo,
  makeStudySource,
  normalizeActivityRules,
  sanitizeActivityRecord,
  youtubeSessionId,
  type ActivityRecord,
  type ActivityRules,
  type ApprovedVideo,
  type SourceKind,
  type StudyActivitySnapshot,
  type StudyActivityTombstones,
  type StudySource,
} from "../lib/studyActivity";

export interface Toast {
  id: number;
  kind: "success" | "error" | "info" | "warn";
  msg: string;
}

export interface StartForm {
  mode: Mode;
  category: string;
  topic: string;
  task: string;
  timerType: TimerType;
  countdownMs: number;
  taskId?: string;
}

export interface ImportSummary {
  added: number;
  skipped: number;
  catsAdded: number;
  tasksAdded?: number;
  plantsAdded?: number;
}

export type TaskPatch = Partial<
  Pick<
    Task,
    | "title"
    | "description"
    | "subject"
    | "chapter"
    | "topic"
    | "scheduledAt"
    | "deadlineAt"
    | "estimatedMs"
    | "priority"
    | "reminderAt"
    | "tags"
    | "notes"
  >
>;

export type TaskStatusAction = "start" | "pause" | "resume" | "complete" | "reopen";

export interface PomodoroReady {
  phase: PomodoroPhase;
  cycle: number;
  durationMs: number;
  taskId?: string;
}

export interface StreakRecord {
  longest: number;
  achievedAt: number;
}

interface AppCtx {
  ready: boolean;
  sessions: Session[];
  categories: Category[];
  activeTimer: ActiveTimer | null;
  timesUp: Session | null;
  dismissTimesUp: () => void;
  settings: Settings;
  themeDark: boolean;
  updateSettings: (patch: Partial<Settings>) => void;
  toasts: Toast[];
  toast: (kind: Toast["kind"], msg: string) => void;
  dismissToast: (id: number) => void;
  startTimer: (form: StartForm) => boolean;
  continueSession: (session: Session) => boolean;
  pauseTimer: () => void;
  resumeTimer: () => void;
  recordLap: () => void;
  stopAndSave: () => Promise<Session | null>;
  cancelTimer: () => void;
  updateSession: (s: Session) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  addCategory: (mode: Mode, name: string, description?: string) => Promise<{ ok: boolean; error?: string }>;
  deleteCategory: (id: string) => Promise<void>;
  importData: (payload: BackupPayload, strategy: "merge" | "replace") => Promise<ImportSummary>;
  clearAll: () => Promise<void>;

  /* Goal engine */
  goalConfig: GoalConfig;
  goalTimeline: GoalTimeline;
  updateGoalConfig: (patch: Partial<GoalConfig>) => void;
  streakRecord: StreakRecord | null;

  /* Tasks */
  tasks: Task[];
  createTask: (input: TaskInput) => Promise<Task>;
  updateTask: (id: string, patch: TaskPatch) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  setTaskStatus: (id: string, action: TaskStatusAction) => Promise<void>;
  toggleSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  addSubtask: (taskId: string, title: string) => Promise<void>;
  editSubtask: (taskId: string, subtaskId: string, patch: Partial<Pick<Subtask, "title" | "notes">>) => Promise<void>;
  deleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  moveSubtask: (taskId: string, subtaskId: string, direction: -1 | 1) => Promise<void>;
  startTask: (taskId: string) => boolean;

  /* Garden */
  garden: GardenState;
  growthEvents: GrowthEvent[];
  growthBlocked: boolean;
  earnedCredits: number;
  /** Commitment lock: goal settings cannot change until locking plants mature. */
  goalLock: GoalLockInfo;
  plant: (speciesId: string, x: number, z: number, lockGoal?: boolean) => { ok: boolean; reason?: string; plant?: Plant };
  removePlant: (plantId: string) => Promise<void>;
  movePlant: (plantId: string, x: number, z: number) => Promise<void>;
  updateGardenSettings: (patch: Partial<GardenSettings>) => void;

  /* Pomodoro */
  pomodoroConfig: PomodoroConfig;
  updatePomodoroConfig: (patch: Partial<PomodoroConfig>) => void;
  pomodoroLogs: PomodoroLog[];
  pomodoroReady: PomodoroReady | null;
  pomodoroStatsToday: PomodoroStats;
  startPomodoro: (taskId?: string) => boolean;
  startReadyPomodoroPhase: () => void;
  dismissPomodoroReady: () => void;

  /* Cloud sync (optional, requires a signed-in MyTimer Account) */
  syncAvailable: boolean;
  syncStatus: SyncStatusState;
  syncNow: () => Promise<boolean>;
  guestLocal: GuestSummary | null;
  moveGuestDataIntoAccount: () => Promise<boolean>;
  dismissGuestLocal: () => void;

  /* Intelligent Study Activity Monitoring */
  studySources: StudySource[];
  approvedVideos: ApprovedVideo[];
  activityRecords: ActivityRecord[];
  activityRules: ActivityRules;
  addStudySource: (input: { name: string; url: string; kind: SourceKind; category: string; enabled?: boolean; description?: string }) => Promise<StudySource>;
  updateStudySource: (id: string, patch: Partial<Pick<StudySource, "name" | "url" | "category" | "enabled" | "description" | "kind">>) => Promise<void>;
  deleteStudySource: (id: string) => Promise<void>;
  addApprovedVideo: (input: { urlOrId: string; title: string; subject: string; sourceId?: string; approved?: boolean }) => Promise<ApprovedVideo | null>;
  updateApprovedVideo: (id: string, patch: Partial<Pick<ApprovedVideo, "title" | "subject" | "approved">>) => Promise<void>;
  deleteApprovedVideo: (id: string) => Promise<void>;
  recordActivity: (input: Omit<ActivityRecord, "id" | "createdAt" | "updatedAt">) => Promise<ActivityRecord>;
  deleteActivityRecord: (id: string) => Promise<void>;
  updateActivityRules: (patch: Partial<ActivityRules>) => void;
}

export type SyncStateKind =
  | "connected"
  | "syncing"
  | "synced"
  | "offline"
  | "error"
  | "auth_expired";

export interface SyncStatusState {
  state: SyncStateKind;
  syncing: boolean;
  lastSyncAt: number | null;
  error: string | null;
  errorCode: SyncErrorCode | null;
  pendingCount: number;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside <AppProvider>");
  return v;
}

/** Local re-render clock; only ticks while `enabled` (i.e. a timer is live). */
export function useNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [enabled]);
  return now;
}

function seedCategories(): Category[] {
  const now = Date.now();
  return DEFAULT_CATEGORIES.map((c, i) => ({ ...c, id: uid(), createdAt: now + i }));
}

/* Seed default categories once per database, serialized across StrictMode's
   double-mount so concurrent boots can never insert duplicates. */
let seedPromise: Promise<Category[]> | null = null;
async function ensureCategories(): Promise<Category[]> {
  const existing = await dbAll<Category>("categories");
  if (existing.length > 0) return existing;
  if (!seedPromise) {
    seedPromise = (async () => {
      const check = await dbAll<Category>("categories");
      if (check.length > 0) return check;
      const seeded = seedCategories();
      await dbPutAll("categories", seeded);
      return seeded;
    })().finally(() => {
      seedPromise = null;
    });
  }
  return seedPromise;
}

const GROWTH_TOAST_KEY = "tempo.growthToastAt";
const TIMER_CHANNEL_NAME = "mytimer-active-timer";

interface TimerSyncMessage {
  sender: string;
  scope: string;
  timer: ActiveTimer | null;
}

export function AppProvider({
  children,
  userId = null,
}: {
  children: ReactNode;
  userId?: string | null;
}) {
  const [ready, setReady] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeTimer, setActiveTimer] = useState<ActiveTimer | null>(null);
  const [timesUp, setTimesUp] = useState<Session | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [themeDark, setThemeDark] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
    } catch {
      /* corrupted prefs → defaults */
    }
    return DEFAULT_SETTINGS;
  });

  /* ------------------------- platform domain state ------------------------ */
  const [goalConfig, setGoalConfig] = useState<GoalConfig>(DEFAULT_GOAL_CONFIG);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [garden, setGarden] = useState<GardenState>(() => defaultGarden());
  const [pomodoroConfig, setPomodoroConfig] = useState<PomodoroConfig>(DEFAULT_POMODORO_CONFIG);
  const [pomodoroLogs, setPomodoroLogs] = useState<PomodoroLog[]>([]);
  const [pomodoroReady, setPomodoroReady] = useState<PomodoroReady | null>(null);
  const [streakRecord, setStreakRecord] = useState<StreakRecord | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [studySources, setStudySources] = useState<StudySource[]>(() => defaultStudySources());
  const [approvedVideos, setApprovedVideos] = useState<ApprovedVideo[]>([]);
  const [activityRecords, setActivityRecords] = useState<ActivityRecord[]>([]);
  const [activityRules, setActivityRules] = useState<ActivityRules>(DEFAULT_ACTIVITY_RULES);

  const studySourcesRef = useRef<StudySource[]>(studySources);
  studySourcesRef.current = studySources;
  const approvedVideosRef = useRef<ApprovedVideo[]>(approvedVideos);
  approvedVideosRef.current = approvedVideos;
  const activityRecordsRef = useRef<ActivityRecord[]>(activityRecords);
  activityRecordsRef.current = activityRecords;
  const activityRulesRef = useRef<ActivityRules>(activityRules);
  activityRulesRef.current = activityRules;
  const activityRulesAtRef = useRef(0);
  const activityTombstonesRef = useRef<StudyActivityTombstones>(emptyStudyActivityTombstones());

  const toastId = useRef(1);
  const timerRef = useRef<ActiveTimer | null>(null);
  timerRef.current = activeTimer;
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;
  const gardenRef = useRef<GardenState>(garden);
  gardenRef.current = garden;
  const pomodoroConfigRef = useRef<PomodoroConfig>(pomodoroConfig);
  pomodoroConfigRef.current = pomodoroConfig;
  const settingsRef = useRef<Settings>(settings);
  settingsRef.current = settings;

  /* --------------------------- sync refs/state ---------------------------- */
  const sessionsRef = useRef<Session[]>([]);
  sessionsRef.current = sessions;
  const categoriesRef = useRef<Category[]>([]);
  categoriesRef.current = categories;
  const pomodoroLogsRef = useRef<PomodoroLog[]>([]);
  pomodoroLogsRef.current = pomodoroLogs;
  const goalConfigRef = useRef<GoalConfig>(goalConfig);
  goalConfigRef.current = goalConfig;
  const streakRef = useRef<StreakRecord | null>(null);
  streakRef.current = streakRecord;
  const goalConfigAtRef = useRef(0);
  const pomodoroConfigAtRef = useRef(0);
  const settingsAtRef = useRef(0);
  const resetAtRef = useRef(0);
  const [tombstones, setTombstones] = useState<SyncTombstones>(() => emptyTombstones());
  const tombstonesRef = useRef<SyncTombstones>(tombstones);
  tombstonesRef.current = tombstones;
  const syncAvailable = Boolean(userId && isSupabaseConfigured());
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>(() => ({
    state: typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "connected",
    syncing: false,
    lastSyncAt: null,
    error: null,
    errorCode: null,
    pendingCount: 0,
  }));
  const [guestLocal, setGuestLocal] = useState<GuestSummary | null>(null);
  const mountedRef = useRef(true);
  const syncInFlightRef = useRef(false);
  const syncAgainRef = useRef(false);
  const lastSyncedHashRef = useRef<string | null>(null);
  const lastSyncedSnapRef = useRef<SyncSnapshot | null>(null);
  const initialSyncDoneRef = useRef(false);
  const performSyncRef = useRef<
    (opts?: { force?: boolean; manual?: boolean; includeLegacy?: boolean }) => Promise<boolean>
  >(async () => false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Snapshot of everything syncable, built from the latest refs. */
  const buildSnapshot = useCallback((): SyncSnapshot => {
    const g = gardenRef.current;
    return {
      version: 2,
      resetAt: resetAtRef.current,
      sessions: [...sessionsRef.current].sort((a, b) => b.startedAt - a.startedAt),
      tasks: [...tasksRef.current].sort((a, b) => b.updatedAt - a.updatedAt),
      categories: categoriesRef.current.filter((c) => c.isCustom).map((c) => ({ ...c })),
      garden: g,
      goalConfig: goalConfigRef.current,
      goalConfigAt: goalConfigAtRef.current,
      pomodoroConfig: pomodoroConfigRef.current,
      pomodoroConfigAt: pomodoroConfigAtRef.current,
      pomodoroLogs: [...pomodoroLogsRef.current],
      streakRecord: streakRef.current,
      settings: settingsRef.current,
      settingsAt: settingsAtRef.current,
      studyActivity: {
        sources: [...studySourcesRef.current],
        videos: [...approvedVideosRef.current],
        records: [...activityRecordsRef.current],
        rules: activityRulesRef.current,
        rulesAt: activityRulesAtRef.current,
        deleted: activityTombstonesRef.current,
      },
      deleted: tombstonesRef.current,
    };
  }, []);

  /** Write a merged snapshot into IndexedDB + React state. */
  const applySnapshot = useCallback(async (merged: SyncSnapshot): Promise<void> => {
    /* Sessions */
    const prevSessions = sessionsRef.current;
    const nextSessions = merged.sessions;
    const nextSessionIds = new Set(nextSessions.map((s) => s.id));
    const removedSessions = prevSessions.filter((s) => !nextSessionIds.has(s.id)).map((s) => s.id);
    await dbPutAll("sessions", nextSessions);
    for (const id of removedSessions) await dbDelete("sessions", id);
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);

    /* Tasks */
    const prevTasks = tasksRef.current;
    const nextTasks = merged.tasks;
    const nextTaskIds = new Set(nextTasks.map((t) => t.id));
    const removedTasks = prevTasks.filter((t) => !nextTaskIds.has(t.id)).map((t) => t.id);
    await dbPutAll("tasks", nextTasks);
    for (const id of removedTasks) await dbDelete("tasks", id);
    tasksRef.current = nextTasks;
    setTasks(nextTasks);

    /* Custom categories — built-in categories stay local to each device */
    const prevCats = categoriesRef.current;
    const nextCustom = merged.categories;
    const nextCustomIds = new Set(nextCustom.map((c) => c.id));
    const removedCats = prevCats
      .filter((c) => c.isCustom && !nextCustomIds.has(c.id))
      .map((c) => c.id);
    await dbPutAll("categories", nextCustom);
    for (const id of removedCats) await dbDelete("categories", id);
    const builtIns = prevCats.filter((c) => !c.isCustom);
    const nextCats = [...builtIns, ...nextCustom];
    categoriesRef.current = nextCats;
    setCategories(nextCats);

    /* Garden (includes growth events) */
    gardenRef.current = merged.garden;
    setGarden(merged.garden);
    await dbPut("garden", merged.garden);
    if (merged.garden.growthEvents.length > 0) {
      await dbPutAll("growthEvents", merged.garden.growthEvents);
    }

    /* Pomodoro logs */
    const prevLogs = pomodoroLogsRef.current;
    const nextLogs = merged.pomodoroLogs;
    const nextLogIds = new Set(nextLogs.map((l) => l.id));
    const removedLogs = prevLogs.filter((l) => !nextLogIds.has(l.id)).map((l) => l.id);
    await dbPutAll("pomodoro", nextLogs);
    for (const id of removedLogs) await dbDelete("pomodoro", id);
    pomodoroLogsRef.current = nextLogs;
    setPomodoroLogs(nextLogs);

    /* Goal config */
    if (merged.goalConfig && JSON.stringify(merged.goalConfig) !== JSON.stringify(goalConfigRef.current)) {
      goalConfigRef.current = merged.goalConfig;
      setGoalConfig(merged.goalConfig);
      await dbSetMeta("goalConfig", merged.goalConfig);
    }
    if (merged.goalConfigAt !== goalConfigAtRef.current) {
      goalConfigAtRef.current = merged.goalConfigAt;
      await dbSetMeta("goalConfigAt", merged.goalConfigAt);
    }

    /* Pomodoro config */
    if (
      merged.pomodoroConfig &&
      JSON.stringify(merged.pomodoroConfig) !== JSON.stringify(pomodoroConfigRef.current)
    ) {
      pomodoroConfigRef.current = merged.pomodoroConfig;
      setPomodoroConfig(merged.pomodoroConfig);
      await dbSetMeta("pomodoroConfig", merged.pomodoroConfig);
    }
    if (merged.pomodoroConfigAt !== pomodoroConfigAtRef.current) {
      pomodoroConfigAtRef.current = merged.pomodoroConfigAt;
      await dbSetMeta("pomodoroConfigAt", merged.pomodoroConfigAt);
    }

    /* Streak record */
    const prevStreak = streakRef.current;
    const nextStreak = merged.streakRecord;
    if (prevStreak?.longest !== nextStreak?.longest || prevStreak?.achievedAt !== nextStreak?.achievedAt) {
      streakRef.current = nextStreak;
      setStreakRecord(nextStreak);
      if (nextStreak) await dbSetMeta("streakRecord", nextStreak);
      else await dbDeleteMeta("streakRecord");
    }

    /* User preferences / settings (theme, default mode/timer, completion sound) */
    if (merged.settings && (merged.settingsAt ?? 0) > settingsAtRef.current) {
      const mergedSettings: Settings = { ...settingsRef.current, ...merged.settings };
      settingsRef.current = mergedSettings;
      settingsAtRef.current = merged.settingsAt ?? 0;
      setSettings(mergedSettings);
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(mergedSettings));
      } catch {
        /* ignore private mode */
      }
      await dbSetMeta("settingsAt", settingsAtRef.current);
    }

    /* Study activity monitoring */
    if (merged.studyActivity) {
      const sa = merged.studyActivity;
      const prevSrc = studySourcesRef.current;
      const nextSrcIds = new Set(sa.sources.map((x) => x.id));
      await dbPutAll("studySources", sa.sources);
      for (const old of prevSrc) if (!nextSrcIds.has(old.id)) await dbDelete("studySources", old.id);
      studySourcesRef.current = sa.sources;
      setStudySources(sa.sources);

      const prevVid = approvedVideosRef.current;
      const nextVidIds = new Set(sa.videos.map((x) => x.id));
      await dbPutAll("approvedVideos", sa.videos);
      for (const old of prevVid) if (!nextVidIds.has(old.id)) await dbDelete("approvedVideos", old.id);
      approvedVideosRef.current = sa.videos;
      setApprovedVideos(sa.videos);

      const prevRec = activityRecordsRef.current;
      const nextRecIds = new Set(sa.records.map((x) => x.id));
      await dbPutAll("activityRecords", sa.records);
      for (const old of prevRec) if (!nextRecIds.has(old.id)) await dbDelete("activityRecords", old.id);
      activityRecordsRef.current = sa.records;
      setActivityRecords(sa.records);

      activityRulesRef.current = sa.rules;
      activityRulesAtRef.current = sa.rulesAt;
      setActivityRules(sa.rules);
      await dbSetMeta("studyActivityRules", sa.rules);
      await dbSetMeta("studyActivityRulesAt", sa.rulesAt);

      activityTombstonesRef.current = sa.deleted;
      await dbSetMeta("studyActivityTombstones", sa.deleted);
    }

    /* Tombstones + reset marker */
    tombstonesRef.current = merged.deleted;
    setTombstones(merged.deleted);
    await dbSetMeta("syncTombstones", merged.deleted);
    if (merged.resetAt !== resetAtRef.current) {
      resetAtRef.current = merged.resetAt;
      await dbSetMeta("syncResetAt", merged.resetAt);
    }

    /* Reconcile verified YouTube playback into original History sessions (idempotent, respects tombstones). */
    const ytUpserts = collectYouTubeSessionUpserts(
      activityRecordsRef.current,
      approvedVideosRef.current,
      sessionsRef.current,
      merged.deleted.sessions,
    );
    if (ytUpserts.length > 0) {
      await dbPutAll("sessions", ytUpserts);
      const upsertIds = new Set(ytUpserts.map((s) => s.id));
      const mergedSess = [...ytUpserts, ...sessionsRef.current.filter((s) => !upsertIds.has(s.id))].sort(
        (a, b) => b.startedAt - a.startedAt,
      );
      sessionsRef.current = mergedSess;
      setSessions(mergedSess);
    }
  }, []);

  /* ------------------------------ toasts -------------------------------- */
  const toastsRef = useRef<Toast[]>([]);
  toastsRef.current = toasts;

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => {
      const next = prev.filter((t) => t.id !== id);
      toastsRef.current = next;
      return next;
    });
  }, []);

  const toast = useCallback(
    (kind: Toast["kind"], msg: string) => {
      if (toastsRef.current.some((t) => t.kind === kind && t.msg === msg)) return;
      const id = toastId.current++;
      const next = [...toastsRef.current.slice(-3), { id, kind, msg }];
      toastsRef.current = next;
      setToasts(next);
      window.setTimeout(() => dismissToast(id), 4200);
    },
    [dismissToast],
  );

  /* ------------------------------ settings ------------------------------ */
  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      const at = Date.now();
      settingsRef.current = next;
      settingsAtRef.current = at;
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        /* private mode etc. */
      }
      dbSetMeta("settingsAt", at).catch(() => {});
      return next;
    });
  }, []);

  /* -------------------------------- theme -------------------------------- */
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = settings.theme === "dark" || (settings.theme === "system" && mq.matches);
      document.documentElement.classList.toggle("dark", dark);
      setThemeDark(dark);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [settings.theme]);

  /* ------------------------------ boot load ------------------------------ */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cats = await ensureCategories();
        const [
          sess,
          at,
          taskRows,
          gardenRow,
          logRows,
          goalRaw,
          pomoRaw,
          streakRaw,
          tombRaw,
          resetRaw,
          goalAtRaw,
          pomoAtRaw,
          settingsAtRaw,
          lastSyncRaw,
          lastSyncHashRaw,
          saSourcesRaw,
          saVideosRaw,
          saRecordsRaw,
          saRulesRaw,
          saRulesAtRaw,
          saTombRaw,
        ] = await Promise.all([
          dbAll<Session>("sessions"),
          dbGetMeta<ActiveTimer>("activeTimer"),
          dbAll<Task>("tasks"),
          dbGet<GardenState>("garden", "garden"),
          dbAll<PomodoroLog>("pomodoro"),
          dbGetMeta<GoalConfig>("goalConfig"),
          dbGetMeta<PomodoroConfig>("pomodoroConfig"),
          dbGetMeta<StreakRecord>("streakRecord"),
          dbGetMeta<unknown>("syncTombstones"),
          dbGetMeta<number>("syncResetAt"),
          dbGetMeta<number>("goalConfigAt"),
          dbGetMeta<number>("pomodoroConfigAt"),
          dbGetMeta<number>("settingsAt"),
          dbGetMeta<number>("syncLastAt"),
          dbGetMeta<string>("syncLastHash"),
          dbAll<StudySource>("studySources"),
          dbAll<ApprovedVideo>("approvedVideos"),
          dbAll<ActivityRecord>("activityRecords"),
          dbGetMeta<ActivityRules>("studyActivityRules"),
          dbGetMeta<number>("studyActivityRulesAt"),
          dbGetMeta<StudyActivityTombstones>("studyActivityTombstones"),
        ]);
        sess.sort((a, b) => b.startedAt - a.startedAt);
        const g = gardenRow ?? defaultGarden();
        if (!gardenRow) void dbPut("garden", g);
        const logs = [...logRows].sort((a, b) => a.startedAt - b.startedAt);
        const taskList = [...taskRows].sort((a, b) => b.updatedAt - a.updatedAt);
        const goal = normalizeGoalConfig(goalRaw);
        const pomo = normalizePomodoroConfig(pomoRaw);
        const tomb = normalizeTombstones(tombRaw);
        const resetAt = Number(resetRaw) || 0;
        const goalAt = Number(goalAtRaw) || 0;
        const pomoAt = Number(pomoAtRaw) || 0;
        const settingsAt = Number(settingsAtRaw) || 0;
        let loadedSources = saSourcesRaw.length > 0 ? [...saSourcesRaw].sort((a, b) => a.createdAt - b.createdAt) : defaultStudySources();
        if (saSourcesRaw.length === 0) void dbPutAll("studySources", loadedSources);
        const loadedVideos = [...saVideosRaw].sort((a, b) => b.updatedAt - a.updatedAt);
        const loadedRecords = [...saRecordsRaw].sort((a, b) => b.startedAt - a.startedAt);
        const ytBootUpserts = collectYouTubeSessionUpserts(loadedRecords, loadedVideos, sess, tomb.sessions);
        if (ytBootUpserts.length > 0) {
          void dbPutAll("sessions", ytBootUpserts);
          const upsertIds = new Set(ytBootUpserts.map((s) => s.id));
          sess.splice(
            0,
            sess.length,
            ...[...ytBootUpserts, ...sess.filter((s) => !upsertIds.has(s.id))].sort(
              (a, b) => b.startedAt - a.startedAt,
            ),
          );
        }
        const loadedRules = normalizeActivityRules(saRulesRaw);
        const loadedRulesAt = Number(saRulesAtRaw) || 0;
        const loadedSaTomb: StudyActivityTombstones =
          saTombRaw && typeof saTombRaw === "object"
            ? {
                sources: saTombRaw.sources ?? {},
                videos: saTombRaw.videos ?? {},
                records: saTombRaw.records ?? {},
              }
            : emptyStudyActivityTombstones();
        if (!alive) return;

        /* Update refs first so buildSnapshot() reflects the loaded state. */
        categoriesRef.current = cats;
        sessionsRef.current = sess;
        tasksRef.current = taskList;
        gardenRef.current = g;
        pomodoroLogsRef.current = logs;
        goalConfigRef.current = goal;
        pomodoroConfigRef.current = pomo;
        streakRef.current = streakRaw ?? null;
        tombstonesRef.current = tomb;
        resetAtRef.current = resetAt;
        goalConfigAtRef.current = goalAt;
        pomodoroConfigAtRef.current = pomoAt;
        settingsAtRef.current = settingsAt;
        studySourcesRef.current = loadedSources;
        approvedVideosRef.current = loadedVideos;
        activityRecordsRef.current = loadedRecords;
        activityRulesRef.current = loadedRules;
        activityRulesAtRef.current = loadedRulesAt;
        activityTombstonesRef.current = loadedSaTomb;

        setCategories(cats);
        setSessions(sess);
        setTasks(taskList);
        setGarden(g);
        setPomodoroLogs(logs);
        setGoalConfig(goal);
        setPomodoroConfig(pomo);
        setStreakRecord(streakRaw ?? null);
        setTombstones(tomb);
        setStudySources(loadedSources);
        setApprovedVideos(loadedVideos);
        setActivityRecords(loadedRecords);
        setActivityRules(loadedRules);
        const bootHash = canonicalSnapshotHash(buildSnapshot());
        const savedSyncHash = typeof lastSyncHashRaw === "string" ? lastSyncHashRaw : null;
        const savedSyncAt = typeof lastSyncRaw === "number" ? lastSyncRaw : null;
        const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
        const hasPending = savedSyncHash !== null && savedSyncHash !== bootHash;
        lastSyncedHashRef.current = savedSyncHash;
        setSyncStatus({
          state: isOffline ? "offline" : savedSyncAt && !hasPending ? "synced" : "connected",
          syncing: false,
          lastSyncAt: savedSyncAt,
          error: null,
          errorCode: null,
          pendingCount: hasPending ? 1 : 0,
        });

        if (at && (at.status === "running" || at.status === "paused") && at.startedAt > 0) {
          setActiveTimer({
            ...at,
            laps: Array.isArray(at.laps) ? at.laps : [],
            ...(at.pomodoro && typeof at.pomodoro.phase === "string" ? {} : { pomodoro: undefined }),
          });
        }

        /* Offer to move pre-login local data into this empty account. */
        if (userId) {
          const userHasData =
            sess.length > 0 ||
            taskList.length > 0 ||
            g.plants.length > 0 ||
            cats.some((c) => c.isCustom) ||
            logs.length > 0;
          if (!userHasData) {
            const summary = await readGuestSummary();
            if (alive && summary.hasData) setGuestLocal(summary);
          }
        }
      } catch {
        if (alive) toast("error", "Couldn't open the local database — data may not persist.");
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----------------------------- cloud sync ------------------------------ */
  const addTombstone = useCallback((kind: keyof SyncTombstones, id: string) => {
    const ts = Date.now();
    setTombstones((prev) => {
      const next: SyncTombstones = {
        ...prev,
        [kind]: { ...prev[kind], [id]: Math.max(prev[kind][id] ?? 0, ts) },
      };
      tombstonesRef.current = next;
      dbSetMeta("syncTombstones", next).catch(() => {});
      return next;
    });
  }, []);

  const performSync = useCallback(
    async (opts: { force?: boolean; manual?: boolean; includeLegacy?: boolean } = {}): Promise<boolean> => {
      if (!syncAvailable || !userId) return false;
      if (!mountedRef.current) return false;
      if (syncInFlightRef.current) {
        syncAgainRef.current = true;
        return true;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setSyncStatus((s) => ({
          ...s,
          state: "offline",
          syncing: false,
          error: "Offline — changes are saved locally and will sync when you reconnect.",
          errorCode: "offline",
        }));
        if (opts.manual) toast("warn", "You're offline — changes are queued and will sync when you reconnect.");
        return false;
      }
      syncInFlightRef.current = true;
      setSyncStatus((s) => ({
        ...s,
        state: "syncing",
        syncing: true,
        error: null,
        errorCode: null,
      }));
      try {
        const local0 = buildSnapshot();
        const local0Hash = canonicalSnapshotHash(local0);
        const res = await syncWithCloud(userId, local0, {
          force: opts.force,
          includeLegacy: opts.includeLegacy,
        });
        if (!mountedRef.current) return false;
        if (!res.ok) {
          const code = res.errorCode ?? "unknown";
          const nextState: SyncStateKind =
            code === "offline" ? "offline" : code === "auth_expired" ? "auth_expired" : "error";
          setSyncStatus((s) => ({
            ...s,
            state: nextState,
            syncing: false,
            error: res.error ?? "Sync failed.",
            errorCode: code,
          }));
          if (opts.manual) toast(code === "offline" ? "warn" : "error", res.error ?? "Sync failed.");
          return false;
        }
        /* Re-check if the user changed anything locally while the sync was in flight. */
        const localNow = buildSnapshot();
        const localChangedDuringFlight = canonicalSnapshotHash(localNow) !== local0Hash;
        const finalSnap = opts.force ? res.snapshot : localChangedDuringFlight ? mergeSnapshots(localNow, res.snapshot) : res.snapshot;
        const shouldApplyLocal =
          opts.force || canonicalSnapshotHash(finalSnap) !== canonicalSnapshotHash(localNow);
        if (shouldApplyLocal) {
          await applySnapshot(finalSnap);
        }
        if (!mountedRef.current) return false;
        const lastSyncAt = Date.now();
        const syncedSnap = buildSnapshot();
        const syncedHash = canonicalSnapshotHash(syncedSnap);
        lastSyncedHashRef.current = syncedHash;
        lastSyncedSnapRef.current = syncedSnap;
        const pendingAfter = localChangedDuringFlight ? countSnapshotDiff(syncedSnap, localNow) || 1 : 0;
        await Promise.all([
          dbSetMeta("syncLastAt", lastSyncAt),
          dbSetMeta("syncLastHash", syncedHash),
        ]);
        setSyncStatus({
          state: localChangedDuringFlight ? "connected" : "synced",
          syncing: false,
          lastSyncAt,
          error: null,
          errorCode: null,
          pendingCount: pendingAfter,
        });
        if (localChangedDuringFlight && !opts.force) {
          syncAgainRef.current = true;
        }
        /* Only toast on explicit manual Sync Now — never spam on background syncs. */
        if (opts.manual) {
          if (res.diffCount > 0) {
            toast(
              "success",
              `Synced · ${res.diffCount} change${res.diffCount === 1 ? "" : "s"} updated from cloud.`,
            );
          } else if (res.pushed) {
            toast("success", "Synced · local changes uploaded.");
          } else {
            toast("info", "Already up to date.");
          }
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Sync failed.";
        if (mountedRef.current) {
          setSyncStatus((s) => ({
            ...s,
            state: "error",
            syncing: false,
            error: msg,
            errorCode: "unknown",
          }));
          if (opts.manual) toast("error", msg);
        }
        return false;
      } finally {
        syncInFlightRef.current = false;
        if (syncAgainRef.current && mountedRef.current) {
          syncAgainRef.current = false;
          window.setTimeout(() => {
            void performSyncRef.current();
          }, 600);
        }
      }
    },
    [applySnapshot, buildSnapshot, syncAvailable, toast, userId],
  );

  performSyncRef.current = performSync;

  const syncNow = useCallback(
    () => performSync({ manual: true, includeLegacy: true }),
    [performSync],
  );

  const moveGuestDataIntoAccount = useCallback(async (): Promise<boolean> => {
    if (!syncAvailable || !userId) return false;
    try {
      await adoptGuestData();
      setGuestLocal(null);
      window.location.reload();
      return true;
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "Couldn't move local data into your account.");
      return false;
    }
  }, [syncAvailable, toast, userId]);

  const dismissGuestLocal = useCallback(() => setGuestLocal(null), []);

  /* Initial sync after boot (signed-in + configured only). Backfills any
     pre-migration rows from legacy normalized tables across all pages once. */
  useEffect(() => {
    if (!ready || !syncAvailable || initialSyncDoneRef.current) return;
    initialSyncDoneRef.current = true;
    void performSyncRef.current({ includeLegacy: true });
  }, [ready, syncAvailable]);

  /* Push local changes (debounced) — skipped when nothing changed since last sync. */
  useEffect(() => {
    if (!ready || !syncAvailable || !initialSyncDoneRef.current) return;
    const curSnap = buildSnapshot();
    const hash = canonicalSnapshotHash(curSnap);
    if (lastSyncedHashRef.current === hash) {
      setSyncStatus((s) =>
        s.pendingCount === 0 ? s : { ...s, pendingCount: 0, state: s.syncing ? "syncing" : s.lastSyncAt ? "synced" : "connected" },
      );
      return;
    }
    const diffCount = lastSyncedSnapRef.current ? countSnapshotDiff(lastSyncedSnapRef.current, curSnap) : 1;
    setSyncStatus((s) =>
      s.syncing || s.errorCode === "auth_expired"
        ? s
        : {
            ...s,
            pendingCount: Math.max(1, diffCount),
            state: typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : s.state === "synced" ? "connected" : s.state,
          },
    );
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const id = window.setTimeout(() => {
      if (!mountedRef.current) return;
      if (canonicalSnapshotHash(buildSnapshot()) === lastSyncedHashRef.current) return;
      void performSyncRef.current();
    }, 1500);
    return () => window.clearTimeout(id);
  }, [
    ready,
    syncAvailable,
    buildSnapshot,
    sessions,
    tasks,
    categories,
    garden,
    goalConfig,
    pomodoroConfig,
    pomodoroLogs,
    streakRecord,
    settings,
    studySources,
    approvedVideos,
    activityRecords,
    activityRules,
    tombstones,
  ]);

  /* Catch up when connectivity returns or tab becomes visible again (throttled). */
  useEffect(() => {
    if (!ready || !syncAvailable) return;
    const onOffline = () => {
      setSyncStatus((s) => ({
        ...s,
        state: "offline",
        syncing: false,
        error: "Offline — changes are saved locally and will sync when you reconnect.",
        errorCode: "offline",
      }));
    };
    const onOnline = () => {
      void performSyncRef.current();
    };
    let lastVisSync = 0;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastVisSync < 15_000) return;
      lastVisSync = now;
      void performSyncRef.current();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready, syncAvailable]);

  /* ------------------------- live goal clock ----------------------------- */
  const lastTzRef = useRef<string | null>(null);
  const lastDayKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    const readTz = () => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        return null;
      }
    };
    const keyOf = (ts: number) => {
      const d = new Date(ts);
      return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    };
    const syncClock = (force = false) => {
      const now = Date.now();
      const tz = readTz();
      const dk = keyOf(now);
      const changed = force || dk !== lastDayKeyRef.current || tz !== lastTzRef.current;
      lastTzRef.current = tz;
      lastDayKeyRef.current = dk;
      if (changed) setClockTick(now);
    };
    syncClock(true);

    /* Schedule an exact midnight wake-up so a new day recalculates immediately. */
    let midnightTimer: number | null = null;
    const scheduleMidnight = () => {
      if (midnightTimer != null) window.clearTimeout(midnightTimer);
      const d = new Date();
      d.setHours(24, 0, 1, 0);
      const delay = Math.max(1_000, Math.min(d.getTime() - Date.now(), 25 * 3_600_000));
      midnightTimer = window.setTimeout(() => {
        syncClock(true);
        scheduleMidnight();
      }, delay);
    };
    scheduleMidnight();

    const id = window.setInterval(() => syncClock(false), 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") {
        syncClock(false);
        scheduleMidnight();
      }
    };
    const onFocus = () => syncClock(false);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    return () => {
      if (midnightTimer != null) window.clearTimeout(midnightTimer);
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [ready]);

  const goalTimeline = useMemo(
    () => buildGoalTimeline(sessions, goalConfig, clockTick),
    [sessions, goalConfig, clockTick],
  );

  /* Plants planted with "lock goal" hold the goal settings until maturity. */
  const goalLock = useMemo(() => goalLockInfo(garden), [garden]);

  const pomodoroStatsToday = useMemo(
    () => pomodoroStatsForDay(sessions, pomodoroLogs, clockTick),
    [sessions, pomodoroLogs, clockTick],
  );

  /* --------------------------- completion sound --------------------------- */
  /* Unlock audio on the first user gesture so a later background chime is allowed. */
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true, capture: true });
    window.addEventListener("keydown", unlock, { once: true, capture: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, []);

  /* Pre-schedule the chime on the audio clock for running countdowns (and
     Pomodoro phases). Reschedules on resume and cancels on pause/stop. */
  useEffect(() => {
    const t = activeTimer;
    if (!t || t.timerType !== "countdown" || t.status !== "running" || t.resumeAt == null) {
      cancelCompletion();
      return;
    }
    const allowed = settings.timerSound && (t.pomodoro ? pomodoroConfig.sound : true);
    if (!allowed) {
      cancelCompletion();
      return;
    }
    const remaining = Math.max(0, t.countdownMs - getElapsed(t, Date.now()));
    scheduleCompletion(chimeKindForTimer(t), remaining);
  }, [activeTimer, settings.timerSound, pomodoroConfig.sound]);

  /* Stop any scheduled/looping audio when the provider unmounts (sign-out, etc.). */
  useEffect(() => () => cancelCompletion(), []);

  /* --------------------------- timer tick engine ------------------------- */
  const finishCountdownRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!activeTimer) return;
    let lastPersist = Date.now();
    /* This loop only detects countdown completion and keeps the persisted
       state fresh — it deliberately does NOT setState, so the app tree does
       not re-render on every tick. Views animate via their own useNow(). */
    const tick = () => {
      const now = Date.now();
      const t = timerRef.current;
      if (!t) return;
      if (t.status === "running") {
        if (now - lastPersist > 15_000) {
          lastPersist = now;
          dbSetMeta("activeTimer", t).catch(() => {});
        }
        if (t.timerType === "countdown" && getElapsed(t, now) >= t.countdownMs) {
          finishCountdownRef.current();
        }
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    const onVis = () => tick(); // re-sync instantly when the tab wakes
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [activeTimer]);

  /* ----------------------- cross-tab timer sync -------------------------- */
  const tabIdRef = useRef<string>(uid());
  const timerChannelRef = useRef<BroadcastChannel | null>(null);
  const scopeKey = userId ?? "guest";

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(TIMER_CHANNEL_NAME);
      timerChannelRef.current = ch;
      ch.onmessage = (ev: MessageEvent<TimerSyncMessage>) => {
        const msg = ev.data;
        if (!msg || msg.sender === tabIdRef.current || msg.scope !== scopeKey) return;
        const incoming = msg.timer;
        if (incoming && (incoming.status === "running" || incoming.status === "paused") && incoming.startedAt > 0) {
          timerRef.current = incoming;
          setActiveTimer(incoming);
        } else {
          timerRef.current = null;
          setActiveTimer(null);
        }
      };
    } catch {
      /* BroadcastChannel unavailable */
    }
    return () => {
      timerChannelRef.current = null;
      try {
        ch?.close();
      } catch {
        /* ignore */
      }
    };
  }, [scopeKey]);

  /* Fallback: re-check IndexedDB activeTimer when a tab regains focus. */
  useEffect(() => {
    if (!ready) return;
    const syncFromDb = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const stored = await dbGetMeta<ActiveTimer>("activeTimer");
        const cur = timerRef.current;
        if (!stored && cur) {
          timerRef.current = null;
          setActiveTimer(null);
        } else if (
          stored &&
          (stored.status === "running" || stored.status === "paused") &&
          stored.startedAt > 0 &&
          (!cur ||
            cur.startedAt !== stored.startedAt ||
            cur.status !== stored.status ||
            cur.accumulatedMs !== stored.accumulatedMs ||
            cur.laps.length !== (Array.isArray(stored.laps) ? stored.laps.length : 0))
        ) {
          const normalized = { ...stored, laps: Array.isArray(stored.laps) ? stored.laps : [] };
          timerRef.current = normalized;
          setActiveTimer(normalized);
        }
      } catch {
        /* ignore */
      }
    };
    document.addEventListener("visibilitychange", syncFromDb);
    return () => document.removeEventListener("visibilitychange", syncFromDb);
  }, [ready]);

  /* ----------------------- timer actions (persisted) ---------------------- */
  const persistTimer = useCallback(
    (t: ActiveTimer | null) => {
      setActiveTimer(t);
      timerRef.current = t;
      if (t) dbSetMeta("activeTimer", t).catch(() => {});
      else dbDeleteMeta("activeTimer").catch(() => {});
      try {
        timerChannelRef.current?.postMessage({
          sender: tabIdRef.current,
          scope: scopeKey,
          timer: t,
        } satisfies TimerSyncMessage);
      } catch {
        /* ignore */
      }
    },
    [scopeKey],
  );

  const beginTimer = useCallback(
    (t: ActiveTimer, message: string): boolean => {
      if (timerRef.current) {
        toast("error", "A timer is already running — finish or cancel it first.");
        return false;
      }
      unlockAudio(); // this call happens inside a click/key gesture
      persistTimer(t);
      setTimesUp(null);
      setPomodoroReady(null);
      toast("success", message);
      return true;
    },
    [persistTimer, toast],
  );

  const startTimer = useCallback(
    (form: StartForm): boolean => {
      const category = cleanText(form.category);
      if (!category) {
        toast("error", "Pick a subject or category before starting.");
        return false;
      }
      if (form.timerType === "countdown" && (!Number.isFinite(form.countdownMs) || form.countdownMs <= 0)) {
        toast("error", "Set a countdown longer than zero.");
        return false;
      }
      const now = Date.now();
      const t: ActiveTimer = {
        mode: form.mode,
        category,
        topic: cleanText(form.topic),
        task: cleanText(form.task),
        timerType: form.timerType,
        startedAt: now,
        resumeAt: now,
        accumulatedMs: 0,
        pausedAt: null,
        countdownMs: form.timerType === "countdown" ? Math.round(form.countdownMs) : 0,
        status: "running",
        laps: [],
        ...(form.taskId ? { taskId: form.taskId } : {}),
      };
      return beginTimer(t, `Tracking started · ${category}`);
    },
    [beginTimer, toast],
  );

  /**
   * Continue an existing session from history.
   * Creates a new ActiveTimer with accumulatedMs = session.duration so the
   * timer resumes from the previous active time. The timer stores
   * continuesSessionId so Stop&Save updates the original session (adds a
   * segment) instead of creating a duplicate.
   */
  const continueSession = useCallback(
    (session: Session): boolean => {
      const now = Date.now();
      const t: ActiveTimer = {
        mode: session.mode,
        category: session.category,
        topic: session.topic,
        task: session.task,
        timerType: "stopwatch",
        startedAt: now,
        resumeAt: now,
        accumulatedMs: 0,
        pausedAt: null,
        countdownMs: 0,
        status: "running",
        laps: [],
        continuesSessionId: session.id,
        ...(session.taskId ? { taskId: session.taskId } : {}),
      };
      return beginTimer(t, `Continuing · ${session.category} · from ${fmtDur(session.duration)}`);
    },
    [beginTimer],
  );

  /* ------------------------- task helpers (refs) -------------------------- */
  const replaceTask = useCallback((task: Task) => {
    const prev = tasksRef.current;
    const exists = prev.some((t) => t.id === task.id);
    const next = exists ? prev.map((t) => (t.id === task.id ? task : t)) : [task, ...prev];
    tasksRef.current = next;
    setTasks(next);
  }, []);

  const persistTask = useCallback(
    (task: Task) => {
      replaceTask(task);
      dbPut("tasks", task).catch(() => toast("error", "Task saved in memory, but the local write failed."));
    },
    [replaceTask, toast],
  );

  const appendTaskEvent = useCallback(
    (taskId: string, event: TaskActivity) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      persistTask(appendActivity(task, event));
    },
    [persistTask],
  );

  const applySessionToTask = useCallback(
    (session: Session) => {
      if (!session.taskId) return;
      const task = tasksRef.current.find((t) => t.id === session.taskId);
      if (!task) return;
      persistTask(syncTaskFocus(task, session));
    },
    [persistTask],
  );

  const removeSessionFromTasks = useCallback(
    (sessionId: string) => {
      const affected = tasksRef.current.filter((t) =>
        t.activity.some((a) => a.type === "focus" && a.sessionId === sessionId),
      );
      for (const task of affected) {
        persistTask(removeSessionFocus(task, sessionId));
      }
    },
    [persistTask],
  );

  /* ------------------------------ pomodoro -------------------------------- */
  const appendPomodoroLog = useCallback((log: PomodoroLog) => {
    setPomodoroLogs((prev) => [...prev, log].slice(-3000));
    dbPut("pomodoro", log).catch(() => {});
  }, []);

  const notify = useCallback((title: string, body: string) => {
    try {
      if (!pomodoroConfigRef.current.notifications) return;
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      new Notification(title, { body });
    } catch {
      /* notifications are a nicety */
    }
  }, []);

  const beginPomodoroPhase = useCallback(
    (phase: PomodoroPhase, cycle: number, taskId?: string): boolean => {
      if (timerRef.current) {
        toast("error", "A timer is already running — finish or cancel it first.");
        return false;
      }
      const task = taskId ? tasksRef.current.find((t) => t.id === taskId) : undefined;
      const now = Date.now();
      const durationMs = phaseDuration(pomodoroConfigRef.current, phase);
      const t: ActiveTimer = {
        mode: phase === "focus" ? "study" : "other",
        category: phase === "focus" ? task?.subject ?? "Pomodoro" : "Break",
        topic: phase === "focus" ? task?.chapter ?? "Focus" : phaseLabel(phase),
        task: phase === "focus" ? task?.title ?? "Pomodoro focus" : "Recovery break",
        timerType: "countdown",
        startedAt: now,
        resumeAt: now,
        accumulatedMs: 0,
        pausedAt: null,
        countdownMs: durationMs,
        status: "running",
        laps: [],
        pomodoro: { phase, cycle, ...(taskId ? { taskId } : {}) },
        ...(taskId ? { taskId } : {}),
      };
      const ok = beginTimer(
        t,
        `${phaseLabel(phase)} started · ${fmtDur(durationMs)}${task ? ` · ${task.title}` : ""}`,
      );
      if (ok && phase === "focus" && task) {
        persistTask(startTaskState(task, now));
      }
      return ok;
    },
    [beginTimer, persistTask, toast],
  );

  const startPomodoro = useCallback(
    (taskId?: string): boolean => beginPomodoroPhase("focus", 1, taskId),
    [beginPomodoroPhase],
  );

  const startReadyPomodoroPhase = useCallback(() => {
    const readyPhase = pomodoroReady;
    if (!readyPhase) return;
    setPomodoroReady(null);
    beginPomodoroPhase(readyPhase.phase, readyPhase.cycle, readyPhase.taskId);
  }, [beginPomodoroPhase, pomodoroReady]);

  const dismissPomodoroReady = useCallback(() => setPomodoroReady(null), []);

  /* ------------------------------ task CRUD ------------------------------- */
  const createTask = useCallback(
    async (input: TaskInput): Promise<Task> => {
      const task = makeTask(input);
      persistTask(task);
      toast("success", `Task created · ${task.title}`);
      return task;
    },
    [persistTask, toast],
  );

  const updateTask = useCallback(
    async (id: string, patch: TaskPatch) => {
      const task = tasksRef.current.find((t) => t.id === id);
      if (!task) return;
      const now = Date.now();
      const next: Task = { ...task, ...patch, updatedAt: now };
      if (patch.title != null) next.title = cleanText(patch.title) || task.title;
      if (patch.description != null) next.description = cleanText(patch.description);
      if (patch.subject != null) next.subject = cleanText(patch.subject) || task.subject;
      if (patch.chapter != null) next.chapter = cleanText(patch.chapter) || task.chapter;
      if (patch.topic != null) next.topic = cleanText(patch.topic) || undefined;
      if (patch.notes != null) next.notes = cleanText(patch.notes);
      if (patch.tags != null) next.tags = patch.tags.map((t) => cleanText(t)).filter(Boolean).slice(0, 12);

      let out = next;
      const editedFields: string[] = [];
      if (patch.scheduledAt !== undefined && patch.scheduledAt !== task.scheduledAt) {
        out = appendActivity(out, activity("scheduled", "Schedule updated", {
          at: now,
          detail: patch.scheduledAt ? new Date(patch.scheduledAt).toLocaleString() : "Unscheduled",
        }));
      }
      if (patch.deadlineAt !== undefined && patch.deadlineAt !== task.deadlineAt) {
        out = appendActivity(out, activity("deadline", "Deadline updated", {
          at: now,
          detail: patch.deadlineAt ? new Date(patch.deadlineAt).toLocaleString() : "No deadline",
        }));
      }
      const comparable: Array<keyof TaskPatch> = [
        "title",
        "description",
        "subject",
        "chapter",
        "topic",
        "estimatedMs",
        "priority",
        "reminderAt",
        "notes",
        "tags",
      ];
      for (const key of comparable) {
        if (patch[key] === undefined) continue;
        const before = JSON.stringify(task[key] ?? null);
        const after = JSON.stringify(out[key] ?? null);
        if (before !== after) editedFields.push(key);
      }
      if (editedFields.length > 0) {
        out = appendActivity(out, activity("edited", "Task edited", {
          at: now,
          detail: editedFields.join(", "),
        }));
      }
      persistTask(out);
    },
    [persistTask],
  );

  const deleteTask = useCallback(
    async (id: string) => {
      const task = tasksRef.current.find((t) => t.id === id);
      tasksRef.current = tasksRef.current.filter((t) => t.id !== id);
      setTasks(tasksRef.current);
      await dbDelete("tasks", id);
      addTombstone("tasks", id);
      toast("info", `Task deleted${task ? ` · ${task.title}` : ""}. Its activity history is removed with it.`);
    },
    [addTombstone, toast],
  );

  const setTaskStatus = useCallback(
    async (id: string, action: TaskStatusAction) => {
      const task = tasksRef.current.find((t) => t.id === id);
      if (!task) return;
      const now = Date.now();
      let next = task;
      if (action === "start") next = startTaskState(task, now);
      if (action === "pause") next = pauseTaskState(task, now);
      if (action === "resume") next = resumeTaskState(task, now);
      if (action === "complete") next = completeTaskState(task, now);
      if (action === "reopen") next = reopenTaskState(task, now);
      if (next !== task) persistTask(next);
    },
    [persistTask],
  );

  const toggleSubtask = useCallback(
    async (taskId: string, subtaskId: string) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      persistTask(toggleSubtaskState(task, subtaskId));
    },
    [persistTask],
  );

  const addSubtask = useCallback(
    async (taskId: string, title: string) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      const next = addSubtaskState(task, title);
      if (next !== task) persistTask(next);
    },
    [persistTask],
  );

  const editSubtask = useCallback(
    async (taskId: string, subtaskId: string, patch: Partial<Pick<Subtask, "title" | "notes">>) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      persistTask(updateSubtaskState(task, subtaskId, patch));
    },
    [persistTask],
  );

  const deleteSubtask = useCallback(
    async (taskId: string, subtaskId: string) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      persistTask(deleteSubtaskState(task, subtaskId));
    },
    [persistTask],
  );

  const moveSubtask = useCallback(
    async (taskId: string, subtaskId: string, direction: -1 | 1) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      persistTask(moveSubtaskState(task, subtaskId, direction));
    },
    [persistTask],
  );

  const startTask = useCallback(
    (taskId: string): boolean => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return false;
      if (timerRef.current) {
        toast("error", "A timer is already running — finish or cancel it first.");
        return false;
      }
      const ok = startTimer({
        mode: "study",
        category: task.subject,
        topic: task.chapter,
        task: task.title,
        timerType: "stopwatch",
        countdownMs: 0,
        taskId: task.id,
      });
      if (ok) persistTask(startTaskState(task, Date.now()));
      return ok;
    },
    [persistTask, startTimer, toast],
  );

  /* ------------------------------- garden --------------------------------- */
  const persistGarden = useCallback(
    (next: GardenState) => {
      gardenRef.current = next;
      setGarden(next);
      dbPut("garden", next).catch(() => toast("error", "Garden saved in memory, but the local write failed."));
    },
    [toast],
  );

  const plant = useCallback(
    (speciesId: string, x: number, z: number, lockGoal = false) => {
      const result = plantSpeciesState(gardenRef.current, speciesId, x, z, Date.now(), lockGoal);
      if (!result.plant) {
        toast("warn", result.reason ?? "That plant can't be placed here.");
        return { ok: false, reason: result.reason };
      }
      persistGarden(result.garden);
      toast(
        "success",
        lockGoal
          ? `${result.plant.name} planted — goal settings are locked until it matures.`
          : `${result.plant.name} planted — it grows with every completed goal day.`,
      );
      return { ok: true, plant: result.plant };
    },
    [persistGarden, toast],
  );

  const removePlant = useCallback(
    async (plantId: string) => {
      const current = gardenRef.current;
      const target = current.plants.find((p) => p.id === plantId);
      const next = removePlantState(current, plantId);
      persistGarden(next);
      addTombstone("plants", plantId);
      const unlockedByRemoval = goalLockInfo(current).locked && !goalLockInfo(next).locked;
      toast(
        "info",
        unlockedByRemoval
          ? `${target?.name ?? "Plant"} removed. Goal settings are unlocked again.`
          : `${target?.name ?? "Plant"} removed. Earned growth credits are kept.`,
      );
    },
    [addTombstone, persistGarden, toast],
  );

  const movePlant = useCallback(
    async (plantId: string, x: number, z: number) => {
      persistGarden(movePlantState(gardenRef.current, plantId, x, z));
    },
    [persistGarden],
  );

  const updateGardenSettings = useCallback(
    (patch: Partial<GardenSettings>) => {
      persistGarden(updateGardenSettingsState(gardenRef.current, patch));
    },
    [persistGarden],
  );

  /* --------------------- growth reconciliation (once) --------------------- */
  const reconcileLock = useRef(false);
  useEffect(() => {
    if (!ready || reconcileLock.current) return;
    if (goalTimeline.growthBlocked) return;
    const earned = goalTimeline.creditsEarned;
    const current = gardenRef.current;
    if (earned <= current.creditsApplied) return;
    reconcileLock.current = true;
    try {
      const result = reconcileGarden(
        current,
        earned,
        goalTimeline.completeDayKeys,
        Date.now(),
      );
      if (result.applied > 0 || result.newlyUnlocked.length > 0) {
        const wasLocked = goalLockInfo(current).locked;
        persistGarden(result.garden);
        if (wasLocked && !goalLockInfo(result.garden).locked) {
          toast("info", "Plant matured — goal settings are unlocked again.");
        }
        if (result.newEvents.length > 0) {
          void dbPutAll("growthEvents", result.newEvents);
        }
        if (result.applied > 0) {
          const lastToast = Number(localStorage.getItem(GROWTH_TOAST_KEY) ?? 0);
          if (Date.now() - lastToast > 60_000) {
            try {
              localStorage.setItem(GROWTH_TOAST_KEY, String(Date.now()));
            } catch {
              /* ignore */
            }
            toast(
              "success",
              `Garden grew · +${result.applied} virtual month${result.applied === 1 ? "" : "s"}${
                result.garden.plants.length > 0
                  ? ` across ${result.garden.plants.length} plant${result.garden.plants.length === 1 ? "" : "s"}`
                  : ""
              }.`,
            );
          }
        }
        if (result.newlyUnlocked.length > 0) {
          toast("info", `New species unlocked · ${result.newlyUnlocked.map((s) => s.name).join(", ")}`);
        }
      }
    } finally {
      reconcileLock.current = false;
    }
  }, [
    ready,
    goalTimeline.creditsEarned,
    goalTimeline.growthBlocked,
    goalTimeline.completeDayKeys,
    persistGarden,
    toast,
  ]);

  /* --------------------------- streak record ------------------------------ */
  const longestRecorded = streakRecord?.longest ?? 0;
  useEffect(() => {
    if (!ready) return;
    const longest = goalTimeline.streak.longest;
    if (longest > longestRecorded) {
      const next = { longest, achievedAt: Date.now() };
      setStreakRecord(next);
      dbSetMeta("streakRecord", next).catch(() => {});
    }
  }, [ready, goalTimeline.streak.longest, longestRecorded]);

  /* ------------------------- goal / pomodoro config ----------------------- */
  const updateGoalConfig = useCallback(
    (patch: Partial<GoalConfig>) => {
      const lock = goalLockInfo(gardenRef.current);
      if (lock.locked) {
        const keeper = lock.keepers[0];
        toast(
          "warn",
          `Goal is locked until ${keeper.name} matures (${keeper.remainingMonths} virtual month${keeper.remainingMonths === 1 ? "" : "s"} left).`,
        );
        return;
      }
      setGoalConfig((prev) => {
        const next = normalizeGoalConfig({ ...prev, ...patch });
        const at = Date.now();
        goalConfigRef.current = next;
        goalConfigAtRef.current = at;
        dbSetMeta("goalConfig", next).catch(() => {});
        dbSetMeta("goalConfigAt", at).catch(() => {});
        return next;
      });
    },
    [toast],
  );

  const updatePomodoroConfig = useCallback(
    (patch: Partial<PomodoroConfig>) => {
      setPomodoroConfig((prev) => {
        const next = normalizePomodoroConfig({ ...prev, ...patch });
        const at = Date.now();
        pomodoroConfigRef.current = next;
        pomodoroConfigAtRef.current = at;
        dbSetMeta("pomodoroConfig", next).catch(() => {});
        dbSetMeta("pomodoroConfigAt", at).catch(() => {});
        return next;
      });
      if (patch.notifications) {
        try {
          if (typeof Notification !== "undefined" && Notification.permission === "default") {
            void Notification.requestPermission();
          } else if (typeof Notification !== "undefined" && Notification.permission === "denied") {
            toast("warn", "Notifications are blocked in your browser settings.");
          }
        } catch {
          /* ignore */
        }
      }
    },
    [toast],
  );

  /* ------------------------------ timer controls -------------------------- */
  const pauseTimer = useCallback(() => {
    const t = timerRef.current;
    if (!t || t.status !== "running" || t.resumeAt == null) return;
    const now = Date.now();
    persistTimer({
      ...t,
      accumulatedMs: getElapsed(t, now),
      resumeAt: null,
      pausedAt: now,
      status: "paused",
    });
    if (t.taskId) appendTaskEvent(t.taskId, activity("paused", "Timer paused"));
    toast("info", "Timer paused — your time is safe.");
  }, [appendTaskEvent, persistTimer, toast]);

  const resumeTimer = useCallback(() => {
    const t = timerRef.current;
    if (!t || t.status !== "paused") return;
    unlockAudio();
    persistTimer({ ...t, resumeAt: Date.now(), pausedAt: null, status: "running" });
    if (t.taskId) appendTaskEvent(t.taskId, activity("resumed", "Timer resumed"));
    toast("info", "Resumed — keep going.");
  }, [appendTaskEvent, persistTimer, toast]);

  /**
   * Lap / split. Pure timestamp math:
   *   total       = accumulatedMs + (Date.now() - resumeAt)   (pauses excluded)
   *   lapDuration = total - previousLapTotal                  (first lap: total)
   * The lap list is persisted to IndexedDB immediately, so a refresh mid-run
   * never loses recorded laps.
   */
  const recordLap = useCallback(() => {
    const t = timerRef.current;
    if (!t || t.status !== "running" || t.resumeAt == null) return;
    const now = Date.now();
    const laps = Array.isArray(t.laps) ? t.laps : [];
    const total = getElapsed(t, now);
    const prevTotal = laps.length > 0 ? laps[laps.length - 1].totalElapsed : 0;
    const lap: Lap = {
      lapNumber: laps.length + 1,
      timestamp: now,
      lapDuration: Math.max(0, Math.round(total - prevTotal)),
      totalElapsed: Math.round(total),
      ...(t.timerType === "countdown"
        ? { remaining: Math.max(0, Math.round(t.countdownMs - total)) }
        : {}),
    };
    persistTimer({ ...t, laps: [...laps, lap] });
  }, [persistTimer]);

  const clearTimer = useCallback(() => {
    persistTimer(null);
  }, [persistTimer]);

  const buildSession = useCallback((t: ActiveTimer, endedAt: number, duration: number): Session => {
    const laps = Array.isArray(t.laps) ? t.laps : [];
    const segment: Segment = {
      startedAt: t.startedAt,
      endedAt,
      duration,
      pausedMs: Math.max(0, endedAt - t.startedAt - duration),
    };
    return {
      id: uid(),
      mode: t.mode,
      category: t.category,
      topic: t.topic,
      task: t.task,
      timerType: t.timerType,
      startedAt: t.startedAt,
      endedAt,
      duration,
      pausedMs: Math.max(0, endedAt - t.startedAt - duration),
      segments: [segment],
      ...(laps.length > 0 ? { laps: [...laps] } : {}),
      ...(t.taskId ? { taskId: t.taskId } : {}),
      ...(t.pomodoro?.phase === "focus" ? { pomodoro: true, pomodoroPhase: "focus" as const } : {}),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }, []);

  const stopAndSave = useCallback(async (): Promise<Session | null> => {
    const t = timerRef.current;
    if (!t) return null;
    const now = Date.now();
    const duration = Math.round(getElapsed(t, now));

    /* Breaks are logged, never saved as study sessions. */
    if (t.pomodoro && t.pomodoro.phase !== "focus") {
      clearTimer();
      appendPomodoroLog({
        id: uid(),
        phase: t.pomodoro.phase,
        cycle: t.pomodoro.cycle,
        startedAt: t.startedAt,
        endedAt: now,
        durationMs: Math.max(0, Math.min(duration, t.countdownMs)),
        ...(t.taskId ? { taskId: t.taskId } : {}),
      });
      toast("info", "Break ended — break time never counts as study.");
      return null;
    }

    clearTimer();
    if (duration < 1000) {
      toast("warn", "Session was under a second — nothing was saved.");
      return null;
    }

    if (t.continuesSessionId) {
      const existing = sessionsRef.current.find((s) => s.id === t.continuesSessionId);
      if (existing) {
        const segments = segmentsOf(existing);
        const newSegment: Segment = {
          startedAt: t.startedAt,
          endedAt: now,
          duration,
          pausedMs: Math.max(0, now - t.startedAt - duration),
        };
        const updated: Session = {
          ...existing,
          endedAt: now,
          duration: existing.duration + duration,
          pausedMs: existing.pausedMs + Math.max(0, now - t.startedAt - duration),
          segments: [...segments, newSegment],
          ...(t.laps.length > 0 || existing.laps
            ? {
                laps: [
                  ...(existing.laps || []),
                  ...t.laps.map((l, i) => ({
                    ...l,
                    lapNumber: (existing.laps?.length || 0) + i + 1,
                    totalElapsed: existing.duration + l.totalElapsed,
                  })),
                ],
              }
            : {}),
          ...(t.taskId ? { taskId: t.taskId } : {}),
          ...(t.pomodoro?.phase === "focus" ? { pomodoro: true, pomodoroPhase: "focus" as const } : {}),
          updatedAt: now,
        };
        try {
          await dbPut("sessions", updated);
        } catch {
          toast("error", "Saved in memory, but writing to the local database failed.");
        }
        const nextSessions = [updated, ...sessionsRef.current.filter((s) => s.id !== updated.id)];
        sessionsRef.current = nextSessions;
        setSessions(nextSessions);
        applySessionToTask(updated);
        toast("success", `Continued · ${t.category} · +${fmtDur(duration)} · total ${fmtDur(updated.duration)}`);
        return updated;
      }
    }

    const session = buildSession(t, now, duration);
    try {
      await dbPut("sessions", session);
    } catch {
      toast("error", "Saved in memory, but writing to the local database failed.");
    }
    const nextSessions = [session, ...sessionsRef.current];
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
    applySessionToTask(session);
    toast("success", `Saved · ${t.category} · ${fmtDur(duration)}`);
    return session;
  }, [appendPomodoroLog, applySessionToTask, buildSession, clearTimer, toast]);

  /* Countdown reaching 0 — exact end instant derived from timestamps. */
  finishCountdownRef.current = () => {
    const t = timerRef.current;
    if (!t || t.timerType !== "countdown" || t.status !== "running" || t.resumeAt == null) return;
    const endedAt = t.resumeAt + (t.countdownMs - t.accumulatedMs);

    if (t.pomodoro) {
      const meta: PomodoroPhaseMeta = t.pomodoro;
      const duration = t.countdownMs;
      clearTimer();
      appendPomodoroLog({
        id: uid(),
        phase: meta.phase,
        cycle: meta.cycle,
        startedAt: t.startedAt,
        endedAt,
        durationMs: duration,
        ...(meta.taskId ? { taskId: meta.taskId } : {}),
      });

      if (meta.phase === "focus") {
        const session = buildSession(t, endedAt, duration);
        dbPut("sessions", session).catch(() => {});
        const nextSessions = [session, ...sessionsRef.current];
        sessionsRef.current = nextSessions;
        setSessions(nextSessions);
        applySessionToTask(session);
        setTimesUp(session);
      }

      const config = pomodoroConfigRef.current;
      if (config.sound && settingsRef.current.timerSound) {
        completeChime(meta.phase === "focus" ? "focus" : "break", { vibrate: true });
      }
      notify(
        `${phaseLabel(meta.phase)} complete`,
        meta.phase === "focus" ? "Time for a break." : "Ready for the next focus cycle?",
      );
      const next = nextPomodoroPhase(config, meta.phase, meta.cycle);
      if (config.autoStart) {
        beginPomodoroPhase(next.phase, next.cycle, meta.taskId);
      } else {
        setPomodoroReady({
          phase: next.phase,
          cycle: next.cycle,
          durationMs: next.durationMs,
          ...(meta.taskId ? { taskId: meta.taskId } : {}),
        });
        toast("info", `${phaseLabel(next.phase)} ready · ${fmtDur(next.durationMs)}`);
      }
      return;
    }

    const session = buildSession(t, endedAt, t.countdownMs);
    clearTimer();
    dbPut("sessions", session).catch(() => {});
    const nextSessions = [session, ...sessionsRef.current];
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
    applySessionToTask(session);
    setTimesUp(session);
    if (settingsRef.current.timerSound) completeChime("countdown", { vibrate: true });
    toast("success", "Time's up! Countdown session saved.");
  };

  const cancelTimer = useCallback(() => {
    const t = timerRef.current;
    if (!t) return;
    if (t.taskId) appendTaskEvent(t.taskId, activity("cancelled", "Timer cancelled"));
    clearTimer();
    toast("info", "Session cancelled — nothing was saved.");
  }, [appendTaskEvent, clearTimer, toast]);

  /* ------------------------------ session CRUD ---------------------------- */
  const updateSession = useCallback(
    async (s: Session) => {
      const next: Session = { ...s, updatedAt: Date.now() };
      await dbPut("sessions", next);
      const updated = [next, ...sessionsRef.current.filter((x) => x.id !== next.id)].sort(
        (a, b) => b.startedAt - a.startedAt,
      );
      sessionsRef.current = updated;
      setSessions(updated);
      applySessionToTask(next);
      toast("success", "Session updated.");
    },
    [applySessionToTask, toast],
  );

  const deleteSession = useCallback(
    async (id: string) => {
      await dbDelete("sessions", id);
      const remaining = sessionsRef.current.filter((x) => x.id !== id);
      sessionsRef.current = remaining;
      setSessions(remaining);
      removeSessionFromTasks(id);
      addTombstone("sessions", id);
      toast("info", "Session deleted.");
    },
    [addTombstone, removeSessionFromTasks, toast],
  );

  /* ------------------------------ categories ------------------------------ */
  const addCategory = useCallback(
    async (mode: Mode, nameRaw: string, description?: string) => {
      const name = cleanText(nameRaw);
      if (!name) return { ok: false, error: "Give it a name." };
      if (name.length > 32) return { ok: false, error: "Keep it under 32 characters." };
      const dup = categories.some((c) => c.mode === mode && c.name.toLowerCase() === name.toLowerCase());
      if (dup) return { ok: false, error: `“${name}” already exists in ${mode === "study" ? "Study" : "Other"}.` };
      const cat: Category = {
        id: uid(),
        mode,
        name,
        description: description ? cleanText(description) : undefined,
        isCustom: true,
        createdAt: Date.now(),
      };
      await dbPut("categories", cat);
      setCategories((prev) => [...prev, cat]);
      toast("success", `“${name}” added.`);
      return { ok: true };
    },
    [categories, toast],
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      const cat = categories.find((c) => c.id === id);
      if (!cat || !cat.isCustom) {
        toast("error", "Built-in categories can't be deleted.");
        return;
      }
      await dbDelete("categories", id);
      setCategories((prev) => prev.filter((c) => c.id !== id));
      addTombstone("categories", id);
      toast("info", `“${cat.name}” deleted. Past sessions keep their label.`);
    },
    [addTombstone, categories, toast],
  );

  /* ------------------------------ data tools ------------------------------ */
  const exportJSON = useCallback(() => {
    const payload: BackupPayload = {
      app: "tempo-tracker",
      version: 2,
      exportedAt: new Date().toISOString(),
      sessions,
      categories,
      settings,
      tasks,
      garden,
      goalConfig,
      pomodoroConfig,
      growthEvents: garden.growthEvents,
    };
    const blobText = JSON.stringify(payload, null, 2);
    download("study-tracker-backup.json", blobText, "application/json");
    toast("success", "Backup exported · study-tracker-backup.json");
  }, [sessions, categories, settings, tasks, garden, goalConfig, pomodoroConfig, toast]);

  const exportCSV = useCallback(() => {
    const csv = sessionsToCSV(sessions);
    download("study-tracker-sessions.csv", csv, "text/csv;charset=utf-8");
    toast("success", "CSV exported · study-tracker-sessions.csv");
  }, [sessions, toast]);

  const importData = useCallback(
    async (payload: BackupPayload, strategy: "merge" | "replace"): Promise<ImportSummary> => {
      let baseSessions = sessions;
      let baseCats = categories;
      let baseTasks = tasksRef.current;
      if (strategy === "replace") {
        await dbClear("sessions");
        await dbClear("categories");
        await dbClear("tasks");
        await dbClear("pomodoro");
        await dbClear("growthEvents");
        baseSessions = [];
        baseCats = [];
        baseTasks = [];
      }
      const seenIds = new Set(baseSessions.map((s) => s.id));
      const seenFp = new Set(baseSessions.map(sessionFingerprint));
      const importNow = Date.now();
      const newSessions = payload.sessions
        .filter((s) => {
          if (seenIds.has(s.id) || seenFp.has(sessionFingerprint(s))) return false;
          return true;
        })
        .map((s) => {
          /* When merging after an older resetAt, ensure explicitly imported
             sessions aren't silently dropped by mergeSnapshots. */
          const ts = s.updatedAt ?? s.createdAt ?? s.startedAt;
          if (strategy === "merge" && resetAtRef.current > 0 && ts <= resetAtRef.current) {
            return { ...s, updatedAt: importNow };
          }
          return s;
        });
      if (newSessions.length > 0) await dbPutAll("sessions", newSessions);

      const catKey = new Set(baseCats.map((c) => `${c.mode}:${c.name.toLowerCase()}`));
      const newCats = payload.categories.filter((c) => !catKey.has(`${c.mode}:${c.name.toLowerCase()}`));
      let seeded: Category[] = [];
      if (strategy === "replace" && newCats.length === 0) seeded = seedCategories();
      const allNewCats = [...newCats, ...seeded];
      if (allNewCats.length > 0) await dbPutAll("categories", allNewCats);

      /* Tasks — merge by id, never duplicate or rewrite existing activity. */
      const incomingTasks = (Array.isArray(payload.tasks) ? payload.tasks : [])
        .map((raw) => sanitizeTask(raw))
        .filter((t): t is Task => t !== null);
      const existingTaskIds = new Set(baseTasks.map((t) => t.id));
      const newTasks = incomingTasks.filter((t) => !existingTaskIds.has(t.id));
      if (newTasks.length > 0) await dbPutAll("tasks", newTasks);
      const allTasks = strategy === "replace" ? newTasks : [...baseTasks, ...newTasks];
      tasksRef.current = allTasks;
      setTasks(allTasks);

      /* Garden — monotonic merge: progress and unlocks never decrease. */
      let nextGarden = gardenRef.current;
      if (payload.garden) {
        const incoming = sanitizeGarden(payload.garden);
        nextGarden = strategy === "replace" ? incoming : mergeGarden(gardenRef.current, incoming);
      } else if (strategy === "replace") {
        nextGarden = defaultGarden();
      }
      gardenRef.current = nextGarden;
      setGarden(nextGarden);
      await dbPut("garden", nextGarden);
      if (nextGarden.growthEvents.length > 0) {
        await dbPutAll("growthEvents", nextGarden.growthEvents);
      }

      if (strategy === "replace") {
        if (payload.goalConfig) {
          const nextGoal = normalizeGoalConfig(payload.goalConfig as Partial<GoalConfig>);
          setGoalConfig(nextGoal);
          await dbSetMeta("goalConfig", nextGoal);
        }
        if (payload.pomodoroConfig) {
          const nextPomodoro = normalizePomodoroConfig(payload.pomodoroConfig as Partial<PomodoroConfig>);
          setPomodoroConfig(nextPomodoro);
          await dbSetMeta("pomodoroConfig", nextPomodoro);
        }
        setPomodoroLogs([]);
        setPomodoroReady(null);
      }

      if (strategy === "replace") {
        const now = Date.now();
        const sorted = [...newSessions].sort((a, b) => b.startedAt - a.startedAt);
        sessionsRef.current = sorted;
        categoriesRef.current = allNewCats;
        pomodoroLogsRef.current = [];
        setSessions(sorted);
        setCategories(allNewCats);

        /* Replace import is an authoritative reset: newer records from the
           cloud (e.g. on another device) must not resurrect old data. */
        resetAtRef.current = now;
        await dbSetMeta("syncResetAt", now);
        const freshTomb = emptyTombstones();
        tombstonesRef.current = freshTomb;
        setTombstones(freshTomb);
        await dbSetMeta("syncTombstones", freshTomb);

        const nextGoal = payload.goalConfig
          ? normalizeGoalConfig(payload.goalConfig as Partial<GoalConfig>)
          : DEFAULT_GOAL_CONFIG;
        goalConfigRef.current = nextGoal;
        goalConfigAtRef.current = now;
        setGoalConfig(nextGoal);
        await dbSetMeta("goalConfig", nextGoal);
        await dbSetMeta("goalConfigAt", now);

        const nextPomodoro = payload.pomodoroConfig
          ? normalizePomodoroConfig(payload.pomodoroConfig as Partial<PomodoroConfig>)
          : DEFAULT_POMODORO_CONFIG;
        pomodoroConfigRef.current = nextPomodoro;
        pomodoroConfigAtRef.current = now;
        setPomodoroConfig(nextPomodoro);
        await dbSetMeta("pomodoroConfig", nextPomodoro);
        await dbSetMeta("pomodoroConfigAt", now);

        if (syncAvailable) {
          window.setTimeout(() => {
            void performSyncRef.current({ force: true });
          }, 50);
        }
      } else {
        const mergedSessions = [...newSessions, ...sessions].sort((a, b) => b.startedAt - a.startedAt);
        const mergedCats = [...categories, ...allNewCats];
        sessionsRef.current = mergedSessions;
        categoriesRef.current = mergedCats;
        setSessions(mergedSessions);
        setCategories(mergedCats);

        /* Restore any imported ids that were previously deleted (tombstoned). */
        const prevT = tombstonesRef.current;
        const nextT: SyncTombstones = {
          sessions: { ...prevT.sessions },
          tasks: { ...prevT.tasks },
          categories: { ...prevT.categories },
          plants: { ...prevT.plants },
        };
        let tombChanged = false;
        for (const s of newSessions) {
          if (nextT.sessions[s.id] !== undefined) {
            delete nextT.sessions[s.id];
            tombChanged = true;
          }
        }
        for (const t of newTasks) {
          if (nextT.tasks[t.id] !== undefined) {
            delete nextT.tasks[t.id];
            tombChanged = true;
          }
        }
        for (const c of newCats) {
          if (c.isCustom && nextT.categories[c.id] !== undefined) {
            delete nextT.categories[c.id];
            tombChanged = true;
          }
        }
        if (tombChanged) {
          tombstonesRef.current = nextT;
          setTombstones(nextT);
          await dbSetMeta("syncTombstones", nextT);
        }
      }
      return {
        added: newSessions.length,
        skipped: payload.sessions.length - newSessions.length,
        catsAdded: allNewCats.length,
        tasksAdded: newTasks.length,
        plantsAdded: nextGarden.plants.length,
      };
    },
    [sessions, categories, syncAvailable],
  );

  const clearAll = useCallback(async () => {
    await dbClear("sessions");
    await dbClear("categories");
    await dbClear("tasks");
    await dbClear("pomodoro");
    await dbClear("growthEvents");
    await dbDeleteMeta("activeTimer");
    await dbDeleteMeta("goalConfig");
    await dbDeleteMeta("pomodoroConfig");
    await dbDeleteMeta("streakRecord");
    const seeded = seedCategories();
    await dbPutAll("categories", seeded);
    const freshGarden = defaultGarden();
    await dbPut("garden", freshGarden);
    const now = Date.now();

    sessionsRef.current = [];
    categoriesRef.current = seeded;
    pomodoroLogsRef.current = [];
    goalConfigRef.current = DEFAULT_GOAL_CONFIG;
    pomodoroConfigRef.current = DEFAULT_POMODORO_CONFIG;
    streakRef.current = null;
    tasksRef.current = [];
    gardenRef.current = freshGarden;
    timerRef.current = null;

    /* Authoritative reset marker so other devices also clear on next sync. */
    resetAtRef.current = now;
    await dbSetMeta("syncResetAt", now);
    const freshTomb = emptyTombstones();
    tombstonesRef.current = freshTomb;
    setTombstones(freshTomb);
    await dbSetMeta("syncTombstones", freshTomb);
    goalConfigAtRef.current = now;
    pomodoroConfigAtRef.current = now;
    await dbSetMeta("goalConfigAt", now);
    await dbSetMeta("pomodoroConfigAt", now);

    setSessions([]);
    setCategories(seeded);
    setTasks([]);
    setGarden(freshGarden);
    setPomodoroLogs([]);
    setPomodoroReady(null);
    setGoalConfig(DEFAULT_GOAL_CONFIG);
    setPomodoroConfig(DEFAULT_POMODORO_CONFIG);
    setStreakRecord(null);
    setActiveTimer(null);
    setTimesUp(null);
    toast("success", "All data cleared. Fresh start.");

    if (syncAvailable) {
      window.setTimeout(() => {
        void performSyncRef.current({ force: true });
      }, 50);
    }
  }, [syncAvailable, toast]);

  /* -------------------- intelligent study activity CRUD ------------------- */
  const addStudyActivityTombstone = useCallback(
    (bucket: keyof StudyActivityTombstones, id: string) => {
      const next: StudyActivityTombstones = {
        ...activityTombstonesRef.current,
        [bucket]: { ...activityTombstonesRef.current[bucket], [id]: Date.now() },
      };
      activityTombstonesRef.current = next;
      dbSetMeta("studyActivityTombstones", next).catch(() => {});
    },
    [],
  );

  const addStudySource = useCallback(
    async (input: { name: string; url: string; kind: SourceKind; category: string; enabled?: boolean; description?: string }) => {
      const src = makeStudySource({ ...input, enabled: input.enabled !== false });
      const next = [...studySourcesRef.current, src];
      studySourcesRef.current = next;
      setStudySources(next);
      await dbPut("studySources", src);
      toast("success", `Study source added · ${src.name}`);
      return src;
    },
    [toast],
  );

  const updateStudySource = useCallback(
    async (id: string, patch: Partial<Pick<StudySource, "name" | "url" | "category" | "enabled" | "description" | "kind">>) => {
      const now = Date.now();
      const next = studySourcesRef.current.map((s) =>
        s.id === id ? { ...s, ...patch, updatedAt: now } : s,
      );
      const updated = next.find((s) => s.id === id);
      if (!updated) return;
      studySourcesRef.current = next;
      setStudySources(next);
      await dbPut("studySources", updated);
    },
    [],
  );

  const deleteStudySource = useCallback(
    async (id: string) => {
      const next = studySourcesRef.current.filter((s) => s.id !== id);
      studySourcesRef.current = next;
      setStudySources(next);
      await dbDelete("studySources", id);
      addStudyActivityTombstone("sources", id);
      toast("info", "Study source removed.");
    },
    [addStudyActivityTombstone, toast],
  );

  const addApprovedVideo = useCallback(
    async (input: { urlOrId: string; title: string; subject: string; sourceId?: string; approved?: boolean }) => {
      const video = makeApprovedVideo(input);
      if (!video) {
        toast("error", "Enter a valid YouTube URL or 11-character video ID.");
        return null;
      }
      const existing = approvedVideosRef.current.find((v) => v.videoId === video.videoId);
      if (existing) {
        const updated: ApprovedVideo = {
          ...existing,
          title: video.title,
          subject: video.subject,
          approved: input.approved !== false,
          updatedAt: Date.now(),
        };
        const next = approvedVideosRef.current.map((v) => (v.id === existing.id ? updated : v));
        approvedVideosRef.current = next;
        setApprovedVideos(next);
        await dbPut("approvedVideos", updated);
        toast("info", `Updated existing video · ${updated.title}`);
        return updated;
      }
      const next = [video, ...approvedVideosRef.current];
      approvedVideosRef.current = next;
      setApprovedVideos(next);
      await dbPut("approvedVideos", video);
      toast("success", `Video added · ${video.title}`);
      return video;
    },
    [toast],
  );

  const updateApprovedVideo = useCallback(
    async (id: string, patch: Partial<Pick<ApprovedVideo, "title" | "subject" | "approved">>) => {
      const now = Date.now();
      const next = approvedVideosRef.current.map((v) =>
        v.id === id ? { ...v, ...patch, updatedAt: now } : v,
      );
      const updated = next.find((v) => v.id === id);
      if (!updated) return;
      approvedVideosRef.current = next;
      setApprovedVideos(next);
      await dbPut("approvedVideos", updated);
    },
    [],
  );

  const deleteApprovedVideo = useCallback(
    async (id: string) => {
      const next = approvedVideosRef.current.filter((v) => v.id !== id);
      approvedVideosRef.current = next;
      setApprovedVideos(next);
      await dbDelete("approvedVideos", id);
      addStudyActivityTombstone("videos", id);
      toast("info", "Video removed from library.");
    },
    [addStudyActivityTombstone, toast],
  );

  const recordActivity = useCallback(
    async (input: Omit<ActivityRecord, "id" | "createdAt" | "updatedAt">) => {
      const now = Date.now();
      const cleaned = sanitizeActivityRecord({
        ...input,
        id: uid(),
        createdAt: now,
        updatedAt: now,
      })!;
      const next = [cleaned, ...activityRecordsRef.current];
      activityRecordsRef.current = next;
      setActivityRecords(next);
      await dbPut("activityRecords", cleaned);

      /* Mirror verified PRODUCTIVE YouTube playback into original History as one combined session per day+video. */
      if (
        cleaned.sourceKind === "youtube" &&
        cleaned.videoId &&
        cleaned.verified &&
        cleaned.classification === "PRODUCTIVE" &&
        cleaned.durationMs >= 1000
      ) {
        const dk = dayKey(cleaned.startedAt);
        const sid = youtubeSessionId(dk, cleaned.videoId);
        const built = buildYouTubeSessionForKey(
          dk,
          cleaned.videoId,
          next,
          approvedVideosRef.current,
          tombstonesRef.current.sessions[sid] ?? 0,
        );
        if (built) {
          await dbPut("sessions", built);
          const nextSessions = [built, ...sessionsRef.current.filter((s) => s.id !== built.id)].sort(
            (a, b) => b.startedAt - a.startedAt,
          );
          sessionsRef.current = nextSessions;
          setSessions(nextSessions);
        }
      }
      return cleaned;
    },
    [],
  );

  const deleteActivityRecord = useCallback(
    async (id: string) => {
      const removed = activityRecordsRef.current.find((r) => r.id === id);
      const next = activityRecordsRef.current.filter((r) => r.id !== id);
      activityRecordsRef.current = next;
      setActivityRecords(next);
      await dbDelete("activityRecords", id);
      addStudyActivityTombstone("records", id);

      /* Keep the mirrored YouTube History session aligned after removing an interval. */
      if (
        removed &&
        removed.sourceKind === "youtube" &&
        removed.videoId &&
        removed.verified &&
        removed.classification === "PRODUCTIVE"
      ) {
        const dk = dayKey(removed.startedAt);
        const sid = youtubeSessionId(dk, removed.videoId);
        const existingSession = sessionsRef.current.find((s) => s.id === sid);
        if (existingSession) {
          const rebuilt = buildYouTubeSessionForKey(
            dk,
            removed.videoId,
            next,
            approvedVideosRef.current,
            tombstonesRef.current.sessions[sid] ?? 0,
          );
          if (rebuilt) {
            const updated: Session = { ...rebuilt, updatedAt: Date.now() };
            await dbPut("sessions", updated);
            const nextSessions = [updated, ...sessionsRef.current.filter((s) => s.id !== sid)].sort(
              (a, b) => b.startedAt - a.startedAt,
            );
            sessionsRef.current = nextSessions;
            setSessions(nextSessions);
          } else {
            await dbDelete("sessions", sid);
            const remaining = sessionsRef.current.filter((s) => s.id !== sid);
            sessionsRef.current = remaining;
            setSessions(remaining);
            addTombstone("sessions", sid);
          }
        }
      }
      toast("info", "Activity record deleted.");
    },
    [addStudyActivityTombstone, addTombstone, toast],
  );

  const updateActivityRules = useCallback((patch: Partial<ActivityRules>) => {
    setActivityRules((prev) => {
      const next = normalizeActivityRules({ ...prev, ...patch });
      const at = Date.now();
      activityRulesRef.current = next;
      activityRulesAtRef.current = at;
      dbSetMeta("studyActivityRules", next).catch(() => {});
      dbSetMeta("studyActivityRulesAt", at).catch(() => {});
      return next;
    });
  }, []);

  /* -------------------- warn before closing with a live timer -------------- */
  useEffect(() => {
    if (!activeTimer) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [activeTimer]);

  const value = useMemo<AppCtx>(
    () => ({
      ready,
      sessions,
      categories,
      activeTimer,
      timesUp,
      dismissTimesUp: () => setTimesUp(null),
      settings,
      themeDark,
      updateSettings,
      toasts,
      toast,
      dismissToast,
      startTimer,
      continueSession,
      pauseTimer,
      resumeTimer,
      recordLap,
      stopAndSave,
      cancelTimer,
      updateSession,
      deleteSession,
      addCategory,
      deleteCategory,
      importData,
      clearAll,
      goalConfig,
      goalTimeline,
      updateGoalConfig,
      streakRecord,
      tasks,
      createTask,
      updateTask,
      deleteTask,
      setTaskStatus,
      toggleSubtask,
      addSubtask,
      editSubtask,
      deleteSubtask,
      moveSubtask,
      startTask,
      garden,
      growthEvents: garden.growthEvents,
      growthBlocked: goalTimeline.growthBlocked,
      earnedCredits: goalTimeline.creditsEarned,
      goalLock,
      plant,
      removePlant,
      movePlant,
      updateGardenSettings,
      pomodoroConfig,
      updatePomodoroConfig,
      pomodoroLogs,
      pomodoroReady,
      pomodoroStatsToday,
      startPomodoro,
      startReadyPomodoroPhase,
      dismissPomodoroReady,
      syncAvailable,
      syncStatus,
      syncNow,
      guestLocal,
      moveGuestDataIntoAccount,
      dismissGuestLocal,
      studySources,
      approvedVideos,
      activityRecords,
      activityRules,
      addStudySource,
      updateStudySource,
      deleteStudySource,
      addApprovedVideo,
      updateApprovedVideo,
      deleteApprovedVideo,
      recordActivity,
      deleteActivityRecord,
      updateActivityRules,
    }),
    [
      ready, sessions, categories, activeTimer, timesUp, settings, themeDark,
      updateSettings, toasts, toast, dismissToast, startTimer, continueSession,
      pauseTimer, resumeTimer, recordLap, stopAndSave, cancelTimer, updateSession,
      deleteSession, addCategory, deleteCategory, importData, clearAll,
      goalConfig, goalTimeline, updateGoalConfig, streakRecord,
      tasks, createTask, updateTask, deleteTask, setTaskStatus, toggleSubtask,
      addSubtask, editSubtask, deleteSubtask, moveSubtask, startTask,
      garden, goalLock, plant, removePlant, movePlant, updateGardenSettings,
      pomodoroConfig, updatePomodoroConfig, pomodoroLogs, pomodoroReady,
      pomodoroStatsToday, startPomodoro, startReadyPomodoroPhase, dismissPomodoroReady,
      syncAvailable, syncStatus, syncNow, guestLocal, moveGuestDataIntoAccount, dismissGuestLocal,
      studySources, approvedVideos, activityRecords, activityRules, addStudySource, updateStudySource,
      deleteStudySource, addApprovedVideo, updateApprovedVideo, deleteApprovedVideo,
      recordActivity, deleteActivityRecord, updateActivityRules,
    ],
  );

  /* export helpers ride along on the context object for views */
  const full = useMemo(() => ({ ...value, exportJSON, exportCSV }), [value, exportJSON, exportCSV]);
  return <Ctx.Provider value={full as AppCtx & { exportJSON: () => void; exportCSV: () => void }}>{children}</Ctx.Provider>;
}

export function useExporters(): { exportJSON: () => void; exportCSV: () => void } {
  const v = useContext(Ctx) as unknown as { exportJSON: () => void; exportCSV: () => void } | null;
  if (!v) throw new Error("useExporters must be used inside <AppProvider>");
  return { exportJSON: v.exportJSON, exportCSV: v.exportCSV };
}
