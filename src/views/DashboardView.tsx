import { useMemo, useState } from "react";
import { useApp, useNow } from "../state/AppContext";
import { useNav } from "../state/nav";
import { Btn, EmptyState, I, Modal, type IconName } from "../components/ui";
import { GoalRing, MeterBar, RecoveryNotice, StatusBadge } from "../components/goal";
import {
  dayKey,
  fmtDate,
  fmtDateLong,
  fmtDur,
  fmtTime,
  getElapsed,
  isToday,
  nextDayStart,
  addDays,
  startOfDay,
  type Session,
} from "../lib/core";
import { DAY_LABELS, fmtGoalDuration, sessionStudySlices, type GoalDay } from "../lib/goals";
import { recentDayBars, subjectBreakdown, taskSummary } from "../lib/analytics";
import { stageFor, getSpecies, gardenBound } from "../lib/garden";
import { POMODORO_PRESETS, phaseLabel, presetForConfig } from "../lib/pomodoro";
import { subtaskStats, todaysPriorities, upcomingTasks, overdueTasks, PRIORITY_LABEL } from "../lib/tasks";

const sum = (list: Session[]) => list.reduce((a, s) => a + s.duration, 0);

function MiniStat({ label, value, dot }: { label: string; value: string; dot: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface/70 px-4 py-3 min-w-[118px] flex-1">
      <p className="tick-label flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        {label}
      </p>
      <p className="mt-1.5 font-mono font-extrabold text-[19px] tabular leading-none">{value}</p>
    </div>
  );
}

function BreakdownGroup({
  title,
  icon,
  accent,
  barClass,
  sessions,
}: {
  title: string;
  icon: IconName;
  accent: string;
  barClass: string;
  sessions: Session[];
}) {
  const rows = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) map.set(s.category, (map.get(s.category) ?? 0) + s.duration);
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [sessions]);
  const max = rows[0]?.[1] ?? 0;

  return (
    <div>
      <p className={`tick-label mb-2.5 flex items-center gap-1.5 ${accent}`}>
        <I n={icon} className="h-3.5 w-3.5" />
        {title}
      </p>
      {rows.length === 0 ? (
        <p className="text-[13px] text-mut py-2">Nothing tracked here today.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map(([name, ms], i) => (
            <li key={name} className="flex items-center gap-3">
              <span className="w-[104px] sm:w-[128px] truncate text-[13px] font-semibold">{name}</span>
              <span className="flex-1 h-2 rounded-full bg-raise overflow-hidden">
                <span
                  className={`block h-full rounded-full ${barClass} animate-growX`}
                  style={{ width: `${max > 0 ? Math.max(4, (ms / max) * 100) : 0}%`, animationDelay: `${i * 60}ms` }}
                />
              </span>
              <span className="w-[62px] text-right font-mono text-[12.5px] font-bold tabular">{fmtDur(ms)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DayDetailModal({ dayKeyStr, onClose }: { dayKeyStr: string; onClose: () => void }) {
  const { goalTimeline, sessions } = useApp();
  const goal = goalTimeline.byKey.get(dayKeyStr);
  const list = useMemo(
    () =>
      sessions
        .filter((s) => sessionStudySlices(s).has(dayKeyStr))
        .sort((a, b) => a.startedAt - b.startedAt),
    [sessions, dayKeyStr],
  );
  if (!goal) return null;
  const pct = goal.requiredMs > 0 ? goal.studyMs / goal.requiredMs : 0;
  return (
    <Modal open onClose={onClose} title={fmtDateLong(goal.dayStart)} wide>
      <div className="space-y-4">
        <div className="flex items-center gap-3 flex-wrap">
          <StatusBadge status={goal.status} />
          <span className="text-[12.5px] text-mut">
            {DAY_LABELS[goal.weekday]} · {goal.isRest ? "planned rest day" : goal.isFree ? "free day — weekly goal already met" : `required ${fmtGoalDuration(goal.requiredMs)}`}
          </span>
        </div>
        <div className="rounded-xl border border-line bg-raise/40 p-4">
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <p className="font-mono font-extrabold text-[22px] tabular leading-none">{fmtGoalDuration(goal.studyMs)}</p>
            <p className="text-[12.5px] text-mut">
              {goal.isRest || goal.isFree ? "no requirement" : `of ${fmtGoalDuration(goal.requiredMs)} goal`}
            </p>
          </div>
          <MeterBar value={pct} color={goal.status === "complete" ? "bg-pine" : goal.status === "recovered" ? "bg-other" : "bg-study"} />
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-mut">
            {goal.surplusMs > 0 && (
              <span>
                Surplus <strong className="text-ink font-mono">{fmtGoalDuration(goal.surplusMs)}</strong>
              </span>
            )}
            {goal.deficitMs > 0 && !goal.isRest && (
              <span>
                Deficit <strong className="text-ink font-mono">{fmtGoalDuration(goal.deficitMs)}</strong>
              </span>
            )}
            {goal.status === "recovered" && goal.recoveredByIndex != null && (
              <span>
                Recovered by{" "}
                <strong className="text-ink">{fmtDate(goalTimeline.days[goal.recoveredByIndex]?.dayStart ?? goal.dayStart)}</strong> surplus
              </span>
            )}
            {goal.isActive && !goal.isRest && (
              <span>
                Growth credit{" "}
                <strong className={goal.creditEarned ? "text-pine" : "text-mut"}>{goal.creditEarned ? "earned" : "not earned"}</strong>
              </span>
            )}
            {goal.isActive && !goal.isToday && (goal.status === "partial" || goal.status === "missed") && (
              <span>Recovery window until {fmtDate(goal.recoveryDeadline)}</span>
            )}
          </div>
        </div>
        <div>
          <h3 className="tick-label mb-2">Sessions touching this day</h3>
          {list.length === 0 ? (
            <p className="text-[13px] text-mut">No sessions on this date.</p>
          ) : (
            <ul className="space-y-2">
              {list.map((s) => (
                <li key={s.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${s.mode === "study" ? "bg-study" : "bg-other"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold truncate">
                      {s.category}
                      {s.topic && <span className="text-mut font-normal"> · {s.topic}</span>}
                      {s.task && <span className="text-mut font-normal"> · {s.task}</span>}
                    </p>
                    <p className="font-mono text-[11px] text-mut mt-0.5">
                      {fmtTime(s.startedAt)} – {fmtTime(s.endedAt)} · {s.mode === "study" ? "study" : "other"}
                      {s.pomodoro ? " · pomodoro" : ""}
                    </p>
                  </div>
                  <span className="font-mono text-[12.5px] font-bold tabular shrink-0">{fmtDur(s.duration)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex justify-end">
          <Btn size="sm" variant="soft" onClick={onClose}>
            Close
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

export function DashboardView() {
  const app = useApp();
  const {
    sessions,
    activeTimer,
    goalTimeline,
    goalConfig,
    tasks,
    garden,
    pomodoroConfig,
    pomodoroLogs,
    pomodoroStatsToday,
  } = app;
  const nav = useNav();
  const liveNow = useNow(activeTimer !== null);
  const dayAnchor = goalTimeline.today.dayStart;
  const now = activeTimer ? liveNow : Math.max(liveNow, dayAnchor);
  const [inspectKey, setInspectKey] = useState<string | null>(null);
  const today = useMemo(
    () => sessions.filter((s) => isToday(s.startedAt, dayAnchor)),
    [sessions, dayAnchor],
  );

  const todayMs = sum(today);
  const studyToday = today.filter((s) => s.mode === "study");
  const otherToday = today.filter((s) => s.mode === "other");
  const allMs = useMemo(() => sum(sessions), [sessions]);

  const timeline = useMemo(() => [...today].sort((a, b) => a.startedAt - b.startedAt), [today]);
  const liveElapsed = activeTimer ? getElapsed(activeTimer, now) : 0;

  const gt = goalTimeline;
  const todayGoal = gt.today;
  const goalPct = todayGoal.requiredMs > 0 ? todayGoal.studyMs / todayGoal.requiredMs : todayGoal.studyMs > 0 ? 1 : 0;
  const remainingToday = Math.max(0, todayGoal.requiredMs - todayGoal.studyMs);
  const liveStudy = activeTimer && activeTimer.mode === "study" ? liveElapsed : 0;

  const bars = useMemo(() => recentDayBars(sessions, gt, 7, now), [sessions, gt, now]);
  const maxBar = Math.max(...bars.map((b) => Math.max(b.studyMs, b.requiredMs)), 1);
  const weekSubjects = useMemo(
    () => subjectBreakdown(sessions, gt.week.weekStart, gt.week.weekEnd).slice(0, 6),
    [sessions, gt.week.weekStart, gt.week.weekEnd],
  );
  const maxSubject = weekSubjects[0]?.ms ?? 0;

  const weekDays = useMemo(() => {
    const out: Array<{ ts: number; key: string; goal?: GoalDay }> = [];
    let ts = gt.week.weekStart;
    for (let i = 0; i < 7; i++) {
      const key = dayKey(ts);
      out.push({ ts, key, goal: gt.byKey.get(key) });
      ts = nextDayStart(ts);
    }
    return out;
  }, [gt]);

  const tSummary = useMemo(() => taskSummary(tasks, now), [tasks, now]);
  const priorities = useMemo(() => {
    const list = todaysPriorities(tasks, now);
    const overdue = overdueTasks(tasks, now);
    const upcoming = upcomingTasks(tasks, now, 7);
    const seen = new Set<string>();
    const merged = [...overdue, ...list, ...upcoming].filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
    return merged.slice(0, 5);
  }, [tasks, now]);

  const gardenPlants = garden.plants.length;
  const matureCount = garden.plants.filter((p) => {
    const sp = getSpecies(p.speciesId);
    return sp ? stageFor(sp, p.monthsGrown).stage.id === "mature" : false;
  }).length;
  const avgGrowth =
    gardenPlants > 0
      ? garden.plants.reduce((acc, p) => {
          const sp = getSpecies(p.speciesId);
          return acc + (sp ? stageFor(sp, p.monthsGrown).ratio : 0);
        }, 0) / gardenPlants
      : 0;
  const creditsLeft = Math.max(0, gt.creditsEarned - garden.creditsApplied);
  const presetId = presetForConfig(pomodoroConfig);
  const presetLabel =
    presetId === "custom" ? "Custom" : POMODORO_PRESETS.find((p) => p.id === presetId)?.label ?? "Classic";

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display font-bold text-[22px] tracking-tight leading-none">Dashboard</h1>
          <p className="text-[13px] text-mut mt-1.5">{fmtDateLong(now)}</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Btn variant="outline" size="sm" icon="heatmap" onClick={() => nav.go("heatmap")}>
            Heatmap
          </Btn>
          <Btn variant="primary" size="sm" icon="play" onClick={() => nav.go("timer")}>
            Start a session
          </Btn>
        </div>
      </header>

      <RecoveryNotice />

      {/* goal / streak / week */}
      <section className="grid lg:grid-cols-3 gap-4" aria-label="Today's goal, streak and week">
        <div className="card relative overflow-hidden p-5 lg:col-span-1" aria-label="Today's goal">
          <div
            className="absolute -top-16 -right-10 h-44 w-44 rounded-full pointer-events-none"
            style={{ background: "radial-gradient(circle, rgb(var(--pine) / 0.14), transparent 65%)" }}
          />
          <div className="relative flex items-center gap-4">
            <GoalRing
              percent={goalPct}
              size={132}
              stroke={11}
              color={
                todayGoal.status === "complete"
                  ? "rgb(var(--pine))"
                  : todayGoal.isRest
                    ? "rgb(var(--mut))"
                    : "rgb(var(--study))"
              }
              ariaLabel={`Today's goal: ${fmtGoalDuration(todayGoal.studyMs)} of ${fmtGoalDuration(
                todayGoal.requiredMs,
              )} studied`}
            >
              <div>
                <p className="font-mono font-extrabold text-[23px] tabular leading-none">
                  {Math.round(Math.min(1, goalPct) * 100)}%
                </p>
                <p className="tick-label mt-1.5">today</p>
              </div>
            </GoalRing>
            <div className="min-w-0 flex-1">
              <p className="tick-label">Today&rsquo;s goal</p>
              <p className="mt-1.5 font-mono font-extrabold text-[26px] tabular leading-none">
                {fmtGoalDuration(todayGoal.studyMs)}
              </p>
              <p className="text-[12.5px] text-mut mt-1.5">
                {todayGoal.isRest ? (
                  "Planned rest day — no requirement."
                ) : todayGoal.status === "complete" ? (
                  <>
                    Goal met{todayGoal.surplusMs > 0 && <> · +{fmtGoalDuration(todayGoal.surplusMs)} surplus</>}
                  </>
                ) : (
                  <>
                    of <strong className="text-ink">{fmtGoalDuration(todayGoal.requiredMs)}</strong> ·{" "}
                    {fmtGoalDuration(remainingToday)} left
                  </>
                )}
              </p>
              <div className="mt-2.5">
                <StatusBadge status={todayGoal.status} />
              </div>
              {liveStudy > 0 && (
                <p className="mt-2 text-[11.5px] text-pine font-semibold">
                  +{fmtGoalDuration(liveStudy)} running · counts when saved
                </p>
              )}
            </div>
          </div>
          <p className="relative mt-3 text-[11.5px] text-mut">
            Today&rsquo;s target is calculated from the weekly goal ({fmtGoalDuration(gt.week.targetMs)}) and{" "}
            {gt.week.activeDaysRemaining} active day{gt.week.activeDaysRemaining === 1 ? "" : "s"} remaining
            {todayGoal.cappedByLimit
              ? `, capped at your ${fmtGoalDuration(gt.week.dailyCapMs)} daily maximum.`
              : "."}
          </p>
        </div>

        <div className="card p-5 flex flex-col" aria-label="Streak">
          <div className="flex items-center justify-between gap-2">
            <p className="tick-label">Streak</p>
            <span className="text-pine">
              <I n="flame" className="h-[18px] w-[18px]" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <p className="font-mono font-extrabold text-[42px] tabular leading-none">{gt.streak.current}</p>
            <p className="text-[14px] font-semibold text-mut">day{gt.streak.current === 1 ? "" : "s"}</p>
          </div>
          <p className="mt-2 text-[12.5px] text-mut leading-snug">
            {gt.streak.frozen
              ? "Frozen while a recovery is pending. Clear the deficit to keep it alive."
              : gt.streak.current === 0
                ? `Complete today's goal to start a new streak — Day 1.`
                : gt.streak.todayIncomplete
                  ? `Today isn't counted yet. ${fmtGoalDuration(remainingToday)} to go to extend it.`
                  : "Today is locked in. Rest days never break it."}
          </p>
          <div className="mt-auto pt-4 grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-raise/60 px-3 py-2">
              <p className="tick-label">Longest</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">{gt.streak.longest} d</p>
            </div>
            <div className="rounded-lg bg-raise/60 px-3 py-2">
              <p className="tick-label">Grace window</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">{goalConfig.graceDays} days</p>
            </div>
          </div>
        </div>

        <div className="card p-5 flex flex-col" aria-label="Weekly goal">
          <div className="flex items-center justify-between gap-2">
            <p className="tick-label">This week</p>
            <span className="text-mut">
              <I n="target" className="h-[18px] w-[18px]" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <p className="font-mono font-extrabold text-[28px] tabular leading-none">{fmtGoalDuration(gt.week.studyMs)}</p>
            <p className="text-[13px] text-mut">/ {fmtGoalDuration(gt.week.targetMs)}</p>
          </div>
          <div className="mt-3">
            <MeterBar
              value={gt.week.percent / 100}
              color={!gt.week.attainable ? "bg-danger/80" : gt.week.onTrack ? "bg-pine" : "bg-study"}
              height="h-2.5"
            />
            <div className="mt-2 flex items-center justify-between text-[11.5px] text-mut">
              <span>{Math.round(gt.week.percent)}% of weekly target</span>
              <span>{gt.week.completeDays}/{gt.week.activeDaysTotal} days complete</span>
            </div>
          </div>
          <div className="mt-auto pt-4 grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-raise/60 px-3 py-2">
              <p className="tick-label">{gt.week.attainable ? "Remaining" : "Max achievable"}</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">
                {gt.week.attainable
                  ? fmtGoalDuration(gt.week.remainingMs)
                  : fmtGoalDuration(gt.week.remainingAchievableMs)}
              </p>
            </div>
            <div className="rounded-lg bg-raise/60 px-3 py-2">
              <p className="tick-label">{gt.week.attainable ? "Per day now" : "Remaining"}</p>
              <p className={`mt-1 font-mono font-bold text-[15px] tabular ${!gt.week.attainable ? "text-danger" : ""}`}>
                {gt.week.attainable
                  ? fmtGoalDuration(gt.week.cappedDailyMs)
                  : fmtGoalDuration(gt.week.remainingMs)}
              </p>
            </div>
          </div>
          {!gt.week.attainable && (
            <p className="mt-2 text-[11px] text-danger font-semibold leading-snug">
              {gt.week.statusLabel}.{" "}
              <span className="font-normal text-mut">Adjust weekly goal or extend the deadline.</span>
            </p>
          )}
          {gt.week.prorated && (
            <p className="mt-2 text-[11px] text-mut">
              First week is prorated from the day tracking began ({fmtGoalDuration(gt.week.fullTargetMs)} full target).
            </p>
          )}
        </div>
      </section>

      {/* week strip with per-date inspection */}
      <section className="card p-4 sm:p-5" aria-label="This week day by day">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-display font-bold text-[16px] tracking-tight">Week at a glance</h2>
            <p className="text-[12px] text-mut mt-0.5">Select any day to inspect its goal status and sessions.</p>
          </div>
          <Btn size="sm" variant="ghost" icon="heatmap" onClick={() => nav.go("heatmap")}>
            Full heatmap
          </Btn>
        </div>
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5 min-w-[440px] sm:min-w-0">
          {weekDays.map(({ ts, key, goal }) => {
            const isTod = isToday(ts, now);
            const status = goal?.status ?? "pending";
            const pct = goal && goal.requiredMs > 0 ? Math.min(1, goal.studyMs / goal.requiredMs) : 0;
            return (
              <button
                key={key}
                type="button"
                disabled={!goal}
                onClick={() => setInspectKey(key)}
                aria-label={`${fmtDateLong(ts)}: ${goal ? `${fmtGoalDuration(goal.studyMs)} studied, ${status}` : "not tracked"}`}
                className={`rounded-xl border p-2 sm:p-3 text-left transition-all duration-150 active:scale-[0.98] disabled:opacity-40 ${
                  isTod ? "border-pine/60 bg-pine/6" : "border-line bg-surface hover:border-mut/50"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[10.5px] font-bold uppercase tracking-[0.12em] ${isTod ? "text-pine" : "text-mut"}`}>
                    {DAY_LABELS[new Date(ts).getDay()]}
                  </span>
                  <span className={`h-2 w-2 rounded-full ${status === "complete" ? "bg-pine" : status === "recovered" ? "bg-other" : status === "partial" ? "bg-study" : status === "missed" ? "bg-danger" : "bg-line"}`} />
                </div>
                <p className="mt-1.5 font-mono font-extrabold text-[14px] sm:text-[16px] tabular leading-none">
                  {goal && goal.studyMs > 0 ? fmtGoalDuration(goal.studyMs) : "—"}
                </p>
                <p className="mt-1 text-[10px] text-mut truncate">
                  {goal?.isRest
                    ? "Rest"
                    : goal?.isFree
                      ? goal.status === "complete"
                        ? "Free day · done"
                        : "Free day"
                      : goal && goal.requiredMs > 0
                        ? `of ${fmtGoalDuration(goal.requiredMs)}`
                        : "not tracked"}
                </p>
                {goal && !goal.isRest && !goal.isFree && (
                  <div className="mt-2 hidden sm:block">
                    <MeterBar value={pct} height="h-1" color={status === "complete" ? "bg-pine" : "bg-study"} />
                  </div>
                )}
              </button>
            );
          })}
        </div>
        </div>
      </section>

      {/* tasks / pomodoro / garden */}
      <section className="grid md:grid-cols-3 gap-4" aria-label="Tasks, Pomodoro and garden">
        <div className="card p-5 flex flex-col" aria-label="Tasks summary">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-bold text-[16px] tracking-tight flex items-center gap-2">
              <I n="tasks" className="h-[18px] w-[18px] text-pine" />
              Tasks
            </h2>
            <Btn size="sm" variant="ghost" icon="arrowRight" onClick={() => nav.go("tasks")}>
              Open
            </Btn>
          </div>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div className="rounded-lg bg-raise/60 px-2.5 py-2">
              <p className="tick-label">Open</p>
              <p className="mt-1 font-mono font-bold text-[16px] tabular">{tSummary.open}</p>
            </div>
            <div className="rounded-lg bg-raise/60 px-2.5 py-2">
              <p className="tick-label">Due today</p>
              <p className="mt-1 font-mono font-bold text-[16px] tabular">{tSummary.dueToday}</p>
            </div>
            <div className="rounded-lg bg-raise/60 px-2.5 py-2">
              <p className="tick-label">Overdue</p>
              <p className={`mt-1 font-mono font-bold text-[16px] tabular ${tSummary.overdue > 0 ? "text-danger" : ""}`}>{tSummary.overdue}</p>
            </div>
          </div>
          {priorities.length === 0 ? (
            <p className="text-[13px] text-mut">
              {tasks.length === 0 ? "No tasks yet. Break your syllabus into subjects, chapters and subtasks." : "Nothing scheduled or due soon."}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {priorities.map((t) => {
                const st = subtaskStats(t);
                return (
                  <li key={t.id} className="flex items-center gap-2 text-[12.5px]">
                    <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${t.priority === "urgent" || t.priority === "high" ? "bg-study" : "bg-line"}`} />
                    <span className="truncate flex-1 font-semibold">{t.title}</span>
                    <span className="text-[10.5px] text-mut shrink-0">
                      {PRIORITY_LABEL[t.priority]}
                      {st.total > 0 && ` · ${st.done}/${st.total}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-auto pt-4">
            <MeterBar value={tSummary.completionRate} />
            <p className="mt-1.5 text-[11.5px] text-mut">
              {tSummary.completed}/{tSummary.total} completed · {fmtGoalDuration(tSummary.focusMs)} focused
            </p>
          </div>
        </div>

        <div className="card p-5 flex flex-col" aria-label="Pomodoro summary">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-bold text-[16px] tracking-tight flex items-center gap-2">
              <I n="hourglass" className="h-[18px] w-[18px] text-study" />
              Pomodoro
            </h2>
            <Btn size="sm" variant="ghost" icon="arrowRight" onClick={() => nav.go("timer")}>
              Timer
            </Btn>
          </div>
          <p className="font-mono font-extrabold text-[30px] tabular leading-none">{pomodoroStatsToday.focusSessions}</p>
          <p className="text-[12.5px] text-mut mt-1.5">
            focus session{pomodoroStatsToday.focusSessions === 1 ? "" : "s"} today ·{" "}
            <strong className="text-ink font-mono">{fmtGoalDuration(pomodoroStatsToday.focusMs)}</strong>
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-raise/60 px-3 py-2">
              <p className="tick-label">Breaks</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">{pomodoroStatsToday.breaks}</p>
            </div>
            <div className="rounded-lg bg-raise/60 px-3 py-2">
              <p className="tick-label">Preset</p>
              <p className="mt-1 font-bold text-[13px] truncate">{presetLabel}</p>
            </div>
          </div>
          <p className="mt-auto pt-4 text-[11.5px] text-mut">
            {fmtGoalDuration(pomodoroConfig.focusMs)} focus / {fmtGoalDuration(pomodoroConfig.shortBreakMs)} break · long break every{" "}
            {pomodoroConfig.cyclesBeforeLong} cycles. Break time never counts as study.
            {pomodoroLogs.length === 0 && " No Pomodoro phases logged yet."}
          </p>
        </div>

        <div className="card p-5 flex flex-col" aria-label="Garden summary">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-bold text-[16px] tracking-tight flex items-center gap-2">
              <I n="leaf" className="h-[18px] w-[18px] text-pine" />
              Garden
            </h2>
            <Btn size="sm" variant="ghost" icon="arrowRight" onClick={() => nav.go("garden")}>
              Visit
            </Btn>
          </div>
          <div className="flex items-baseline gap-2">
            <p className="font-mono font-extrabold text-[30px] tabular leading-none">{garden.creditsApplied}</p>
            <p className="text-[13px] text-mut">growth credits applied</p>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-lg bg-raise/60 px-2.5 py-2">
              <p className="tick-label">Plants</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">{gardenPlants}</p>
            </div>
            <div className="rounded-lg bg-raise/60 px-2.5 py-2">
              <p className="tick-label">Mature</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">{matureCount}</p>
            </div>
            <div className="rounded-lg bg-raise/60 px-2.5 py-2">
              <p className="tick-label">Growth</p>
              <p className="mt-1 font-mono font-bold text-[15px] tabular">{Math.round(avgGrowth * 100)}%</p>
            </div>
          </div>
          <p className="mt-auto pt-4 text-[11.5px] text-mut">
            {gt.growthBlocked
              ? "Growth is paused while a recovery is pending."
              : creditsLeft > 0
                ? `${creditsLeft} earned credit${creditsLeft === 1 ? "" : "s"} waiting to be applied.`
                : `${gt.creditsEarned} complete study day${gt.creditsEarned === 1 ? "" : "s"} earned · 1 day = 1 virtual month for every plant.`}
          </p>
        </div>
      </section>

      {/* charts */}
      <section className="grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-4 items-start">
        <div className="card p-5" aria-label="Last 7 days study vs requirement">
          <div className="flex items-baseline justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display font-bold text-[16px] tracking-tight">Study rhythm</h2>
              <p className="text-[12.5px] text-mut">Last 7 days · study time vs daily requirement</p>
            </div>
            <p className="text-[11.5px] text-mut text-right">
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-pine/70" /> study</span>
              <span className="flex items-center justify-end gap-1.5 mt-1"><span className="inline-block w-2.5 h-0.5 bg-study" /> requirement</span>
            </p>
          </div>
          <div className="h-44 flex items-end gap-2 sm:gap-3" role="img" aria-label="Bar chart of study time versus requirement for the last seven days">
            {bars.map((b) => {
              const studyPct = (b.studyMs / maxBar) * 100;
              const reqPct = (b.requiredMs / maxBar) * 100;
              const fill =
                b.status === "complete" || b.status === "recovered"
                  ? "bg-pine"
                  : b.status === "partial"
                    ? "bg-study"
                    : b.status === "missed"
                      ? "bg-danger/60"
                      : "bg-line";
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setInspectKey(b.key)}
                  className="flex-1 h-full flex flex-col justify-end relative group min-w-0"
                  title={`${fmtDate(b.ts)} — ${fmtGoalDuration(b.studyMs)} study${b.requiredMs > 0 ? ` / ${fmtGoalDuration(b.requiredMs)} required` : " · rest"}`}
                  aria-label={`${fmtDate(b.ts)}: ${fmtGoalDuration(b.studyMs)} study${b.requiredMs > 0 ? `, requirement ${fmtGoalDuration(b.requiredMs)}` : ", rest day"}`}
                >
                  <div className="relative flex-1 w-full flex items-end">
                    {b.requiredMs > 0 && (
                      <span
                        className="absolute left-0 right-0 h-[2px] bg-study rounded-full z-10"
                        style={{ bottom: `${Math.min(100, reqPct)}%` }}
                      />
                    )}
                    <div
                      className={`w-full rounded-t-[5px] transition-all duration-300 group-hover:brightness-110 ${fill} ${b.isToday ? "ring-2 ring-pine/30" : ""}`}
                      style={{ height: b.studyMs > 0 ? `${Math.max(4, studyPct)}%` : "3px" }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex gap-2 sm:gap-3 mt-2">
            {bars.map((b) => (
              <span key={b.key} className={`flex-1 text-center text-[10.5px] font-mono ${b.isToday ? "text-pine font-bold" : "text-mut"}`}>
                {b.isToday ? "Today" : b.label}
                <span className="block text-[9.5px] mt-0.5 opacity-80">{b.studyMs > 0 ? fmtGoalDuration(b.studyMs) : "—"}</span>
              </span>
            ))}
          </div>
          <p className="mt-3 text-[11.5px] text-mut">
            Green bars are qualifying days (one garden credit each). Amber is partial; red is a missed day still inside its grace window.
          </p>
        </div>

        <div className="card p-5" aria-label="Subject focus this week">
          <h2 className="font-display font-bold text-[16px] tracking-tight mb-1">Subject focus</h2>
          <p className="text-[12.5px] text-mut mb-4">Study time this week by subject</p>
          {weekSubjects.length === 0 ? (
            <p className="text-[13px] text-mut">No study sessions recorded this week yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {weekSubjects.map((s, i) => (
                <li key={s.subject} className="flex items-center gap-3">
                  <span className="w-[100px] sm:w-[112px] truncate text-[13px] font-semibold">{s.subject}</span>
                  <span className="flex-1 h-2.5 rounded-full bg-raise overflow-hidden">
                    <span
                      className="block h-full rounded-full bg-pine animate-growX"
                      style={{ width: `${maxSubject > 0 ? Math.max(4, (s.ms / maxSubject) * 100) : 0}%`, animationDelay: `${i * 50}ms` }}
                    />
                  </span>
                  <span className="w-[68px] text-right font-mono text-[12px] font-bold tabular">{fmtGoalDuration(s.ms)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-[12px] text-mut">
            <span>All-time tracked</span>
            <span className="font-mono font-bold text-ink">{fmtDur(allMs)}</span>
          </div>
        </div>
      </section>

      {/* today */}
      <section className="card relative overflow-hidden p-5 sm:p-6" aria-label="Today summary">
        <div className="flex flex-col md:flex-row md:items-end gap-5 md:gap-8">
          <div className="flex-1">
            <p className="tick-label">Today · total tracked</p>
            <p className="mt-2 font-mono font-extrabold tabular text-[40px] sm:text-[50px] leading-none tracking-[-0.02em]">
              {fmtGoalDuration(todayMs)}
            </p>
            <p className="mt-2.5 text-[13.5px] text-mut">
              <strong className="text-ink font-mono">{today.length}</strong> session{today.length === 1 ? "" : "s"} today
              {today.length > 0 && (
                <>
                  {" "}
                  · avg <strong className="text-ink font-mono">{fmtDur(todayMs / today.length)}</strong>
                </>
              )}
              {activeTimer && (
                <>
                  {" "}
                  · <span className="text-pine font-semibold">one running now</span>
                </>
              )}
            </p>
          </div>
          <div className="flex gap-2.5 flex-wrap">
            <MiniStat label="Study" value={fmtDur(sum(studyToday))} dot="bg-study" />
            <MiniStat label="Other" value={fmtDur(sum(otherToday))} dot="bg-other" />
            <MiniStat label="All time" value={fmtDur(allMs)} dot="bg-pine" />
          </div>
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-5 items-start">
        {/* breakdown */}
        <section className="card p-5" aria-label="Today breakdown">
          <h2 className="font-display font-bold text-[16px] tracking-tight mb-4">Today by subject</h2>
          {today.length === 0 ? (
            <p className="text-[13px] text-mut">
              Your per-subject breakdown appears here after the first session of the day.
            </p>
          ) : (
            <div className="space-y-6">
              <BreakdownGroup title="Study" icon="book" accent="text-study" barClass="bg-study" sessions={studyToday} />
              <BreakdownGroup title="Other" icon="shapes" accent="text-other" barClass="bg-other" sessions={otherToday} />
            </div>
          )}
        </section>

        {/* timeline */}
        <section className="card p-5" aria-label="Today timeline">
          <h2 className="font-display font-bold text-[16px] tracking-tight mb-4">Today&rsquo;s timeline</h2>
          {timeline.length === 0 && !activeTimer ? (
            <EmptyState
              icon="calendar"
              title="Nothing on the timeline yet"
              body="Start your first activity and the day will map itself here, minute by minute."
            >
              <Btn variant="primary" size="sm" icon="timer" onClick={() => nav.go("timer")}>
                Open the timer
              </Btn>
            </EmptyState>
          ) : (
            <ol>
              {timeline.map((s, i) => (
                <li key={s.id} className="flex gap-3.5">
                  <span className="flex flex-col items-center">
                    <span className={`mt-1 h-2.5 w-2.5 rounded-full border-2 shrink-0 ${s.mode === "study" ? "border-study" : "border-other"} bg-surface`} />
                    {i < timeline.length - 1 || activeTimer ? <span className="w-px flex-1 bg-line my-1" /> : null}
                  </span>
                  <div className="pb-5 min-w-0 flex-1">
                    <p className="font-mono text-[11.5px] text-mut tabular">{fmtTime(s.startedAt)}</p>
                    <p className="text-[13.5px] font-semibold truncate">
                      {s.category}
                      {s.topic && <span className="text-mut font-normal"> · {s.topic}</span>}
                      {s.task && <span className="text-mut font-normal"> · {s.task}</span>}
                    </p>
                    <p className="text-[12px] text-mut mt-0.5">
                      <span className="font-mono font-bold text-ink">{fmtDur(s.duration)}</span>
                      {s.timerType === "countdown" && " · countdown"}
                      {s.pomodoro && " · pomodoro"}
                      {s.pausedMs > 1000 && ` · paused ${fmtDur(s.pausedMs)}`}
                    </p>
                  </div>
                </li>
              ))}
              {activeTimer && (
                <li className="flex gap-3.5">
                  <span className="flex flex-col items-center">
                    <span className="mt-1 relative flex h-2.5 w-2.5 shrink-0">
                      <span className="pulse-dot absolute inline-flex h-full w-full rounded-full bg-pine" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-pine" />
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-[11.5px] text-pine font-bold">now</p>
                    <p className="text-[13.5px] font-semibold truncate">
                      {activeTimer.category}
                      {activeTimer.topic && <span className="text-mut font-normal"> · {activeTimer.topic}</span>}
                      {activeTimer.task && <span className="text-mut font-normal"> · {activeTimer.task}</span>}
                    </p>
                    <p className="text-[12px] text-mut mt-0.5">
                      <span className="font-mono font-bold text-pine">{fmtDur(liveElapsed)}</span> in progress
                      {activeTimer.pomodoro && (
                        <> · {phaseLabel(activeTimer.pomodoro.phase)} · cycle {activeTimer.pomodoro.cycle}</>
                      )}
                    </p>
                  </div>
                </li>
              )}
            </ol>
          )}
        </section>
      </div>

      {sessions.length === 0 && (
        <section className="card">
          <EmptyState
            icon="timer"
            title="Your study platform is ready"
            body="Set a goal, plan a few tasks, then start your first session. Every qualifying study day grows your garden by one virtual month — everything is stored on this device."
          >
            <div className="flex gap-2 flex-wrap justify-center">
              <Btn variant="primary" icon="play" onClick={() => nav.go("timer")}>
                Start your first session
              </Btn>
              <Btn variant="outline" icon="tasks" onClick={() => nav.go("tasks")}>
                Plan a task
              </Btn>
            </div>
          </EmptyState>
        </section>
      )}

      {inspectKey && <DayDetailModal dayKeyStr={inspectKey} onClose={() => setInspectKey(null)} />}
    </div>
  );
}
