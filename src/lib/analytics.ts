/* ---------------------------------------------------------------------------
   Analytics helpers — pure derivations for the dashboard and statistics views.
   Nothing here mutates state; every number is derived from sessions, tasks and
   the goal timeline so the UI never invents its own math.
   --------------------------------------------------------------------------- */

import { dayKey, startOfDay, type Session } from "./core";
import { DAY_MS, type GoalTimeline } from "./goals";
import { isTaskOverdue, type Task } from "./tasks";
import { pomodoroStats, type PomodoroLog, type PomodoroStats } from "./pomodoro";

export interface ChapterBreakdown {
  chapter: string;
  ms: number;
  sessions: number;
}

export interface SubjectBreakdown {
  subject: string;
  ms: number;
  sessions: number;
  share: number;
  chapters: ChapterBreakdown[];
}

/**
 * Study time grouped by Subject → Chapter (chapter = session.topic) inside a
 * [from, to) window. Cross-midnight sessions count fully on their start day,
 * which matches how History lists them.
 */
export function subjectBreakdown(sessions: Session[], from: number, to: number): SubjectBreakdown[] {
  const subjects = new Map<string, { ms: number; sessions: number; chapters: Map<string, { ms: number; sessions: number }> }>();
  let total = 0;
  for (const s of sessions) {
    if (s.mode !== "study") continue;
    if (s.startedAt < from || s.startedAt >= to) continue;
    const subject = s.category || "Uncategorised";
    const chapter = s.topic.trim() || "General";
    let entry = subjects.get(subject);
    if (!entry) {
      entry = { ms: 0, sessions: 0, chapters: new Map() };
      subjects.set(subject, entry);
    }
    entry.ms += s.duration;
    entry.sessions += 1;
    const ch = entry.chapters.get(chapter) ?? { ms: 0, sessions: 0 };
    ch.ms += s.duration;
    ch.sessions += 1;
    entry.chapters.set(chapter, ch);
    total += s.duration;
  }
  return [...subjects.entries()]
    .map(([subject, entry]) => ({
      subject,
      ms: entry.ms,
      sessions: entry.sessions,
      share: total > 0 ? entry.ms / total : 0,
      chapters: [...entry.chapters.entries()]
        .map(([chapter, c]) => ({ chapter, ms: c.ms, sessions: c.sessions }))
        .sort((a, b) => b.ms - a.ms),
    }))
    .sort((a, b) => b.ms - a.ms);
}

/** Study ms per hour-of-day (0–23) for sessions starting inside the window. */
export function hourHistogram(sessions: Session[], from: number, to: number): number[] {
  const buckets = new Array<number>(24).fill(0);
  for (const s of sessions) {
    if (s.mode !== "study") continue;
    if (s.startedAt < from || s.startedAt >= to) continue;
    const hour = new Date(s.startedAt).getHours();
    buckets[hour] += s.duration;
  }
  return buckets;
}

export interface TaskSummary {
  total: number;
  completed: number;
  open: number;
  overdue: number;
  inProgress: number;
  completionRate: number;
  estimatedMs: number;
  focusMs: number;
  dueToday: number;
}

export function taskSummary(tasks: Task[], now = Date.now()): TaskSummary {
  const dayStart = startOfDay(now);
  const dayEnd = dayStart + DAY_MS;
  let completed = 0;
  let overdue = 0;
  let inProgress = 0;
  let estimatedMs = 0;
  let focusMs = 0;
  let dueToday = 0;
  for (const t of tasks) {
    estimatedMs += t.estimatedMs;
    focusMs += t.actualFocusMs;
    if (t.status === "completed") completed += 1;
    else {
      if (isTaskOverdue(t, now)) overdue += 1;
      if (t.status === "in_progress") inProgress += 1;
      const due = t.deadlineAt ?? t.scheduledAt;
      if (due != null && due >= dayStart && due < dayEnd) dueToday += 1;
    }
  }
  const total = tasks.length;
  return {
    total,
    completed,
    open: total - completed,
    overdue,
    inProgress,
    completionRate: total > 0 ? completed / total : 0,
    estimatedMs,
    focusMs,
    dueToday,
  };
}

export interface DayBar {
  ts: number;
  key: string;
  label: string;
  studyMs: number;
  otherMs: number;
  totalMs: number;
  requiredMs: number;
  status: string;
  isToday: boolean;
  isRest: boolean;
}

/**
 * Per-day bars for the last `count` days. Study time and goal requirement come
 * from the goal timeline (single source of truth); other time is attributed to
 * the day a session started.
 */
export function recentDayBars(
  sessions: Session[],
  timeline: GoalTimeline,
  count = 7,
  now = Date.now(),
): DayBar[] {
  const today = startOfDay(now);
  const otherByKey = new Map<string, number>();
  for (const s of sessions) {
    if (s.mode !== "other") continue;
    const key = dayKey(s.startedAt);
    otherByKey.set(key, (otherByKey.get(key) ?? 0) + s.duration);
  }
  const out: DayBar[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const ts = startOfDay(today - i * DAY_MS + DAY_MS / 2);
    const key = dayKey(ts);
    const goalDay = timeline.byKey.get(key);
    const studyMs = goalDay?.studyMs ?? 0;
    const otherMs = otherByKey.get(key) ?? 0;
    out.push({
      ts,
      key,
      label: new Date(ts).toLocaleDateString([], { weekday: "short" }),
      studyMs,
      otherMs,
      totalMs: studyMs + otherMs,
      requiredMs: goalDay?.requiredMs ?? 0,
      status: goalDay?.status ?? "pending",
      isToday: i === 0,
      isRest: goalDay?.isRest ?? false,
    });
  }
  return out;
}

export interface Consistency {
  /** Active days in the window. */
  activeDays: number;
  /** Days that were complete or recovered. */
  qualifyingDays: number;
  percent: number;
}

export function consistency(timeline: GoalTimeline, days: number, now = Date.now()): Consistency {
  const cutoff = startOfDay(now) - (days - 1) * DAY_MS - 1;
  const windowDays = timeline.days.filter((d) => d.dayStart >= cutoff && d.isActive && !d.isFree);
  const qualifying = windowDays.filter((d) => d.status === "complete" || d.status === "recovered").length;
  return {
    activeDays: windowDays.length,
    qualifyingDays: qualifying,
    percent: windowDays.length > 0 ? qualifying / windowDays.length : 0,
  };
}

export interface CombinedPomodoroStats extends PomodoroStats {
  logs: PomodoroLog[];
}

export function pomodoroInRange(
  sessions: Session[],
  logs: PomodoroLog[],
  from: number,
  to: number,
): CombinedPomodoroStats {
  return { ...pomodoroStats(sessions, logs, from, to), logs: logs.filter((l) => l.startedAt >= from && l.startedAt < to) };
}
