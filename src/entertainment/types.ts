/* ---------------------------------------------------------------------------
   Entertainment Tracker — completely isolated domain types & defaults.
   Zero dependency on MyTimer's productivity timer, garden, or task types.
--------------------------------------------------------------------------- */

export type EntertainmentKind = "movie" | "series";

export type BuiltinCategoryId =
  | "movies"
  | "web_series"
  | "tv_shows"
  | "anime"
  | "documentaries";

export type WatchStatus = "planned" | "watching" | "paused" | "completed";
export type EpisodeStatus = "not_started" | "watching" | "completed";
export type SessionStatus = "running" | "paused" | "completed" | "stopped";
export type TimerRunStatus = "running" | "paused";

export interface EntertainmentCategory {
  id: string;
  label: string;
  defaultKind: EntertainmentKind;
  isCustom: boolean;
  createdAt: number;
}

export const DEFAULT_ENTERTAINMENT_CATEGORIES: EntertainmentCategory[] = [
  { id: "movies", label: "Movies", defaultKind: "movie", isCustom: false, createdAt: 0 },
  { id: "web_series", label: "Web Series", defaultKind: "series", isCustom: false, createdAt: 0 },
  { id: "tv_shows", label: "TV Shows", defaultKind: "series", isCustom: false, createdAt: 0 },
  { id: "anime", label: "Anime", defaultKind: "series", isCustom: false, createdAt: 0 },
  { id: "documentaries", label: "Documentaries", defaultKind: "movie", isCustom: false, createdAt: 0 },
];

export interface CompletionRecord {
  id: string;
  cycle: number; // 1 = initial watch, 2+ = rewatch
  completedAt: number; // epoch ms
  durationMs: number; // watch duration credited in this cycle
}

export interface EntertainmentItem {
  id: string;
  kind: EntertainmentKind;
  title: string;
  categoryId: string; // matches BuiltinCategoryId or custom category id
  posterUrl: string; // optional https URL or compressed data URL
  releaseYear?: number;
  genre: string; // comma-separated or single genre label
  rating?: number; // 1–10 personal rating (supports halves)
  description: string;
  notes: string;
  status: WatchStatus;
  dateAdded: number; // epoch ms (automatic)
  runtimeMinutes?: number; // optional expected runtime for movies
  plannedSeasons?: number; // optional metadata for series
  plannedEpisodesPerSeason?: number;
  plannedTotalEpisodes?: number;
  rewatchCount: number; // number of completed rewatches (0 on first completion)
  completionHistory: CompletionRecord[]; // append-only archive of completions
  lastWatchedAt?: number;
  completedAt?: number; // latest completion timestamp
  createdAt: number;
  updatedAt: number;
}

export interface EntertainmentSeason {
  id: string;
  itemId: string;
  seasonNumber: number;
  title: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface EntertainmentEpisode {
  id: string;
  itemId: string;
  seasonId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  durationMinutes?: number; // optional configured episode runtime
  status: EpisodeStatus;
  totalWatchMs: number; // cumulative across ALL sessions & rewatches (never erased)
  currentCycleMs: number; // active watch ms in current watch/rewatch cycle
  watchCount: number; // number of completed viewings
  firstWatchedAt?: number;
  completedAt?: number; // latest completion date
  completionHistory: CompletionRecord[]; // preserves previous completion dates
  lastWatchedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface TimestampMark {
  at: number; // epoch ms
}

export interface EntertainmentSegment {
  startedAt: number; // exact epoch ms when this viewing segment started
  endedAt: number | null; // exact epoch ms when stopped/saved (null while live)
  durationMs: number; // active watch ms in this segment (excludes paused time)
  pausedMs: number; // paused ms within this segment
}

export interface EntertainmentWatchSession {
  id: string;
  sessionKind: "movie" | "series" | "episode" | "custom";
  itemId?: string; // movie or series id
  episodeId?: string; // when tracking a series episode
  customStopwatchId?: string; // when tracking a custom stopwatch
  titleSnapshot: string; // preserved even if item/episode is renamed
  subtitleSnapshot?: string; // e.g. "S01E02 · Cat's in the Bag"
  categoryId?: string;
  rewatchCycle: number; // 1 = initial watch, 2+ = rewatch
  startedAt: number; // exact first start timestamp
  endedAt?: number; // exact latest end/stop/complete timestamp
  pauseTimestamps: number[]; // exact epoch ms of each pause
  resumeTimestamps: number[]; // exact epoch ms of each resume
  durationMs: number; // total active watch duration across all segments
  pausedMs: number; // total paused duration
  segments?: EntertainmentSegment[]; // append-only start/stop intervals (tracks every resume from History)
  status: SessionStatus;
  deviceInfo?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export type TimerTargetType = "movie" | "series" | "episode" | "stopwatch" | "custom";

export interface EntertainmentTimerState {
  /** Unique key enforcing one active timer per target:
   *  - "movie:<itemId>"
   *  - "series:<itemId>"
   *  - "episode:<episodeId>"
   *  - "stopwatch:main"
   *  - "custom:<customStopwatchId>"
   */
  targetKey: string;
  targetType: TimerTargetType;
  sessionId: string; // links directly to the open EntertainmentWatchSession
  itemId?: string;
  episodeId?: string;
  customStopwatchId?: string;
  title: string;
  subtitle?: string;
  categoryId?: string;
  rewatchCycle: number;
  status: TimerRunStatus;
  startedAt: number; // epoch ms — session start
  resumeAt: number | null; // epoch ms — last resume (null when paused)
  accumulatedMs: number; // banked active ms before current running segment
  pausedAt: number | null; // epoch ms — when last paused
  totalPausedMs: number; // banked paused ms
  pauseTimestamps: number[];
  resumeTimestamps: number[];
  targetDurationMs?: number; // optional auto-complete threshold (episode runtime)
  /** Additive: set when continuing a previously stopped/saved session from History. */
  continuesSessionId?: string;
  /** Epoch ms when the current segment started (used to append an exact start→stop segment). */
  currentSegmentStartedAt?: number;
  /** Active ms banked before the current segment began (for delta calculations). */
  previousSegmentsMs?: number;
  /** Paused ms banked before the current segment began. */
  previousSegmentsPausedMs?: number;
  /** Optional LCD mode: stopwatch (count up) or countdown (count down from countdownMs). */
  timerMode?: "stopwatch" | "countdown";
  countdownMs?: number;
  updatedAt: number;
}

export interface EntertainmentLap {
  id: string;
  targetKey: string; // "stopwatch:main" or "custom:<id>"
  sessionId: string;
  customStopwatchId?: string;
  lapNumber: number;
  timestamp: number; // exact epoch ms
  lapDurationMs: number; // active ms since previous lap
  totalElapsedMs: number; // active ms at moment of lap
  label?: string;
  createdAt: number;
}

export interface EntertainmentCustomStopwatch {
  id: string;
  title: string;
  categoryId: string;
  description: string;
  totalDurationMs: number; // sum of completed + saved sessions
  sessionCount: number;
  lastUsedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface HeatmapThresholds {
  level1MaxMin: number; // default 30 (1–30)
  level2MaxMin: number; // default 60 (31–60)
  level3MaxMin: number; // default 120 (61–120)
  level4MaxMin: number; // default 180 (121–180)
  // level 5: > level4MaxMin
}

export const DEFAULT_HEATMAP_THRESHOLDS: HeatmapThresholds = {
  level1MaxMin: 30,
  level2MaxMin: 60,
  level3MaxMin: 120,
  level4MaxMin: 180,
};

export interface EntertainmentSettings {
  heatmapThresholds: HeatmapThresholds;
  autoCompleteEpisode: boolean;
  defaultCategoryId: string;
  confirmResetTimer: boolean;
  updatedAt: number;
}

export const DEFAULT_ENTERTAINMENT_SETTINGS: EntertainmentSettings = {
  heatmapThresholds: { ...DEFAULT_HEATMAP_THRESHOLDS },
  autoCompleteEpisode: true,
  defaultCategoryId: "movies",
  confirmResetTimer: true,
  updatedAt: 0,
};

export interface EntertainmentTombstones {
  items: Record<string, number>;
  seasons: Record<string, number>;
  episodes: Record<string, number>;
  sessions: Record<string, number>;
  customStopwatches: Record<string, number>;
  categories: Record<string, number>;
  laps: Record<string, number>;
}

export interface EntertainmentSnapshot {
  version: 1;
  resetAt: number;
  items: EntertainmentItem[];
  seasons: EntertainmentSeason[];
  episodes: EntertainmentEpisode[];
  sessions: EntertainmentWatchSession[];
  timers: EntertainmentTimerState[];
  customStopwatches: EntertainmentCustomStopwatch[];
  laps: EntertainmentLap[];
  categories: EntertainmentCategory[]; // custom categories only
  settings: EntertainmentSettings;
  deleted: EntertainmentTombstones;
}

export type EntertainmentSubView =
  | "overview"
  | "library"
  | "watching"
  | "episodes"
  | "timer"
  | "history"
  | "heatmap"
  | "analytics"
  | "settings";

export type LibraryFilter = "all" | "movies" | "series" | "tv_shows" | "anime" | "documentaries" | "other";

export interface EntertainmentToast {
  id: string;
  kind: "success" | "error" | "warn" | "info";
  msg: string;
}

export const ENTERTAINMENT_SUBVIEW_KEY = "tempo.ent.subview.v1";
export const ENTERTAINMENT_ACTIVE_TIMERS_MIRROR_KEY = "tempo.ent.timers.mirror.v1";
