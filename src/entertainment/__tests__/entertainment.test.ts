import { describe, expect, it } from "vitest";
import { emptyEntTombstones, mergeEntSnapshots } from "../sync";
import {
  DEFAULT_ENTERTAINMENT_SETTINGS,
  DEFAULT_HEATMAP_THRESHOLDS,
  type EntertainmentSnapshot,
  type EntertainmentTimerState,
  type EntertainmentWatchSession,
} from "../types";
import {
  entSegmentsOf,
  fmtEntClock,
  fmtEntDur,
  fmtEpisodeCode,
  getEntElapsed,
  getEntPausedMs,
  getHeatmapLevel,
  normalizeThresholds,
  sanitizeTimerState,
  sanitizeWatchSession,
  seriesTimerKey,
  sessionActiveIntervals,
  splitSessionAcrossLocalDays,
} from "../utils";

function makeTimer(overrides: Partial<EntertainmentTimerState> = {}): EntertainmentTimerState {
  return {
    targetKey: "movie:m1",
    targetType: "movie",
    sessionId: "s1",
    itemId: "m1",
    title: "Interstellar",
    rewatchCycle: 1,
    status: "running",
    startedAt: 1_000_000,
    resumeAt: 1_000_000,
    accumulatedMs: 0,
    pausedAt: null,
    totalPausedMs: 0,
    pauseTimestamps: [],
    resumeTimestamps: [],
    updatedAt: 1_000_000,
    ...overrides,
  };
}

function emptySnap(): EntertainmentSnapshot {
  return {
    version: 1,
    resetAt: 0,
    items: [],
    seasons: [],
    episodes: [],
    sessions: [],
    timers: [],
    customStopwatches: [],
    laps: [],
    categories: [],
    settings: { ...DEFAULT_ENTERTAINMENT_SETTINGS },
    deleted: emptyEntTombstones(),
  };
}

describe("Entertainment wall-clock timer engine", () => {
  it("computes running elapsed time accurately from timestamps even after inactive tab", () => {
    const start = Date.UTC(2026, 11, 20, 10, 0, 0);
    const t = makeTimer({ startedAt: start, resumeAt: start, accumulatedMs: 0 });
    // Simulate returning 45 minutes later without setInterval ticks
    const after45m = start + 45 * 60_000;
    expect(getEntElapsed(t, after45m)).toBe(45 * 60_000);
  });

  it("never restarts from zero after pause and resume across browser refresh", () => {
    const start = Date.UTC(2026, 11, 20, 10, 0, 0);
    const pauseAt = start + 45 * 60_000;
    const resumeAt = start + 24 * 60 * 60_000; // next day!
    const paused = makeTimer({
      status: "paused",
      startedAt: start,
      resumeAt: null,
      accumulatedMs: 45 * 60_000,
      pausedAt: pauseAt,
      totalPausedMs: 0,
      pauseTimestamps: [pauseAt],
    });
    expect(getEntElapsed(paused, resumeAt)).toBe(45 * 60_000);
    expect(getEntPausedMs(paused, resumeAt)).toBe(resumeAt - pauseAt);

    const resumed = {
      ...paused,
      status: "running" as const,
      resumeAt,
      pausedAt: null,
      totalPausedMs: resumeAt - pauseAt,
      resumeTimestamps: [resumeAt],
    };
    const end = resumeAt + 60 * 60_000; // another 60 minutes
    expect(getEntElapsed(resumed, end)).toBe(105 * 60_000); // 1h 45m total
    expect(fmtEntDur(getEntElapsed(resumed, end))).toBe("1h 45m");
  });

  it("formats clock and episode codes consistently", () => {
    expect(fmtEntClock(3_723_450)).toBe("01:02:03");
    expect(fmtEntClock(3_723_450, true)).toBe("01:02:03.45");
    expect(fmtEpisodeCode(1, 3)).toBe("S01E03");
    expect(fmtEpisodeCode(12, 10)).toBe("S12E10");
  });

  it("supports direct series-level timers and sessions (e.g. Vincenzo)", () => {
    expect(seriesTimerKey("vincenzo-id")).toBe("series:vincenzo-id");
    const timer = sanitizeTimerState(
      makeTimer({
        targetKey: seriesTimerKey("vincenzo-id"),
        targetType: "series",
        itemId: "vincenzo-id",
        title: "Vincenzo",
      }),
    );
    expect(timer?.targetType).toBe("series");
    expect(timer?.title).toBe("Vincenzo");

    const sess = sanitizeWatchSession({
      id: "sess-vincenzo",
      sessionKind: "series",
      itemId: "vincenzo-id",
      titleSnapshot: "Vincenzo",
      rewatchCycle: 1,
      startedAt: 1000,
      endedAt: 5_401_000,
      durationMs: 5_400_000,
      pausedMs: 0,
      status: "stopped",
      createdAt: 1000,
      updatedAt: 5_401_000,
    });
    expect(sess?.sessionKind).toBe("series");
    expect(sess?.durationMs).toBe(5_400_000);
    expect(fmtEntDur(sess?.durationMs ?? 0)).toBe("1h 30m");
  });
});

describe("Entertainment heatmap splitting & thresholds", () => {
  it("maps daily minutes accurately to configurable levels 0-5", () => {
    expect(getHeatmapLevel(0, DEFAULT_HEATMAP_THRESHOLDS)).toBe(0);
    expect(getHeatmapLevel(15 * 60_000, DEFAULT_HEATMAP_THRESHOLDS)).toBe(1);
    expect(getHeatmapLevel(30 * 60_000, DEFAULT_HEATMAP_THRESHOLDS)).toBe(1);
    expect(getHeatmapLevel(45 * 60_000, DEFAULT_HEATMAP_THRESHOLDS)).toBe(2);
    expect(getHeatmapLevel(90 * 60_000, DEFAULT_HEATMAP_THRESHOLDS)).toBe(3);
    expect(getHeatmapLevel(150 * 60_000, DEFAULT_HEATMAP_THRESHOLDS)).toBe(4);
    expect(getHeatmapLevel(200 * 60_000, DEFAULT_HEATMAP_THRESHOLDS)).toBe(5);

    const custom = normalizeThresholds({ level1MaxMin: 20, level2MaxMin: 10 });
    expect(custom.level1MaxMin).toBe(20);
    expect(custom.level2MaxMin).toBeGreaterThan(20);
  });

  it("splits cross-midnight sessions across both local calendar days", () => {
    const start = new Date(2026, 11, 20, 23, 30, 0).getTime();
    const end = new Date(2026, 11, 21, 0, 45, 0).getTime();
    const sess: EntertainmentWatchSession = {
      id: "midnight-1",
      sessionKind: "movie",
      itemId: "m1",
      titleSnapshot: "Late Movie",
      rewatchCycle: 1,
      startedAt: start,
      endedAt: end,
      pauseTimestamps: [],
      resumeTimestamps: [],
      durationMs: 75 * 60_000,
      pausedMs: 0,
      status: "completed",
      createdAt: start,
      updatedAt: end,
    };
    const split = splitSessionAcrossLocalDays(sess);
    expect(split.get("2026-12-20")).toBe(30 * 60_000);
    expect(split.get("2026-12-21")).toBe(45 * 60_000);
  });

  it("excludes paused gaps when computing active intervals", () => {
    const start = new Date(2026, 11, 20, 20, 0, 0).getTime();
    const p1 = start + 20 * 60_000;
    const r1 = start + 50 * 60_000;
    const end = start + 80 * 60_000;
    const intervals = sessionActiveIntervals({
      startedAt: start,
      endedAt: end,
      durationMs: 50 * 60_000,
      pauseTimestamps: [p1],
      resumeTimestamps: [r1],
      status: "completed",
    });
    expect(intervals).toHaveLength(2);
    expect(intervals[0]).toEqual({ start, end: p1 });
    expect(intervals[1]).toEqual({ start: r1, end });
  });
});

describe("Entertainment cloud sync deterministic merge", () => {
  it("deduplicates identical sessions and honors tombstones", () => {
    const s1: EntertainmentWatchSession = {
      id: "sess-a",
      sessionKind: "movie",
      itemId: "m1",
      titleSnapshot: "Dune",
      rewatchCycle: 1,
      startedAt: 1000,
      endedAt: 2000,
      pauseTimestamps: [],
      resumeTimestamps: [],
      durationMs: 1000,
      pausedMs: 0,
      status: "completed",
      createdAt: 1000,
      updatedAt: 2000,
    };
    const sDel: EntertainmentWatchSession = { ...s1, id: "sess-del", updatedAt: 1500 };

    const local = {
      ...emptySnap(),
      sessions: [s1],
      deleted: { ...emptyEntTombstones(), sessions: { "sess-del": 3000 } },
    };
    const remote = {
      ...emptySnap(),
      sessions: [s1, sDel],
    };

    const merged = mergeEntSnapshots(local, remote);
    expect(merged.sessions.map((s) => s.id)).toEqual(["sess-a"]);
  });

  it("drops active timers whose sessions are already completed on another device", () => {
    const completed: EntertainmentWatchSession = {
      id: "sess-1",
      sessionKind: "movie",
      itemId: "m1",
      titleSnapshot: "Arrival",
      rewatchCycle: 1,
      startedAt: 1000,
      endedAt: 5000,
      pauseTimestamps: [],
      resumeTimestamps: [],
      durationMs: 4000,
      pausedMs: 0,
      status: "completed",
      createdAt: 1000,
      updatedAt: 5000,
    };
    const local = {
      ...emptySnap(),
      sessions: [completed],
    };
    const remote = {
      ...emptySnap(),
      timers: [makeTimer({ sessionId: "sess-1", updatedAt: 2000 })],
    };

    const merged = mergeEntSnapshots(local, remote);
    expect(merged.timers).toHaveLength(0);
  });

  it("preserves historical multi-year sessions across merge", () => {
    const y2024: EntertainmentWatchSession = {
      id: "s-2024",
      sessionKind: "movie",
      titleSnapshot: "Old Movie",
      rewatchCycle: 1,
      startedAt: new Date(2024, 5, 1).getTime(),
      endedAt: new Date(2024, 5, 1, 2).getTime(),
      pauseTimestamps: [],
      resumeTimestamps: [],
      durationMs: 7_200_000,
      pausedMs: 0,
      status: "completed",
      createdAt: new Date(2024, 5, 1).getTime(),
      updatedAt: new Date(2024, 5, 1, 2).getTime(),
    };
    const y2026: EntertainmentWatchSession = {
      ...y2024,
      id: "s-2026",
      titleSnapshot: "New Movie",
      startedAt: new Date(2026, 5, 1).getTime(),
      endedAt: new Date(2026, 5, 1, 2).getTime(),
      createdAt: new Date(2026, 5, 1).getTime(),
      updatedAt: new Date(2026, 5, 1, 2).getTime(),
    };

    const merged = mergeEntSnapshots({ ...emptySnap(), sessions: [y2026] }, { ...emptySnap(), sessions: [y2024] });
    expect(merged.sessions).toHaveLength(2);
    expect(merged.sessions.map((s) => s.id).sort()).toEqual(["s-2024", "s-2026"]);
  });

  it("tracks multiple start→stop segments across different dates when continuing from History", () => {
    const day1Start = new Date(2026, 11, 20, 20, 0, 0).getTime();
    const day1Stop = new Date(2026, 11, 20, 20, 45, 0).getTime();
    const day2Start = new Date(2026, 11, 26, 21, 0, 0).getTime();
    const day2Stop = new Date(2026, 11, 26, 22, 0, 0).getTime();

    const sess: EntertainmentWatchSession = {
      id: "cont-1",
      sessionKind: "movie",
      itemId: "m-interstellar",
      titleSnapshot: "Interstellar",
      rewatchCycle: 1,
      startedAt: day1Start,
      endedAt: day2Stop,
      pauseTimestamps: [],
      resumeTimestamps: [day2Start],
      durationMs: 105 * 60_000,
      pausedMs: 0,
      segments: [
        { startedAt: day1Start, endedAt: day1Stop, durationMs: 45 * 60_000, pausedMs: 0 },
        { startedAt: day2Start, endedAt: day2Stop, durationMs: 60 * 60_000, pausedMs: 0 },
      ],
      status: "stopped",
      createdAt: day1Start,
      updatedAt: day2Stop,
    };

    expect(entSegmentsOf(sess)).toHaveLength(2);
    const byDay = splitSessionAcrossLocalDays(sess);
    expect(byDay.get("2026-12-20")).toBe(45 * 60_000);
    expect(byDay.get("2026-12-26")).toBe(60 * 60_000);
  });
});
