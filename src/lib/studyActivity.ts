/* ---------------------------------------------------------------------------
   Intelligent Study Activity Monitoring — pure domain engine.

   Browser-honest by design:
   * Only official in-workspace playback via the YouTube IFrame Player API is
     classified as verified PRODUCTIVE time (and only for approved video IDs).
   * Unapproved YouTube videos are classified as DISTRACTED and never count
     as productive time.
   * External websites (ChatGPT, NotebookLM, custom sites opened in another
     tab) cannot be monitored by standard browser security, so they are always
     labeled UNVERIFIED and NEVER mixed into verified productive totals.
   * Buffering, paused playback, hidden tabs (past grace period), and idle
     periods never count as productive playback time.
   --------------------------------------------------------------------------- */

import { dayKey, nextDayStart, startOfDay, startOfMonth, startOfWeek, addDays, uid, type Segment, type Session } from "./core";

export type ActivityState =
  | "PRODUCTIVE"
  | "IDLE"
  | "DISTRACTED"
  | "PAUSED"
  | "UNVERIFIED";

export type SourceKind = "youtube" | "chatgpt" | "notebooklm" | "custom";

export interface StudySource {
  id: string;
  name: string;
  url: string;
  kind: SourceKind;
  category: string;
  enabled: boolean;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ApprovedVideo {
  id: string;
  videoId: string; // canonical 11-character YouTube video ID
  title: string;
  subject: string;
  sourceId?: string;
  url: string;
  approved: boolean;
  createdAt: number;
  updatedAt: number;
}

export type ActivityClassification = "PRODUCTIVE" | "DISTRACTED" | "IDLE" | "UNVERIFIED";

export interface ActivityRecord {
  id: string;
  sourceId?: string;
  sourceName: string;
  sourceKind: SourceKind;
  videoId?: string;
  videoTitle?: string;
  classification: ActivityClassification;
  /** True ONLY for verified in-workspace tracking (e.g. approved YouTube IFrame API). */
  verified: boolean;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  idleMs: number;
  createdAt: number;
  updatedAt: number;
}

export type MonitoringMode = "strict" | "flexible";

export interface ActivityRules {
  /** Seconds after leaving MyTimer tab before productive playback pauses. */
  gracePeriodSec: number;
  /** Seconds without user activity before transitioning to IDLE. */
  idleTimeoutSec: number;
  autoPause: boolean;
  confirmResume: boolean;
  mode: MonitoringMode;
}

export interface StudyActivityTombstones {
  sources: Record<string, number>;
  videos: Record<string, number>;
  records: Record<string, number>;
}

export interface StudyActivitySnapshot {
  sources: StudySource[];
  videos: ApprovedVideo[];
  records: ActivityRecord[];
  rules: ActivityRules;
  rulesAt: number;
  deleted: StudyActivityTombstones;
}

export const DEFAULT_ACTIVITY_RULES: ActivityRules = {
  gracePeriodSec: 10,
  idleTimeoutSec: 120,
  autoPause: true,
  confirmResume: true,
  mode: "strict",
};

export function emptyStudyActivityTombstones(): StudyActivityTombstones {
  return { sources: {}, videos: {}, records: {} };
}

export function defaultStudySources(now = Date.now()): StudySource[] {
  return [
    {
      id: "src-youtube",
      name: "YouTube",
      url: "https://www.youtube.com",
      kind: "youtube",
      category: "Video Learning",
      enabled: true,
      description: "Verified playback inside Study Workspace using the official YouTube Player API.",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "src-chatgpt",
      name: "ChatGPT",
      url: "https://chatgpt.com",
      kind: "chatgpt",
      category: "AI Study Assistant",
      enabled: true,
      description: "Opens externally — activity outside MyTimer is marked UNVERIFIED.",
      createdAt: now + 1,
      updatedAt: now + 1,
    },
    {
      id: "src-notebooklm",
      name: "NotebookLM",
      url: "https://notebooklm.google.com",
      kind: "notebooklm",
      category: "Notes & Research",
      enabled: true,
      description: "Opens externally — activity outside MyTimer is marked UNVERIFIED.",
      createdAt: now + 2,
      updatedAt: now + 2,
    },
  ];
}

export function defaultStudyActivitySnapshot(now = Date.now()): StudyActivitySnapshot {
  return {
    sources: defaultStudySources(now),
    videos: [],
    records: [],
    rules: { ...DEFAULT_ACTIVITY_RULES },
    rulesAt: 0,
    deleted: emptyStudyActivityTombstones(),
  };
}

/* ----------------------------- validation ------------------------------- */

const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

/** Extract a canonical 11-character YouTube video ID from a URL or raw ID. */
export function extractYouTubeVideoId(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (YT_ID_RE.test(raw)) return raw;
  try {
    const u = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
    if (host === "youtu.be") {
      const seg = u.pathname.split("/").filter(Boolean)[0] ?? "";
      return YT_ID_RE.test(seg) ? seg : null;
    }
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const v = u.searchParams.get("v");
      if (v && YT_ID_RE.test(v)) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length >= 2 && ["embed", "shorts", "live", "v"].includes(parts[0])) {
        return YT_ID_RE.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function canonicalYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizeActivityRules(input: Partial<ActivityRules> | null | undefined): ActivityRules {
  const r = input ?? {};
  const num = (v: unknown, fb: number, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  return {
    gracePeriodSec: num(r.gracePeriodSec, DEFAULT_ACTIVITY_RULES.gracePeriodSec, 0, 300),
    idleTimeoutSec: num(r.idleTimeoutSec, DEFAULT_ACTIVITY_RULES.idleTimeoutSec, 15, 3600),
    autoPause: r.autoPause !== false,
    confirmResume: r.confirmResume !== false,
    mode: r.mode === "flexible" ? "flexible" : "strict",
  };
}

export function makeStudySource(
  input: Omit<StudySource, "id" | "createdAt" | "updatedAt">,
  now = Date.now(),
): StudySource {
  return {
    id: uid(),
    name: input.name.trim().slice(0, 80) || "Custom Source",
    url: input.url.trim(),
    kind: input.kind,
    category: input.category.trim().slice(0, 60) || "Study",
    enabled: input.enabled,
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, 240) } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export function makeApprovedVideo(
  input: { urlOrId: string; title: string; subject: string; sourceId?: string; approved?: boolean },
  now = Date.now(),
): ApprovedVideo | null {
  const videoId = extractYouTubeVideoId(input.urlOrId);
  if (!videoId) return null;
  return {
    id: uid(),
    videoId,
    title: input.title.trim().slice(0, 140) || `Video ${videoId}`,
    subject: input.subject.trim().slice(0, 60) || "General",
    ...(input.sourceId ? { sourceId: input.sourceId } : {}),
    url: canonicalYouTubeUrl(videoId),
    approved: input.approved !== false,
    createdAt: now,
    updatedAt: now,
  };
}

/* --------------------- unified productivity detector --------------------- */

/**
 * YouTube IFrame Player API numeric states:
 *   -1 unstarted · 0 ended · 1 playing · 2 paused · 3 buffering · 5 video cued
 */
export interface PlaybackContext {
  ytState: number;
  videoId: string | null;
  isApprovedVideo: boolean;
  youtubeEnabled: boolean;
  tabHidden: boolean;
  hiddenForMs: number;
  idleForMs: number;
  awaitingResumeConfirm: boolean;
  rules: ActivityRules;
  /** Keep counting productive time when an already-started approved video is paused (e.g. notes/practice). */
  keepCountingWhenPaused?: boolean;
}

export interface PlaybackDecision {
  state: ActivityState;
  countsAsProductive: boolean;
  reason: string;
}

export function resolvePlaybackState(ctx: PlaybackContext): PlaybackDecision {
  if (!ctx.videoId) {
    return { state: "PAUSED", countsAsProductive: false, reason: "Select or load a YouTube video to begin." };
  }
  if (!ctx.youtubeEnabled) {
    return { state: "PAUSED", countsAsProductive: false, reason: "YouTube source is disabled in Study Sources." };
  }
  if (ctx.awaitingResumeConfirm) {
    return { state: "PAUSED", countsAsProductive: false, reason: "Welcome back — confirm to resume verified tracking." };
  }
  if (ctx.tabHidden && ctx.rules.autoPause && ctx.hiddenForMs >= ctx.rules.gracePeriodSec * 1000) {
    return { state: "PAUSED", countsAsProductive: false, reason: "Paused after leaving MyTimer tab." };
  }
  if (ctx.ytState === 3) {
    return { state: "PAUSED", countsAsProductive: false, reason: "Buffering — playback time paused." };
  }
  if (ctx.ytState === 0) {
    return { state: "PAUSED", countsAsProductive: false, reason: "Video ended." };
  }
  if (ctx.ytState === 2) {
    if (ctx.keepCountingWhenPaused && ctx.isApprovedVideo) {
      if (ctx.rules.autoPause && ctx.idleForMs >= ctx.rules.idleTimeoutSec * 1000) {
        return { state: "IDLE", countsAsProductive: false, reason: "No recent interaction — marked idle." };
      }
      return {
        state: "PRODUCTIVE",
        countsAsProductive: true,
        reason: "Video paused — productive timer continues for notes & practice.",
      };
    }
    return { state: "PAUSED", countsAsProductive: false, reason: "Video paused." };
  }
  if (ctx.ytState !== 1) {
    return { state: "PAUSED", countsAsProductive: false, reason: "Waiting for playback to start." };
  }
  /* Video is actively playing (ytState === 1). */
  if (!ctx.isApprovedVideo) {
    return {
      state: "DISTRACTED",
      countsAsProductive: false,
      reason:
        ctx.rules.mode === "strict"
          ? "Unapproved video — productive counting stopped."
          : "Unapproved video — logged separately from verified study time.",
    };
  }
  if (ctx.rules.autoPause && ctx.idleForMs >= ctx.rules.idleTimeoutSec * 1000) {
    return { state: "IDLE", countsAsProductive: false, reason: "No recent interaction — marked idle." };
  }
  return { state: "PRODUCTIVE", countsAsProductive: true, reason: "Approved video playing — counting verified study time." };
}

/* ------------------------------ analytics -------------------------------- */

export type ActivityPeriod = "today" | "week" | "month" | "year" | "all";

export function activityPeriodRange(period: ActivityPeriod, now = Date.now()): { from: number; to: number } {
  const todayStart = startOfDay(now);
  switch (period) {
    case "today":
      return { from: todayStart, to: nextDayStart(todayStart) };
    case "week":
      return { from: startOfWeek(now), to: nextDayStart(todayStart) };
    case "month":
      return { from: startOfMonth(now), to: nextDayStart(todayStart) };
    case "year": {
      const y = new Date(now).getFullYear();
      return { from: startOfDay(new Date(y, 0, 1).getTime()), to: startOfDay(new Date(y + 1, 0, 1).getTime()) };
    }
    default:
      return { from: 0, to: Number.MAX_SAFE_INTEGER };
  }
}

export interface PlatformStat {
  sourceId: string;
  name: string;
  kind: SourceKind;
  verifiedProductiveMs: number;
  unproductiveMs: number;
  idleMs: number;
  unverifiedMs: number;
  sessions: number;
}

export interface VideoStat {
  videoId: string;
  title: string;
  verifiedProductiveMs: number;
  unproductiveMs: number;
  sessions: number;
  approved: boolean;
}

export interface ActivityAnalytics {
  verifiedProductiveMs: number;
  unproductiveMs: number;
  idleMs: number;
  unverifiedMs: number;
  sessionCount: number;
  byPlatform: PlatformStat[];
  byVideo: VideoStat[];
  mostUsedPlatform: PlatformStat | null;
  mostWatchedVideo: VideoStat | null;
  heatmapByDay: Map<string, number>;
  recentDays: Array<{ key: string; ts: number; productiveMs: number }>;
}

export function computeActivityAnalytics(
  records: ActivityRecord[],
  sources: StudySource[],
  videos: ApprovedVideo[],
  period: ActivityPeriod = "all",
  now = Date.now(),
): ActivityAnalytics {
  const { from, to } = activityPeriodRange(period, now);
  const filtered = records.filter((r) => r.startedAt >= from && r.startedAt < to);
  const approvedIds = new Set(videos.filter((v) => v.approved).map((v) => v.videoId));
  const sourceById = new Map(sources.map((s) => [s.id, s]));

  let verifiedProductiveMs = 0;
  let unproductiveMs = 0;
  let idleMs = 0;
  let unverifiedMs = 0;

  const platformMap = new Map<string, PlatformStat>();
  const videoMap = new Map<string, VideoStat>();
  const heatmapByDay = new Map<string, number>();

  for (const r of filtered) {
    const dur = Math.max(0, r.durationMs);
    const idl = Math.max(0, r.idleMs);
    idleMs += idl;

    const pKey = r.sourceId ?? `kind:${r.sourceKind}:${r.sourceName}`;
    const sourceMeta = r.sourceId ? sourceById.get(r.sourceId) : undefined;
    const plat = platformMap.get(pKey) ?? {
      sourceId: pKey,
      name: sourceMeta?.name ?? r.sourceName,
      kind: sourceMeta?.kind ?? r.sourceKind,
      verifiedProductiveMs: 0,
      unproductiveMs: 0,
      idleMs: 0,
      unverifiedMs: 0,
      sessions: 0,
    };
    plat.sessions += 1;
    plat.idleMs += idl;

    if (r.verified && r.classification === "PRODUCTIVE") {
      verifiedProductiveMs += dur;
      plat.verifiedProductiveMs += dur;
      const dk = dayKey(r.startedAt);
      heatmapByDay.set(dk, (heatmapByDay.get(dk) ?? 0) + dur);
    } else if (r.classification === "DISTRACTED") {
      unproductiveMs += dur;
      plat.unproductiveMs += dur;
    } else if (r.classification === "IDLE") {
      idleMs += dur;
      plat.idleMs += dur;
    } else {
      /* UNVERIFIED external launches NEVER mix into verified productive time. */
      unverifiedMs += dur;
      plat.unverifiedMs += dur;
    }
    platformMap.set(pKey, plat);

    if (r.videoId) {
      const vs = videoMap.get(r.videoId) ?? {
        videoId: r.videoId,
        title: r.videoTitle || r.videoId,
        verifiedProductiveMs: 0,
        unproductiveMs: 0,
        sessions: 0,
        approved: approvedIds.has(r.videoId),
      };
      vs.sessions += 1;
      if (r.verified && r.classification === "PRODUCTIVE") vs.verifiedProductiveMs += dur;
      else if (r.classification === "DISTRACTED") vs.unproductiveMs += dur;
      videoMap.set(r.videoId, vs);
    }
  }

  /* Ensure daily heatmap covers all-time verified productive records for the 12-week grid. */
  if (period !== "all") {
    for (const r of records) {
      if (!r.verified || r.classification !== "PRODUCTIVE") continue;
      const dk = dayKey(r.startedAt);
      if (!heatmapByDay.has(dk)) heatmapByDay.set(dk, 0);
    }
  }

  const byPlatform = [...platformMap.values()].sort(
    (a, b) =>
      b.verifiedProductiveMs - a.verifiedProductiveMs ||
      b.unverifiedMs - a.unverifiedMs ||
      b.sessions - a.sessions,
  );
  const byVideo = [...videoMap.values()].sort(
    (a, b) => b.verifiedProductiveMs - a.verifiedProductiveMs || b.unproductiveMs - a.unproductiveMs,
  );

  const todayStart = startOfDay(now);
  const recentDays: Array<{ key: string; ts: number; productiveMs: number }> = [];
  for (let i = 83; i >= 0; i--) {
    const ts = addDays(todayStart, -i);
    const key = dayKey(ts);
    recentDays.push({ key, ts, productiveMs: heatmapByDay.get(key) ?? 0 });
  }

  return {
    verifiedProductiveMs,
    unproductiveMs,
    idleMs,
    unverifiedMs,
    sessionCount: filtered.length,
    byPlatform,
    byVideo,
    mostUsedPlatform: byPlatform.find((p) => p.verifiedProductiveMs > 0) ?? byPlatform[0] ?? null,
    mostWatchedVideo: byVideo.find((v) => v.verifiedProductiveMs > 0) ?? byVideo[0] ?? null,
    heatmapByDay,
    recentDays,
  };
}

export function sourceTimeTotals(
  records: ActivityRecord[],
  sourceId: string,
  now = Date.now(),
): { dailyVerifiedMs: number; totalVerifiedMs: number; totalUnverifiedMs: number } {
  const todayKey = dayKey(now);
  let dailyVerifiedMs = 0;
  let totalVerifiedMs = 0;
  let totalUnverifiedMs = 0;
  for (const r of records) {
    if (r.sourceId !== sourceId) continue;
    if (r.verified && r.classification === "PRODUCTIVE") {
      totalVerifiedMs += Math.max(0, r.durationMs);
      if (dayKey(r.startedAt) === todayKey) dailyVerifiedMs += Math.max(0, r.durationMs);
    } else if (!r.verified || r.classification === "UNVERIFIED") {
      totalUnverifiedMs += Math.max(0, r.durationMs);
    }
  }
  return { dailyVerifiedMs, totalVerifiedMs, totalUnverifiedMs };
}

/* -------------------------- sanitize & merge ----------------------------- */

const num = (v: unknown, fb = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
};

export function sanitizeStudySource(raw: unknown): StudySource | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  if (typeof r.name !== "string" || !r.name.trim()) return null;
  if (typeof r.url !== "string" || !isValidHttpUrl(r.url)) return null;
  const kind: SourceKind =
    r.kind === "youtube" || r.kind === "chatgpt" || r.kind === "notebooklm" ? r.kind : "custom";
  const createdAt = Math.max(1, num(r.createdAt, Date.now()));
  const updatedAt = Math.max(createdAt, num(r.updatedAt, createdAt));
  return {
    id: r.id,
    name: r.name.trim().slice(0, 80),
    url: r.url.trim(),
    kind,
    category: typeof r.category === "string" && r.category.trim() ? r.category.trim().slice(0, 60) : "Study",
    enabled: r.enabled !== false,
    ...(typeof r.description === "string" && r.description.trim()
      ? { description: r.description.trim().slice(0, 240) }
      : {}),
    createdAt,
    updatedAt,
  };
}

export function sanitizeApprovedVideo(raw: unknown): ApprovedVideo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  const videoId = extractYouTubeVideoId(String(r.videoId ?? r.url ?? ""));
  if (!videoId) return null;
  const createdAt = Math.max(1, num(r.createdAt, Date.now()));
  const updatedAt = Math.max(createdAt, num(r.updatedAt, createdAt));
  return {
    id: r.id,
    videoId,
    title: typeof r.title === "string" && r.title.trim() ? r.title.trim().slice(0, 140) : `Video ${videoId}`,
    subject: typeof r.subject === "string" && r.subject.trim() ? r.subject.trim().slice(0, 60) : "General",
    ...(typeof r.sourceId === "string" && r.sourceId ? { sourceId: r.sourceId } : {}),
    url: canonicalYouTubeUrl(videoId),
    approved: r.approved !== false,
    createdAt,
    updatedAt,
  };
}

export function sanitizeActivityRecord(raw: unknown): ActivityRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  const startedAt = num(r.startedAt, NaN);
  if (!Number.isFinite(startedAt) || startedAt <= 0) return null;
  const durationMs = Math.max(0, num(r.durationMs));
  const rawEnd = num(r.endedAt, startedAt + durationMs);
  const endedAt = rawEnd >= startedAt ? rawEnd : startedAt + durationMs;
  const sourceKind: SourceKind =
    r.sourceKind === "youtube" || r.sourceKind === "chatgpt" || r.sourceKind === "notebooklm"
      ? r.sourceKind
      : "custom";
  const classification: ActivityClassification =
    r.classification === "PRODUCTIVE" ||
    r.classification === "DISTRACTED" ||
    r.classification === "IDLE"
      ? r.classification
      : "UNVERIFIED";
  const verified = Boolean(r.verified) && classification === "PRODUCTIVE";
  const createdAt = Math.max(1, num(r.createdAt, startedAt));
  const updatedAt = Math.max(createdAt, num(r.updatedAt, endedAt));
  return {
    id: r.id,
    ...(typeof r.sourceId === "string" && r.sourceId ? { sourceId: r.sourceId } : {}),
    sourceName: typeof r.sourceName === "string" && r.sourceName.trim() ? r.sourceName.trim().slice(0, 80) : "Study Source",
    sourceKind,
    ...(typeof r.videoId === "string" && YT_ID_RE.test(r.videoId) ? { videoId: r.videoId } : {}),
    ...(typeof r.videoTitle === "string" && r.videoTitle.trim() ? { videoTitle: r.videoTitle.trim().slice(0, 140) } : {}),
    classification,
    verified,
    startedAt,
    endedAt,
    durationMs,
    idleMs: Math.max(0, num(r.idleMs)),
    createdAt,
    updatedAt,
  };
}

function sanitizeTombstoneMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, ts] of Object.entries(raw as Record<string, unknown>)) {
    const n = num(ts, 0);
    if (id && n > 0) out[id] = n;
  }
  return out;
}

export function sanitizeStudyActivitySnapshot(raw: unknown): StudyActivitySnapshot {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sources = Array.isArray(r.sources)
    ? r.sources.map(sanitizeStudySource).filter((x): x is StudySource => x !== null)
    : [];
  const videos = Array.isArray(r.videos)
    ? r.videos.map(sanitizeApprovedVideo).filter((x): x is ApprovedVideo => x !== null)
    : [];
  const records = Array.isArray(r.records)
    ? r.records.map(sanitizeActivityRecord).filter((x): x is ActivityRecord => x !== null)
    : [];
  const del = (r.deleted && typeof r.deleted === "object" ? r.deleted : {}) as Record<string, unknown>;
  return {
    sources,
    videos,
    records,
    rules: normalizeActivityRules(r.rules as Partial<ActivityRules> | undefined),
    rulesAt: Math.max(0, num(r.rulesAt, 0)),
    deleted: {
      sources: sanitizeTombstoneMap(del.sources),
      videos: sanitizeTombstoneMap(del.videos),
      records: sanitizeTombstoneMap(del.records),
    },
  };
}

function mergeById<T extends { id: string; updatedAt: number; createdAt: number }>(
  local: T[],
  remote: T[],
  deleted: Record<string, number>,
  resetAt: number,
): T[] {
  const map = new Map<string, T>();
  const consider = (rec: T, isLocal: boolean) => {
    const ts = rec.updatedAt > 0 ? rec.updatedAt : rec.createdAt;
    if (resetAt > 0 && ts <= resetAt) return;
    const tomb = deleted[rec.id];
    if (tomb !== undefined && tomb >= ts) return;
    const existing = map.get(rec.id);
    if (!existing) {
      map.set(rec.id, rec);
      return;
    }
    const existingTs = existing.updatedAt > 0 ? existing.updatedAt : existing.createdAt;
    if (ts > existingTs || (ts === existingTs && isLocal)) map.set(rec.id, rec);
  };
  for (const r of remote) consider(r, false);
  for (const l of local) consider(l, true);
  return [...map.values()];
}

export function mergeStudyActivitySnapshots(
  local: StudyActivitySnapshot,
  remote: StudyActivitySnapshot,
  resetAt = 0,
): StudyActivitySnapshot {
  const mergeTombs = (a: Record<string, number>, b: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const src of [a, b]) {
      for (const [id, ts] of Object.entries(src)) {
        if (ts > resetAt) out[id] = Math.max(out[id] ?? 0, ts);
      }
    }
    return out;
  };
  const deleted: StudyActivityTombstones = {
    sources: mergeTombs(local.deleted.sources, remote.deleted.sources),
    videos: mergeTombs(local.deleted.videos, remote.deleted.videos),
    records: mergeTombs(local.deleted.records, remote.deleted.records),
  };
  const sources = mergeById(local.sources, remote.sources, deleted.sources, resetAt).sort(
    (a, b) => a.createdAt - b.createdAt,
  );
  const videos = mergeById(local.videos, remote.videos, deleted.videos, resetAt).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
  const records = mergeById(local.records, remote.records, deleted.records, resetAt).sort(
    (a, b) => b.startedAt - a.startedAt,
  );
  const useLocalRules = local.rulesAt >= remote.rulesAt;
  return {
    sources,
    videos,
    records,
    rules: useLocalRules ? local.rules : remote.rules,
    rulesAt: Math.max(local.rulesAt, remote.rulesAt),
    deleted,
  };
}

/* ------------------ grouping & original History sync --------------------- */

export interface ActivityGroup {
  key: string;
  dayKey: string;
  sourceId?: string;
  sourceName: string;
  sourceKind: SourceKind;
  videoId?: string;
  title: string;
  classification: ActivityClassification;
  verified: boolean;
  totalDurationMs: number;
  totalIdleMs: number;
  firstStartedAt: number;
  lastEndedAt: number;
  latestStartedAt: number;
  /** Individual playback/launch records, newest first. */
  items: ActivityRecord[];
}

/**
 * Group activity records by calendar day, source/video, classification, and
 * verification status so repeated short playback bursts collapse into a single
 * total-time row with expandable per-interval details.
 * Verified PRODUCTIVE records are never mixed with unverified/distracted/idle rows.
 */
export function groupActivityRecords(records: ActivityRecord[]): ActivityGroup[] {
  const map = new Map<string, ActivityGroup>();
  for (const r of records) {
    const dk = dayKey(r.startedAt);
    const srcPart = r.sourceId ?? `${r.sourceKind}:${r.sourceName}`;
    const vidPart = r.videoId ?? "";
    const key = `${dk}|${srcPart}|${vidPart}|${r.classification}|${r.verified ? "v" : "u"}`;
    const dur = Math.max(0, r.durationMs);
    const idl = Math.max(0, r.idleMs);
    const title = r.videoTitle || r.sourceName;
    const end = Math.max(r.endedAt, r.startedAt + dur);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        dayKey: dk,
        ...(r.sourceId ? { sourceId: r.sourceId } : {}),
        sourceName: r.sourceName,
        sourceKind: r.sourceKind,
        ...(r.videoId ? { videoId: r.videoId } : {}),
        title,
        classification: r.classification,
        verified: r.verified,
        totalDurationMs: dur,
        totalIdleMs: idl,
        firstStartedAt: r.startedAt,
        lastEndedAt: end,
        latestStartedAt: r.startedAt,
        items: [r],
      });
    } else {
      existing.totalDurationMs += dur;
      existing.totalIdleMs += idl;
      existing.firstStartedAt = Math.min(existing.firstStartedAt, r.startedAt);
      existing.lastEndedAt = Math.max(existing.lastEndedAt, end);
      if (r.startedAt >= existing.latestStartedAt) {
        existing.latestStartedAt = r.startedAt;
        if (r.videoTitle) existing.title = r.videoTitle;
      }
      existing.items.push(r);
    }
  }
  const groups = [...map.values()];
  for (const g of groups) {
    g.items.sort((a, b) => b.startedAt - a.startedAt);
  }
  groups.sort((a, b) => b.lastEndedAt - a.lastEndedAt || b.latestStartedAt - a.latestStartedAt);
  return groups;
}

/** Deterministic ID linking verified YouTube playback for a day+video into MyTimer History. */
export function youtubeSessionId(dk: string, videoId: string): string {
  return `yt-${dk}-${videoId}`;
}

export function isYouTubeActivitySession(s: Pick<Session, "id">): boolean {
  return s.id.startsWith("yt-");
}

/**
 * Build a single combined MyTimer `Session` from all verified PRODUCTIVE
 * YouTube `ActivityRecord`s sharing the same `(dayKey, videoId)`.
 * Respects any session delete tombstone by ignoring records at or before it.
 */
export function buildYouTubeSessionForKey(
  dk: string,
  videoId: string,
  records: ActivityRecord[],
  videos: ApprovedVideo[],
  sessionTombstoneAt = 0,
): Session | null {
  const qualifying = records
    .filter((r) => {
      if (r.sourceKind !== "youtube") return false;
      if (r.videoId !== videoId) return false;
      if (!r.verified || r.classification !== "PRODUCTIVE") return false;
      if (r.durationMs < 1000) return false;
      if (dayKey(r.startedAt) !== dk) return false;
      const recTs = Math.max(r.updatedAt, r.endedAt, r.createdAt);
      if (sessionTombstoneAt > 0 && recTs <= sessionTombstoneAt) return false;
      return true;
    })
    .sort((a, b) => a.startedAt - b.startedAt);

  if (qualifying.length === 0) return null;

  const videoMeta = videos.find((v) => v.videoId === videoId);
  const segments: Segment[] = qualifying.map((r) => {
    const dur = Math.round(Math.max(0, r.durationMs));
    const end = Math.max(r.endedAt, r.startedAt + dur);
    return {
      startedAt: r.startedAt,
      endedAt: end,
      duration: dur,
      pausedMs: 0,
    };
  });

  const totalDuration = segments.reduce((sum, s) => sum + s.duration, 0);
  if (totalDuration < 1000) return null;

  const startedAt = segments[0].startedAt;
  const endedAt = Math.max(...segments.map((s) => s.endedAt ?? s.startedAt + s.duration));
  const createdAt = Math.min(...qualifying.map((r) => r.createdAt || r.startedAt));
  const updatedAt = Math.max(...qualifying.map((r) => Math.max(r.updatedAt, r.endedAt, r.createdAt)));
  const latestTitle =
    [...qualifying].reverse().find((r) => r.videoTitle && r.videoTitle.trim())?.videoTitle?.trim() ||
    videoMeta?.title?.trim() ||
    videoId;

  return {
    id: youtubeSessionId(dk, videoId),
    mode: "study",
    category: videoMeta?.subject?.trim() || "YouTube",
    topic: latestTitle.slice(0, 140),
    task: "YouTube · verified",
    timerType: "stopwatch",
    startedAt,
    endedAt,
    duration: totalDuration,
    pausedMs: 0,
    segments,
    createdAt,
    updatedAt,
  };
}

/**
 * Reconcile all verified PRODUCTIVE YouTube records into missing or outdated
 * `Session` entries without overwriting newer manual user edits or resurrecting
 * tombstoned deletions. Returns only sessions that need to be inserted/updated.
 */
export function collectYouTubeSessionUpserts(
  records: ActivityRecord[],
  videos: ApprovedVideo[],
  existingSessions: Session[],
  deletedSessionTombstones: Record<string, number>,
): Session[] {
  const keys = new Map<string, { dk: string; videoId: string }>();
  for (const r of records) {
    if (r.sourceKind !== "youtube" || !r.videoId || !r.verified || r.classification !== "PRODUCTIVE") continue;
    if (r.durationMs < 1000) continue;
    const dk = dayKey(r.startedAt);
    const id = youtubeSessionId(dk, r.videoId);
    if (!keys.has(id)) keys.set(id, { dk, videoId: r.videoId });
  }

  const byId = new Map(existingSessions.map((s) => [s.id, s]));
  const upserts: Session[] = [];
  for (const [id, { dk, videoId }] of keys.entries()) {
    const built = buildYouTubeSessionForKey(dk, videoId, records, videos, deletedSessionTombstones[id] ?? 0);
    if (!built) continue;
    const existing = byId.get(id);
    if (!existing) {
      upserts.push(built);
      continue;
    }
    const existingTs = existing.updatedAt ?? existing.createdAt ?? 0;
    const builtTs = built.updatedAt ?? built.createdAt ?? 0;
    if (builtTs <= existingTs) continue;
    const sameStats =
      existing.duration === built.duration &&
      (existing.segments?.length ?? 0) === (built.segments?.length ?? 0) &&
      existing.startedAt === built.startedAt &&
      existing.endedAt === built.endedAt;
    if (!sameStats) upserts.push(built);
  }
  return upserts;
}

/* ------------------ persistent YouTube playback resume ------------------- */

export interface VideoProgressEntry {
  seconds: number;
  duration: number;
  updatedAt: number;
}

export type VideoProgressMap = Record<string, VideoProgressEntry>;

export function videoProgressStorageKey(userId: string | null | undefined): string {
  return `mytimer.yt.progress.v1.${userId ?? "guest"}`;
}

export function readVideoProgressMap(storageKey: string): VideoProgressMap {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: VideoProgressMap = {};
    for (const [vid, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!YT_ID_RE.test(vid) || !val || typeof val !== "object") continue;
      const o = val as Record<string, unknown>;
      const seconds = Number(o.seconds);
      const duration = Number(o.duration);
      const updatedAt = Number(o.updatedAt);
      if (Number.isFinite(seconds) && seconds >= 2) {
        out[vid] = {
          seconds: Math.floor(seconds),
          duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0,
          updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : 0,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeVideoProgressMap(storageKey: string, map: VideoProgressMap): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    /* ignore quota/private-mode errors */
  }
}

/**
 * Pure update helper for saved YouTube playback positions.
 * Clears progress when the video is near/at completion or below 2 seconds.
 */
export function updateVideoProgressEntry(
  prev: VideoProgressMap,
  videoId: string,
  seconds: number,
  duration = 0,
  now = Date.now(),
): VideoProgressMap {
  if (!YT_ID_RE.test(videoId) || !Number.isFinite(seconds)) return prev;
  const sec = Math.floor(seconds);
  const finished = duration > 0 && sec >= Math.max(2, Math.floor(duration) - 5);
  if (sec < 2 || finished) {
    if (!(videoId in prev)) return prev;
    const next = { ...prev };
    delete next[videoId];
    return next;
  }
  return {
    ...prev,
    [videoId]: {
      seconds: sec,
      duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0,
      updatedAt: now,
    },
  };
}

/** Format seconds into m:ss or h:mm:ss for compact resume badges. */
export function fmtVideoTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
}

/** Total verified PRODUCTIVE ms already recorded today for a specific YouTube video ID. */
export function todayVerifiedMsForVideo(
  records: ActivityRecord[],
  videoId: string | null | undefined,
  now = Date.now(),
): number {
  if (!videoId) return 0;
  const dk = dayKey(now);
  let total = 0;
  for (const r of records) {
    if (r.sourceKind !== "youtube" || r.videoId !== videoId) continue;
    if (!r.verified || r.classification !== "PRODUCTIVE") continue;
    if (dayKey(r.startedAt) === dk) total += Math.max(0, r.durationMs);
  }
  return total;
}
