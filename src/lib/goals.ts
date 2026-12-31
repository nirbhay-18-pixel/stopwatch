/* ---------------------------------------------------------------------------
   Goal, recovery and streak engine — the single source of truth.

   DESIGN NOTES (read before changing anything)
   ---------------------------------------------------------------------------
   * A "study day" is a local calendar day. Sessions that cross midnight are
     split proportionally to active wall-clock time (pauses excluded).
   * Only `mode === "study"` sessions count. Break time never counts.
   * Tracking starts on the first calendar day with any session (or today when
     there is no history). Days before tracking began are never counted as
     missed. The first (partial) week is prorated by the share of active days
     that remain from tracking start through Sunday.
   * The weekly target is distributed across the *remaining active days* of the
     week (Monday → Sunday). Monday 6h against a 70h / 10h plan gives Tuesday a
     10h40m requirement: (70 − 6) ÷ 6 = 10h40m.
   * A day is `complete` when studyMs >= requiredMs. Complete days are the only
     days that earn a garden growth credit (one credit per day, keyed by day).
     When the weekly target is already met (requirement 0), an active day is a
     free day: studying on it makes it `complete`, otherwise it is neutral
     (`rest`).
   * An incomplete past day is `partial` / `missed`. If a later day's surplus
     covers the deficit inside the grace window it becomes `recovered`.
     A recovered day preserves the streak but does NOT earn a growth credit.
     This is what makes duplicate rewards impossible.
   * Growth pauses while a past incomplete day is still inside its grace window
     (a "pending recovery"). Once recovered (or once the window expires) growth
     resumes. Applied garden credits are monotonic and never decrease.
   * The streak is frozen while a recovery is pending. The first day whose
     grace window has expired resets the streak and closes the whole inactive
     stretch; the next qualifying day starts a new streak at Day 1.
   * Everything here is pure and deterministic for a given (sessions, config,
     now) triple. All UI reads from this module — never duplicate the math.
   --------------------------------------------------------------------------- */

import {
  addDays,
  dayKey,
  nextDayStart,
  segmentsOf,
  startOfDay,
  startOfWeek,
  type Session,
} from "./core";

export interface GoalConfig {
  /** Base daily target for an active study day. */
  dailyTargetMs: number;
  /** Weekly aggregate target. */
  weeklyTargetMs: number;
  /** JS getDay() values: 0 = Sunday … 6 = Saturday. */
  activeDays: number[];
  /** Consecutive calendar days allowed to recover a missed day. */
  graceDays: number;
  /** Soft cap used for realistic warnings (not a silent data mutation). */
  maxRecoveryPerDayMs: number;
  recoveryEnabled: boolean;
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export const DEFAULT_GOAL_CONFIG: GoalConfig = {
  dailyTargetMs: 10 * HOUR_MS,
  weeklyTargetMs: 70 * HOUR_MS,
  activeDays: [1, 2, 3, 4, 5, 6, 0],
  graceDays: 7,
  maxRecoveryPerDayMs: 12 * HOUR_MS,
  recoveryEnabled: true,
};

export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;
export const DAY_LABELS: Record<number, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));

export function normalizeGoalConfig(input: Partial<GoalConfig> | null | undefined): GoalConfig {
  const raw = input ?? {};
  const activeDays = Array.isArray(raw.activeDays)
    ? [...new Set(raw.activeDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
    : DEFAULT_GOAL_CONFIG.activeDays;
  return {
    dailyTargetMs: clamp(Number(raw.dailyTargetMs ?? DEFAULT_GOAL_CONFIG.dailyTargetMs), 15 * 60_000, 24 * HOUR_MS),
    weeklyTargetMs: clamp(Number(raw.weeklyTargetMs ?? DEFAULT_GOAL_CONFIG.weeklyTargetMs), HOUR_MS, 168 * HOUR_MS),
    activeDays: activeDays.length > 0 ? activeDays.sort((a, b) => a - b) : [...DEFAULT_GOAL_CONFIG.activeDays],
    graceDays: Math.round(clamp(Number(raw.graceDays ?? DEFAULT_GOAL_CONFIG.graceDays), 1, 30)),
    maxRecoveryPerDayMs: clamp(
      Number(raw.maxRecoveryPerDayMs ?? DEFAULT_GOAL_CONFIG.maxRecoveryPerDayMs),
      HOUR_MS,
      24 * HOUR_MS,
    ),
    recoveryEnabled: raw.recoveryEnabled !== false,
  };
}

export type GoalDayStatus =
  | "complete"
  | "partial"
  | "missed"
  | "recovered"
  | "pending"
  | "rest";

export interface GoalDay {
  dayStart: number;
  dayKey: string;
  weekday: number;
  isActive: boolean;
  isRest: boolean;
  /** True on a planned active day whose requirement is 0 (weekly goal already met). */
  isFree: boolean;
  isToday: boolean;
  studyMs: number;
  /** Base configured daily target for active days (0 on rest days). */
  baseTargetMs: number;
  /** Daily target for this day, always capped at the user's configured maxRecoveryPerDayMs (0 on rest / free days). */
  requiredMs: number;
  /** Uncapped mathematical share (weeklyRemaining ÷ remainingActiveDays) — internal/diagnostic only. */
  rawRequiredMs: number;
  /** Alias of requiredMs (kept for backward compatibility — always <= maxRecoveryPerDayMs). */
  cappedRequiredMs: number;
  /** True when the mathematical share exceeded the user's daily cap and was clamped. */
  cappedByLimit: boolean;
  /** studyMs − requiredMs, clamped at 0. */
  surplusMs: number;
  /** requiredMs − studyMs, clamped at 0. */
  deficitMs: number;
  status: GoalDayStatus;
  /** Last calendar day on which this day can still be recovered. */
  recoveryDeadline: number;
  /** True only for `complete` days — one growth credit per day. */
  creditEarned: boolean;
  /** Index of the day whose surplus recovered this day, when applicable. */
  recoveredByIndex: number | null;
}

export interface StreakState {
  current: number;
  longest: number;
  /** 1-based display value; a fresh/reset streak shows Day 1. */
  display: number;
  /** True while at least one past day is awaiting recovery. */
  frozen: boolean;
  /** True when today is an active day that is not complete yet. */
  todayIncomplete: boolean;
  /** Day index (in the timeline) where the current streak started. */
  currentStart: number | null;
  resets: number;
}

export interface RecoveryState {
  pendingDays: GoalDay[];
  pendingDeficitMs: number;
  /** Days left until the earliest pending deadline (0 = deadline is today). */
  recoveryDaysRemaining: number;
  /** Earliest deadline among pending days (0 when none). */
  nextDeadline: number;
  blocked: boolean;
}

export interface WeekState {
  weekStart: number;
  weekEnd: number;
  /** Effective target for this week (prorated during the first partial week). */
  targetMs: number;
  /** Full configured weekly target. */
  fullTargetMs: number;
  /** True when the first week was prorated because tracking started mid-week. */
  prorated: boolean;
  studyMs: number;
  remainingMs: number;
  activeDaysRemaining: number;
  /** Raw remaining weekly ms ÷ remaining active days (0 when no active days remain). */
  adjustedDailyMs: number;
  /** Realistic daily study target, never exceeding the user's configured daily cap. */
  cappedDailyMs: number;
  /** User's configured daily cap (maxRecoveryPerDayMs). */
  dailyCapMs: number;
  /** Maximum additional hours achievable using remaining active days × daily cap. */
  remainingAchievableMs: number;
  /** Maximum total weekly hours achievable (already studied + remainingAchievableMs). */
  achievableMs: number;
  /** True when the weekly target can still be reached within the daily cap. */
  attainable: boolean;
  /** High-level status label matching the calculation. */
  statusLabel: "On track" | "Goal met" | "Heavy recovery" | "Unachievable under current daily limit";
  /** Unachievable gap for this week when the target exceeds achievableMs. */
  shortfallMs: number;
  percent: number;
  onTrack: boolean;
  completeDays: number;
  activeDaysTotal: number;
}

export type GoalWarningCode = "unattainable_week" | "heavy_recovery";

export interface GoalWarning {
  /** Stable fingerprint (week + code + cap + attainable bucket) for deduplicating notices. */
  key: string;
  code: GoalWarningCode;
  level: "medium" | "high";
  title: string;
  body: string;
  /** Actionable suggestion for unattainable / heavy recovery states. */
  suggestedAction?: string;
}

export interface GoalTimeline {
  days: GoalDay[];
  byKey: Map<string, GoalDay>;
  today: GoalDay;
  week: WeekState;
  streak: StreakState;
  recovery: RecoveryState;
  /** Complete days — the garden's one-and-only credit source. */
  creditsEarned: number;
  completeDayKeys: string[];
  growthBlocked: boolean;
  warning: GoalWarning | null;
}

/* --------------------------- day attribution ----------------------------- */

/**
 * Split a study session into local-day active milliseconds. Pauses are
 * excluded proportionally, exactly like the heatmap's cross-midnight split.
 */
export function sessionStudySlices(session: Session): Map<string, number> {
  const out = new Map<string, number>();
  if (session.mode !== "study" || !(session.duration > 0)) return out;

  const segments = segmentsOf(session);
  for (const seg of segments) {
    const end = seg.endedAt ?? session.endedAt;
    if (!Number.isFinite(seg.startedAt) || !Number.isFinite(end)) continue;
    const wall = end - seg.startedAt;
    if (!(wall > 0)) continue;
    const active = Math.max(0, Math.min(seg.duration, wall));
    if (!(active > 0)) continue;

    let cursor = seg.startedAt;
    while (cursor < end) {
      const boundary = Math.min(end, nextDayStart(cursor));
      const sliceWall = boundary - cursor;
      if (sliceWall <= 0) break;
      const sliceActive = active * (sliceWall / wall);
      const key = dayKey(cursor);
      out.set(key, (out.get(key) ?? 0) + sliceActive);
      cursor = boundary;
    }
  }
  return out;
}

/** Map of local day key → active study milliseconds. */
export function buildStudyDayMap(sessions: Session[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const session of sessions) {
    for (const [key, ms] of sessionStudySlices(session)) {
      map.set(key, (map.get(key) ?? 0) + ms);
    }
  }
  for (const [key, ms] of map) map.set(key, Math.round(ms));
  return map;
}

export function studyMsOnDay(dayMap: Map<string, number>, ts: number): number {
  return dayMap.get(dayKey(ts)) ?? 0;
}

/* ------------------------------ timeline --------------------------------- */

function activeDaysInRange(activeSet: Set<number>, from: number, toExclusive: number): number {
  let count = 0;
  let cursor = startOfDay(from);
  while (cursor < toExclusive) {
    if (activeSet.has(new Date(cursor).getDay())) count += 1;
    cursor = nextDayStart(cursor);
  }
  return count;
}

/** First tracked calendar day: earliest past/current session day, else today. */
function trackingStartDay(sessions: Session[], todayStart: number, now: number): number {
  let earliest = Number.POSITIVE_INFINITY;
  for (const s of sessions) {
    if (s.startedAt > now) continue; // ignore future-dated rows
    if (s.startedAt < earliest) earliest = s.startedAt;
  }
  if (!Number.isFinite(earliest)) return todayStart;
  const floor = addDays(todayStart, -365 * 5);
  return Math.max(startOfDay(earliest), floor);
}

interface WeekTarget {
  target: number;
  prorated: boolean;
}

function weekTargetFor(
  config: GoalConfig,
  activeSet: Set<number>,
  weekStart: number,
  trackingStart: number,
): WeekTarget {
  const weekEnd = nextDayStart(addDays(weekStart, 6));
  const totalActive = activeDaysInRange(activeSet, weekStart, weekEnd);
  const isTrackingWeek = weekStart === startOfWeek(trackingStart);
  if (!isTrackingWeek || totalActive === 0) {
    return { target: config.weeklyTargetMs, prorated: false };
  }
  const activeFromTracking = activeDaysInRange(activeSet, trackingStart, weekEnd);
  if (activeFromTracking >= totalActive) {
    return { target: config.weeklyTargetMs, prorated: false };
  }
  return {
    target: config.weeklyTargetMs * (activeFromTracking / totalActive),
    prorated: true,
  };
}

export function buildGoalTimeline(
  sessions: Session[],
  configInput: GoalConfig | Partial<GoalConfig>,
  now: number = Date.now(),
): GoalTimeline {
  const config = normalizeGoalConfig(configInput);
  const activeSet = new Set(config.activeDays);
  const studyMap = buildStudyDayMap(sessions);
  const todayStart = startOfDay(now);
  const trackingStart = trackingStartDay(sessions, todayStart, now);

  /* Cache per-week values (target, active day counts) — the timeline can span
     years, so avoid recomputing the same week over and over. */
  const weekCache = new Map<
    number,
    { weekEnd: number; target: number; prorated: boolean; activeTotal: number }
  >();
  const weekInfo = (weekStart: number) => {
    let info = weekCache.get(weekStart);
    if (!info) {
      const weekEnd = nextDayStart(addDays(weekStart, 6));
      const { target, prorated } = weekTargetFor(config, activeSet, weekStart, trackingStart);
      info = {
        weekEnd,
        target,
        prorated,
        activeTotal: activeDaysInRange(activeSet, weekStart, weekEnd),
      };
      weekCache.set(weekStart, info);
    }
    return info;
  };

  const days: GoalDay[] = [];
  let cursor = trackingStart;
  let currentWeekStart = -1;
  let weekStudyBefore = 0;

  while (cursor <= todayStart) {
    const thisWeekStart = startOfWeek(cursor);
    if (thisWeekStart !== currentWeekStart) {
      currentWeekStart = thisWeekStart;
      weekStudyBefore = 0;
    }
    const info = weekInfo(thisWeekStart);
    const weekday = new Date(cursor).getDay();
    const isActive = activeSet.has(weekday);
    const isRest = !isActive;
    const isToday = cursor === todayStart;
    const studyMs = studyMap.get(dayKey(cursor)) ?? 0;

    const remainingActive = activeDaysInRange(activeSet, cursor, info.weekEnd);
    const weeklyRemaining = Math.max(0, info.target - weekStudyBefore);
    const adjusted = isActive && remainingActive > 0 ? weeklyRemaining / remainingActive : 0;
    const rawRequiredMs = isActive ? Math.max(0, adjusted) : 0;
    /* NEVER force a daily target beyond the user's configured daily cap. */
    const requiredMs = isActive ? Math.min(rawRequiredMs, config.maxRecoveryPerDayMs) : 0;
    const cappedByLimit = isActive && rawRequiredMs > config.maxRecoveryPerDayMs + 60_000;
    const isFree = isActive && rawRequiredMs <= 0;

    const deficitMs = Math.max(0, requiredMs - studyMs);
    const surplusMs = Math.max(0, studyMs - requiredMs);

    let status: GoalDayStatus;
    if (isRest) {
      status = "rest";
    } else if (isFree) {
      status = studyMs > 0 ? "complete" : "rest";
    } else if (studyMs >= requiredMs) {
      status = "complete";
    } else if (isToday) {
      status = studyMs > 0 ? "partial" : "pending";
    } else {
      status = studyMs > 0 ? "partial" : "missed";
    }

    const recoveryDeadline = addDays(cursor, config.graceDays);
    days.push({
      dayStart: cursor,
      dayKey: dayKey(cursor),
      weekday,
      isActive,
      isRest,
      isFree,
      isToday,
      studyMs,
      baseTargetMs: isActive ? config.dailyTargetMs : 0,
      requiredMs,
      rawRequiredMs,
      cappedRequiredMs: requiredMs,
      cappedByLimit,
      surplusMs,
      deficitMs,
      status,
      recoveryDeadline,
      creditEarned: status === "complete",
      recoveredByIndex: null,
    });

    weekStudyBefore += studyMs;
    cursor = nextDayStart(cursor);
  }

  /* ---------------------------- recovery pass ---------------------------- */
  const usedSurplus = new Array<number>(days.length).fill(0);
  if (config.recoveryEnabled) {
    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      if (!day.isActive) continue;
      if (day.status !== "partial" && day.status !== "missed") continue;
      if (todayStart > day.recoveryDeadline) continue; // window expired

      const lastIndex = Math.min(days.length - 1, i + config.graceDays);
      let available = 0;
      for (let j = i + 1; j <= lastIndex; j++) {
        const later = days[j];
        if (!later.isActive || later.status !== "complete") continue;
        available += Math.max(0, later.surplusMs - usedSurplus[j]);
      }
      if (available + 0.5 >= day.deficitMs) {
        let toUse = day.deficitMs;
        for (let j = i + 1; j <= lastIndex && toUse > 0; j++) {
          const later = days[j];
          if (!later.isActive || later.status !== "complete") continue;
          const free = Math.max(0, later.surplusMs - usedSurplus[j]);
          const use = Math.min(free, toUse);
          usedSurplus[j] += use;
          toUse -= use;
        }
        day.status = "recovered";
        day.creditEarned = false;
        day.recoveredByIndex = i + 1;
      }
    }
  }

  /* ------------------------- streak state machine ------------------------
     * A qualifying day (complete or recovered) increments the streak unless a
     *   recovery is pending — then it is frozen.
     * An unresolved past day inside its grace window freezes the streak.
     * The first day whose grace window has expired resets the streak and
     *   closes the whole inactive stretch (subsequent missed days belong to
     *   that reset, not to a brand-new pending recovery).
     * The first qualifying day after a reset starts the new streak at Day 1.
     * Planned rest days are neutral: they neither increment nor reset.
     * Today being incomplete is neutral while the day is still running.
     * ---------------------------------------------------------------------- */
  let current = 0;
  let longest = 0;
  let currentStart: number | null = null;
  let resets = 0;
  let frozen = false;
  let resetStretch = false;
  let lastResetIndex = -1;

  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (day.isRest || day.status === "rest") continue;

    if (day.status === "complete" || day.status === "recovered") {
      resetStretch = false;
      if (!frozen) {
        current += 1;
        if (current === 1) currentStart = i;
        if (current > longest) longest = current;
      }
      continue;
    }

    /* Today is still in progress — neutral for the streak, whatever its status. */
    if (day.isToday || day.status === "pending") continue;

    /* Past incomplete day (partial or missed, never today). */
    const withinGrace = config.recoveryEnabled && day.recoveryDeadline >= todayStart;
    if (withinGrace) {
      if (resetStretch) {
        /* Tail of an already-reset stretch — does not freeze the new streak. */
        lastResetIndex = i;
      } else {
        frozen = true;
      }
    } else {
      if (current > 0) resets += 1;
      current = 0;
      currentStart = null;
      frozen = false;
      resetStretch = true;
      lastResetIndex = i;
    }
  }

  /* --------------------------- recovery summary -------------------------- */
  const pendingDays = config.recoveryEnabled
    ? days.filter(
        (d, index) =>
          index > lastResetIndex &&
          d.isActive &&
          !d.isToday &&
          (d.status === "partial" || d.status === "missed") &&
          d.recoveryDeadline >= todayStart,
      )
    : [];
  const pendingDeficitMs = pendingDays.reduce((sum, d) => sum + d.deficitMs, 0);
  const nextDeadline = pendingDays.length > 0 ? Math.min(...pendingDays.map((d) => d.recoveryDeadline)) : 0;
  const recoveryDaysRemaining =
    pendingDays.length === 0 ? 0 : Math.max(0, Math.round((nextDeadline - todayStart) / DAY_MS));
  const blocked = pendingDays.length > 0;

  /* ------------------------------- week ---------------------------------- */
  const todayIndex = days.length - 1;
  const today = days[todayIndex];
  const thisWeekStart = startOfWeek(todayStart);
  const thisWeekInfo = weekInfo(thisWeekStart);
  const weekEnd = thisWeekInfo.weekEnd;
  const weekDays = days.filter((d) => d.dayStart >= thisWeekStart && d.dayStart < weekEnd);
  const weekStudyMs = weekDays.reduce((sum, d) => sum + d.studyMs, 0);
  const activeDaysRemaining = activeDaysInRange(activeSet, todayStart, weekEnd);
  const weekRemaining = Math.max(0, thisWeekInfo.target - weekStudyMs);
  const remainingAchievableMs = activeDaysRemaining * config.maxRecoveryPerDayMs;
  const achievableMs = weekStudyMs + remainingAchievableMs;
  const shortfallMs = Math.max(0, weekRemaining - remainingAchievableMs);
  const attainable = weekRemaining <= 60_000 || (activeDaysRemaining > 0 && shortfallMs <= 60_000);
  const weekAdjusted = activeDaysRemaining > 0 ? weekRemaining / activeDaysRemaining : 0;
  const cappedDailyMs =
    activeDaysRemaining > 0 ? Math.min(config.maxRecoveryPerDayMs, weekAdjusted) : 0;
  const isHeavyRecovery =
    attainable && weekAdjusted > config.dailyTargetMs * 1.5 && weekAdjusted > 60_000;
  const statusLabel: WeekState["statusLabel"] =
    weekRemaining <= 60_000
      ? "Goal met"
      : !attainable
        ? "Unachievable under current daily limit"
        : isHeavyRecovery
          ? "Heavy recovery"
          : "On track";
  const weekCompleteDays = weekDays.filter((d) => d.status === "complete").length;
  const weekPending = pendingDays.length > 0;

  const week: WeekState = {
    weekStart: thisWeekStart,
    weekEnd,
    targetMs: thisWeekInfo.target,
    fullTargetMs: config.weeklyTargetMs,
    prorated: thisWeekInfo.prorated,
    studyMs: weekStudyMs,
    remainingMs: weekRemaining,
    activeDaysRemaining,
    adjustedDailyMs: weekAdjusted,
    cappedDailyMs,
    dailyCapMs: config.maxRecoveryPerDayMs,
    remainingAchievableMs,
    achievableMs,
    attainable,
    statusLabel,
    shortfallMs,
    percent:
      thisWeekInfo.target > 0
        ? Math.min(100, (weekStudyMs / thisWeekInfo.target) * 100)
        : 0,
    onTrack: !weekPending && attainable,
    completeDays: weekCompleteDays,
    activeDaysTotal: thisWeekInfo.activeTotal,
  };

  const completeDays = days.filter((d) => d.status === "complete");
  const creditsEarned = completeDays.length;

  let warning: GoalWarning | null = null;
  if (!attainable) {
    const capMin = Math.round(config.maxRecoveryPerDayMs / 60_000);
    const targetMin = Math.round(thisWeekInfo.target / 60_000);
    const weekId = dayKey(thisWeekStart);
    if (activeDaysRemaining === 0) {
      warning = {
        key: `${weekId}:unattainable_week:0:${targetMin}:${capMin}`,
        code: "unattainable_week",
        level: "high",
        title: "Unachievable under current daily limit",
        body: `No active study days remain this week. Remaining target: ${fmtGoalDuration(
          weekRemaining,
        )} of ${fmtGoalDuration(thisWeekInfo.target)}.`,
        suggestedAction: "Adjust weekly goal or extend the deadline.",
      };
    } else {
      warning = {
        key: `${weekId}:unattainable_week:${activeDaysRemaining}:${targetMin}:${capMin}`,
        code: "unattainable_week",
        level: "high",
        title: "Unachievable under current daily limit",
        body: `With ${activeDaysRemaining} study day${
          activeDaysRemaining === 1 ? "" : "s"
        } remaining and a ${fmtGoalDuration(
          config.maxRecoveryPerDayMs,
        )} daily cap, daily targets stay capped at ${fmtGoalDuration(cappedDailyMs)}.`,
        suggestedAction: "Adjust weekly goal or extend the deadline.",
      };
    }
  } else if (isHeavyRecovery) {
    const capMin = Math.round(config.maxRecoveryPerDayMs / 60_000);
    const weekId = dayKey(thisWeekStart);
    warning = {
      key: `${weekId}:heavy_recovery:${activeDaysRemaining}:${capMin}`,
      code: "heavy_recovery",
      level: "medium",
      title: "Recovery is getting heavy",
      body: `Staying on track takes about ${fmtGoalDuration(
        cappedDailyMs,
      )} per remaining study day (within your ${fmtGoalDuration(
        config.maxRecoveryPerDayMs,
      )} cap). Protect sleep — consistency beats a heroic catch-up.`,
      suggestedAction: "Pace yourself within your daily limit.",
    };
  }

  const byKey = new Map(days.map((d) => [d.dayKey, d]));

  return {
    days,
    byKey,
    today,
    week,
    streak: {
      current,
      longest,
      display: current === 0 ? 1 : current,
      frozen,
      todayIncomplete: today.isActive && today.status !== "complete" && today.status !== "rest",
      currentStart,
      resets,
    },
    recovery: {
      pendingDays,
      pendingDeficitMs,
      recoveryDaysRemaining,
      nextDeadline,
      blocked,
    },
    creditsEarned,
    completeDayKeys: completeDays.map((d) => d.dayKey),
    growthBlocked: blocked,
    warning,
  };
}

export function fmtGoalDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const totalMinutes = Math.round(ms / 60_000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

/** Expected active days in a week for a given config (used by settings UI). */
export function activeDaysPerWeek(config: GoalConfig): number {
  return config.activeDays.length;
}

/** Default weekly target implied by daily target × active days. */
export function suggestedWeeklyTarget(config: GoalConfig): number {
  return config.dailyTargetMs * activeDaysPerWeek(config);
}
