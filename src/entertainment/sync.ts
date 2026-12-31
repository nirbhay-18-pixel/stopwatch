/* ---------------------------------------------------------------------------
   Entertainment Tracker — deterministic cloud sync & merge service.
   Talks ONLY to `public.entertainment_snapshots` (revision-checked JSONB backup)
   so it never interferes with existing `cloud_snapshots` or productivity tables.
   Merging is pure, idempotent, tombstone-aware, and duplicate-free.
--------------------------------------------------------------------------- */
import { getSupabase } from "../lib/supabase";
import {
  DEFAULT_ENTERTAINMENT_SETTINGS,
  type EntertainmentCategory,
  type EntertainmentCustomStopwatch,
  type EntertainmentEpisode,
  type EntertainmentItem,
  type EntertainmentLap,
  type EntertainmentSeason,
  type EntertainmentSnapshot,
  type EntertainmentTimerState,
  type EntertainmentTombstones,
  type EntertainmentWatchSession,
} from "./types";
import {
  normalizeEntSettings,
  sanitizeCategory,
  sanitizeCustomStopwatch,
  sanitizeEpisode,
  sanitizeItem,
  sanitizeLap,
  sanitizeSeason,
  sanitizeTimerState,
  sanitizeWatchSession,
} from "./utils";

export function emptyEntTombstones(): EntertainmentTombstones {
  return {
    items: {},
    seasons: {},
    episodes: {},
    sessions: {},
    customStopwatches: {},
    categories: {},
    laps: {},
  };
}

export function normalizeEntTombstones(raw: unknown): EntertainmentTombstones {
  const out = emptyEntTombstones();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  for (const key of Object.keys(out) as Array<keyof EntertainmentTombstones>) {
    const m = r[key];
    if (!m || typeof m !== "object") continue;
    for (const [id, ts] of Object.entries(m as Record<string, unknown>)) {
      const n = Number(ts);
      if (typeof id === "string" && id && Number.isFinite(n) && n > 0) out[key][id] = n;
    }
  }
  return out;
}

export function sanitizeEntSnapshot(raw: unknown): EntertainmentSnapshot {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    version: 1,
    resetAt: Math.max(0, Number(r.resetAt) || 0),
    items: Array.isArray(r.items) ? r.items.map(sanitizeItem).filter((x): x is EntertainmentItem => x !== null) : [],
    seasons: Array.isArray(r.seasons) ? r.seasons.map(sanitizeSeason).filter((x): x is EntertainmentSeason => x !== null) : [],
    episodes: Array.isArray(r.episodes) ? r.episodes.map(sanitizeEpisode).filter((x): x is EntertainmentEpisode => x !== null) : [],
    sessions: Array.isArray(r.sessions) ? r.sessions.map(sanitizeWatchSession).filter((x): x is EntertainmentWatchSession => x !== null) : [],
    timers: Array.isArray(r.timers) ? r.timers.map(sanitizeTimerState).filter((x): x is EntertainmentTimerState => x !== null) : [],
    customStopwatches: Array.isArray(r.customStopwatches)
      ? r.customStopwatches.map(sanitizeCustomStopwatch).filter((x): x is EntertainmentCustomStopwatch => x !== null)
      : [],
    laps: Array.isArray(r.laps) ? r.laps.map(sanitizeLap).filter((x): x is EntertainmentLap => x !== null) : [],
    categories: Array.isArray(r.categories) ? r.categories.map(sanitizeCategory).filter((x): x is EntertainmentCategory => x !== null) : [],
    settings: normalizeEntSettings((r.settings ?? DEFAULT_ENTERTAINMENT_SETTINGS) as never),
    deleted: normalizeEntTombstones(r.deleted),
  };
}

function mergeRecords<T extends { id: string }>(
  localList: T[],
  remoteList: T[],
  deleted: Record<string, number>,
  resetAt: number,
  tsOf: (r: T) => number,
): T[] {
  const map = new Map<string, T>();
  const consider = (rec: T, isLocal: boolean) => {
    const ts = tsOf(rec);
    if (ts > 0 && ts < resetAt) return;
    const delAt = deleted[rec.id];
    if (delAt && delAt >= ts) return;
    const existing = map.get(rec.id);
    if (!existing) {
      map.set(rec.id, rec);
      return;
    }
    const existingTs = tsOf(existing);
    if (ts > existingTs || (ts === existingTs && isLocal)) {
      map.set(rec.id, rec);
    }
  };
  for (const r of remoteList) consider(r, false);
  for (const l of localList) consider(l, true);
  return Array.from(map.values());
}

/** Pure deterministic merge — `local` wins exact timestamp ties.
 *  Preserves completion history and prevents duplicate sessions or timers. */
export function mergeEntSnapshots(
  local: EntertainmentSnapshot,
  remote: EntertainmentSnapshot,
): EntertainmentSnapshot {
  const resetAt = Math.max(local.resetAt || 0, remote.resetAt || 0);
  const deleted = emptyEntTombstones();
  for (const key of Object.keys(deleted) as Array<keyof EntertainmentTombstones>) {
    for (const src of [remote.deleted[key], local.deleted[key]]) {
      for (const [id, ts] of Object.entries(src)) {
        if (ts > resetAt) deleted[key][id] = Math.max(deleted[key][id] ?? 0, ts);
      }
    }
  }

  const items = mergeRecords(local.items, remote.items, deleted.items, resetAt, (i) => i.updatedAt || i.createdAt);
  const seasons = mergeRecords(local.seasons, remote.seasons, deleted.seasons, resetAt, (s) => s.updatedAt || s.createdAt);
  const episodes = mergeRecords(local.episodes, remote.episodes, deleted.episodes, resetAt, (e) => e.updatedAt || e.createdAt);
  const sessions = mergeRecords(local.sessions, remote.sessions, deleted.sessions, resetAt, (s) => s.updatedAt || s.createdAt);
  const customStopwatches = mergeRecords(
    local.customStopwatches,
    remote.customStopwatches,
    deleted.customStopwatches,
    resetAt,
    (c) => c.updatedAt || c.createdAt,
  );
  const categories = mergeRecords(local.categories, remote.categories, deleted.categories, resetAt, (c) => c.createdAt);
  const laps = mergeRecords(local.laps, remote.laps, deleted.laps, resetAt, (l) => l.createdAt);

  // Merge active timer states by targetKey (newest update wins; drop timers whose sessions are already finalized).
  const finalizedSessionIds = new Set(
    sessions.filter((s) => s.status === "completed" || s.status === "stopped").map((s) => s.id),
  );
  const timerMap = new Map<string, EntertainmentTimerState>();
  for (const src of [remote.timers, local.timers]) {
    for (const t of src) {
      if (finalizedSessionIds.has(t.sessionId)) continue;
      if (deleted.sessions[t.sessionId] && deleted.sessions[t.sessionId] >= t.updatedAt) continue;
      const existing = timerMap.get(t.targetKey);
      if (!existing || t.updatedAt >= existing.updatedAt) {
        timerMap.set(t.targetKey, t);
      }
    }
  }

  const settings =
    (local.settings.updatedAt || 0) >= (remote.settings.updatedAt || 0) ? local.settings : remote.settings;

  return {
    version: 1,
    resetAt,
    items,
    seasons,
    episodes,
    sessions,
    timers: Array.from(timerMap.values()),
    customStopwatches,
    laps,
    categories,
    settings,
    deleted,
  };
}

export interface EntSyncResult {
  merged: EntertainmentSnapshot;
  revision: number;
  syncedAt: number;
  pushed: boolean;
  changed: boolean;
}

function canonicalEntHash(s: EntertainmentSnapshot): string {
  const byId = <T extends { id: string }>(arr: T[]) =>
    [...arr].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byKey = (arr: EntertainmentTimerState[]) =>
    [...arr].sort((a, b) => (a.targetKey < b.targetKey ? -1 : a.targetKey > b.targetKey ? 1 : 0));
  const sortMap = (m: Record<string, number>) => Object.keys(m).sort().map((k) => [k, m[k]]);
  return JSON.stringify({
    resetAt: s.resetAt || 0,
    items: byId(s.items),
    seasons: byId(s.seasons),
    episodes: byId(s.episodes),
    sessions: byId(s.sessions),
    timers: byKey(s.timers),
    customStopwatches: byId(s.customStopwatches),
    laps: byId(s.laps),
    categories: byId(s.categories),
    settings: s.settings,
    deleted: {
      items: sortMap(s.deleted.items),
      seasons: sortMap(s.deleted.seasons),
      episodes: sortMap(s.deleted.episodes),
      sessions: sortMap(s.deleted.sessions),
      customStopwatches: sortMap(s.deleted.customStopwatches),
      categories: sortMap(s.deleted.categories),
      laps: sortMap(s.deleted.laps),
    },
  });
}

/** Pulls, merges deterministically, skips writes when identical, and pushes with optimistic revision locking. */
export async function syncEntertainmentWithCloud(
  userId: string,
  local: EntertainmentSnapshot,
): Promise<EntSyncResult> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Cloud sync is not configured.");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("Offline — entertainment changes are saved locally.");
  }

  const localHash = canonicalEntHash(local);
  const table = "entertainment_snapshots";
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: row, error: readErr } = await supabase
      .from(table)
      .select("data, revision")
      .eq("user_id", userId)
      .maybeSingle();

    if (readErr) {
      if (readErr.code === "42P01" || /does not exist/i.test(readErr.message)) {
        throw new Error("Entertainment cloud table not installed yet. Run migration 004_entertainment_tracker.sql.");
      }
      throw new Error(readErr.message || "Failed to read entertainment cloud backup.");
    }

    const now = Date.now();
    if (!row) {
      const { error: insErr } = await supabase.from(table).insert({
        user_id: userId,
        data: local,
        revision: 1,
        client_updated_at: new Date(now).toISOString(),
      });
      if (!insErr) return { merged: local, revision: 1, syncedAt: now, pushed: true, changed: false };
      if (insErr.code === "23505") continue; // concurrent create — retry merge
      throw new Error(insErr.message || "Failed to create entertainment cloud backup.");
    }

    const remoteRev = Number(row.revision) || 1;
    const remote = sanitizeEntSnapshot(row.data);
    const remoteHash = canonicalEntHash(remote);
    const merged = mergeEntSnapshots(local, remote);
    const mergedHash = canonicalEntHash(merged);
    const changed = mergedHash !== localHash;

    /* Avoid redundant writes / revision bumps when cloud already matches merged state. */
    if (mergedHash === remoteHash) {
      return { merged, revision: remoteRev, syncedAt: now, pushed: false, changed };
    }

    const nextRev = remoteRev + 1;
    const { data: updated, error: updErr } = await supabase
      .from(table)
      .update({
        data: merged,
        revision: nextRev,
        client_updated_at: new Date(now).toISOString(),
      })
      .eq("user_id", userId)
      .eq("revision", remoteRev)
      .select("revision")
      .maybeSingle();

    if (updErr) throw new Error(updErr.message || "Failed to update entertainment cloud backup.");
    if (updated) return { merged, revision: nextRev, syncedAt: now, pushed: true, changed };
    // Revision conflict — loop and re-merge.
  }

  throw new Error("Entertainment sync conflict — please try again.");
}
