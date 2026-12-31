/* ---------------------------------------------------------------------------
   Cloud sync — one private, per-user JSONB snapshot in Cloud Storage.

   Security model
   ---------------------------------------------------------------------------
   * The client only ever talks to public.cloud_snapshots through the anon key
     + the signed-in user's JWT. Row Level Security (auth.uid() = user_id)
     guarantees a user can only read or write their own row.
   * Every query also filters by the authenticated user's id (defence in depth).
   * Writes use optimistic concurrency (revision check) so two devices cannot
     silently overwrite each other: on conflict we re-pull, merge and retry.
   * The snapshot is merged client-side with deterministic rules:
       - sessions/tasks/custom categories: newest timestamp wins, tombstones
         propagate deletes, nothing older than a reset is resurrected;
       - garden: monotonic merge (progress never decreases), plant tombstones
         remove deleted plants;
       - configs/streak: newest / best wins;
       - pomodoro logs: append-only union.
   * Nothing is uploaded until the user explicitly signs in and the sync runs.
   --------------------------------------------------------------------------- */
import { getSupabase } from "./supabase";
import type { Category, Lap, Segment, Session, Settings } from "./core";
import { mergeGarden, sanitizeGarden, type GardenState } from "./garden";
import { normalizeGoalConfig, type GoalConfig } from "./goals";
import { normalizePomodoroConfig, type PomodoroConfig, type PomodoroLog } from "./pomodoro";
import { sanitizeTask, type Task } from "./tasks";
import {
  mergeStudyActivitySnapshots,
  sanitizeStudyActivitySnapshot,
  type StudyActivitySnapshot,
} from "./studyActivity";

export type SyncErrorCode =
  | "offline"
  | "auth_expired"
  | "conflict"
  | "too_large"
  | "setup"
  | "permission"
  | "unknown";

export const LEGACY_PAGE_SIZE = 1000;

export interface SyncTombstones {
  sessions: Record<string, number>;
  tasks: Record<string, number>;
  categories: Record<string, number>;
  plants: Record<string, number>;
}

export interface StreakSnapshot {
  longest: number;
  achievedAt: number;
}

export interface SyncSnapshot {
  version: 2;
  /** Epoch ms of the most recent authoritative reset (Clear all / replace import). */
  resetAt: number;
  sessions: Session[];
  tasks: Task[];
  /** Custom categories only — built-in defaults are local to each device. */
  categories: Category[];
  garden: GardenState;
  goalConfig: GoalConfig | null;
  goalConfigAt: number;
  pomodoroConfig: PomodoroConfig | null;
  pomodoroConfigAt: number;
  pomodoroLogs: PomodoroLog[];
  streakRecord: StreakSnapshot | null;
  /** Optional user preferences (theme, default mode/timer, sound). Backward compatible. */
  settings?: Partial<Settings> | null;
  settingsAt?: number;
  /** Optional intelligent study activity monitoring data. Backward compatible. */
  studyActivity?: StudyActivitySnapshot | null;
  deleted: SyncTombstones;
}

export const MAX_SNAPSHOT_BYTES = 6 * 1024 * 1024;

export function emptyTombstones(): SyncTombstones {
  return { sessions: {}, tasks: {}, categories: {}, plants: {} };
}

export function normalizeTombstones(raw: unknown): SyncTombstones {
  const out = emptyTombstones();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  for (const key of Object.keys(out) as Array<keyof SyncTombstones>) {
    const map = r[key];
    if (!map || typeof map !== "object") continue;
    for (const [id, ts] of Object.entries(map as Record<string, unknown>)) {
      const n = Number(ts);
      if (typeof id === "string" && id && Number.isFinite(n) && n > 0) out[key][id] = n;
    }
  }
  return out;
}

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

function cleanSession(raw: unknown): Session | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  if (r.mode !== "study" && r.mode !== "other") return null;
  if (r.timerType !== "stopwatch" && r.timerType !== "countdown") return null;
  const startedAt = num(r.startedAt, NaN);
  const rawEndedAt = num(r.endedAt, NaN);
  if (!Number.isFinite(startedAt) || startedAt <= 0 || !Number.isFinite(rawEndedAt)) return null;
  const duration = Math.max(0, num(r.duration));
  const endedAt = rawEndedAt >= startedAt ? rawEndedAt : startedAt + duration;
  const createdRaw = num(r.createdAt, 0);
  const s: Session = {
    id: r.id,
    mode: r.mode,
    category: typeof r.category === "string" && r.category.trim() ? r.category : "Other",
    topic: typeof r.topic === "string" ? r.topic : "",
    task: typeof r.task === "string" ? r.task : "",
    timerType: r.timerType,
    startedAt,
    endedAt,
    duration,
    pausedMs: Math.max(0, num(r.pausedMs)),
    createdAt: createdRaw > 0 ? createdRaw : startedAt,
  };
  if (Array.isArray(r.laps)) s.laps = r.laps as Session["laps"];
  if (Array.isArray(r.segments)) {
    const cleanSegs: Segment[] = [];
    for (const seg of r.segments) {
      if (!seg || typeof seg !== "object") continue;
      const o = seg as Record<string, unknown>;
      const st = num(o.startedAt, NaN);
      if (!Number.isFinite(st) || st <= 0) continue;
      const dur = Math.max(0, num(o.duration));
      const paused = Math.max(0, num(o.pausedMs));
      const en = o.endedAt == null ? null : num(o.endedAt, NaN);
      cleanSegs.push({
        startedAt: st,
        endedAt: en != null && Number.isFinite(en) && en >= st ? en : st + dur + paused,
        duration: dur,
        pausedMs: paused,
      });
    }
    if (cleanSegs.length > 0) s.segments = cleanSegs;
  }
  if (typeof r.taskId === "string" && r.taskId) s.taskId = r.taskId;
  if (r.pomodoro === true) s.pomodoro = true;
  if (r.pomodoroPhase === "focus") s.pomodoroPhase = "focus";
  /* Guard against null / "" / 0 coercing to 0 and hiding records behind resetAt. */
  const upd = num(r.updatedAt, 0);
  if (upd > 0) s.updatedAt = upd;
  return s;
}

function cleanSettings(raw: unknown): Partial<Settings> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: Partial<Settings> = {};
  if (r.theme === "light" || r.theme === "dark" || r.theme === "system") out.theme = r.theme;
  if (r.defaultMode === "study" || r.defaultMode === "other") out.defaultMode = r.defaultMode;
  if (r.defaultTimerType === "stopwatch" || r.defaultTimerType === "countdown") {
    out.defaultTimerType = r.defaultTimerType;
  }
  if (typeof r.timerSound === "boolean") out.timerSound = r.timerSound;
  return Object.keys(out).length > 0 ? out : null;
}

function cleanCategory(raw: unknown): Category | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  if (r.mode !== "study" && r.mode !== "other") return null;
  if (r.isCustom !== true) return null;
  if (typeof r.name !== "string" || !r.name.trim()) return null;
  return {
    id: r.id,
    mode: r.mode,
    name: r.name.trim().slice(0, 60),
    ...(typeof r.description === "string" && r.description ? { description: r.description.slice(0, 240) } : {}),
    isCustom: true,
    createdAt: num(r.createdAt, Date.now()),
  };
}

function cleanLog(raw: unknown): PomodoroLog | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  if (r.phase !== "focus" && r.phase !== "short" && r.phase !== "long") return null;
  const startedAt = num(r.startedAt, NaN);
  const endedAt = num(r.endedAt, NaN);
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) return null;
  return {
    id: r.id,
    phase: r.phase,
    cycle: Math.max(1, Math.floor(num(r.cycle, 1))),
    startedAt,
    endedAt,
    durationMs: Math.max(0, num(r.durationMs)),
    ...(typeof r.taskId === "string" && r.taskId ? { taskId: r.taskId } : {}),
  };
}

/** Defensive parser for anything that comes back from the cloud. */
export function sanitizeSnapshot(raw: unknown, now = Date.now()): SyncSnapshot {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sessions = Array.isArray(r.sessions)
    ? r.sessions.map(cleanSession).filter((s): s is Session => s !== null)
    : [];
  const tasks = Array.isArray(r.tasks)
    ? r.tasks
        .map((t) => sanitizeTask(t))
        .filter((t): t is Task => t !== null)
    : [];
  const categories = Array.isArray(r.categories)
    ? r.categories.map(cleanCategory).filter((c): c is Category => c !== null)
    : [];
  const pomodoroLogs = Array.isArray(r.pomodoroLogs)
    ? r.pomodoroLogs.map(cleanLog).filter((l): l is PomodoroLog => l !== null)
    : [];
  const garden = sanitizeGarden(r.garden ?? {}, now);
  const goalRaw = r.goalConfig;
  const goalConfig =
    goalRaw && typeof goalRaw === "object"
      ? normalizeGoalConfig(goalRaw as Partial<GoalConfig>)
      : null;
  const pomoRaw = r.pomodoroConfig;
  const pomodoroConfig =
    pomoRaw && typeof pomoRaw === "object"
      ? normalizePomodoroConfig(pomoRaw as Partial<PomodoroConfig>)
      : null;
  const streakRaw = r.streakRecord;
  let streakRecord: StreakSnapshot | null = null;
  if (streakRaw && typeof streakRaw === "object") {
    const o = streakRaw as Record<string, unknown>;
    const longest = Math.max(0, Math.floor(num(o.longest)));
    if (longest > 0) streakRecord = { longest, achievedAt: num(o.achievedAt) };
  }
  const settings = cleanSettings(r.settings);
  const settingsAt = Math.max(0, num(r.settingsAt));
  const studyActivity =
    r.studyActivity && typeof r.studyActivity === "object"
      ? sanitizeStudyActivitySnapshot(r.studyActivity)
      : null;
  return {
    version: 2,
    resetAt: Math.max(0, num(r.resetAt)),
    sessions,
    tasks,
    categories,
    garden,
    goalConfig,
    goalConfigAt: Math.max(0, num(r.goalConfigAt)),
    pomodoroConfig,
    pomodoroConfigAt: Math.max(0, num(r.pomodoroConfigAt)),
    pomodoroLogs,
    streakRecord,
    ...(settings ? { settings, settingsAt } : {}),
    ...(studyActivity ? { studyActivity } : {}),
    deleted: normalizeTombstones(r.deleted),
  };
}

const sessionTs = (s: Session): number => {
  if (typeof s.updatedAt === "number" && s.updatedAt > 0) return s.updatedAt;
  if (typeof s.createdAt === "number" && s.createdAt > 0) return s.createdAt;
  return s.startedAt > 0 ? s.startedAt : 0;
};
const taskTs = (t: Task): number => {
  if (typeof t.updatedAt === "number" && t.updatedAt > 0) return t.updatedAt;
  return t.createdAt > 0 ? t.createdAt : 0;
};
const categoryTs = (c: Category): number => c.createdAt ?? 0;
const categoryKey = (c: Category): string => `${c.mode}:${c.name.trim().toLowerCase()}`;

function mergeTombstones(a: SyncTombstones, b: SyncTombstones): SyncTombstones {
  const out = emptyTombstones();
  for (const key of Object.keys(out) as Array<keyof SyncTombstones>) {
    for (const source of [a[key], b[key]]) {
      for (const [id, ts] of Object.entries(source)) {
        out[key][id] = Math.max(out[key][id] ?? 0, ts);
      }
    }
  }
  return out;
}

function pruneTombstones(t: SyncTombstones, resetAt: number): SyncTombstones {
  const out = emptyTombstones();
  for (const key of Object.keys(out) as Array<keyof SyncTombstones>) {
    for (const [id, ts] of Object.entries(t[key])) {
      if (ts > resetAt) out[key][id] = ts;
    }
  }
  return out;
}

function newerRecord<T>(
  map: Map<string, T>,
  record: T,
  id: string,
  ts: number,
  tsOf: (r: T) => number,
): void {
  const existing = map.get(id);
  if (!existing || ts > tsOf(existing)) map.set(id, record);
}

/**
 * Deterministic merge of two snapshots. Pure function — used by the app and
 * covered by unit tests. `local` wins ties.
 */
export function mergeSnapshots(local: SyncSnapshot, remote: SyncSnapshot, now = Date.now()): SyncSnapshot {
  const resetAt = Math.max(local.resetAt || 0, remote.resetAt || 0);
  const rawDeleted = mergeTombstones(local.deleted, remote.deleted);
  const deleted = pruneTombstones(rawDeleted, resetAt);

  /* Sessions */
  const sessions = new Map<string, Session>();
  for (const s of [...local.sessions, ...remote.sessions]) {
    const ts = sessionTs(s);
    if (ts <= resetAt) continue;
    const tomb = deleted.sessions[s.id];
    if (tomb !== undefined && tomb >= ts) continue;
    newerRecord(sessions, s, s.id, ts, sessionTs);
  }

  /* Tasks */
  const tasks = new Map<string, Task>();
  for (const t of [...local.tasks, ...remote.tasks]) {
    const ts = taskTs(t);
    if (ts <= resetAt) continue;
    const tomb = deleted.tasks[t.id];
    if (tomb !== undefined && tomb >= ts) continue;
    newerRecord(tasks, t, t.id, ts, taskTs);
  }

  /* Custom categories (deduplicated by mode + name, newest wins) */
  const categories = new Map<string, Category>();
  for (const c of [...local.categories, ...remote.categories]) {
    const ts = categoryTs(c);
    if (!c.isCustom || ts <= resetAt) continue;
    const tomb = deleted.categories[c.id];
    if (tomb !== undefined && tomb >= ts) continue;
    const key = categoryKey(c);
    const existing = categories.get(key);
    if (!existing || ts > categoryTs(existing) || (ts === categoryTs(existing) && c.id < existing.id)) {
      categories.set(key, c);
    }
  }

  /* Garden — monotonic merge, reset-aware, plant tombstones applied */
  const localReset = local.resetAt || 0;
  const remoteReset = remote.resetAt || 0;
  let garden: GardenState;
  if (remoteReset > localReset && local.garden.updatedAt < remoteReset) {
    garden = remote.garden;
  } else if (localReset > remoteReset && remote.garden.updatedAt < localReset) {
    garden = local.garden;
  } else {
    /* Deterministic timestamp so merge(a, b) === merge(a, merge(a, b)) and a
       sync round-trip does not look like a local change. */
    const gardenAt = Math.max(local.garden.updatedAt || 0, remote.garden.updatedAt || 0);
    garden = mergeGarden(local.garden, remote.garden, gardenAt);
  }
  const plants = garden.plants.filter((p) => {
    if (deleted.plants[p.id] !== undefined) return false;
    if (resetAt > 0 && p.plantedAt <= resetAt) return false;
    return true;
  });
  garden = { ...garden, plants };

  /* Goal config — last writer wins */
  let goalConfig: GoalConfig | null;
  let goalConfigAt: number;
  if (local.goalConfigAt > remote.goalConfigAt) {
    goalConfig = local.goalConfig ?? remote.goalConfig;
    goalConfigAt = local.goalConfigAt;
  } else if (remote.goalConfigAt > local.goalConfigAt) {
    goalConfig = remote.goalConfig ?? local.goalConfig;
    goalConfigAt = remote.goalConfigAt;
  } else {
    goalConfig = local.goalConfig ?? remote.goalConfig;
    goalConfigAt = Math.max(local.goalConfigAt, remote.goalConfigAt);
  }

  /* Pomodoro config — last writer wins */
  let pomodoroConfig: PomodoroConfig | null;
  let pomodoroConfigAt: number;
  if (local.pomodoroConfigAt > remote.pomodoroConfigAt) {
    pomodoroConfig = local.pomodoroConfig ?? remote.pomodoroConfig;
    pomodoroConfigAt = local.pomodoroConfigAt;
  } else if (remote.pomodoroConfigAt > local.pomodoroConfigAt) {
    pomodoroConfig = remote.pomodoroConfig ?? local.pomodoroConfig;
    pomodoroConfigAt = remote.pomodoroConfigAt;
  } else {
    pomodoroConfig = local.pomodoroConfig ?? remote.pomodoroConfig;
    pomodoroConfigAt = Math.max(local.pomodoroConfigAt, remote.pomodoroConfigAt);
  }

  /* Pomodoro logs — append-only union */
  const logs = new Map<string, PomodoroLog>();
  for (const l of [...local.pomodoroLogs, ...remote.pomodoroLogs]) {
    if (resetAt > 0 && l.endedAt <= resetAt) continue;
    if (!logs.has(l.id)) logs.set(l.id, l);
  }

  /* Streak record — best streak wins, resets clear older records */
  const streakCandidates = [local.streakRecord, remote.streakRecord].filter(
    (s): s is StreakSnapshot => s !== null && s.longest > 0 && (resetAt === 0 || s.achievedAt > resetAt),
  );
  let streakRecord: StreakSnapshot | null = null;
  for (const s of streakCandidates) {
    if (
      !streakRecord ||
      s.longest > streakRecord.longest ||
      (s.longest === streakRecord.longest && s.achievedAt > streakRecord.achievedAt)
    ) {
      streakRecord = s;
    }
  }

  /* User preferences / settings — last writer wins (optional, backward compatible) */
  const localSettingsAt = local.settingsAt ?? 0;
  const remoteSettingsAt = remote.settingsAt ?? 0;
  let settings: Partial<Settings> | null;
  let settingsAt: number;
  if (localSettingsAt > remoteSettingsAt) {
    settings = local.settings ?? remote.settings ?? null;
    settingsAt = localSettingsAt;
  } else if (remoteSettingsAt > localSettingsAt) {
    settings = remote.settings ?? local.settings ?? null;
    settingsAt = remoteSettingsAt;
  } else {
    settings = local.settings ?? remote.settings ?? null;
    settingsAt = Math.max(localSettingsAt, remoteSettingsAt);
  }

  /* Study activity monitoring (optional, additive, backward compatible) */
  let studyActivity: StudyActivitySnapshot | null = null;
  if (local.studyActivity && remote.studyActivity) {
    studyActivity = mergeStudyActivitySnapshots(local.studyActivity, remote.studyActivity, resetAt);
  } else {
    studyActivity = local.studyActivity ?? remote.studyActivity ?? null;
  }

  return {
    version: 2,
    resetAt,
    sessions: [...sessions.values()].sort((a, b) => b.startedAt - a.startedAt),
    tasks: [...tasks.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    categories: [...categories.values()].sort((a, b) => a.createdAt - b.createdAt),
    garden,
    goalConfig,
    goalConfigAt,
    pomodoroConfig,
    pomodoroConfigAt,
    pomodoroLogs: [...logs.values()].sort((a, b) => a.startedAt - b.startedAt),
    streakRecord,
    ...(settings ? { settings, settingsAt } : {}),
    ...(studyActivity ? { studyActivity } : {}),
    deleted,
  };
}

/**
 * Deterministic, order-independent digest of a snapshot's meaningful content.
 * Excludes ephemeral timestamps like garden.updatedAt so identical data on two
 * devices hashes identically and never triggers pointless sync loops.
 */
export function canonicalSnapshotHash(snap: SyncSnapshot): string {
  const sortIds = <T extends { id: string }>(arr: T[]) =>
    [...arr].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const sortMap = (m: Record<string, number>) =>
    Object.keys(m)
      .sort()
      .map((k) => [k, m[k]]);
  return JSON.stringify({
    v: snap.version,
    resetAt: snap.resetAt || 0,
    sessions: sortIds(snap.sessions),
    tasks: sortIds(snap.tasks),
    categories: sortIds(snap.categories),
    garden: {
      creditsApplied: snap.garden.creditsApplied,
      plants: sortIds(snap.garden.plants),
      unlocked: [...snap.garden.unlocked].sort(),
      growthEvents: [...snap.garden.growthEvents].sort((a, b) =>
        a.dayKey < b.dayKey ? -1 : a.dayKey > b.dayKey ? 1 : 0,
      ),
      settings: snap.garden.settings,
    },
    goalConfig: snap.goalConfig,
    goalConfigAt: snap.goalConfigAt || 0,
    pomodoroConfig: snap.pomodoroConfig,
    pomodoroConfigAt: snap.pomodoroConfigAt || 0,
    pomodoroLogs: sortIds(snap.pomodoroLogs),
    streakRecord: snap.streakRecord,
    settings: snap.settings ?? null,
    settingsAt: snap.settingsAt || 0,
    studyActivity: snap.studyActivity
      ? {
          sources: sortIds(snap.studyActivity.sources),
          videos: sortIds(snap.studyActivity.videos),
          records: sortIds(snap.studyActivity.records),
          rules: snap.studyActivity.rules,
          rulesAt: snap.studyActivity.rulesAt || 0,
          deleted: {
            sources: sortMap(snap.studyActivity.deleted.sources),
            videos: sortMap(snap.studyActivity.deleted.videos),
            records: sortMap(snap.studyActivity.deleted.records),
          },
        }
      : null,
    deleted: {
      sessions: sortMap(snap.deleted.sessions),
      tasks: sortMap(snap.deleted.tasks),
      categories: sortMap(snap.deleted.categories),
      plants: sortMap(snap.deleted.plants),
    },
  });
}

/** Count meaningful differences between two snapshots (for UI pending/merged badges). */
export function countSnapshotDiff(a: SyncSnapshot, b: SyncSnapshot): number {
  let diff = 0;
  const diffList = <T extends { id: string }>(xs: T[], ys: T[]) => {
    const xm = new Map(xs.map((r) => [r.id, JSON.stringify(r)]));
    const ym = new Map(ys.map((r) => [r.id, JSON.stringify(r)]));
    for (const [id, v] of xm) if (ym.get(id) !== v) diff += 1;
    for (const id of ym.keys()) if (!xm.has(id)) diff += 1;
  };
  diffList(a.sessions, b.sessions);
  diffList(a.tasks, b.tasks);
  diffList(a.categories, b.categories);
  diffList(a.pomodoroLogs, b.pomodoroLogs);
  diffList(a.garden.plants, b.garden.plants);
  if (JSON.stringify(a.goalConfig) !== JSON.stringify(b.goalConfig)) diff += 1;
  if (JSON.stringify(a.pomodoroConfig) !== JSON.stringify(b.pomodoroConfig)) diff += 1;
  if (JSON.stringify(a.settings ?? null) !== JSON.stringify(b.settings ?? null)) diff += 1;
  if (JSON.stringify(a.streakRecord) !== JSON.stringify(b.streakRecord)) diff += 1;
  if (a.garden.creditsApplied !== b.garden.creditsApplied) diff += 1;
  if (a.studyActivity || b.studyActivity) {
    diffList(a.studyActivity?.sources ?? [], b.studyActivity?.sources ?? []);
    diffList(a.studyActivity?.videos ?? [], b.studyActivity?.videos ?? []);
    diffList(a.studyActivity?.records ?? [], b.studyActivity?.records ?? []);
    if (JSON.stringify(a.studyActivity?.rules ?? null) !== JSON.stringify(b.studyActivity?.rules ?? null)) {
      diff += 1;
    }
  }
  return diff;
}

/* ---------------------------------------------------------------------------
   Paginated legacy table reader (read-only backfill for pre-003 accounts)
   --------------------------------------------------------------------------- */

type PageQueryResult<T> = { data: T[] | null; error: { message: string; code?: string } | null };

/** Fetch every page of rows from a query until fewer than pageSize rows return. */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageQueryResult<T>>,
  pageSize = LEGACY_PAGE_SIZE,
): Promise<{ rows: T[]; missing: boolean; error: { message: string; code?: string } | null }> {
  const rows: T[] = [];
  for (let page = 0; page < 1000; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) {
      const lower = (error.message || "").toLowerCase();
      if (
        error.code === "42P01" ||
        error.code === "42501" ||
        lower.includes("does not exist") ||
        lower.includes("could not find the table") ||
        lower.includes("permission denied")
      ) {
        return { rows: [], missing: true, error: null };
      }
      return { rows, missing: false, error };
    }
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return { rows, missing: false, error: null };
}

/**
 * Read-only, paginated fetch of any historical rows stored in the legacy
 * normalized tables (migrations 001/002). Never writes to or deletes those
 * tables, so existing database history is completely protected.
 */
export async function fetchLegacyCloudSnapshot(
  userId: string,
  baseGarden: GardenState,
): Promise<SyncSnapshot | null> {
  const supabase = getSupabase();
  if (!supabase || !userId) return null;

  const [sessRes, segRes, lapRes, catRes, taskRes, pomoRes] = await Promise.all([
    fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase
        .from("sessions")
        .select("*")
        .eq("user_id", userId)
        .order("started_at", { ascending: true })
        .range(from, to),
    ),
    fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase
        .from("segments")
        .select("*")
        .eq("user_id", userId)
        .order("started_at", { ascending: true })
        .range(from, to),
    ),
    fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase
        .from("laps")
        .select("*")
        .eq("user_id", userId)
        .order("lap_number", { ascending: true })
        .range(from, to),
    ),
    fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase
        .from("categories")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
    fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase
        .from("tasks")
        .select("*")
        .eq("user_id", userId)
        .order("updated_at_ms", { ascending: true })
        .range(from, to),
    ),
    fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase
        .from("pomodoro_logs")
        .select("*")
        .eq("user_id", userId)
        .order("started_at", { ascending: true })
        .range(from, to),
    ),
  ]);

  const hasAny =
    sessRes.rows.length > 0 ||
    catRes.rows.length > 0 ||
    taskRes.rows.length > 0 ||
    pomoRes.rows.length > 0;
  if (!hasAny) return null;

  const segsBySession = new Map<string, Segment[]>();
  for (const r of segRes.rows) {
    const sid = String(r.session_id ?? "");
    const st = num(r.started_at, NaN);
    if (!sid || !Number.isFinite(st)) continue;
    const dur = Math.max(0, num(r.duration));
    const paused = Math.max(0, num(r.paused_ms));
    const en = r.ended_at == null ? null : num(r.ended_at, st + dur + paused);
    const list = segsBySession.get(sid) ?? [];
    list.push({ startedAt: st, endedAt: en, duration: dur, pausedMs: paused });
    segsBySession.set(sid, list);
  }

  const lapsBySession = new Map<string, Lap[]>();
  for (const r of lapRes.rows) {
    const sid = String(r.session_id ?? "");
    const ts = num(r.timestamp, NaN);
    if (!sid || !Number.isFinite(ts)) continue;
    const list = lapsBySession.get(sid) ?? [];
    const rem = r.remaining == null ? undefined : Math.max(0, num(r.remaining));
    list.push({
      lapNumber: Math.max(1, Math.floor(num(r.lap_number, list.length + 1))),
      timestamp: ts,
      lapDuration: Math.max(0, num(r.lap_duration)),
      totalElapsed: Math.max(0, num(r.total_elapsed)),
      ...(rem !== undefined ? { remaining: rem } : {}),
    });
    lapsBySession.set(sid, list);
  }

  const sessions: Session[] = [];
  for (const r of sessRes.rows) {
    const id = String(r.id ?? "");
    const startedAt = num(r.started_at, NaN);
    if (!id || !Number.isFinite(startedAt)) continue;
    const duration = Math.max(0, num(r.duration));
    const endedAt = Math.max(startedAt, num(r.ended_at, startedAt + duration));
    const createdMs = Date.parse(String(r.created_at ?? "")) || startedAt;
    const updatedMs = Date.parse(String(r.updated_at ?? "")) || createdMs;
    const segs = segsBySession.get(id);
    const laps = lapsBySession.get(id);
    sessions.push({
      id,
      mode: r.mode === "other" ? "other" : "study",
      category: typeof r.category === "string" && r.category.trim() ? r.category : "Other",
      topic: typeof r.topic === "string" ? r.topic : "",
      task: typeof r.task === "string" ? r.task : "",
      timerType: r.timer_type === "countdown" ? "countdown" : "stopwatch",
      startedAt,
      endedAt,
      duration,
      pausedMs: Math.max(0, num(r.paused_ms)),
      ...(segs && segs.length > 0 ? { segments: segs } : {}),
      ...(laps && laps.length > 0 ? { laps } : {}),
      ...(typeof r.task_id === "string" && r.task_id ? { taskId: r.task_id } : {}),
      ...(r.pomodoro === true ? { pomodoro: true, pomodoroPhase: "focus" as const } : {}),
      createdAt: createdMs,
      updatedAt: updatedMs,
    });
  }

  const categories: Category[] = [];
  for (const r of catRes.rows) {
    if (r.is_custom !== true) continue;
    const cleaned = cleanCategory({
      id: r.id,
      mode: r.mode,
      name: r.name,
      description: r.description,
      isCustom: true,
      createdAt: Date.parse(String(r.created_at ?? "")) || Date.now(),
    });
    if (cleaned) categories.push(cleaned);
  }

  const tasks: Task[] = [];
  for (const r of taskRes.rows) {
    const cleaned = sanitizeTask({
      id: r.id,
      title: r.title,
      description: r.description,
      subject: r.subject,
      chapter: r.chapter,
      topic: r.topic,
      status: r.status === "todo" ? "pending" : r.status,
      priority: r.priority,
      scheduledAt: r.scheduled_at,
      deadlineAt: r.deadline_at,
      estimatedMs: r.estimated_ms,
      actualFocusMs: r.actual_focus_ms,
      reminderAt: r.reminder_at,
      tags: r.tags,
      notes: r.notes,
      subtasks: r.subtasks,
      activity: r.activity,
      createdAt: r.created_at_ms,
      updatedAt: r.updated_at_ms,
      completedAt: r.completed_at_ms,
    });
    if (cleaned) tasks.push(cleaned);
  }

  const pomodoroLogs: PomodoroLog[] = [];
  for (const r of pomoRes.rows) {
    const cleaned = cleanLog({
      id: r.id,
      phase: r.phase,
      cycle: r.cycle,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      durationMs: r.duration_ms,
      taskId: r.task_id,
    });
    if (cleaned) pomodoroLogs.push(cleaned);
  }

  return {
    version: 2,
    resetAt: 0,
    sessions,
    tasks,
    categories,
    garden: baseGarden,
    goalConfig: null,
    goalConfigAt: 0,
    pomodoroConfig: null,
    pomodoroConfigAt: 0,
    pomodoroLogs,
    streakRecord: null,
    deleted: emptyTombstones(),
  };
}

/* ---------------------------------------------------------------------------
   Cloud transport
   --------------------------------------------------------------------------- */

export interface CloudSyncResult {
  ok: boolean;
  snapshot: SyncSnapshot;
  /** True when a remote snapshot existed and was merged in. */
  pulled: boolean;
  /** True when a write was actually sent to Cloud Storage (skipped when identical). */
  pushed: boolean;
  /** True when the resulting merged snapshot differs from the starting local snapshot. */
  changed: boolean;
  /** Number of record-level differences merged from the cloud. */
  diffCount: number;
  revision?: number;
  error?: string;
  errorCode?: SyncErrorCode;
}

function classifyError(message: string, code?: string): { message: string; errorCode: SyncErrorCode } {
  const msg = message || "";
  const lower = msg.toLowerCase();
  if (code === "42P01" || lower.includes("does not exist") || lower.includes("could not find the table")) {
    return {
      errorCode: "setup",
      message: "Cloud Storage isn't set up yet — apply the database migrations from the setup guide.",
    };
  }
  if (code === "42501" || lower.includes("row-level security") || lower.includes("permission denied")) {
    return {
      errorCode: "permission",
      message: "Cloud rejected the request (permission denied).",
    };
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror") || lower.includes("load failed")) {
    return {
      errorCode: "offline",
      message: "Offline — changes are saved locally and will sync when you reconnect.",
    };
  }
  if (
    lower.includes("jwt") ||
    lower.includes("token") ||
    lower.includes("expired") ||
    code === "PGRST301" ||
    code === "PGRST303"
  ) {
    return {
      errorCode: "auth_expired",
      message: "Authentication expired — please sign in again to continue syncing.",
    };
  }
  if (lower.includes("cloud_snapshots_size_check")) {
    return {
      errorCode: "too_large",
      message: "Your backup is too large to sync (6 MB limit).",
    };
  }
  return {
    errorCode: "unknown",
    /* Never surface provider-internal wording to the user. */
    message: (msg || "Sync failed.").replace(/supabase/gi, "cloud"),
  };
}

/**
 * Pull the user's cloud snapshot (and optionally backfill any legacy normalized
 * table rows across all pages), merge deterministically with `local`, skip the
 * remote write when nothing actually changed, and push with optimistic
 * concurrency locking when local changes need uploading.
 */
export async function syncWithCloud(
  userId: string,
  local: SyncSnapshot,
  opts: { force?: boolean; includeLegacy?: boolean } = {},
): Promise<CloudSyncResult> {
  const supabase = getSupabase();
  if (!supabase) {
    return {
      ok: false,
      snapshot: local,
      pulled: false,
      pushed: false,
      changed: false,
      diffCount: 0,
      error: "Cloud sync is not configured.",
      errorCode: "setup",
    };
  }
  if (!userId) {
    return {
      ok: false,
      snapshot: local,
      pulled: false,
      pushed: false,
      changed: false,
      diffCount: 0,
      error: "Not signed in.",
      errorCode: "auth_expired",
    };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      ok: false,
      snapshot: local,
      pulled: false,
      pushed: false,
      changed: false,
      diffCount: 0,
      error: "Offline — changes are saved locally and will sync when you reconnect.",
      errorCode: "offline",
    };
  }

  const localHash = canonicalSnapshotHash(local);

  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error: pullError } = await supabase
      .from("cloud_snapshots")
      .select("data, revision")
      .eq("user_id", userId)
      .maybeSingle();

    if (pullError) {
      const classified = classifyError(pullError.message, pullError.code);
      return {
        ok: false,
        snapshot: local,
        pulled: false,
        pushed: false,
        changed: false,
        diffCount: 0,
        error: classified.message,
        errorCode: classified.errorCode,
      };
    }

    const remoteRevision = row ? Math.max(1, Number(row.revision) || 1) : 0;
    const remoteSnap = row ? sanitizeSnapshot(row.data) : null;
    const remoteHash = remoteSnap ? canonicalSnapshotHash(remoteSnap) : null;

    /* On first sync for an account (or explicit legacy backfill), read all pages
       of any historical rows in legacy normalized tables without modifying them. */
    let legacySnap: SyncSnapshot | null = null;
    if (!opts.force && (opts.includeLegacy || !row)) {
      legacySnap = await fetchLegacyCloudSnapshot(userId, local.garden).catch(() => null);
    }

    let merged = local;
    if (opts.force) {
      merged = local;
    } else {
      if (remoteSnap) merged = mergeSnapshots(merged, remoteSnap);
      if (legacySnap) merged = mergeSnapshots(merged, legacySnap);
    }

    const mergedHash = canonicalSnapshotHash(merged);
    const changed = mergedHash !== localHash;
    const diffCount = changed ? countSnapshotDiff(local, merged) : 0;

    /* Skip unnecessary writes when cloud already holds this exact canonical state. */
    const needsPush = opts.force || !remoteSnap || mergedHash !== remoteHash;
    if (!needsPush) {
      return {
        ok: true,
        snapshot: merged,
        pulled: Boolean(row),
        pushed: false,
        changed,
        diffCount,
        revision: remoteRevision,
      };
    }

    let serialized: string;
    try {
      serialized = JSON.stringify(merged);
    } catch {
      return {
        ok: false,
        snapshot: local,
        pulled: Boolean(row),
        pushed: false,
        changed: false,
        diffCount: 0,
        error: "Couldn't prepare your data for sync.",
        errorCode: "unknown",
      };
    }
    if (serialized.length > MAX_SNAPSHOT_BYTES) {
      return {
        ok: false,
        snapshot: local,
        pulled: Boolean(row),
        pushed: false,
        changed: false,
        diffCount: 0,
        error: "Your backup is too large to sync (6 MB limit).",
        errorCode: "too_large",
      };
    }

    const payload = JSON.parse(serialized) as SyncSnapshot;
    const clientUpdatedAt = new Date().toISOString();

    if (!row) {
      const { error: insertError } = await supabase.from("cloud_snapshots").insert({
        user_id: userId,
        data: payload,
        revision: 1,
        client_updated_at: clientUpdatedAt,
      });
      if (insertError) {
        if (insertError.code === "23505") continue; // another device created it first
        const classified = classifyError(insertError.message, insertError.code);
        return {
          ok: false,
          snapshot: local,
          pulled: false,
          pushed: false,
          changed: false,
          diffCount: 0,
          error: classified.message,
          errorCode: classified.errorCode,
        };
      }
      return {
        ok: true,
        snapshot: merged,
        pulled: Boolean(legacySnap),
        pushed: true,
        changed,
        diffCount,
        revision: 1,
      };
    }

    const { data: updated, error: updateError } = await supabase
      .from("cloud_snapshots")
      .update({
        data: payload,
        revision: remoteRevision + 1,
        client_updated_at: clientUpdatedAt,
      })
      .eq("user_id", userId)
      .eq("revision", remoteRevision)
      .select("revision");

    if (updateError) {
      const classified = classifyError(updateError.message, updateError.code);
      return {
        ok: false,
        snapshot: local,
        pulled: true,
        pushed: false,
        changed: false,
        diffCount: 0,
        error: classified.message,
        errorCode: classified.errorCode,
      };
    }
    if (!updated || updated.length === 0) continue; // revision changed — re-pull and retry
    return {
      ok: true,
      snapshot: merged,
      pulled: true,
      pushed: true,
      changed,
      diffCount,
      revision: remoteRevision + 1,
    };
  }

  return {
    ok: false,
    snapshot: local,
    pulled: false,
    pushed: false,
    changed: false,
    diffCount: 0,
    error: "Sync conflict — another device was saving at the same time. Try again.",
    errorCode: "conflict",
  };
}

/** Remove the signed-in user's cloud snapshot (used by account deletion helpers). */
export async function deleteCloudSnapshot(userId: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "Cloud sync is not configured." };
  const { error } = await supabase.from("cloud_snapshots").delete().eq("user_id", userId);
  if (error) return { ok: false, error: classifyError(error.message, error.code).message };
  return { ok: true };
}
