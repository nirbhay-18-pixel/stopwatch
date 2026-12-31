import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACTIVITY_RULES,
  buildYouTubeSessionForKey,
  collectYouTubeSessionUpserts,
  computeActivityAnalytics,
  defaultStudyActivitySnapshot,
  defaultStudySources,
  extractYouTubeVideoId,
  fmtVideoTime,
  groupActivityRecords,
  isValidHttpUrl,
  isYouTubeActivitySession,
  makeApprovedVideo,
  mergeStudyActivitySnapshots,
  normalizeActivityRules,
  resolvePlaybackState,
  sanitizeActivityRecord,
  sanitizeStudyActivitySnapshot,
  sourceTimeTotals,
  todayVerifiedMsForVideo,
  updateVideoProgressEntry,
  youtubeSessionId,
  type ActivityRecord,
} from "../studyActivity";
import { dayKey } from "../core";
import { defaultGarden } from "../garden";
import { emptyTombstones, mergeSnapshots, type SyncSnapshot } from "../sync";
import migration005 from "../../../supabase/migrations/005_study_activity.sql?raw";
import vercelConfig from "../../../vercel.json?raw";
import appSource from "../../App.tsx?raw";
import studySourcesViewSource from "../../views/StudySourcesView.tsx?raw";
import studyPlayerContextSource from "../../state/StudyPlayerContext.tsx?raw";
import { shouldPauseTrackingOnNav } from "../../state/StudyPlayerContext";

const T0 = new Date(2026, 11, 31, 10, 0, 0).getTime();

function makeRec(overrides: Partial<ActivityRecord> = {}): ActivityRecord {
  return {
    id: "rec-1",
    sourceId: "src-youtube",
    sourceName: "YouTube",
    sourceKind: "youtube",
    videoId: "dQw4w9WgXcQ",
    videoTitle: "Laws of Motion",
    classification: "PRODUCTIVE",
    verified: true,
    startedAt: T0,
    endedAt: T0 + 60_000,
    durationMs: 60_000,
    idleMs: 0,
    createdAt: T0,
    updatedAt: T0 + 60_000,
    ...overrides,
  };
}

describe("YouTube video ID extraction & validation", () => {
  it("extracts canonical 11-char IDs from watch, youtu.be, embed, shorts, live, and raw IDs", () => {
    expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=abcDEF123_-")).toBe("abcDEF123_-");
    expect(extractYouTubeVideoId("https://youtu.be/abcDEF123_-?t=30")).toBe("abcDEF123_-");
    expect(extractYouTubeVideoId("https://www.youtube.com/embed/abcDEF123_-")).toBe("abcDEF123_-");
    expect(extractYouTubeVideoId("https://youtube.com/shorts/abcDEF123_-")).toBe("abcDEF123_-");
    expect(extractYouTubeVideoId("https://youtube.com/live/abcDEF123_-")).toBe("abcDEF123_-");
    expect(extractYouTubeVideoId("abcDEF123_-")).toBe("abcDEF123_-");
  });

  it("rejects invalid URLs or non-YouTube links", () => {
    expect(extractYouTubeVideoId("https://example.com/watch?v=abcDEF123_-")).toBeNull();
    expect(extractYouTubeVideoId("https://youtube.com/watch?v=short")).toBeNull();
    expect(extractYouTubeVideoId("")).toBeNull();
    expect(makeApprovedVideo({ urlOrId: "not-valid", title: "Bad", subject: "Physics" })).toBeNull();
  });
});

describe("unified productivity detection state machine", () => {
  const base = {
    ytState: 1,
    videoId: "abcDEF123_-",
    isApprovedVideo: true,
    youtubeEnabled: true,
    tabHidden: false,
    hiddenForMs: 0,
    idleForMs: 0,
    awaitingResumeConfirm: false,
    rules: DEFAULT_ACTIVITY_RULES,
  };

  it("counts verified PRODUCTIVE time only when an approved video is actively playing", () => {
    expect(resolvePlaybackState(base)).toMatchObject({ state: "PRODUCTIVE", countsAsProductive: true });
  });

  it("stops productive counting immediately on unapproved videos (DISTRACTED)", () => {
    expect(resolvePlaybackState({ ...base, isApprovedVideo: false })).toMatchObject({
      state: "DISTRACTED",
      countsAsProductive: false,
    });
  });

  it("never counts buffering, paused, ended, or unstarted playback", () => {
    expect(resolvePlaybackState({ ...base, ytState: 3 }).countsAsProductive).toBe(false);
    expect(resolvePlaybackState({ ...base, ytState: 2 }).countsAsProductive).toBe(false);
    expect(resolvePlaybackState({ ...base, ytState: 0 }).countsAsProductive).toBe(false);
    expect(resolvePlaybackState({ ...base, ytState: -1 }).countsAsProductive).toBe(false);
  });

  it("pauses after tab-switch grace period, idle timeout, or resume confirmation", () => {
    expect(resolvePlaybackState({ ...base, tabHidden: true, hiddenForMs: 5_000 }).countsAsProductive).toBe(true);
    expect(resolvePlaybackState({ ...base, tabHidden: true, hiddenForMs: 10_000 })).toMatchObject({
      state: "PAUSED",
      countsAsProductive: false,
    });
    expect(resolvePlaybackState({ ...base, idleForMs: 120_000 })).toMatchObject({
      state: "IDLE",
      countsAsProductive: false,
    });
    expect(resolvePlaybackState({ ...base, awaitingResumeConfirm: true })).toMatchObject({
      state: "PAUSED",
      countsAsProductive: false,
    });
  });

  it("respects disabled YouTube source and clamps unsafe rules", () => {
    expect(resolvePlaybackState({ ...base, youtubeEnabled: false }).countsAsProductive).toBe(false);
    const rules = normalizeActivityRules({ gracePeriodSec: -10, idleTimeoutSec: 99999, mode: "flexible" });
    expect(rules.gracePeriodSec).toBe(0);
    expect(rules.idleTimeoutSec).toBe(3600);
    expect(rules.mode).toBe("flexible");
  });
});

describe("activity analytics & strict verified/unverified separation", () => {
  it("never mixes unverified external launches into verified productive totals", () => {
    const sources = defaultStudySources(T0);
    const videos = [makeApprovedVideo({ urlOrId: "abcDEF123_-", title: "Laws of Motion", subject: "Physics" }, T0)!];
    const records: ActivityRecord[] = [
      makeRec({ id: "r1", videoId: "abcDEF123_-", videoTitle: "Laws of Motion", durationMs: 2 * 3_600_000 }),
      makeRec({ id: "r2", videoId: "zzzzzzzzzzz", videoTitle: "Random clip", classification: "DISTRACTED", verified: false, durationMs: 35 * 60_000 }),
      makeRec({ id: "r3", sourceId: "src-chatgpt", sourceName: "ChatGPT", sourceKind: "chatgpt", videoId: undefined, videoTitle: undefined, classification: "UNVERIFIED", verified: false, durationMs: 45 * 60_000 }),
      makeRec({ id: "r4", sourceId: "src-youtube", classification: "IDLE", verified: false, durationMs: 10 * 60_000 }),
    ];

    const stats = computeActivityAnalytics(records, sources, videos, "today", T0);
    expect(stats.verifiedProductiveMs).toBe(2 * 3_600_000);
    expect(stats.unproductiveMs).toBe(35 * 60_000);
    expect(stats.unverifiedMs).toBe(45 * 60_000);
    expect(stats.idleMs).toBe(10 * 60_000);
    expect(stats.mostUsedPlatform?.name).toBe("YouTube");
    expect(stats.mostWatchedVideo?.title).toBe("Laws of Motion");

    const ytTotals = sourceTimeTotals(records, "src-youtube", T0);
    expect(ytTotals.dailyVerifiedMs).toBe(2 * 3_600_000);
  });

  it("forces verified=false for non-productive records during sanitization", () => {
    const cleaned = sanitizeActivityRecord({
      id: "spoof",
      sourceName: "ChatGPT",
      sourceKind: "chatgpt",
      classification: "UNVERIFIED",
      verified: true,
      startedAt: T0,
      durationMs: 60_000,
    });
    expect(cleaned?.verified).toBe(false);
  });
});

describe("cross-device sync & migration 005", () => {
  it("merges sources, videos, records, tombstones, and rules deterministically without duplicates", () => {
    const a = defaultStudyActivitySnapshot(T0);
    const v1 = makeApprovedVideo({ urlOrId: "abcDEF123_-", title: "Kinematics", subject: "Physics" }, T0)!;
    const r1 = makeRec({ id: "rec-a", durationMs: 30_000 });
    const r2 = makeRec({ id: "rec-b", durationMs: 45_000 });
    const local = {
      ...a,
      videos: [v1],
      records: [r1],
      rules: { ...DEFAULT_ACTIVITY_RULES, gracePeriodSec: 20 },
      rulesAt: T0 + 100,
    };
    const remote = {
      ...a,
      videos: [v1],
      records: [r1, r2],
      deleted: { sources: {}, videos: {}, records: { "rec-a": T0 + 500_000 } },
      rules: { ...DEFAULT_ACTIVITY_RULES, gracePeriodSec: 5 },
      rulesAt: T0 + 50,
    };
    const merged = mergeStudyActivitySnapshots(local, remote);
    expect(merged.videos).toHaveLength(1);
    expect(merged.records.map((r) => r.id)).toEqual(["rec-b"]);
    expect(merged.rules.gracePeriodSec).toBe(20);

    const sanitized = sanitizeStudyActivitySnapshot(merged);
    expect(sanitized.records.map((r) => r.id)).toEqual(["rec-b"]);
  });

  it("integrates inside main SyncSnapshot without breaking older cloud snapshots", () => {
    const snap = (sa?: ReturnType<typeof defaultStudyActivitySnapshot>): SyncSnapshot => ({
      version: 2,
      resetAt: 0,
      sessions: [],
      tasks: [],
      categories: [],
      garden: defaultGarden(T0),
      goalConfig: null,
      goalConfigAt: 0,
      pomodoroConfig: null,
      pomodoroConfigAt: 0,
      pomodoroLogs: [],
      streakRecord: null,
      ...(sa ? { studyActivity: sa } : {}),
      deleted: emptyTombstones(),
    });
    const sa = { ...defaultStudyActivitySnapshot(T0), records: [makeRec({ id: "sync-1" })] };
    const merged = mergeSnapshots(snap(sa), snap());
    expect(merged.studyActivity?.records.map((r) => r.id)).toEqual(["sync-1"]);
  });

  it("migration 005 enables FORCE RLS and own-row policies on every table", () => {
    expect(migration005).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(migration005).toMatch(/REVOKE ALL ON TABLE public\.%I FROM PUBLIC, anon/);
    expect(migration005).toMatch(/auth\.uid\(\) = user_id/);
    expect(migration005).toMatch(/CHECK \(NOT verified OR classification = 'PRODUCTIVE'\)/);
  });

  it("vercel.json CSP allows the official YouTube IFrame Player API and embeds", () => {
    const cfg = JSON.parse(vercelConfig) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const root = cfg.headers.find((h) => h.source === "/(.*)");
    const csp = root?.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    expect(csp).toMatch(/script-src[^;]*https:\/\/www\.youtube\.com/);
    expect(csp).toMatch(/frame-src[^;]*https:\/\/www\.youtube\.com/);
    expect(csp).not.toMatch(/frame-src\s+'none'/);
    expect(csp).toMatch(/frame-ancestors\s+'none'/);
  });
});

describe("activity grouping & original History session sync", () => {
  const VIDEO_ID = "ZKT3aaU1NiM";
  const VIDEO_TITLE = "Manzil 2027: BASIC MATHEMATICS in 1 Shot";
  const baseDay = new Date(2026, 11, 31, 14, 28, 12).getTime();
  const fourBursts: ActivityRecord[] = [
    makeRec({
      id: "b1",
      videoId: VIDEO_ID,
      videoTitle: VIDEO_TITLE,
      startedAt: baseDay,
      endedAt: baseDay + 7_000,
      durationMs: 7_000,
      createdAt: baseDay,
      updatedAt: baseDay + 7_000,
    }),
    makeRec({
      id: "b2",
      videoId: VIDEO_ID,
      videoTitle: VIDEO_TITLE,
      startedAt: baseDay + 628_000,
      endedAt: baseDay + 631_000,
      durationMs: 3_000,
      createdAt: baseDay + 628_000,
      updatedAt: baseDay + 631_000,
    }),
    makeRec({
      id: "b3",
      videoId: VIDEO_ID,
      videoTitle: VIDEO_TITLE,
      startedAt: baseDay + 635_000,
      endedAt: baseDay + 637_000,
      durationMs: 2_000,
      createdAt: baseDay + 635_000,
      updatedAt: baseDay + 637_000,
    }),
    makeRec({
      id: "b4",
      videoId: VIDEO_ID,
      videoTitle: VIDEO_TITLE,
      startedAt: baseDay + 851_000,
      endedAt: baseDay + 857_000,
      durationMs: 6_000,
      createdAt: baseDay + 851_000,
      updatedAt: baseDay + 857_000,
    }),
  ];

  it("collapses multiple bursts of the same video & day into one total row with newest-first details", () => {
    const distracted = makeRec({
      id: "d1",
      videoId: VIDEO_ID,
      videoTitle: VIDEO_TITLE,
      classification: "DISTRACTED",
      verified: false,
      startedAt: baseDay + 900_000,
      endedAt: baseDay + 915_000,
      durationMs: 15_000,
      updatedAt: baseDay + 915_000,
    });
    const prevDay = makeRec({
      id: "p1",
      videoId: VIDEO_ID,
      videoTitle: VIDEO_TITLE,
      startedAt: baseDay - 86_400_000,
      endedAt: baseDay - 86_400_000 + 30_000,
      durationMs: 30_000,
      updatedAt: baseDay - 86_400_000 + 30_000,
    });
    const groups = groupActivityRecords([...fourBursts, distracted, prevDay]);
    expect(groups).toHaveLength(3);

    const todayVerified = groups.find((g) => g.verified && g.dayKey === dayKey(baseDay))!;
    expect(todayVerified.totalDurationMs).toBe(18_000);
    expect(todayVerified.items.map((r) => r.id)).toEqual(["b4", "b3", "b2", "b1"]);
    expect(todayVerified.firstStartedAt).toBe(baseDay);
    expect(todayVerified.lastEndedAt).toBe(baseDay + 857_000);
  });

  it("mirrors verified YouTube playback into a deterministic Session with chronological segments", () => {
    const dk = dayKey(baseDay);
    const videos = [makeApprovedVideo({ urlOrId: VIDEO_ID, title: "basic maths", subject: "Maths" }, baseDay)!];
    const unverified = makeRec({
      id: "u1",
      sourceId: "src-chatgpt",
      sourceName: "ChatGPT",
      sourceKind: "chatgpt",
      videoId: undefined,
      classification: "UNVERIFIED",
      verified: false,
      startedAt: baseDay,
      endedAt: baseDay,
      durationMs: 0,
    });
    const distracted = makeRec({
      id: "d2",
      videoId: VIDEO_ID,
      classification: "DISTRACTED",
      verified: false,
      startedAt: baseDay + 1000,
      endedAt: baseDay + 10_000,
      durationMs: 9_000,
    });

    const session = buildYouTubeSessionForKey(dk, VIDEO_ID, [...fourBursts, unverified, distracted], videos);
    expect(session).not.toBeNull();
    expect(session!.id).toBe(youtubeSessionId(dk, VIDEO_ID));
    expect(isYouTubeActivitySession(session!)).toBe(true);
    expect(session!.mode).toBe("study");
    expect(session!.category).toBe("Maths");
    expect(session!.topic).toBe(VIDEO_TITLE);
    expect(session!.task).toBe("YouTube · verified");
    expect(session!.duration).toBe(18_000);
    expect(session!.pausedMs).toBe(0);
    expect(session!.segments).toHaveLength(4);
    expect(session!.segments!.map((s) => s.duration)).toEqual([7_000, 3_000, 2_000, 6_000]);
  });

  it("respects tombstones, skips unchanged sessions, and protects newer manual edits", () => {
    const dk = dayKey(baseDay);
    const sid = youtubeSessionId(dk, VIDEO_ID);
    const videos = [makeApprovedVideo({ urlOrId: VIDEO_ID, title: "basic maths", subject: "Maths" }, baseDay)!];

    const first = collectYouTubeSessionUpserts(fourBursts, videos, [], {});
    expect(first).toHaveLength(1);
    expect(first[0].duration).toBe(18_000);

    // Re-running with the resulting session is idempotent (0 upserts).
    expect(collectYouTubeSessionUpserts(fourBursts, videos, first, {})).toHaveLength(0);

    // A tombstoned deletion prevents old records from resurrecting.
    const tomb = { [sid]: baseDay + 900_000 };
    expect(collectYouTubeSessionUpserts(fourBursts, videos, [], tomb)).toHaveLength(0);

    // A newer manual edit in History is never clobbered by older activity records.
    const edited = { ...first[0], category: "Physics", updatedAt: baseDay + 999_999 };
    expect(collectYouTubeSessionUpserts(fourBursts, videos, [edited], {})).toHaveLength(0);

    // New playback recorded AFTER a delete tombstone only counts the new interval.
    const afterDelete = makeRec({
      id: "b5",
      videoId: VIDEO_ID,
      videoTitle: VIDEO_TITLE,
      startedAt: baseDay + 910_000,
      endedAt: baseDay + 930_000,
      durationMs: 20_000,
      createdAt: baseDay + 910_000,
      updatedAt: baseDay + 930_000,
    });
    const recreated = collectYouTubeSessionUpserts([...fourBursts, afterDelete], videos, [], tomb);
    expect(recreated).toHaveLength(1);
    expect(recreated[0].duration).toBe(20_000);
    expect(recreated[0].segments).toHaveLength(1);
  });
});

describe("persistent YouTube player lifecycle across internal navigation", () => {
  it("pauses productive tracking on navigation when a video is playing or armed, never when idle/empty", () => {
    expect(
      shouldPauseTrackingOnNav({
        hasLoadedVideo: false,
        hasActiveSegment: false,
        isVideoPlaying: false,
        wasTrackingArmed: false,
      }),
    ).toBe(false);
    expect(
      shouldPauseTrackingOnNav({
        hasLoadedVideo: true,
        hasActiveSegment: false,
        isVideoPlaying: false,
        wasTrackingArmed: false,
      }),
    ).toBe(false);
    expect(
      shouldPauseTrackingOnNav({
        hasLoadedVideo: true,
        hasActiveSegment: true,
        isVideoPlaying: true,
        wasTrackingArmed: true,
      }),
    ).toBe(true);
    expect(
      shouldPauseTrackingOnNav({
        hasLoadedVideo: true,
        hasActiveSegment: false,
        isVideoPlaying: true,
        wasTrackingArmed: false,
      }),
    ).toBe(true);
    expect(
      shouldPauseTrackingOnNav({
        hasLoadedVideo: true,
        hasActiveSegment: false,
        isVideoPlaying: false,
        wasTrackingArmed: true,
      }),
    ).toBe(true);
  });

  it("mounts the player above routed views and never destroys it in StudySourcesView", () => {
    expect(appSource).toMatch(/<StudyPlayerProvider>[\s\S]*view === "sources"[\s\S]*<\/StudyPlayerProvider>/);
    expect(studySourcesViewSource).not.toMatch(/\.destroy\(/);
    expect(studySourcesViewSource).not.toMatch(/new YT\.Player/);
    expect(studyPlayerContextSource).toMatch(/if \(wasDocked && !isDocked && loadedVideoIdRef\.current\)/);
    // Navigation handler must flush & set awaitingResumeConfirm without calling pauseVideo().
    const navEffect = studyPlayerContextSource.match(
      /if \(wasDocked && !isDocked && loadedVideoIdRef\.current\) \{[\s\S]*?\n    \}/,
    )?.[0];
    expect(navEffect).toBeDefined();
    expect(navEffect).toMatch(/flushRef\.current\(\)/);
    expect(navEffect).toMatch(/setAwaitingResumeConfirm\(true\)/);
    expect(navEffect).not.toMatch(/pauseVideo/);
    expect(navEffect).not.toMatch(/destroy/);
    // Manual resumeTracking must never force-play a paused video.
    const resumeBlock = studyPlayerContextSource.match(
      /const resumeTracking = useCallback\([\s\S]*?\n  \}, \[\]\);/,
    )?.[0];
    expect(resumeBlock).toBeDefined();
    expect(resumeBlock).not.toMatch(/playVideo/);
  });

  it("keeps productive timer running when an approved started video is paused, and resumes playback position", () => {
    const base = {
      ytState: 2,
      videoId: "ZKT3aaU1NiM",
      isApprovedVideo: true,
      youtubeEnabled: true,
      tabHidden: false,
      hiddenForMs: 0,
      idleForMs: 0,
      awaitingResumeConfirm: false,
      rules: DEFAULT_ACTIVITY_RULES,
    };

    // Before playback ever starts, paused stays PAUSED.
    expect(resolvePlaybackState(base).countsAsProductive).toBe(false);

    // Once approved video has started, pausing video keeps productive timer running.
    expect(resolvePlaybackState({ ...base, keepCountingWhenPaused: true })).toMatchObject({
      state: "PRODUCTIVE",
      countsAsProductive: true,
    });

    // Unapproved videos and idle timeout still pause/stop counting even with keepCountingWhenPaused.
    expect(resolvePlaybackState({ ...base, isApprovedVideo: false, keepCountingWhenPaused: true }).countsAsProductive).toBe(false);
    expect(resolvePlaybackState({ ...base, idleForMs: 120_000, keepCountingWhenPaused: true })).toMatchObject({
      state: "IDLE",
      countsAsProductive: false,
    });

    // Playback position saving & 15-minute resume.
    const saved = updateVideoProgressEntry({}, "ZKT3aaU1NiM", 900.8, 3600, T0);
    expect(saved["ZKT3aaU1NiM"]).toEqual({ seconds: 900, duration: 3600, updatedAt: T0 });
    expect(fmtVideoTime(saved["ZKT3aaU1NiM"].seconds)).toBe("15:00");
    expect(fmtVideoTime(4505)).toBe("1:15:05");

    // Near/at completion clears saved position so next open starts from 0:00.
    const completed = updateVideoProgressEntry(saved, "ZKT3aaU1NiM", 3598, 3600, T0 + 1000);
    expect(completed["ZKT3aaU1NiM"]).toBeUndefined();

    // Below 2 seconds does not save junk progress.
    expect(updateVideoProgressEntry({}, "ZKT3aaU1NiM", 1.2, 3600, T0)).toEqual({});

    // Today's verified ms for a video sums only matching verified PRODUCTIVE intervals from today.
    const records: ActivityRecord[] = [
      makeRec({ id: "r1", videoId: "ZKT3aaU1NiM", startedAt: T0, endedAt: T0 + 900_000, durationMs: 900_000 }),
      makeRec({ id: "r2", videoId: "ZKT3aaU1NiM", startedAt: T0 + 1_000_000, endedAt: T0 + 1_015_000, durationMs: 15_000 }),
      makeRec({ id: "r3", videoId: "ZKT3aaU1NiM", startedAt: T0 - 86_400_000, durationMs: 60_000 }),
      makeRec({ id: "r4", videoId: "OTHER123456", startedAt: T0, durationMs: 40_000 }),
      makeRec({ id: "r5", videoId: "ZKT3aaU1NiM", classification: "DISTRACTED", verified: false, startedAt: T0, durationMs: 30_000 }),
    ];
    expect(todayVerifiedMsForVideo(records, "ZKT3aaU1NiM", T0)).toBe(915_000);
  });

  it("uses controls=0, fs=0, iv_load_policy=3 and ties timer pause strictly to paused video state", () => {
    expect(studyPlayerContextSource).toMatch(/controls:\s*0/);
    expect(studyPlayerContextSource).toMatch(/fs:\s*0/);
    expect(studyPlayerContextSource).toMatch(/iv_load_policy:\s*3/);
    expect(studyPlayerContextSource).toMatch(/disablekb:\s*1/);
    expect(studyPlayerContextSource).toMatch(/keepCountingWhenPaused:\s*false/);
    expect(studyPlayerContextSource).not.toMatch(/modestbranding/);
    // External custom controls must exist in StudySourcesView.
    expect(studySourcesViewSource).toMatch(/Custom video playback controls/);
    expect(studySourcesViewSource).toMatch(/Seek video timeline/);
    expect(studySourcesViewSource).toMatch(/toggleFullscreen/);
  });
});
