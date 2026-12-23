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
import type { Category, Session } from "./core";
import { mergeGarden, sanitizeGarden, type GardenState } from "./garden";
import { normalizeGoalConfig, type GoalConfig } from "./goals";
import { normalizePomodoroConfig, type PomodoroConfig, type PomodoroLog } from "./pomodoro";
import { sanitizeTask, type Task } from "./tasks";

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
  const endedAt = num(r.endedAt, NaN);
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) return null;
  const s: Session = {
    id: r.id,
    mode: r.mode,
    category: typeof r.category === "string" ? r.category : "Other",
    topic: typeof r.topic === "string" ? r.topic : "",
    task: typeof r.task === "string" ? r.task : "",
    timerType: r.timerType,
    startedAt,
    endedAt,
    duration: Math.max(0, num(r.duration)),
    pausedMs: Math.max(0, num(r.pausedMs)),
    createdAt: num(r.createdAt, startedAt),
  };
  if (Array.isArray(r.laps)) s.laps = r.laps as Session["laps"];
  if (Array.isArray(r.segments)) s.segments = r.segments as Session["segments"];
  if (typeof r.taskId === "string" && r.taskId) s.taskId = r.taskId;
  if (r.pomodoro === true) s.pomodoro = true;
  if (r.pomodoroPhase === "focus") s.pomodoroPhase = "focus";
  if (Number.isFinite(Number(r.updatedAt))) s.updatedAt = Number(r.updatedAt);
  return s;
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
    deleted: normalizeTombstones(r.deleted),
  };
}

const sessionTs = (s: Session): number => s.updatedAt ?? s.createdAt ?? 0;
const taskTs = (t: Task): number => t.updatedAt ?? t.createdAt ?? 0;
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
    deleted,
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
  error?: string;
}

function friendlyError(message: string, code?: string): string {
  const msg = message || "";
  const lower = msg.toLowerCase();
  if (code === "42P01" || lower.includes("does not exist") || lower.includes("could not find the table")) {
    return "Cloud Storage isn't set up yet — apply the database migrations from the setup guide.";
  }
  if (code === "42501" || lower.includes("row-level security") || lower.includes("permission denied")) {
    return "Cloud rejected the request (permission denied).";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror") || lower.includes("load failed")) {
    return "Couldn't reach the cloud — check your connection.";
  }
  if (lower.includes("jwt") || lower.includes("token") || code === "PGRST301" || code === "PGRST303") {
    return "Your session expired — please sign in again.";
  }
  if (lower.includes("cloud_snapshots_size_check")) {
    return "Your backup is too large to sync.";
  }
  /* Never surface provider-internal wording to the user. */
  return (msg || "Sync failed.").replace(/supabase/gi, "cloud");
}

/**
 * Pull the user's cloud snapshot, merge it with `local` (unless `force` is set,
 * in which case `local` is authoritative), push the merged result and return
 * it. Retries on optimistic-concurrency conflicts.
 */
export async function syncWithCloud(
  userId: string,
  local: SyncSnapshot,
  opts: { force?: boolean } = {},
): Promise<CloudSyncResult> {
  const supabase = getSupabase();
  if (!supabase) {
    return { ok: false, snapshot: local, pulled: false, error: "Cloud sync is not configured." };
  }
  if (!userId) {
    return { ok: false, snapshot: local, pulled: false, error: "Not signed in." };
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error: pullError } = await supabase
      .from("cloud_snapshots")
      .select("data, revision")
      .eq("user_id", userId)
      .maybeSingle();

    if (pullError) {
      return { ok: false, snapshot: local, pulled: false, error: friendlyError(pullError.message, pullError.code) };
    }

    const remoteRevision = row ? Math.max(1, Number(row.revision) || 1) : 0;
    const merged = row && !opts.force ? mergeSnapshots(local, sanitizeSnapshot(row.data)) : local;

    let serialized: string;
    try {
      serialized = JSON.stringify(merged);
    } catch {
      return { ok: false, snapshot: local, pulled: false, error: "Couldn't prepare your data for sync." };
    }
    if (serialized.length > MAX_SNAPSHOT_BYTES) {
      return { ok: false, snapshot: local, pulled: false, error: "Your backup is too large to sync (6 MB limit)." };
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
        return { ok: false, snapshot: local, pulled: false, error: friendlyError(insertError.message, insertError.code) };
      }
      return { ok: true, snapshot: merged, pulled: false };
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
      return { ok: false, snapshot: local, pulled: false, error: friendlyError(updateError.message, updateError.code) };
    }
    if (!updated || updated.length === 0) continue; // revision changed — re-pull and retry
    return { ok: true, snapshot: merged, pulled: true };
  }

  return {
    ok: false,
    snapshot: local,
    pulled: false,
    error: "Sync conflict — another device was saving at the same time. Try again.",
  };
}

/** Remove the signed-in user's cloud snapshot (used by account deletion helpers). */
export async function deleteCloudSnapshot(userId: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "Cloud sync is not configured." };
  const { error } = await supabase.from("cloud_snapshots").delete().eq("user_id", userId);
  if (error) return { ok: false, error: friendlyError(error.message, error.code) };
  return { ok: true };
}
