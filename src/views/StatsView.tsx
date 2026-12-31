import { useMemo, useState } from "react";
import { useApp } from "../state/AppContext";
import { useNav } from "../state/nav";
import { Btn, EmptyState, I } from "../components/ui";
import { StatusBadge } from "../components/goal";
import {
  addDays,
  dayKey,
  fmtDate,
  fmtDayShort,
  fmtDur,
  isToday,
  nextDayStart,
  segmentsOf,
  startOfDay,
  startOfMonth,
  startOfWeek,
  type Mode,
  type Session,
} from "../lib/core";
import { fmtGoalDuration, type GoalDay } from "../lib/goals";
import { consistency, pomodoroInRange, subjectBreakdown } from "../lib/analytics";

type Period = "today" | "yesterday" | "week" | "month" | "all";

const PERIODS: Array<{ v: Period; label: string }> = [
  { v: "today", label: "Today" },
  { v: "yesterday", label: "Yesterday" },
  { v: "week", label: "This week" },
  { v: "month", label: "This month" },
  { v: "all", label: "All time" },
];

function periodRange(p: Period, now: number): { from: number; to: number } {
  switch (p) {
    case "today": {
      const start = startOfDay(now);
      return { from: start, to: nextDayStart(start) };
    }
    case "yesterday": {
      const today = startOfDay(now);
      return { from: addDays(today, -1), to: today };
    }
    case "week":
      return { from: startOfWeek(now), to: nextDayStart(now) };
    case "month":
      return { from: startOfMonth(now), to: nextDayStart(now) };
    default:
      return { from: 0, to: Number.MAX_SAFE_INTEGER };
  }
}

function inPeriod(s: Session, p: Period, now: number): boolean {
  switch (p) {
    case "today":
      return isToday(s.startedAt, now);
    case "yesterday": {
      const today = startOfDay(now);
      return s.startedAt >= addDays(today, -1) && s.startedAt < today;
    }
    case "week":
      return s.startedAt >= startOfWeek(now);
    case "month":
      return s.startedAt >= startOfMonth(now);
    default:
      return true;
  }
}

function statusBarColor(status: GoalDay["status"] | "none"): string {
  switch (status) {
    case "complete":
    case "recovered":
      return "bg-pine";
    case "partial":
      return "bg-study";
    case "missed":
      return "bg-danger/70";
    case "rest":
      return "bg-line";
    default:
      return "bg-line";
  }
}

export function StatsView() {
  const { sessions, goalTimeline, goalConfig, pomodoroLogs } = useApp();
  const nav = useNav();
  const [period, setPeriod] = useState<Period>("week");
  const now = goalTimeline.today.dayStart;
  const range = useMemo(() => periodRange(period, now), [period, now]);

  const list = useMemo(() => sessions.filter((s) => inPeriod(s, period, now)), [sessions, period, now]);

  const total = list.reduce((a, s) => a + s.duration, 0);
  const studyTotal = list.filter((s) => s.mode === "study").reduce((a, s) => a + s.duration, 0);
  const totalPaused = list.reduce((a, s) => a + s.pausedMs, 0);
  const count = list.length;
  const avg = count > 0 ? total / count : 0;
  const longest = list.reduce<Session | null>((best, s) => (best == null || s.duration > best.duration ? s : best), null);
  const resumedCount = list.filter((s) => segmentsOf(s).length > 1).length;

  const mostActive = useMemo(() => {
    const map = new Map<string, { name: string; ms: number }>();
    for (const s of sessions) {
      const cur = map.get(s.category);
      if (cur) cur.ms += s.duration;
      else map.set(s.category, { name: s.category, ms: s.duration });
    }
    return [...map.values()].sort((a, b) => b.ms - a.ms)[0];
  }, [sessions]);

  const breakdown = useMemo(() => {
    const map = new Map<string, { name: string; mode: Mode; ms: number }>();
    for (const s of list) {
      const k = `${s.mode}|${s.category}`;
      const cur = map.get(k);
      if (cur) cur.ms += s.duration;
      else map.set(k, { name: s.category, mode: s.mode, ms: s.duration });
    }
    return [...map.values()].sort((a, b) => b.ms - a.ms).slice(0, 10);
  }, [list]);
  const maxCat = breakdown[0]?.ms ?? 0;

  const subjects = useMemo(
    () => subjectBreakdown(sessions, range.from, range.to).slice(0, 8),
    [sessions, range.from, range.to],
  );
  const maxSubject = subjects[0]?.ms ?? 0;

  const pomo = useMemo(
    () => pomodoroInRange(sessions, pomodoroLogs, range.from, range.to),
    [sessions, pomodoroLogs, range.from, range.to],
  );

  const streak = goalTimeline.streak;
  const longestStreak = Math.max(streak.longest, 0);
  const cons30 = useMemo(() => consistency(goalTimeline, 30, now), [goalTimeline, now]);
  const cons7 = useMemo(() => consistency(goalTimeline, 7, now), [goalTimeline, now]);
  const recoveredCount = goalTimeline.days.filter((d) => d.status === "recovered").length;
  const last30 = useMemo(() => {
    const today = startOfDay(now);
    const out: Array<{ ts: number; key: string; goal?: GoalDay }> = [];
    for (let i = 29; i >= 0; i--) {
      const ts = addDays(today, -i);
      const key = dayKey(ts);
      out.push({ ts, key, goal: goalTimeline.byKey.get(key) });
    }
    return out;
  }, [goalTimeline, now]);
  const last30Study = last30.reduce((a, d) => a + (d.goal?.studyMs ?? 0), 0);
  const last30Active = last30.filter((d) => d.goal?.isActive).length;
  const avgDaily30 = last30Active > 0 ? last30Study / last30Active : 0;

  /* last 14 days goal-aware chart */
  const days = useMemo(() => {
    const base = startOfDay(now);
    const out: Array<{ ts: number; key: string; studyMs: number; totalMs: number; goal?: GoalDay }> = [];
    for (let i = 13; i >= 0; i--) {
      const ts = addDays(base, -i);
      const key = dayKey(ts);
      const goal = goalTimeline.byKey.get(key);
      const totalMs = sessions.reduce((a, s) => (dayKey(s.startedAt) === key ? a + s.duration : a), 0);
      out.push({ ts, key, studyMs: goal?.studyMs ?? 0, totalMs, goal });
    }
    return out;
  }, [sessions, goalTimeline, now]);
  const maxDay = Math.max(...days.map((d) => Math.max(d.studyMs, d.goal?.requiredMs ?? 0)), 0);
  const weekTotal = days.slice(7).reduce((a, d) => a + d.studyMs, 0);

  const periodLabel = PERIODS.find((p) => p.v === period)?.label ?? "";

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display font-bold text-[22px] tracking-tight leading-none">Statistics</h1>
          <p className="text-[13px] text-mut mt-1.5">Goal performance, consistency and where your hours actually went.</p>
        </div>
        <Btn variant="outline" size="sm" icon="heatmap" onClick={() => nav.go("heatmap")}>
          Open heatmap
        </Btn>
      </header>

      {/* Goal performance (single source of truth: goalTimeline) */}
      <section className="card p-4 sm:p-5" aria-label="Goal performance">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
          <div>
            <h2 className="font-display font-bold text-[16px] tracking-tight flex items-center gap-2">
              <I n="target" className="h-[18px] w-[18px] text-pine" />
              Goal performance
            </h2>
            <p className="text-[12.5px] text-mut mt-0.5">
              Streak state from the goal engine — rest days are neutral and recovered days preserve the streak.
            </p>
          </div>
          <StatusBadge
            status={streak.frozen ? "partial" : streak.current > 0 ? "complete" : "pending"}
            label={streak.frozen ? "Streak frozen" : streak.current > 0 ? `${streak.current}-day streak` : "No active streak"}
          />
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">Current streak</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">
              {streak.current} <span className="text-[13px] font-semibold text-mut">day{streak.current === 1 ? "" : "s"}</span>
            </p>
            <p className="text-[11px] text-mut mt-1">
              {streak.frozen ? "Frozen — recovery pending" : streak.todayIncomplete ? "Today not counted yet" : "Today counts"}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">Longest streak</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">
              {longestStreak} <span className="text-[13px] font-semibold text-mut">day{longestStreak === 1 ? "" : "s"}</span>
            </p>
            <p className="text-[11px] text-mut mt-1">Grace window {goalConfig.graceDays} days</p>
          </div>
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">Consistency · 30 days</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">
              {Math.round(cons30.percent * 100)}%
            </p>
            <p className="text-[11px] text-mut mt-1">
              {cons30.qualifyingDays}/{cons30.activeDays} qualifying active days · 7d {Math.round(cons7.percent * 100)}%
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">Avg daily · 30 days</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">{fmtGoalDuration(avgDaily30)}</p>
            <p className="text-[11px] text-mut mt-1">across {last30Active} active days</p>
          </div>
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">Complete days</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">{goalTimeline.creditsEarned}</p>
            <p className="text-[11px] text-mut mt-1">each = 1 garden growth credit</p>
          </div>
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">Recovered days</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">{recoveredCount}</p>
            <p className="text-[11px] text-mut mt-1">kept streaks alive, no growth credit</p>
          </div>
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">Today&rsquo;s requirement</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">
              {goalTimeline.today.isRest
                ? "Rest"
                : goalTimeline.today.isFree
                  ? "Free"
                  : fmtGoalDuration(goalTimeline.today.requiredMs)}
            </p>
            <p className="text-[11px] text-mut mt-1">
              studied {fmtGoalDuration(goalTimeline.today.studyMs)} · {goalTimeline.today.status}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface/70 px-4 py-3">
            <p className="tick-label">This week</p>
            <p className="mt-1.5 font-mono font-extrabold text-[21px] tabular leading-none">
              {fmtGoalDuration(goalTimeline.week.studyMs)}
            </p>
            <p className="text-[11px] text-mut mt-1">
              {Math.round(goalTimeline.week.percent)}% of {fmtGoalDuration(goalTimeline.week.targetMs)} target
            </p>
          </div>
        </div>

        {/* 30-day strip */}
        <div className="mt-4 pt-4 border-t border-line">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="tick-label">Last 30 days</p>
            <p className="text-[11px] text-mut hidden sm:flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-pine" /> complete</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-other" /> recovered</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-study" /> partial</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-danger/70" /> missed</span>
            </p>
          </div>
          <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-[2px] sm:gap-1" role="img" aria-label="Thirty day goal status strip">
            {last30.map(({ key, goal, ts }) => {
              const status = goal?.status ?? "pending";
              const fill =
                status === "complete"
                  ? "bg-pine"
                  : status === "recovered"
                    ? "bg-other"
                    : status === "partial"
                      ? "bg-study"
                      : status === "missed"
                        ? "bg-danger/70"
                        : "bg-raise";
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => nav.go("heatmap")}
                  title={`${fmtDate(ts)} · ${goal ? `${fmtGoalDuration(goal.studyMs)} studied · ${status}` : "not tracked"}`}
                  aria-label={`${fmtDate(ts)}: ${status}`}
                  className={`h-6 sm:h-7 rounded-[5px] ${fill} ${isToday(ts, now) ? "ring-2 ring-pine/50 ring-offset-1 ring-offset-surface" : ""} transition-transform hover:scale-110`}
                />
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] text-mut">
            {last30[0] && `${fmtDate(last30[0].ts)} → today`} · {last30.filter((d) => d.goal?.isRest).length} rest day
            {last30.filter((d) => d.goal?.isRest).length === 1 ? "" : "s"} are neutral. Select the heatmap for the full
            calendar.
          </p>
        </div>
      </section>

      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Statistics period">
        {PERIODS.map((p) => (
          <button key={p.v} className={period === p.v ? "chip-on" : "chip-off"} aria-pressed={period === p.v} onClick={() => setPeriod(p.v)}>
            {p.label}
          </button>
        ))}
      </div>

      {sessions.length === 0 ? (
        <section className="card">
          <EmptyState
            icon="chart"
            title="No data to chart yet"
            body="Once you save sessions, totals, averages and per-subject breakdowns will build themselves here."
          >
            <Btn variant="primary" icon="play" onClick={() => nav.go("timer")}>
              Track your first session
            </Btn>
          </EmptyState>
        </section>
      ) : (
        <>
          {/* tiles */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5" aria-label={`${periodLabel} summary`}>
            <div className="card p-4">
              <p className="tick-label">Total · {periodLabel}</p>
              <p className="mt-2 font-mono font-extrabold text-[22px] tabular leading-none">{fmtDur(total)}</p>
              <p className="text-[11px] text-mut mt-1">
                {fmtDur(studyTotal)} study{totalPaused > 0 && <> · paused {fmtDur(totalPaused)}</>}
              </p>
            </div>
            <div className="card p-4">
              <p className="tick-label">Sessions</p>
              <p className="mt-2 font-mono font-extrabold text-[22px] tabular leading-none">{count}</p>
              {resumedCount > 0 && <p className="text-[11px] text-mut mt-1">{resumedCount} resumed</p>}
            </div>
            <div className="card p-4">
              <p className="tick-label">Avg session</p>
              <p className="mt-2 font-mono font-extrabold text-[22px] tabular leading-none">{count > 0 ? fmtDur(avg) : "—"}</p>
            </div>
            <div className="card p-4">
              <p className="tick-label">Longest</p>
              <p className="mt-2 font-mono font-extrabold text-[22px] tabular leading-none">{longest ? fmtDur(longest.duration) : "—"}</p>
              {longest && <p className="text-[11.5px] text-mut mt-1 truncate">{longest.category}{longest.topic && ` · ${longest.topic}`}</p>}
            </div>
            <div className="card p-4">
              <p className="tick-label">Most active</p>
              <p className="mt-2 font-mono font-extrabold text-[18px] tabular leading-none truncate">{mostActive ? mostActive.name : "—"}</p>
              {mostActive && <p className="text-[11px] text-mut mt-1">{fmtDur(mostActive.ms)} all time</p>}
            </div>
            <div className="card p-4">
              <p className="tick-label">Pomodoro focus · {periodLabel}</p>
              <p className="mt-2 font-mono font-extrabold text-[22px] tabular leading-none">{fmtDur(pomo.focusMs)}</p>
              <p className="text-[11px] text-mut mt-1">
                {pomo.focusSessions} focus · {pomo.breaks} break{pomo.breaks === 1 ? "" : "s"} ({fmtDur(pomo.breakMs)}, never study)
              </p>
            </div>
            <div className="card p-4">
              <p className="tick-label">Breaks excluded</p>
              <p className="mt-2 font-mono font-extrabold text-[22px] tabular leading-none">{fmtDur(pomo.breakMs)}</p>
              <p className="text-[11px] text-mut mt-1">break time is logged separately from study</p>
            </div>
            <div className="card p-4">
              <p className="tick-label">Garden growth</p>
              <p className="mt-2 font-mono font-extrabold text-[22px] tabular leading-none">{goalTimeline.creditsEarned} mo</p>
              <p className="text-[11px] text-mut mt-1">applied to every planted species</p>
            </div>
          </section>

          <div className="grid md:grid-cols-2 gap-5 items-start">
            {/* subject & chapter */}
            <section className="card p-5" aria-label="Subject and chapter focus">
              <h2 className="font-display font-bold text-[16px] tracking-tight mb-1">Subject &amp; chapter focus</h2>
              <p className="text-[12.5px] text-mut mb-4">Study time · {periodLabel}</p>
              {subjects.length === 0 ? (
                <p className="text-[13px] text-mut py-2">No study sessions in this period.</p>
              ) : (
                <ul className="space-y-4">
                  {subjects.map((sub, i) => (
                    <li key={sub.subject}>
                      <div className="flex items-center gap-3">
                        <span className="w-[104px] sm:w-[124px] truncate text-[13px] font-bold">{sub.subject}</span>
                        <span className="flex-1 h-2.5 rounded-full bg-raise overflow-hidden">
                          <span
                            className="block h-full rounded-full bg-study animate-growX"
                            style={{
                              width: `${maxSubject > 0 ? Math.max(4, (sub.ms / maxSubject) * 100) : 0}%`,
                              animationDelay: `${i * 50}ms`,
                            }}
                          />
                        </span>
                        <span className="w-[64px] text-right font-mono text-[12.5px] font-bold tabular">{fmtDur(sub.ms)}</span>
                      </div>
                      {sub.chapters.length > 0 && (
                        <ul className="mt-1.5 pl-[116px] sm:pl-[136px] space-y-1">
                          {sub.chapters.slice(0, 3).map((ch) => (
                            <li key={ch.chapter} className="flex items-center justify-between gap-2 text-[11.5px] text-mut">
                              <span className="truncate">{ch.chapter}</span>
                              <span className="font-mono shrink-0">{fmtDur(ch.ms)}</span>
                            </li>
                          ))}
                          {sub.chapters.length > 3 && (
                            <li className="text-[11px] text-mut">+{sub.chapters.length - 3} more chapters</li>
                          )}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 text-[11.5px] text-mut">Chapters come from each session&rsquo;s topic field; subjects from the category.</p>
            </section>

            {/* daily chart */}
            <section className="card p-5" aria-label="Daily study, last 14 days">
              <div className="flex items-baseline justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-display font-bold text-[16px] tracking-tight">Daily study vs goal</h2>
                  <p className="text-[12.5px] text-mut">Last 14 days · coloured by goal status</p>
                </div>
                <p className="text-[12px] text-mut text-right">
                  peak <strong className="text-ink font-mono">{fmtDur(maxDay)}</strong>
                  <span className="block">
                    last 7d <strong className="text-ink font-mono">{fmtDur(weekTotal)}</strong>
                  </span>
                </p>
              </div>
              <div
                className="h-36 flex items-end gap-[5px]"
                role="img"
                aria-label={`Bar chart of study time per day over the last 14 days. Peak day ${fmtDur(maxDay)}.`}
              >
                {days.map((d) => {
                  const tod = isToday(d.ts, now);
                  const pct = maxDay > 0 ? (d.studyMs / maxDay) * 100 : 0;
                  const status = d.goal?.status ?? "none";
                  return (
                    <div
                      key={d.ts}
                      className="flex-1 h-full flex flex-col justify-end group cursor-default relative"
                      title={`${fmtDate(d.ts)} — ${fmtGoalDuration(d.studyMs)} study${
                        d.goal && !d.goal.isRest && !d.goal.isFree ? ` / ${fmtGoalDuration(d.goal.requiredMs)} required` : d.goal?.isRest ? " · rest day" : ""
                      }`}
                    >
                      {d.goal && d.goal.requiredMs > 0 && maxDay > 0 && (
                        <span
                          className="absolute left-0 right-0 h-[2px] bg-ink/35 rounded-full"
                          style={{ bottom: `${Math.min(100, (d.goal.requiredMs / maxDay) * 100)}%` }}
                        />
                      )}
                      <div
                        className={`rounded-t-[4px] transition-all duration-200 group-hover:brightness-110 ${
                          d.studyMs === 0 ? "bg-line" : tod ? "bg-pine" : `${statusBarColor(status)} ${status === "complete" || status === "recovered" ? "opacity-80" : "opacity-70"} group-hover:opacity-100`
                        }`}
                        style={{ height: d.studyMs === 0 ? "3px" : `${Math.max(5, pct)}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-[5px] mt-1.5">
                {days.map((d) => (
                  <span key={d.ts} className={`flex-1 text-center font-mono text-[9.5px] ${isToday(d.ts, now) ? "text-pine font-bold" : "text-mut"}`}>
                    {new Date(d.ts).getDate()}
                  </span>
                ))}
              </div>
              <p className="mt-3 text-[11.5px] text-mut flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-pine" /> qualifying</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-study" /> partial</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-danger/70" /> missed</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-[2px] w-3 bg-ink/35" /> requirement</span>
              </p>
              <p className="mt-2 text-[11.5px] text-mut">{fmtDayShort(now)} {new Date(now).getDate()} is today.</p>
            </section>
          </div>

          {/* breakdown */}
          <section className="card p-5" aria-label="Breakdown by subject and category">
            <h2 className="font-display font-bold text-[16px] tracking-tight mb-1">By subject &amp; category</h2>
            <p className="text-[12.5px] text-mut mb-4">{periodLabel} · includes both study and other time</p>
            {breakdown.length === 0 ? (
              <p className="text-[13px] text-mut py-2">No sessions in this period.</p>
            ) : (
              <ul className="grid md:grid-cols-2 gap-x-8 gap-y-2.5">
                {breakdown.map((b, i) => (
                  <li key={`${b.mode}|${b.name}`} className="flex items-center gap-3">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${b.mode === "study" ? "bg-study" : "bg-other"}`} title={b.mode === "study" ? "Study" : "Other"} />
                    <span className="w-[104px] sm:w-[124px] truncate text-[13px] font-semibold">{b.name}</span>
                    <span className="flex-1 h-2.5 rounded-full bg-raise overflow-hidden">
                      <span
                        className={`block h-full rounded-full animate-growX ${b.mode === "study" ? "bg-study" : "bg-other"}`}
                        style={{ width: `${maxCat > 0 ? Math.max(4, (b.ms / maxCat) * 100) : 0}%`, animationDelay: `${i * 50}ms` }}
                      />
                    </span>
                    <span className="w-[64px] text-right font-mono text-[12.5px] font-bold tabular">{fmtDur(b.ms)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-[11.5px] text-mut flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-study" /> Study</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-other" /> Other</span>
            </p>
          </section>
        </>
      )}
    </div>
  );
}
