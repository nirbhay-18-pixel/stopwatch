import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  DEFAULT_GOAL_CONFIG,
  HOUR_MS,
  buildGoalTimeline,
  buildStudyDayMap,
  normalizeGoalConfig,
  sessionStudySlices,
  type GoalConfig,
} from "../goals";
import { uid, type Session } from "../core";

/** Local timestamp helper — January 2026: Mon 5th … Sun 11th, Mon 12th … */
const D = (day: number, h = 0, m = 0): number => new Date(2026, 0, day, h, m, 0, 0).getTime();

function makeSession(start: number, durationMs: number, overrides: Partial<Session> = {}): Session {
  return {
    id: uid(),
    mode: "study",
    category: "Physics",
    topic: "",
    task: "",
    timerType: "stopwatch",
    startedAt: start,
    endedAt: start + durationMs,
    duration: durationMs,
    pausedMs: 0,
    createdAt: start,
    ...overrides,
  };
}

const study = (day: number, hours: number, startHour = 8): Session =>
  makeSession(D(day, startHour), hours * HOUR_MS);

const key = (day: number): string => {
  const d = new Date(2026, 0, day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const near = (actual: number, expectedHours: number): void => {
  expect(Math.round(actual / 60_000)).toBe(Math.round(expectedHours * 60));
};

describe("goal configuration", () => {
  it("defaults to a 10 hour daily and 70 hour weekly target", () => {
    expect(DEFAULT_GOAL_CONFIG.dailyTargetMs).toBe(10 * HOUR_MS);
    expect(DEFAULT_GOAL_CONFIG.weeklyTargetMs).toBe(70 * HOUR_MS);
    expect(DEFAULT_GOAL_CONFIG.activeDays).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(DEFAULT_GOAL_CONFIG.graceDays).toBe(7);
  });

  it("normalizes unsafe input without throwing", () => {
    const c = normalizeGoalConfig({ dailyTargetMs: -5, weeklyTargetMs: 1, activeDays: [], graceDays: 999 });
    expect(c.dailyTargetMs).toBeGreaterThanOrEqual(15 * 60_000);
    expect(c.weeklyTargetMs).toBeGreaterThanOrEqual(HOUR_MS);
    expect(c.activeDays.length).toBeGreaterThan(0);
    expect(c.graceDays).toBeLessThanOrEqual(30);
  });
});

describe("dynamic recovery calculation", () => {
  it("distributes Monday's 4h deficit across the 6 remaining days → 10h 40m", () => {
    const sessions = [study(5, 6)];
    const tl = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(6, 12));
    const tuesday = tl.byKey.get(key(6))!;
    near(tuesday.requiredMs, 10 + 40 / 60);
    near(tl.week.studyMs, 6);
    near(tl.week.remainingMs, 64);
    near(tl.week.adjustedDailyMs, 64 / 6);
    expect(tl.week.activeDaysRemaining).toBe(6);
    expect(tl.byKey.get(key(5))!.status).toBe("partial");
    expect(tl.byKey.get(key(5))!.requiredMs).toBe(10 * HOUR_MS);
    expect(tl.today.status).toBe("pending");
  });

  it("updates dynamically when another session is completed", () => {
    const sessions = [study(5, 6), study(6, 4)];
    const tl = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(7, 12));
    const wednesday = tl.byKey.get(key(7))!;
    near(wednesday.requiredMs, (70 - 10) / 5);
    expect(tl.week.remainingMs).toBe(60 * HOUR_MS);
    expect(tl.week.activeDaysRemaining).toBe(5);
  });

  it("reduces the next requirement after overachieving", () => {
    const tl = buildGoalTimeline([study(5, 12)], DEFAULT_GOAL_CONFIG, D(6, 9));
    near(tl.byKey.get(key(6))!.requiredMs, (70 - 12) / 6);
    expect(tl.byKey.get(key(5))!.status).toBe("complete");
  });

  it("marks a complete day and earns exactly one credit", () => {
    const tl = buildGoalTimeline([study(5, 10)], DEFAULT_GOAL_CONFIG, D(5, 20));
    expect(tl.byKey.get(key(5))!.status).toBe("complete");
    expect(tl.creditsEarned).toBe(1);
    expect(tl.completeDayKeys).toEqual([key(5)]);
    expect(tl.today.creditEarned).toBe(true);
  });

  it("supports custom daily targets and a lighter weekly plan", () => {
    const config: GoalConfig = { ...DEFAULT_GOAL_CONFIG, dailyTargetMs: 4 * HOUR_MS, weeklyTargetMs: 28 * HOUR_MS };
    const tl = buildGoalTimeline([study(5, 2)], config, D(6, 10));
    near(tl.byKey.get(key(6))!.requiredMs, 26 / 6);
    expect(tl.byKey.get(key(5))!.status).toBe("partial");
  });
});

describe("planned rest days", () => {
  const sixDayWeek: GoalConfig = {
    ...DEFAULT_GOAL_CONFIG,
    weeklyTargetMs: 60 * HOUR_MS,
    activeDays: [1, 2, 3, 4, 5, 6], // Sunday rest
  };

  it("gives a rest day no requirement and no growth credit", () => {
    const sessions = [study(5, 10), study(6, 10), study(7, 10), study(8, 10), study(9, 10), study(10, 10)];
    const tl = buildGoalTimeline(sessions, sixDayWeek, D(11, 20));
    const sunday = tl.byKey.get(key(11))!;
    expect(sunday.isRest).toBe(true);
    expect(sunday.status).toBe("rest");
    expect(sunday.requiredMs).toBe(0);
    expect(sunday.creditEarned).toBe(false);
    expect(tl.creditsEarned).toBe(6);
    expect(tl.week.activeDaysRemaining).toBe(0);
    near(tl.week.remainingMs, 0);
  });

  it("preserves the streak across a rest day", () => {
    const sessions = [study(5, 10), study(6, 10), study(7, 10), study(8, 10), study(9, 10), study(10, 10)];
    const tl = buildGoalTimeline(sessions, sixDayWeek, D(11, 20));
    expect(tl.streak.current).toBe(6);
    expect(tl.streak.longest).toBe(6);
  });
});

describe("recovery, grace period and streak state machine", () => {
  it("marks a missed day as pending and pauses growth", () => {
    const sessions = [study(5, 6), study(6, 10)];
    const tl = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(6, 20));
    expect(tl.byKey.get(key(5))!.status).toBe("partial");
    expect(tl.byKey.get(key(6))!.status).toBe("partial");
    expect(tl.growthBlocked).toBe(true);
    // Only past days are "pending recovery" — today is still in progress.
    expect(tl.recovery.pendingDays.length).toBe(1);
    near(tl.recovery.pendingDeficitMs, 4);
    expect(tl.recovery.nextDeadline).toBe(D(12));
    expect(tl.creditsEarned).toBe(0);
    expect(tl.streak.current).toBe(0);
    expect(tl.streak.frozen).toBe(true);
    expect(tl.streak.todayIncomplete).toBe(true);
  });

  it("does not freeze the streak while today is simply still in progress", () => {
    const tl = buildGoalTimeline([study(5, 10)], DEFAULT_GOAL_CONFIG, D(6, 12));
    expect(tl.streak.current).toBe(1);
    expect(tl.streak.frozen).toBe(false);
    expect(tl.streak.todayIncomplete).toBe(true);
    expect(tl.growthBlocked).toBe(false);
  });

  it("treats a partially studied today as neutral — never frozen, never a pending recovery", () => {
    const afterComplete = buildGoalTimeline([study(5, 10), study(6, 1, 9)], DEFAULT_GOAL_CONFIG, D(6, 12));
    expect(afterComplete.today.status).toBe("partial");
    expect(afterComplete.streak.current).toBe(1);
    expect(afterComplete.streak.frozen).toBe(false);
    expect(afterComplete.recovery.pendingDays.length).toBe(0);
    expect(afterComplete.growthBlocked).toBe(false);
    expect(afterComplete.creditsEarned).toBe(1);

    const firstDay = buildGoalTimeline([study(6, 1, 9)], DEFAULT_GOAL_CONFIG, D(6, 12));
    expect(firstDay.streak.current).toBe(0);
    expect(firstDay.streak.frozen).toBe(false);
    expect(firstDay.growthBlocked).toBe(false);
  });

  it("recovers the missed day inside the grace window, preserves the streak, and issues no duplicate credit", () => {
    const sessions = [study(5, 6), study(6, 14 + 40 / 60, 6)];
    const tl = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(6, 21));
    const monday = tl.byKey.get(key(5))!;
    const tuesday = tl.byKey.get(key(6))!;
    expect(monday.status).toBe("recovered");
    expect(monday.creditEarned).toBe(false);
    expect(tuesday.status).toBe("complete");
    expect(tl.creditsEarned).toBe(1);
    expect(tl.completeDayKeys).toEqual([key(6)]);
    expect(tl.growthBlocked).toBe(false);
    expect(tl.recovery.pendingDeficitMs).toBe(0);
    expect(tl.streak.current).toBe(2);
  });

  it("resets the streak to Day 1 after seven days without qualifying study or recovery", () => {
    // Sunday Jan 4 complete (anchors the timeline), then a full missed week.
    const anchor = study(4, 10);
    const beforeReset = buildGoalTimeline([anchor], DEFAULT_GOAL_CONFIG, D(12, 12));
    expect(beforeReset.byKey.get(key(5))!.recoveryDeadline).toBe(D(12));
    expect(beforeReset.streak.current).toBe(1); // still inside the grace window

    const afterReset = buildGoalTimeline([anchor], DEFAULT_GOAL_CONFIG, D(13, 12));
    expect(afterReset.byKey.get(key(5))!.recoveryDeadline).toBeLessThan(D(13));
    expect(afterReset.streak.current).toBe(0);
    expect(afterReset.streak.resets).toBeGreaterThanOrEqual(1);
    expect(afterReset.growthBlocked).toBe(false);

    // Studying on the reset day starts a brand-new streak at Day 1. Monday the
    // 12th is missed, so Tuesday's dynamic requirement is 70h ÷ 6 = 11h40m.
    const freshStart = buildGoalTimeline([anchor, study(13, 12)], DEFAULT_GOAL_CONFIG, D(13, 20));
    expect(freshStart.byKey.get(key(13))!.status).toBe("complete");
    expect(freshStart.streak.current).toBe(1);
    expect(freshStart.streak.display).toBe(1);
    expect(freshStart.streak.frozen).toBe(false);
    expect(freshStart.recovery.pendingDays).toEqual([]);
    expect(freshStart.growthBlocked).toBe(false);
    expect(freshStart.creditsEarned).toBe(2); // anchor + reset day
  });

  it("keeps longest streak history after the current streak resets", () => {
    const sessions = [study(5, 10), study(6, 10), study(7, 10)];
    const tl = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(20, 12));
    expect(tl.streak.current).toBe(0);
    expect(tl.streak.longest).toBe(3);
  });

  it("supports disabling recovery (missed day resets immediately)", () => {
    const config: GoalConfig = { ...DEFAULT_GOAL_CONFIG, recoveryEnabled: false };
    const tl = buildGoalTimeline([study(5, 10)], config, D(7, 12));
    expect(tl.byKey.get(key(6))!.status).toBe("missed");
    expect(tl.byKey.get(key(6))!.recoveryDeadline).toBeGreaterThan(D(7));
    expect(tl.growthBlocked).toBe(false);
    expect(tl.recovery.pendingDays).toEqual([]);
    expect(tl.streak.current).toBe(0);
    expect(tl.streak.frozen).toBe(false);
    expect(tl.streak.resets).toBe(1);
  });

  it("warns when recovery exceeds the configured daily cap and never suggests an impossible duration", () => {
    const sessions = [study(5, 0.5)];
    const tl = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(7, 12));
    near(tl.week.adjustedDailyMs, 69.5 / 5);
    expect(tl.week.adjustedDailyMs).toBeGreaterThan(12 * HOUR_MS);
    expect(tl.week.attainable).toBe(false);
    expect(tl.week.statusLabel).toBe("Unachievable under current daily limit");
    expect(tl.week.cappedDailyMs).toBe(12 * HOUR_MS);
    expect(tl.today.requiredMs).toBe(12 * HOUR_MS);
    expect(tl.today.cappedByLimit).toBe(true);
    expect(tl.week.remainingAchievableMs).toBe(5 * 12 * HOUR_MS);
    near(tl.week.achievableMs, 0.5 + 5 * 12);
    near(tl.week.shortfallMs, 70 - (0.5 + 5 * 12));
    expect(tl.week.onTrack).toBe(false);
    expect(tl.warning).not.toBeNull();
    expect(tl.warning!.level).toBe("high");
    expect(tl.warning!.code).toBe("unattainable_week");
    expect(tl.warning!.title).toBe("Unachievable under current daily limit");
    expect(tl.warning!.suggestedAction).toBe("Adjust weekly goal or extend the deadline.");
    expect(tl.warning!.body).toContain("12h");
    expect(tl.warning!.body).not.toContain("13h 54m");
  });

  it("handles the 70h / 12h cap / 69h 47m left / 4 days left example without suggesting 17h 27m", () => {
    // Anchor prior week (Sun Jan 4) so the week of Mon Jan 5–Sun Jan 11 uses the full 70h target.
    const sessions = [study(4, 10), makeSession(D(5, 9), 13 * 60_000)];
    // Thursday Jan 8: 4 active days remaining (Thu, Fri, Sat, Sun)
    const tl = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(8, 9));
    expect(tl.week.targetMs).toBe(70 * HOUR_MS);
    near(tl.week.remainingMs, 69 + 47 / 60);
    expect(tl.week.activeDaysRemaining).toBe(4);
    expect(tl.week.remainingAchievableMs).toBe(48 * HOUR_MS);
    expect(tl.week.attainable).toBe(false);
    expect(tl.week.statusLabel).toBe("Unachievable under current daily limit");
    // Daily target MUST be capped at 12h, never 17h 27m
    expect(tl.today.requiredMs).toBe(12 * HOUR_MS);
    expect(tl.today.cappedByLimit).toBe(true);
    expect(tl.week.cappedDailyMs).toBe(12 * HOUR_MS);
    expect(tl.warning?.title).toBe("Unachievable under current daily limit");
    expect(tl.warning?.suggestedAction).toBe("Adjust weekly goal or extend the deadline.");
    expect(tl.warning?.body).not.toContain("17h 27m");

    // Completing today's capped 12h marks today complete (never penalized for impossible excess)
    const afterCappedDay = buildGoalTimeline([...sessions, study(8, 12, 8)], DEFAULT_GOAL_CONFIG, D(8, 21));
    expect(afterCappedDay.today.status).toBe("complete");
    expect(afterCappedDay.week.attainable).toBe(false);

    // Lowering weekly target to 48h immediately makes the goal attainable again
    const lowered = buildGoalTimeline(sessions, { ...DEFAULT_GOAL_CONFIG, weeklyTargetMs: 48 * HOUR_MS }, D(8, 9));
    expect(lowered.week.attainable).toBe(true);
    expect(lowered.warning?.code).not.toBe("unattainable_week");

    // Raising daily max to 18h gives 72h max achievable → attainable immediately
    const raisedCap = buildGoalTimeline(
      sessions,
      { ...DEFAULT_GOAL_CONFIG, maxRecoveryPerDayMs: 18 * HOUR_MS },
      D(8, 9),
    );
    expect(raisedCap.week.remainingAchievableMs).toBe(72 * HOUR_MS);
    expect(raisedCap.week.attainable).toBe(true);
    expect(raisedCap.today.cappedByLimit).toBe(false);

    // Next day (Friday, 3 days left) recalculates remaining achievable time and updates warning key
    const nextDay = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(9, 9));
    expect(nextDay.week.activeDaysRemaining).toBe(3);
    expect(nextDay.week.remainingAchievableMs).toBe(36 * HOUR_MS);
    expect(nextDay.warning?.key).not.toBe(tl.warning?.key);
  });

  it("handles 0 remaining active days gracefully without absurd daily suggestions", () => {
    const sixDayWeek: GoalConfig = {
      ...DEFAULT_GOAL_CONFIG,
      weeklyTargetMs: 60 * HOUR_MS,
      activeDays: [1, 2, 3, 4, 5, 6], // Sunday rest
    };
    const tl = buildGoalTimeline([study(5, 10)], sixDayWeek, D(11, 14));
    expect(tl.week.activeDaysRemaining).toBe(0);
    expect(tl.week.adjustedDailyMs).toBe(0);
    expect(tl.week.cappedDailyMs).toBe(0);
    expect(tl.week.remainingAchievableMs).toBe(0);
    expect(tl.week.attainable).toBe(false);
    near(tl.week.achievableMs, 10);
    near(tl.week.shortfallMs, 50);
    expect(tl.warning?.code).toBe("unattainable_week");
    expect(tl.warning?.title).toBe("Unachievable under current daily limit");
  });

  it("keeps heavy recovery within daily cap attainable with a medium warning", () => {
    const config: GoalConfig = {
      ...DEFAULT_GOAL_CONFIG,
      dailyTargetMs: 6 * HOUR_MS,
      weeklyTargetMs: 42 * HOUR_MS,
      maxRecoveryPerDayMs: 12 * HOUR_MS,
    };
    // Monday studied 0.5h → 41.5h left over 6 days = 6.9h (normal).
    // Wait until Thursday (4 days left: Thu, Fri, Sat, Sun) with 5h done → 37h / 4 = 9.25h (> 1.5×6h = 9h, <= 12h cap).
    const tl = buildGoalTimeline([study(5, 5)], config, D(8, 9));
    expect(tl.week.attainable).toBe(true);
    near(tl.week.cappedDailyMs, 37 / 4);
    expect(tl.warning).not.toBeNull();
    expect(tl.warning!.code).toBe("heavy_recovery");
    expect(tl.warning!.level).toBe("medium");
  });

  it("produces stable warning keys for deduplication and changes when cap or week changes", () => {
    const sessions = [study(5, 0.5)];
    const a = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(7, 12));
    const b = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(7, 18));
    const diffCap = buildGoalTimeline(
      sessions,
      { ...DEFAULT_GOAL_CONFIG, maxRecoveryPerDayMs: 10 * HOUR_MS },
      D(7, 12),
    );
    expect(a.warning?.key).toBeTruthy();
    expect(a.warning?.key).toBe(b.warning?.key);
    expect(a.warning?.key).not.toBe(diffCap.warning?.key);
  });

  it("recalculates accurately when sessions are added, edited, or deleted", () => {
    const s1 = study(5, 6);
    const added = buildGoalTimeline([s1], DEFAULT_GOAL_CONFIG, D(6, 12));
    near(added.week.remainingMs, 64);

    // Edit s1 from 6h → 10h
    const editedS1: Session = { ...s1, duration: 10 * HOUR_MS, endedAt: s1.startedAt + 10 * HOUR_MS };
    const edited = buildGoalTimeline([editedS1], DEFAULT_GOAL_CONFIG, D(6, 12));
    near(edited.week.remainingMs, 60);
    expect(edited.byKey.get(key(5))!.status).toBe("complete");

    // Delete s1
    const deleted = buildGoalTimeline([], DEFAULT_GOAL_CONFIG, D(6, 12));
    expect(deleted.week.studyMs).toBe(0);
    expect(deleted.recovery.pendingDays).toHaveLength(0);
  });

  it("handles week boundary transitions cleanly (Sunday → Monday)", () => {
    // Full week complete Mon 5–Sun 11
    const week1 = [5, 6, 7, 8, 9, 10, 11].map((d) => study(d, 10));
    const sunday = buildGoalTimeline(week1, DEFAULT_GOAL_CONFIG, D(11, 22));
    expect(sunday.week.remainingMs).toBe(0);
    expect(sunday.streak.current).toBe(7);

    // Monday morning Jan 12: new week starts fresh with full 70h target, streak stays 7
    const monday = buildGoalTimeline(week1, DEFAULT_GOAL_CONFIG, D(12, 8));
    expect(monday.week.studyMs).toBe(0);
    near(monday.week.targetMs, 70);
    near(monday.week.remainingMs, 70);
    expect(monday.week.activeDaysRemaining).toBe(7);
    expect(monday.week.attainable).toBe(true);
    expect(monday.warning).toBeNull();
    expect(monday.streak.current).toBe(7);
  });

  it("handles malformed or open-ended segments in sessionStudySlices without NaN", () => {
    const start = D(5, 9);
    const s = makeSession(start, HOUR_MS, {
      endedAt: start + HOUR_MS,
      segments: [{ startedAt: start, endedAt: start - 1000, duration: HOUR_MS, pausedMs: 0 }],
    });
    const slices = sessionStudySlices(s);
    expect(slices.size).toBe(0);
    expect(Number.isFinite(buildStudyDayMap([s]).get(key(5)) ?? 0)).toBe(true);
  });
});

describe("first week, free days and tracking boundaries", () => {
  it("prorates the first partial week from tracking start", () => {
    // First ever session is Wednesday Jan 7 → 5 active days of 7 remain.
    const tl = buildGoalTimeline([study(7, 10)], DEFAULT_GOAL_CONFIG, D(7, 20));
    near(tl.week.targetMs, 50);
    expect(tl.week.prorated).toBe(true);
    near(tl.week.fullTargetMs, 70);
    near(tl.byKey.get(key(7))!.requiredMs, 10);
    expect(tl.byKey.get(key(7))!.status).toBe("complete");
    expect(tl.creditsEarned).toBe(1);
    // Days before tracking began are not in the timeline at all.
    expect(tl.byKey.has(key(5))).toBe(false);
    expect(tl.days[0].dayKey).toBe(key(7));
  });

  it("gives a new user a full daily requirement on their first day", () => {
    const tl = buildGoalTimeline([], DEFAULT_GOAL_CONFIG, D(6, 9)); // Tuesday, no history
    near(tl.today.requiredMs, 10);
    expect(tl.today.status).toBe("pending");
    expect(tl.streak.current).toBe(0);
    expect(tl.streak.frozen).toBe(false);
    expect(tl.creditsEarned).toBe(0);
    expect(tl.recovery.pendingDays).toEqual([]);
    expect(tl.growthBlocked).toBe(false);
  });

  it("treats active days after the weekly target is met as free days", () => {
    const sessions = [study(5, 20), study(6, 20), study(7, 20), study(8, 10)];
    // Thursday Jan 8: 70h reached. Friday with no study is neutral.
    const fridayEmpty = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(9, 12));
    const friday = fridayEmpty.byKey.get(key(9))!;
    expect(fridayEmpty.week.remainingMs).toBe(0);
    expect(friday.isFree).toBe(true);
    expect(friday.requiredMs).toBe(0);
    expect(friday.status).toBe("rest");
    expect(friday.creditEarned).toBe(false);
    expect(fridayEmpty.creditsEarned).toBe(4);
    expect(fridayEmpty.streak.current).toBe(4);
    expect(fridayEmpty.growthBlocked).toBe(false);

    // Studying on a free day makes it count (complete, one credit).
    const fridayStudied = buildGoalTimeline([...sessions, study(9, 0.5)], DEFAULT_GOAL_CONFIG, D(9, 20));
    expect(fridayStudied.byKey.get(key(9))!.status).toBe("complete");
    expect(fridayStudied.creditsEarned).toBe(5);
    expect(fridayStudied.streak.current).toBe(5);
  });
});

describe("study attribution", () => {
  it("splits a cross-midnight session across both calendar days", () => {
    const start = D(5, 23);
    const end = D(6, 1);
    const s = makeSession(start, end - start, { endedAt: end });
    const slices = sessionStudySlices(s);
    expect(Math.round(slices.get(key(5))! / 60_000)).toBe(60);
    expect(Math.round(slices.get(key(6))! / 60_000)).toBe(60);
    const map = buildStudyDayMap([s]);
    expect(Math.round(map.get(key(5))! / 60_000)).toBe(60);
    expect(Math.round(map.get(key(6))! / 60_000)).toBe(60);
  });

  it("ignores non-study sessions and break-like other time", () => {
    const s = makeSession(D(5, 9), 5 * HOUR_MS, { mode: "other", category: "Break" });
    const map = buildStudyDayMap([s]);
    expect(map.get(key(5)) ?? 0).toBe(0);
  });

  it("attributes a long session crossing midnight toward the goal", () => {
    const start = D(5, 23);
    const end = D(6, 9);
    const s = makeSession(start, end - start, { endedAt: end });
    const tl = buildGoalTimeline([s], DEFAULT_GOAL_CONFIG, D(6, 12));
    expect(tl.byKey.get(key(5))!.status).toBe("partial"); // 1h of 10h
    expect(tl.byKey.get(key(6))!.studyMs).toBe(9 * HOUR_MS);
    expect(tl.byKey.get(key(6))!.status).toBe("partial");
  });

  it("does not count paused time (segments with pausedMs)", () => {
    const start = D(5, 9);
    const end = D(5, 11);
    const s = makeSession(start, 1 * HOUR_MS, {
      endedAt: end,
      pausedMs: 1 * HOUR_MS,
      segments: [{ startedAt: start, endedAt: end, duration: 1 * HOUR_MS, pausedMs: 1 * HOUR_MS }],
    });
    const map = buildStudyDayMap([s]);
    expect(Math.round(map.get(key(5))! / 60_000)).toBe(60);
  });

  it("timeline range is deterministic for the same inputs", () => {
    const sessions = [study(5, 6), study(6, 3)];
    const a = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(7, 12));
    const b = buildGoalTimeline(sessions, DEFAULT_GOAL_CONFIG, D(7, 12));
    expect(a.days.map((d) => [d.dayKey, d.status, Math.round(d.requiredMs)])).toEqual(
      b.days.map((d) => [d.dayKey, d.status, Math.round(d.requiredMs)]),
    );
  });
});
