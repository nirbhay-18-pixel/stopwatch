/* ---------------------------------------------------------------------------
   Entertainment Tracker — pure utilities: exact wall-clock math, cross-midnight
   day splitting, formatting, sanitizers, CSV/JSON helpers.
--------------------------------------------------------------------------- */
import {
  DEFAULT_ENTERTAINMENT_SETTINGS,
  DEFAULT_HEATMAP_THRESHOLDS,
  type EntertainmentCategory,
  type EntertainmentCustomStopwatch,
  type EntertainmentEpisode,
  type EntertainmentItem,
  type EntertainmentLap,
  type EntertainmentSeason,
  type EntertainmentSegment,
  type EntertainmentSettings,
  type EntertainmentTimerState,
  type EntertainmentWatchSession,
  type HeatmapThresholds,
} from "./types";

/* ---------------------------------- ids ---------------------------------- */
export function entUid(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    /* fallback below */
  }
  return `ent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ---------------------------- timer key helpers -------------------------- */
export const movieTimerKey = (itemId: string) => `movie:${itemId}`;
export const seriesTimerKey = (itemId: string) => `series:${itemId}`;
export const episodeTimerKey = (episodeId: string) => `episode:${episodeId}`;
export const customTimerKey = (customId: string) => `custom:${customId}`;
export const MAIN_STOPWATCH_KEY = "stopwatch:main";

/* ----------------------------- wall-clock math --------------------------- */
/** Active elapsed ms derived exclusively from wall-clock timestamps. */
export function getEntElapsed(t: EntertainmentTimerState, now: number): number {
  const running =
    t.status === "running" && t.resumeAt != null ? Math.max(0, now - t.resumeAt) : 0;
  return Math.max(0, t.accumulatedMs + running);
}

/** Total paused ms including any ongoing pause segment. */
export function getEntPausedMs(t: EntertainmentTimerState, now: number): number {
  const currentPause =
    t.status === "paused" && t.pausedAt != null ? Math.max(0, now - t.pausedAt) : 0;
  return Math.max(0, t.totalPausedMs + currentPause);
}

/** Build active [start, end] intervals from a watch session so cross-midnight
 *  heatmap splitting uses real pause/resume timestamps whenever available. */
export function sessionActiveIntervals(
  s: Pick<EntertainmentWatchSession, "startedAt" | "endedAt" | "durationMs" | "pauseTimestamps" | "resumeTimestamps" | "status">,
  now = Date.now(),
): Array<{ start: number; end: number }> {
  const endBound = s.endedAt ?? now;
  const pauses = Array.isArray(s.pauseTimestamps) ? [...s.pauseTimestamps].sort((a, b) => a - b) : [];
  const resumes = Array.isArray(s.resumeTimestamps) ? [...s.resumeTimestamps].sort((a, b) => a - b) : [];

  if (pauses.length === 0) {
    if (s.durationMs <= 0) return [];
    const end = Math.max(s.startedAt, Math.min(endBound, s.startedAt + s.durationMs));
    return end > s.startedAt ? [{ start: s.startedAt, end }] : [];
  }

  const intervals: Array<{ start: number; end: number }> = [];
  let cursor = s.startedAt;
  let rIdx = 0;

  for (const p of pauses) {
    if (p > cursor) {
      intervals.push({ start: cursor, end: Math.min(p, endBound) });
    }
    const nextResume = resumes[rIdx];
    if (nextResume !== undefined && nextResume >= p) {
      cursor = nextResume;
      rIdx++;
    } else {
      cursor = endBound;
      break;
    }
  }
  if (cursor < endBound && s.status !== "paused") {
    intervals.push({ start: cursor, end: endBound });
  }

  const sumIntervals = intervals.reduce((acc, it) => acc + Math.max(0, it.end - it.start), 0);
  if (sumIntervals === 0 && s.durationMs > 0) {
    return [{ start: s.startedAt, end: s.startedAt + s.durationMs }];
  }
  return intervals.filter((it) => it.end > it.start);
}

/* ------------------------------- date helpers ---------------------------- */
export function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function entDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Return real start→stop segments for a session; synthesize one for legacy sessions. */
export function entSegmentsOf(s: EntertainmentWatchSession): EntertainmentSegment[] {
  if (Array.isArray(s.segments) && s.segments.length > 0) return s.segments;
  return [
    {
      startedAt: s.startedAt,
      endedAt: s.endedAt ?? null,
      durationMs: s.durationMs,
      pausedMs: s.pausedMs,
    },
  ];
}

/** Splits a session across local midnight boundaries returning ms per YYYY-MM-DD key.
 *  When a session has multiple stop→resume segments, each segment is placed on its own exact date. */
export function splitSessionAcrossLocalDays(
  s: EntertainmentWatchSession,
  now = Date.now(),
): Map<string, number> {
  const out = new Map<string, number>();

  const addRange = (start: number, end: number, scale: number) => {
    let cursor = start;
    while (cursor < end) {
      const ds = startOfLocalDay(cursor);
      const nextDate = new Date(ds);
      nextDate.setDate(nextDate.getDate() + 1);
      const dayEnd = nextDate.getTime();
      const segEnd = Math.min(itEnd(end, dayEnd), dayEnd);
      const chunk = Math.round((segEnd - cursor) * scale);
      if (chunk > 0) {
        const key = entDayKey(ds);
        out.set(key, (out.get(key) ?? 0) + chunk);
      }
      cursor = dayEnd;
    }
  };
  const itEnd = (a: number, b: number) => Math.min(a, b);

  if (Array.isArray(s.segments) && s.segments.length > 0) {
    for (const seg of s.segments) {
      const end = seg.endedAt ?? now;
      const wall = Math.max(0, end - seg.startedAt);
      if (seg.durationMs <= 0 || wall <= 0) continue;
      const scale = Math.min(1, seg.durationMs / wall);
      addRange(seg.startedAt, end, scale);
    }
    return out;
  }

  const intervals = sessionActiveIntervals(s, now);
  if (intervals.length === 0) return out;

  const rawTotal = intervals.reduce((acc, it) => acc + (it.end - it.start), 0);
  const targetTotal = s.status === "completed" || s.status === "stopped" ? s.durationMs : rawTotal;
  const scale = rawTotal > 0 && targetTotal > 0 ? targetTotal / rawTotal : 1;

  for (const it of intervals) {
    addRange(it.start, it.end, scale);
  }
  return out;
}

/* ------------------------------- formatting ------------------------------ */
const pad2 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

export function fmtEntClock(ms: number, showCentis = false): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const base = `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  if (!showCentis) return base;
  const cs = Math.floor((safe % 1000) / 10);
  return `${base}.${pad2(cs)}`;
}

export function fmtEntDur(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0m";
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return rh > 0 ? `${d}d ${rh}h ${m}m` : `${d}d ${m}m`;
  }
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

export function fmtEntHours(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0.0h";
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

export function fmtEntDate(ts?: number): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function fmtEntDateTime(ts?: number): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Format epoch ms for <input type="datetime-local"> in local timezone. */
export function toEntLocalInput(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Parse <input type="datetime-local"> value back to epoch ms. */
export function fromEntLocalInput(val: string, fallback: number): number {
  if (!val) return fallback;
  const parsed = new Date(val).getTime();
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function fmtEpisodeCode(seasonNumber: number, episodeNumber: number): string {
  return `S${pad2(seasonNumber)}E${pad2(episodeNumber)}`;
}

export function getHeatmapLevel(ms: number, thresholds: HeatmapThresholds): number {
  const min = ms / 60_000;
  if (min <= 0) return 0;
  if (min <= thresholds.level1MaxMin) return 1;
  if (min <= thresholds.level2MaxMin) return 2;
  if (min <= thresholds.level3MaxMin) return 3;
  if (min <= thresholds.level4MaxMin) return 4;
  return 5;
}

export function detectDeviceInfo(): string {
  if (typeof navigator === "undefined") return "Unknown device";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS Browser";
  if (/Android/i.test(ua)) return "Android Browser";
  if (/Windows/i.test(ua)) return "Windows Browser";
  if (/Mac OS X/i.test(ua)) return "macOS Browser";
  if (/Linux/i.test(ua)) return "Linux Browser";
  return "Web Browser";
}

/* ------------------------------- sanitizers ------------------------------ */
const safeNum = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function normalizeThresholds(raw?: Partial<HeatmapThresholds>): HeatmapThresholds {
  const l1 = Math.max(1, Math.round(safeNum(raw?.level1MaxMin, DEFAULT_HEATMAP_THRESHOLDS.level1MaxMin)));
  const l2 = Math.max(l1 + 1, Math.round(safeNum(raw?.level2MaxMin, DEFAULT_HEATMAP_THRESHOLDS.level2MaxMin)));
  const l3 = Math.max(l2 + 1, Math.round(safeNum(raw?.level3MaxMin, DEFAULT_HEATMAP_THRESHOLDS.level3MaxMin)));
  const l4 = Math.max(l3 + 1, Math.round(safeNum(raw?.level4MaxMin, DEFAULT_HEATMAP_THRESHOLDS.level4MaxMin)));
  return { level1MaxMin: l1, level2MaxMin: l2, level3MaxMin: l3, level4MaxMin: l4 };
}

export function normalizeEntSettings(raw?: Partial<EntertainmentSettings> | null): EntertainmentSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_ENTERTAINMENT_SETTINGS, heatmapThresholds: { ...DEFAULT_HEATMAP_THRESHOLDS } };
  return {
    heatmapThresholds: normalizeThresholds(raw.heatmapThresholds),
    autoCompleteEpisode: raw.autoCompleteEpisode !== false,
    defaultCategoryId: typeof raw.defaultCategoryId === "string" && raw.defaultCategoryId ? raw.defaultCategoryId : "movies",
    confirmResetTimer: raw.confirmResetTimer !== false,
    updatedAt: Math.max(0, safeNum(raw.updatedAt, 0)),
  };
}

export function sanitizeItem(raw: unknown): EntertainmentItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  if (r.kind !== "movie" && r.kind !== "series") return null;
  if (typeof r.title !== "string" || !r.title.trim()) return null;
  const status = r.status === "planned" || r.status === "watching" || r.status === "paused" || r.status === "completed"
    ? r.status
    : "planned";
  const createdAt = safeNum(r.createdAt, Date.now());
  return {
    id: r.id,
    kind: r.kind,
    title: r.title.trim().slice(0, 180),
    categoryId: typeof r.categoryId === "string" && r.categoryId ? r.categoryId : r.kind === "movie" ? "movies" : "web_series",
    posterUrl: typeof r.posterUrl === "string" ? r.posterUrl.slice(0, 350_000) : "",
    releaseYear: Number.isFinite(Number(r.releaseYear)) && Number(r.releaseYear) > 1800 ? Math.floor(Number(r.releaseYear)) : undefined,
    genre: typeof r.genre === "string" ? r.genre.slice(0, 120) : "",
    rating: Number.isFinite(Number(r.rating)) && Number(r.rating) >= 0 && Number(r.rating) <= 10 ? Number(r.rating) : undefined,
    description: typeof r.description === "string" ? r.description.slice(0, 2000) : "",
    notes: typeof r.notes === "string" ? r.notes.slice(0, 4000) : "",
    status,
    dateAdded: safeNum(r.dateAdded, createdAt),
    runtimeMinutes: Number.isFinite(Number(r.runtimeMinutes)) && Number(r.runtimeMinutes) > 0 ? Math.floor(Number(r.runtimeMinutes)) : undefined,
    plannedSeasons: Number.isFinite(Number(r.plannedSeasons)) && Number(r.plannedSeasons) > 0 ? Math.floor(Number(r.plannedSeasons)) : undefined,
    plannedEpisodesPerSeason: Number.isFinite(Number(r.plannedEpisodesPerSeason)) && Number(r.plannedEpisodesPerSeason) > 0 ? Math.floor(Number(r.plannedEpisodesPerSeason)) : undefined,
    plannedTotalEpisodes: Number.isFinite(Number(r.plannedTotalEpisodes)) && Number(r.plannedTotalEpisodes) > 0 ? Math.floor(Number(r.plannedTotalEpisodes)) : undefined,
    rewatchCount: Math.max(0, Math.floor(safeNum(r.rewatchCount, 0))),
    completionHistory: Array.isArray(r.completionHistory)
      ? r.completionHistory
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
          .map((c, idx) => ({
            id: typeof c.id === "string" && c.id ? c.id : `${r.id}-c-${idx}`,
            cycle: Math.max(1, Math.floor(safeNum(c.cycle, idx + 1))),
            completedAt: safeNum(c.completedAt, createdAt),
            durationMs: Math.max(0, safeNum(c.durationMs, 0)),
          }))
      : [],
    lastWatchedAt: Number.isFinite(Number(r.lastWatchedAt)) ? Number(r.lastWatchedAt) : undefined,
    completedAt: Number.isFinite(Number(r.completedAt)) ? Number(r.completedAt) : undefined,
    createdAt,
    updatedAt: safeNum(r.updatedAt, createdAt),
  };
}

export function sanitizeSeason(raw: unknown): EntertainmentSeason | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.itemId !== "string" || !r.itemId) return null;
  const createdAt = safeNum(r.createdAt, Date.now());
  return {
    id: r.id,
    itemId: r.itemId,
    seasonNumber: Math.max(1, Math.floor(safeNum(r.seasonNumber, 1))),
    title: typeof r.title === "string" && r.title.trim() ? r.title.trim().slice(0, 140) : `Season ${Math.max(1, Math.floor(safeNum(r.seasonNumber, 1)))}`,
    notes: typeof r.notes === "string" ? r.notes.slice(0, 2000) : "",
    createdAt,
    updatedAt: safeNum(r.updatedAt, createdAt),
  };
}

export function sanitizeEpisode(raw: unknown): EntertainmentEpisode | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.itemId !== "string" || typeof r.seasonId !== "string") return null;
  const status = r.status === "not_started" || r.status === "watching" || r.status === "completed" ? r.status : "not_started";
  const createdAt = safeNum(r.createdAt, Date.now());
  return {
    id: r.id,
    itemId: r.itemId,
    seasonId: r.seasonId,
    seasonNumber: Math.max(1, Math.floor(safeNum(r.seasonNumber, 1))),
    episodeNumber: Math.max(1, Math.floor(safeNum(r.episodeNumber, 1))),
    title: typeof r.title === "string" && r.title.trim() ? r.title.trim().slice(0, 180) : `Episode ${Math.max(1, Math.floor(safeNum(r.episodeNumber, 1)))}`,
    durationMinutes: Number.isFinite(Number(r.durationMinutes)) && Number(r.durationMinutes) > 0 ? Math.floor(Number(r.durationMinutes)) : undefined,
    status,
    totalWatchMs: Math.max(0, safeNum(r.totalWatchMs, 0)),
    currentCycleMs: Math.max(0, safeNum(r.currentCycleMs, 0)),
    watchCount: Math.max(0, Math.floor(safeNum(r.watchCount, 0))),
    firstWatchedAt: Number.isFinite(Number(r.firstWatchedAt)) ? Number(r.firstWatchedAt) : undefined,
    completedAt: Number.isFinite(Number(r.completedAt)) ? Number(r.completedAt) : undefined,
    completionHistory: Array.isArray(r.completionHistory)
      ? r.completionHistory
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
          .map((c, idx) => ({
            id: typeof c.id === "string" && c.id ? c.id : `${r.id}-ec-${idx}`,
            cycle: Math.max(1, Math.floor(safeNum(c.cycle, idx + 1))),
            completedAt: safeNum(c.completedAt, createdAt),
            durationMs: Math.max(0, safeNum(c.durationMs, 0)),
          }))
      : [],
    lastWatchedAt: Number.isFinite(Number(r.lastWatchedAt)) ? Number(r.lastWatchedAt) : undefined,
    createdAt,
    updatedAt: safeNum(r.updatedAt, createdAt),
  };
}

export function sanitizeWatchSession(raw: unknown): EntertainmentWatchSession | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return null;
  const sessionKind =
    r.sessionKind === "movie" ||
    r.sessionKind === "series" ||
    r.sessionKind === "episode" ||
    r.sessionKind === "custom"
      ? r.sessionKind
      : "movie";
  const status = r.status === "running" || r.status === "paused" || r.status === "completed" || r.status === "stopped" ? r.status : "completed";
  const startedAt = safeNum(r.startedAt, NaN);
  if (!Number.isFinite(startedAt)) return null;
  const createdAt = safeNum(r.createdAt, startedAt);
  return {
    id: r.id,
    sessionKind,
    itemId: typeof r.itemId === "string" && r.itemId ? r.itemId : undefined,
    episodeId: typeof r.episodeId === "string" && r.episodeId ? r.episodeId : undefined,
    customStopwatchId: typeof r.customStopwatchId === "string" && r.customStopwatchId ? r.customStopwatchId : undefined,
    titleSnapshot: typeof r.titleSnapshot === "string" && r.titleSnapshot ? r.titleSnapshot.slice(0, 180) : "Untitled",
    subtitleSnapshot: typeof r.subtitleSnapshot === "string" && r.subtitleSnapshot ? r.subtitleSnapshot.slice(0, 180) : undefined,
    categoryId: typeof r.categoryId === "string" && r.categoryId ? r.categoryId : undefined,
    rewatchCycle: Math.max(1, Math.floor(safeNum(r.rewatchCycle, 1))),
    startedAt,
    endedAt: Number.isFinite(Number(r.endedAt)) ? Number(r.endedAt) : undefined,
    pauseTimestamps: Array.isArray(r.pauseTimestamps) ? r.pauseTimestamps.map((n) => Number(n)).filter(Number.isFinite) : [],
    resumeTimestamps: Array.isArray(r.resumeTimestamps) ? r.resumeTimestamps.map((n) => Number(n)).filter(Number.isFinite) : [],
    durationMs: Math.max(0, safeNum(r.durationMs, 0)),
    pausedMs: Math.max(0, safeNum(r.pausedMs, 0)),
    segments: Array.isArray(r.segments)
      ? r.segments
          .filter((sg): sg is Record<string, unknown> => Boolean(sg && typeof sg === "object"))
          .map((sg) => ({
            startedAt: safeNum(sg.startedAt, startedAt),
            endedAt: sg.endedAt === null || sg.endedAt === undefined ? null : safeNum(sg.endedAt, startedAt),
            durationMs: Math.max(0, safeNum(sg.durationMs, 0)),
            pausedMs: Math.max(0, safeNum(sg.pausedMs, 0)),
          }))
      : undefined,
    status,
    deviceInfo: typeof r.deviceInfo === "string" ? r.deviceInfo.slice(0, 100) : undefined,
    notes: typeof r.notes === "string" ? r.notes.slice(0, 1000) : undefined,
    createdAt,
    updatedAt: safeNum(r.updatedAt, createdAt),
  };
}

export function sanitizeTimerState(raw: unknown): EntertainmentTimerState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.targetKey !== "string" || !r.targetKey || typeof r.sessionId !== "string" || !r.sessionId) return null;
  const targetType =
    r.targetType === "movie" ||
    r.targetType === "series" ||
    r.targetType === "episode" ||
    r.targetType === "stopwatch" ||
    r.targetType === "custom"
      ? r.targetType
      : "movie";
  const status = r.status === "running" || r.status === "paused" ? r.status : "paused";
  const startedAt = safeNum(r.startedAt, NaN);
  if (!Number.isFinite(startedAt)) return null;
  return {
    targetKey: r.targetKey,
    targetType,
    sessionId: r.sessionId,
    itemId: typeof r.itemId === "string" ? r.itemId : undefined,
    episodeId: typeof r.episodeId === "string" ? r.episodeId : undefined,
    customStopwatchId: typeof r.customStopwatchId === "string" ? r.customStopwatchId : undefined,
    title: typeof r.title === "string" ? r.title.slice(0, 180) : "Untitled",
    subtitle: typeof r.subtitle === "string" ? r.subtitle.slice(0, 180) : undefined,
    categoryId: typeof r.categoryId === "string" ? r.categoryId : undefined,
    rewatchCycle: Math.max(1, Math.floor(safeNum(r.rewatchCycle, 1))),
    status,
    startedAt,
    resumeAt: status === "running" && Number.isFinite(Number(r.resumeAt)) ? Number(r.resumeAt) : null,
    accumulatedMs: Math.max(0, safeNum(r.accumulatedMs, 0)),
    pausedAt: status === "paused" && Number.isFinite(Number(r.pausedAt)) ? Number(r.pausedAt) : null,
    totalPausedMs: Math.max(0, safeNum(r.totalPausedMs, 0)),
    pauseTimestamps: Array.isArray(r.pauseTimestamps) ? r.pauseTimestamps.map(Number).filter(Number.isFinite) : [],
    resumeTimestamps: Array.isArray(r.resumeTimestamps) ? r.resumeTimestamps.map(Number).filter(Number.isFinite) : [],
    targetDurationMs: Number.isFinite(Number(r.targetDurationMs)) && Number(r.targetDurationMs) > 0 ? Number(r.targetDurationMs) : undefined,
    continuesSessionId: typeof r.continuesSessionId === "string" && r.continuesSessionId ? r.continuesSessionId : undefined,
    currentSegmentStartedAt: Number.isFinite(Number(r.currentSegmentStartedAt)) ? Number(r.currentSegmentStartedAt) : undefined,
    previousSegmentsMs: Number.isFinite(Number(r.previousSegmentsMs)) ? Math.max(0, Number(r.previousSegmentsMs)) : undefined,
    previousSegmentsPausedMs: Number.isFinite(Number(r.previousSegmentsPausedMs)) ? Math.max(0, Number(r.previousSegmentsPausedMs)) : undefined,
    timerMode: r.timerMode === "countdown" ? "countdown" : r.timerMode === "stopwatch" ? "stopwatch" : undefined,
    countdownMs: Number.isFinite(Number(r.countdownMs)) && Number(r.countdownMs) > 0 ? Number(r.countdownMs) : undefined,
    updatedAt: safeNum(r.updatedAt, Date.now()),
  };
}

export function sanitizeLap(raw: unknown): EntertainmentLap | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.targetKey !== "string" || typeof r.sessionId !== "string") return null;
  const timestamp = safeNum(r.timestamp, NaN);
  if (!Number.isFinite(timestamp)) return null;
  return {
    id: r.id,
    targetKey: r.targetKey,
    sessionId: r.sessionId,
    customStopwatchId: typeof r.customStopwatchId === "string" ? r.customStopwatchId : undefined,
    lapNumber: Math.max(1, Math.floor(safeNum(r.lapNumber, 1))),
    timestamp,
    lapDurationMs: Math.max(0, safeNum(r.lapDurationMs, 0)),
    totalElapsedMs: Math.max(0, safeNum(r.totalElapsedMs, 0)),
    label: typeof r.label === "string" ? r.label.slice(0, 100) : undefined,
    createdAt: safeNum(r.createdAt, timestamp),
  };
}

export function sanitizeCustomStopwatch(raw: unknown): EntertainmentCustomStopwatch | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.title !== "string" || !r.title.trim()) return null;
  const createdAt = safeNum(r.createdAt, Date.now());
  return {
    id: r.id,
    title: r.title.trim().slice(0, 120),
    categoryId: typeof r.categoryId === "string" && r.categoryId ? r.categoryId : "movies",
    description: typeof r.description === "string" ? r.description.slice(0, 500) : "",
    totalDurationMs: Math.max(0, safeNum(r.totalDurationMs, 0)),
    sessionCount: Math.max(0, Math.floor(safeNum(r.sessionCount, 0))),
    lastUsedAt: Number.isFinite(Number(r.lastUsedAt)) ? Number(r.lastUsedAt) : undefined,
    createdAt,
    updatedAt: safeNum(r.updatedAt, createdAt),
  };
}

export function sanitizeCategory(raw: unknown): EntertainmentCategory | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.label !== "string" || !r.label.trim()) return null;
  if (r.isCustom !== true) return null;
  return {
    id: r.id,
    label: r.label.trim().slice(0, 60),
    defaultKind: r.defaultKind === "movie" ? "movie" : "series",
    isCustom: true,
    createdAt: safeNum(r.createdAt, Date.now()),
  };
}

/* ------------------------------- CSV export ------------------------------ */
function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function watchSessionsToCSV(sessions: EntertainmentWatchSession[]): string {
  const header = [
    "Session ID",
    "Kind",
    "Title",
    "Subtitle",
    "Category",
    "Cycle",
    "Started At",
    "Ended At",
    "Duration (min)",
    "Paused (min)",
    "Status",
    "Device",
  ];
  const rows = sessions.map((s) =>
    [
      s.id,
      s.sessionKind,
      s.titleSnapshot,
      s.subtitleSnapshot ?? "",
      s.categoryId ?? "",
      s.rewatchCycle,
      new Date(s.startedAt).toISOString(),
      s.endedAt ? new Date(s.endedAt).toISOString() : "",
      (s.durationMs / 60_000).toFixed(2),
      (s.pausedMs / 60_000).toFixed(2),
      s.status,
      s.deviceInfo ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...rows].join("\n");
}

export function downloadTextFile(filename: string, content: string, mime = "application/json"): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
