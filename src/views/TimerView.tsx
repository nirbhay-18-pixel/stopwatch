import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useNow } from "../state/AppContext";
import { useNav } from "../state/nav";
import { CategoryPicker } from "../components/CategoryPicker";
import { Btn, Confirm, Field, I, Segmented } from "../components/ui";
import {
  MINUTE,
  POMODORO_PRESETS,
  configFromPreset,
  phaseLabel,
  presetForConfig,
  type PomodoroPhase,
} from "../lib/pomodoro";
import {
  MODE_LABEL,
  clampInt,
  fmtClock,
  fmtDate,
  fmtDur,
  fmtDurLong,
  fmtTime,
  getElapsed,
  msToHMS,
  pad2,
  type ActiveTimer,
  type Lap,
  type Mode,
  type TimerType,
} from "../lib/core";

const LCD = "#9ef0d2";
const LCD_PAUSED = "#eec27a";
const LCD_DANGER = "#ff9d8b";
const LCD_DIM = "#5b8a74";

function ClockDigits({ ms, running, color }: { ms: number; running: boolean; color: string }) {
  const { h, m, s } = msToHMS(ms);
  return (
    <div
      role="timer"
      aria-label={fmtDurLong(ms)}
      className={`font-mono font-extrabold tabular leading-none tracking-[-0.03em] text-[38px] min-[380px]:text-[52px] sm:text-[72px] flex items-baseline justify-center ${running ? "lcd-run" : ""}`}
      style={{ color }}
    >
      <span>{pad2(Math.min(h, 99))}</span>
      <span className={`px-[0.12em] ${running ? "colon-run" : ""}`} style={{ color: LCD_DIM }}>
        :
      </span>
      <span>{pad2(m)}</span>
      <span className={`px-[0.12em] ${running ? "colon-run" : ""}`} style={{ color: LCD_DIM }}>
        :
      </span>
      <span>{pad2(s)}</span>
    </div>
  );
}

/** Big, touch-friendly lap/split button — pine "flag" treatment. */
function LapButton({
  onLap,
  enabled,
  nextLap,
}: {
  onLap: () => void;
  enabled: boolean;
  nextLap: number;
}) {
  return (
    <button
      type="button"
      onClick={onLap}
      disabled={!enabled}
      aria-label={enabled ? `Record lap ${nextLap}` : "Lap is only available while the timer is running"}
      title={enabled ? `Record lap ${nextLap}` : "Resume the timer to record laps"}
      className="btn w-full h-[52px] px-6 text-[15px] rounded-xl border border-pine/45 bg-pine/8 text-pine hover:bg-pine/14 active:bg-pine/20"
    >
      <I n="flag" className="h-[18px] w-[18px]" />
      Lap
      {nextLap > 1 && (
        <span className="font-mono text-[12px] font-bold tabular rounded-md px-1.5 py-0.5 bg-pine/15">
          #{nextLap}
        </span>
      )}
    </button>
  );
}

/** Live lap history — newest first, instrument-styled like the LCD screen. */
function LapPanel({ timer, laps, now }: { timer: ActiveTimer; laps: Lap[]; now: number }) {
  const newest = laps[laps.length - 1];
  const running = timer.status === "running";
  const lastTotal = newest?.totalElapsed ?? 0;
  const liveLap = Math.max(0, getElapsed(timer, now) - lastTotal);
  return (
    <div
      className="mx-4 mb-4 rounded-xl border border-screenline bg-screen overflow-hidden"
      style={{ boxShadow: "inset 0 2px 12px rgba(0,0,0,0.45)" }}
      aria-label="Lap history"
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <span
          className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em]"
          style={{ color: LCD }}
        >
          <I n="flag" className="h-3.5 w-3.5" />
          Lap history
          <span
            className="rounded px-1.5 py-0.5 font-mono text-[10px] leading-none tabular"
            style={{ background: "rgba(158,240,210,0.14)" }}
          >
            {laps.length}
          </span>
        </span>
        <span className="font-mono text-[11px] tabular" style={{ color: running ? LCD : LCD_PAUSED }}>
          {running ? (
            <>
              Lap {laps.length + 1} · {fmtClock(liveLap)}
            </>
          ) : (
            <>Lap {laps.length + 1} · paused</>
          )}
        </span>
      </div>
      <ul className="mt-2 max-h-[230px] overflow-y-auto">
        {[...laps].reverse().map((lap) => (
          <li
            key={lap.lapNumber}
            className="animate-pop flex items-center justify-between gap-3 px-4 py-2.5 border-t"
            style={{ borderColor: "rgba(158,240,210,0.07)" }}
          >
            <div className="min-w-0">
              <p className="font-mono text-[12.5px] font-bold" style={{ color: LCD }}>
                Lap {lap.lapNumber}
              </p>
              <p className="font-mono text-[10.5px] mt-0.5 truncate" style={{ color: LCD_DIM }}>
                {fmtDate(lap.timestamp)} · {fmtTime(lap.timestamp)}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="font-mono text-[14px] font-extrabold tabular leading-none" style={{ color: LCD }}>
                {fmtDur(lap.lapDuration)}
              </p>
              <p className="font-mono text-[10.5px] tabular mt-1" style={{ color: LCD_DIM }}>
                Total {fmtDur(lap.totalElapsed)}
                {lap.remaining != null && <> · {fmtDur(lap.remaining)} left</>}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <p className="sr-only" role="status" aria-live="polite">
        {newest
          ? `Lap ${newest.lapNumber} recorded. Lap time ${fmtDurLong(newest.lapDuration)}, total ${fmtDurLong(newest.totalElapsed)}.`
          : ""}
      </p>
    </div>
  );
}

const PRESETS: Array<{ label: string; h: number; m: number }> = [
  { label: "25m", h: 0, m: 25 },
  { label: "50m", h: 0, m: 50 },
  { label: "1h", h: 1, m: 0 },
  { label: "1h 30m", h: 1, m: 30 },
];

function MinuteField({
  id,
  label,
  minutes,
  min,
  max,
  onCommit,
}: {
  id: string;
  label: string;
  minutes: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
}) {
  const [val, setVal] = useState(String(minutes));
  useEffect(() => {
    setVal(String(minutes));
  }, [minutes]);
  const commit = () => {
    const parsed = Number(val);
    const clamped = Math.min(max, Math.max(min, val.trim() !== "" && Number.isFinite(parsed) ? Math.round(parsed) : minutes));
    setVal(String(clamped));
    if (clamped !== minutes) onCommit(clamped);
  };
  return (
    <Field label={label} htmlFor={id}>
      <input
        id={id}
        className="input font-mono font-bold text-center"
        inputMode="numeric"
        value={val}
        onChange={(e) => setVal(e.target.value.replace(/\D/g, "").slice(0, 3))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </Field>
  );
}

function ToggleRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3.5 py-3 cursor-pointer select-none hover:border-mut/50 transition-colors">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-[rgb(var(--pine))] shrink-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold leading-tight">{label}</span>
        <span className="block text-[11.5px] text-mut mt-0.5 leading-snug">{desc}</span>
      </span>
    </label>
  );
}

const PHASE_COLOR: Record<PomodoroPhase, { text: string; bg: string }> = {
  focus: { text: "#f0b46a", bg: "rgba(233,163,82,0.14)" },
  short: { text: "#7fd8c6", bg: "rgba(90,205,186,0.14)" },
  long: { text: "#9ec5ff", bg: "rgba(120,165,255,0.14)" },
};

export function TimerView() {
  const app = useApp();
  const nav = useNav();
  const {
    activeTimer,
    categories,
    ready,
    tasks,
    pomodoroConfig,
    pomodoroReady,
    pomodoroStatsToday,
    pomodoroLogs,
    updatePomodoroConfig,
    startPomodoro,
    startReadyPomodoroPhase,
    dismissPomodoroReady,
  } = app;

  const [mode, setMode] = useState<Mode>(app.settings.defaultMode);
  const [category, setCategory] = useState("");
  const [topic, setTopic] = useState("");
  const [task, setTask] = useState("");
  const [linkedTaskId, setLinkedTaskId] = useState("");
  const [pomoTaskId, setPomoTaskId] = useState("");
  const [timerType, setTimerType] = useState<TimerType>(app.settings.defaultTimerType);
  const [cdH, setCdH] = useState("0");
  const [cdM, setCdM] = useState("25");
  const [cdS, setCdS] = useState("0");
  const [cdError, setCdError] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);

  const active = activeTimer !== null;
  const running = activeTimer?.status === "running";
  const now = useNow(active);
  const pomoActive = activeTimer?.pomodoro ?? null;
  const activePreset = presetForConfig(pomodoroConfig);
  const linkedTask = linkedTaskId ? tasks.find((t) => t.id === linkedTaskId) ?? null : null;
  const pomoTask = pomoTaskId ? tasks.find((t) => t.id === pomoTaskId) ?? null : null;

  /* keep a valid category selected whenever the list or mode changes */
  useEffect(() => {
    if (!ready) return;
    const list = categories.filter((c) => c.mode === mode);
    if (!list.some((c) => c.name === category)) setCategory(list[0]?.name ?? "");
  }, [ready, categories, mode, category]);

  /* keep latest handleStart in a ref so keyboard shortcuts never use stale values */
  const handleStartRef = useRef<() => void>(() => {});

  /* keyboard shortcuts — only when not typing or focusing interactive controls */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "BUTTON" ||
          tag === "A" ||
          target.isContentEditable ||
          target.getAttribute("role") === "button"
        ) {
          return;
        }
      }

      // Space = start/pause
      if (e.code === "Space") {
        e.preventDefault();
        if (!active) {
          handleStartRef.current();
        } else if (running) {
          app.pauseTimer();
        } else {
          app.resumeTimer();
        }
      }

      // L = lap (only when running)
      if (e.key === "l" || e.key === "L") {
        if (running) {
          e.preventDefault();
          app.recordLap();
        }
      }

      // Escape = cancel (only when active)
      if (e.key === "Escape") {
        if (active) {
          e.preventDefault();
          setConfirmCancel(true);
        }
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [active, running, app]);

  const countdownMs =
    (clampInt(cdH, 0, 99) * 3600 + clampInt(cdM, 0, 59) * 60 + clampInt(cdS, 0, 59)) * 1000;

  const elapsed = activeTimer ? getElapsed(activeTimer, now) : 0;
  const laps = activeTimer?.laps ?? [];
  const displayIsCountdown = activeTimer ? activeTimer.timerType === "countdown" : timerType === "countdown";
  const totalMs = activeTimer ? activeTimer.countdownMs : countdownMs;
  const displayMs = activeTimer
    ? displayIsCountdown
      ? Math.max(0, totalMs - elapsed)
      : elapsed
    : displayIsCountdown
      ? countdownMs
      : 0;

  const lowTime = displayIsCountdown && active && totalMs > 0 && displayMs / totalMs <= 0.1;
  const digitColor = !active || !running ? (active ? LCD_PAUSED : LCD) : lowTime ? LCD_DANGER : LCD;

  const pausedSoFar = activeTimer ? Math.max(0, now - activeTimer.startedAt - elapsed) : 0;
  const endsAt = useMemo(() => {
    if (!activeTimer || activeTimer.timerType !== "countdown" || activeTimer.status !== "running" || activeTimer.resumeAt == null)
      return null;
    return activeTimer.resumeAt + (activeTimer.countdownMs - activeTimer.accumulatedMs);
  }, [activeTimer]);

  const handleStart = () => {
    if (timerType === "countdown" && countdownMs <= 0) {
      setCdError("Set a countdown longer than zero — hours, minutes or seconds.");
      return;
    }
    setCdError("");
    app.startTimer({
      mode,
      category,
      topic,
      task,
      timerType,
      countdownMs,
      ...(mode === "study" && linkedTask ? { taskId: linkedTask.id } : {}),
    });
  };
  handleStartRef.current = handleStart;

  const stopLabel = pomoActive
    ? pomoActive.phase === "focus"
      ? "Finish focus & save"
      : "End break"
    : "Stop & save";
  const isPomodoroActive = Boolean(pomoActive);
  const numInput = (v: string) => v.replace(/\D/g, "").slice(0, 2);

  return (
    <div className="space-y-5">
      {/* Time's up banner */}
      {app.timesUp && (
        <div className="card border-study/45 overflow-hidden animate-pop">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 p-4 sm:p-5" style={{ background: "rgb(var(--study) / 0.09)" }}>
            <span className="h-11 w-11 rounded-xl grid place-items-center text-study shrink-0" style={{ background: "rgb(var(--study) / 0.15)" }}>
              <I n="hourglass" className="h-5 w-5" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-display font-bold text-[16px]">Time&rsquo;s up!</p>
              <p className="text-[13.5px] text-mut leading-snug mt-0.5">
                <strong className="text-ink">{app.timesUp.category}</strong>
                {app.timesUp.topic && <> · {app.timesUp.topic}</>}
                {app.timesUp.task && <> · {app.timesUp.task}</>} ran for{" "}
                <strong className="text-ink font-mono">{fmtDur(app.timesUp.duration)}</strong> and was saved to History.
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Btn size="sm" variant="soft" icon="history" onClick={() => nav.go("history")}>
                View history
              </Btn>
              <Btn size="sm" variant="ghost" onClick={app.dismissTimesUp}>
                Dismiss
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Pomodoro next-phase ready banner (when auto-transition is off) */}
      {pomodoroReady && !active && (
        <div className="card border-pine/40 overflow-hidden animate-pop">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 p-4 sm:p-5" style={{ background: "rgb(var(--pine) / 0.08)" }}>
            <span className="h-11 w-11 rounded-xl grid place-items-center text-pine shrink-0" style={{ background: "rgb(var(--pine) / 0.14)" }}>
              <I n="hourglass" className="h-5 w-5" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-display font-bold text-[16px]">{phaseLabel(pomodoroReady.phase)} ready</p>
              <p className="text-[13px] text-mut leading-snug mt-0.5">
                {pomodoroReady.phase === "focus"
                  ? `Next focus cycle (${pomodoroReady.cycle}) · ${fmtDur(pomodoroReady.durationMs)}.`
                  : `Step away for ${fmtDur(pomodoroReady.durationMs)} · cycle ${pomodoroReady.cycle}. Break time never counts as study.`}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Btn size="sm" variant="primary" icon="play" onClick={startReadyPomodoroPhase}>
                Start {phaseLabel(pomodoroReady.phase).toLowerCase()}
              </Btn>
              <Btn size="sm" variant="ghost" onClick={dismissPomodoroReady}>
                Dismiss
              </Btn>
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-[minmax(0,10fr)_minmax(0,11fr)] gap-5 items-start">
        {/* ------------------------- LCD timer screen ------------------------- */}
        <section className="order-1 lg:order-2 card overflow-hidden" aria-label="Timer">
          <div
            className="relative mx-4 mt-4 rounded-xl border border-screenline bg-screen overflow-hidden"
            style={{ boxShadow: "inset 0 2px 18px rgba(0,0,0,0.55)" }}
          >
            {/* scanlines */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{ backgroundImage: "repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 3px)" }}
            />
            <div className="relative p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {pomoActive ? (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.16em]"
                    style={{ color: PHASE_COLOR[pomoActive.phase].text, background: PHASE_COLOR[pomoActive.phase].bg }}
                  >
                    <I n="hourglass" className="h-3.5 w-3.5" />
                    Pomodoro · {phaseLabel(pomoActive.phase)} · Cycle {pomoActive.cycle}/{pomodoroConfig.cyclesBeforeLong}
                  </span>
                ) : (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.16em]"
                    style={{
                      color: activeTimer?.mode === "other" ? "#7fd8c6" : "#f0b46a",
                      background: activeTimer?.mode === "other" ? "rgba(90,205,186,0.12)" : "rgba(233,163,82,0.12)",
                    }}
                  >
                    <I n={activeTimer?.mode === "other" ? "shapes" : "book"} className="h-3.5 w-3.5" />
                    {MODE_LABEL[activeTimer?.mode ?? mode]}
                  </span>
                )}
                <span className="inline-flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.16em]" style={{ color: LCD_DIM }}>
                  {!active ? (
                    <>Ready · {displayIsCountdown ? "countdown" : "stopwatch"}</>
                  ) : running ? (
                    <>
                      <span className="relative flex h-2 w-2">
                        <span className="pulse-dot absolute inline-flex h-full w-full rounded-full" style={{ background: LCD }} />
                        <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: LCD }} />
                      </span>
                      Running
                    </>
                  ) : (
                    <>
                      <span className="inline-flex h-2 w-2 rounded-full" style={{ background: LCD_PAUSED }} />
                      Paused
                    </>
                  )}
                </span>
              </div>

              <p className="mt-4 text-center text-[13px] font-semibold truncate px-2" style={{ color: "#c8e9da" }}>
                {activeTimer ? (
                  <>
                    {activeTimer.continuesSessionId && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.14em] mb-1 block" style={{ color: "#7fd8c6" }}>
                        <I n="rotate" className="h-3 w-3" />
                        Continued session
                      </span>
                    )}
                    {activeTimer.category}
                    {activeTimer.topic && <span style={{ color: LCD_DIM }}> · {activeTimer.topic}</span>}
                    {activeTimer.task && <span style={{ color: LCD_DIM }}> · {activeTimer.task}</span>}
                  </>
                ) : (
                  <span style={{ color: LCD_DIM }}>
                    {category || "Pick a subject"}
                    {topic && ` · ${topic}`}
                    {task && ` · ${task}`}
                  </span>
                )}
              </p>
              {pomoActive && pomoActive.phase !== "focus" && (
                <p className="mt-1.5 text-center text-[11px] font-semibold" style={{ color: PHASE_COLOR[pomoActive.phase].text }}>
                  Break in progress — break time never counts as study.
                </p>
              )}

              <div className="mt-4 sm:mt-5">
                <ClockDigits ms={displayMs} running={Boolean(running)} color={digitColor} />
              </div>

              {active && displayIsCountdown && (
                <div className="mt-5">
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(158,240,210,0.12)" }}>
                    <div
                      className="h-full rounded-full transition-[width] duration-300 ease-linear"
                      style={{
                        width: `${totalMs > 0 ? (displayMs / totalMs) * 100 : 0}%`,
                        background: lowTime ? LCD_DANGER : LCD,
                      }}
                    />
                  </div>
                  <div className="mt-2 flex justify-between text-[11px] font-mono" style={{ color: LCD_DIM }}>
                    <span>{Math.round(totalMs > 0 ? (displayMs / totalMs) * 100 : 0)}% left</span>
                    {endsAt && <span>ends {fmtTime(endsAt)}</span>}
                  </div>
                </div>
              )}

              <div className="mt-5 pt-4 border-t flex items-center justify-between gap-3 flex-wrap" style={{ borderColor: "rgba(158,240,210,0.12)" }}>
                <p className="text-[12px] font-mono" style={{ color: LCD_DIM }}>
                  {activeTimer ? (
                    <>
                      Started {fmtTime(activeTimer.startedAt)} · {fmtDate(activeTimer.startedAt)}
                    </>
                  ) : (
                    <>Session starts on press — exact to the second</>
                  )}
                </p>
                {active && pausedSoFar >= 1000 && (
                  <span className="text-[11px] font-mono rounded px-2 py-0.5" style={{ color: LCD_PAUSED, background: "rgba(238,194,122,0.1)" }}>
                    paused {fmtDur(pausedSoFar)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* live status line for screen readers */}
          <p className="sr-only" aria-live="polite">
            {active
              ? `${MODE_LABEL[activeTimer!.mode]} session for ${activeTimer!.category} is ${running ? "running" : "paused"}. Elapsed ${fmtDurLong(elapsed)}.`
              : "No timer running."}
          </p>

          {/* live lap history (only once laps exist for the active session) */}
          {activeTimer && laps.length > 0 && <LapPanel timer={activeTimer} laps={laps} now={now} />}

          {/* controls */}
          <div className="p-4 sm:p-5">
            {!active ? (
              <Btn variant="primary" size="lg" icon="play" className="w-full" onClick={handleStart}>
                {displayIsCountdown ? "Start countdown" : "Start tracking"}
              </Btn>
            ) : running ? (
              <div className="space-y-2.5">
                <Btn variant="primary" size="lg" icon="stop" className="w-full" onClick={() => void app.stopAndSave()}>
                  {stopLabel}
                </Btn>
                {!isPomodoroActive && <LapButton onLap={app.recordLap} enabled={true} nextLap={laps.length + 1} />}
                <div className="grid grid-cols-2 gap-2.5">
                  <Btn variant="soft" size="lg" icon="pause" onClick={app.pauseTimer}>
                    Pause
                  </Btn>
                  <Btn variant="dangersoft" size="lg" icon="x" onClick={() => setConfirmCancel(true)}>
                    Cancel
                  </Btn>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <Btn variant="primary" size="lg" icon="play" className="w-full" onClick={app.resumeTimer}>
                  Resume
                </Btn>
                {/* laps pause with the timer — enabled again on Resume */}
                {!isPomodoroActive && <LapButton onLap={app.recordLap} enabled={false} nextLap={laps.length + 1} />}
                <div className="grid grid-cols-2 gap-2.5">
                  <Btn variant="outline" size="lg" icon="stop" onClick={() => void app.stopAndSave()}>
                    {stopLabel}
                  </Btn>
                  <Btn variant="dangersoft" size="lg" icon="x" onClick={() => setConfirmCancel(true)}>
                    Cancel
                  </Btn>
                </div>
              </div>
            )}
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[11.5px] text-mut text-center">
              <I n="database" className="h-3.5 w-3.5 shrink-0" />
              Anchored to your device clock — stays exact through refreshes, tab switches and sleep.
            </p>
          </div>
        </section>

        {/* ----------------------------- activity form ---------------------------- */}
        <section className="order-2 lg:order-1 card p-4 sm:p-5" aria-label="Activity details">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="font-display font-bold text-[17px] tracking-tight">Activity</h2>
            {active ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-study">
                <I n="timer" className="h-3.5 w-3.5" />
                Locked while tracking
              </span>
            ) : (
              <Btn
                size="sm"
                variant="ghost"
                icon="rotate"
                onClick={() => {
                  setTopic("");
                  setTask("");
                  setLinkedTaskId("");
                  setCdH("0");
                  setCdM("25");
                  setCdS("0");
                  setCdError("");
                }}
              >
                Clear
              </Btn>
            )}
          </div>

          <fieldset disabled={active} className={active ? "opacity-55 pointer-events-none select-none" : ""}>
            <div className="space-y-4">
              {/* mode */}
              <div>
                <span className="label">Mode</span>
                <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Mode">
                  <button
                    type="button"
                    aria-pressed={mode === "study"}
                    onClick={() => setMode("study")}
                    className={`rounded-xl border p-3.5 text-left transition-all duration-150 active:scale-[0.98] ${
                      mode === "study"
                        ? "border-study/60 bg-study/8 shadow-sm"
                        : "border-line bg-surface hover:border-mut/50"
                    }`}
                  >
                    <span className={`grid place-items-center h-9 w-9 rounded-lg mb-2 ${mode === "study" ? "bg-study/15 text-study" : "bg-raise text-mut"}`}>
                      <I n="book" />
                    </span>
                    <span className="block font-bold text-[15px] leading-none">Study</span>
                    <span className="block text-[11.5px] text-mut mt-1">Physics, Maths, Chem…</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "other"}
                    onClick={() => setMode("other")}
                    className={`rounded-xl border p-3.5 text-left transition-all duration-150 active:scale-[0.98] ${
                      mode === "other"
                        ? "border-other/60 bg-other/8 shadow-sm"
                        : "border-line bg-surface hover:border-mut/50"
                    }`}
                  >
                    <span className={`grid place-items-center h-9 w-9 rounded-lg mb-2 ${mode === "other" ? "bg-other/15 text-other" : "bg-raise text-mut"}`}>
                      <I n="shapes" />
                    </span>
                    <span className="block font-bold text-[15px] leading-none">Other</span>
                    <span className="block text-[11.5px] text-mut mt-1">Coding, reading, gym…</span>
                  </button>
                </div>
              </div>

              <CategoryPicker
                mode={mode}
                value={category}
                onChange={(v) => {
                  setCategory(v);
                  setLinkedTaskId("");
                }}
              />

              {mode === "study" && (
                <Field
                  label="Linked task (optional)"
                  htmlFor="linked-task-input"
                  hint={
                    linkedTask
                      ? `Focus time is added to “${linkedTask.title}” automatically — counted once per session.`
                      : "Pick a task to prefill subject, chapter and title and track its focus time."
                  }
                >
                  <select
                    id="linked-task-input"
                    className="input"
                    value={linkedTask ? linkedTask.id : ""}
                    onChange={(e) => {
                      const id = e.target.value;
                      setLinkedTaskId(id);
                      const t = tasks.find((x) => x.id === id);
                      if (t) {
                        setCategory(t.subject);
                        setTopic(t.chapter);
                        setTask(t.title);
                      }
                    }}
                  >
                    <option value="">No linked task</option>
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.subject} › {t.chapter} › {t.title}
                        {t.status === "completed" ? " (done)" : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Topic (optional)" htmlFor="topic-input">
                  <input
                    id="topic-input"
                    className="input"
                    placeholder={mode === "study" ? "e.g. Vectors" : "e.g. Java"}
                    value={topic}
                    maxLength={60}
                    onChange={(e) => {
                      setTopic(e.target.value);
                      if (linkedTaskId) setLinkedTaskId("");
                    }}
                  />
                </Field>
                <Field label="Task (optional)" htmlFor="task-input">
                  <input
                    id="task-input"
                    className="input"
                    placeholder={mode === "study" ? "e.g. Question 19" : "e.g. DSA practice"}
                    value={task}
                    maxLength={60}
                    onChange={(e) => {
                      setTask(e.target.value);
                      if (linkedTaskId) setLinkedTaskId("");
                    }}
                  />
                </Field>
              </div>

              {/* timer type */}
              <div>
                <span className="label">Timer</span>
                <Segmented
                  ariaLabel="Timer type"
                  value={timerType}
                  onChange={(v) => {
                    setTimerType(v);
                    setCdError("");
                  }}
                  options={[
                    { value: "stopwatch", label: "Stopwatch", icon: "timer" },
                    { value: "countdown", label: "Countdown", icon: "hourglass" },
                  ]}
                />
              </div>

              {timerType === "countdown" && (
                <div className="animate-view rounded-xl border border-line bg-raise/45 p-3.5">
                  <div className="grid grid-cols-3 gap-2.5">
                    <Field label="Hours" htmlFor="cd-h">
                      <input id="cd-h" className="input font-mono font-bold text-center" inputMode="numeric" value={cdH}
                        onChange={(e) => { setCdH(numInput(e.target.value)); setCdError(""); }} onBlur={() => setCdH(String(clampInt(cdH, 0, 99)))} />
                    </Field>
                    <Field label="Minutes" htmlFor="cd-m">
                      <input id="cd-m" className="input font-mono font-bold text-center" inputMode="numeric" value={cdM}
                        onChange={(e) => { setCdM(numInput(e.target.value)); setCdError(""); }} onBlur={() => setCdM(String(clampInt(cdM, 0, 59)))} />
                    </Field>
                    <Field label="Seconds" htmlFor="cd-s">
                      <input id="cd-s" className="input font-mono font-bold text-center" inputMode="numeric" value={cdS}
                        onChange={(e) => { setCdS(numInput(e.target.value)); setCdError(""); }} onBlur={() => setCdS(String(clampInt(cdS, 0, 59)))} />
                    </Field>
                  </div>
                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-mut mr-1">Quick set</span>
                    {PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className="chip-off h-8 px-3 text-[12px] font-mono"
                        onClick={() => {
                          setCdH(String(p.h));
                          setCdM(String(p.m));
                          setCdS("0");
                          setCdError("");
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  {cdError && (
                    <p role="alert" className="mt-2.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-danger">
                      <I n="alert" className="h-4 w-4 shrink-0" />
                      {cdError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </fieldset>
        </section>
      </div>

      {/* ------------------------------ Pomodoro ------------------------------ */}
      <section className="card p-4 sm:p-5" aria-label="Pomodoro">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
          <div>
            <h2 className="font-display font-bold text-[17px] tracking-tight flex items-center gap-2">
              <I n="hourglass" className="h-[18px] w-[18px] text-study" />
              Pomodoro
            </h2>
            <p className="text-[12.5px] text-mut mt-1">
              Focus phases are saved as study sessions; breaks are logged separately and never count as study time.
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <span className="chip-off pointer-events-none">{pomodoroStatsToday.focusSessions} focus today</span>
            <span className="chip-off pointer-events-none">{fmtDur(pomodoroStatsToday.focusMs)} focused</span>
            <span className="chip-off pointer-events-none">{pomodoroStatsToday.breaks} breaks</span>
          </div>
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-5">
          <div className="space-y-4">
            <div>
              <span className="label">Preset</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Pomodoro preset">
                {POMODORO_PRESETS.map((p) => {
                  const on = activePreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => updatePomodoroConfig(configFromPreset(p, pomodoroConfig))}
                      className={`rounded-xl border p-3 text-left transition-all duration-150 active:scale-[0.98] ${
                        on ? "border-study/60 bg-study/8 shadow-sm" : "border-line bg-surface hover:border-mut/50"
                      }`}
                    >
                      <span className="block font-bold text-[13.5px] leading-none">{p.label}</span>
                      <span className="block text-[11px] text-mut mt-1 leading-snug">{p.description}</span>
                    </button>
                  );
                })}
                <div
                  className={`rounded-xl border p-3 ${
                    activePreset === "custom" ? "border-study/60 bg-study/8 shadow-sm" : "border-line bg-surface/60"
                  }`}
                >
                  <span className="block font-bold text-[13.5px] leading-none">Custom</span>
                  <span className="block text-[11px] text-mut mt-1 leading-snug">Tune durations below</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-raise/40 p-3.5">
              <p className="tick-label mb-2.5">Durations (minutes) &amp; cycles</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <MinuteField
                  id="pomo-focus"
                  label="Focus"
                  minutes={Math.round(pomodoroConfig.focusMs / MINUTE)}
                  min={1}
                  max={180}
                  onCommit={(n) => updatePomodoroConfig({ focusMs: n * MINUTE })}
                />
                <MinuteField
                  id="pomo-short"
                  label="Short break"
                  minutes={Math.round(pomodoroConfig.shortBreakMs / MINUTE)}
                  min={1}
                  max={60}
                  onCommit={(n) => updatePomodoroConfig({ shortBreakMs: n * MINUTE })}
                />
                <MinuteField
                  id="pomo-long"
                  label="Long break"
                  minutes={Math.round(pomodoroConfig.longBreakMs / MINUTE)}
                  min={1}
                  max={120}
                  onCommit={(n) => updatePomodoroConfig({ longBreakMs: n * MINUTE })}
                />
                <MinuteField
                  id="pomo-cycles"
                  label="Cycles before long"
                  minutes={pomodoroConfig.cyclesBeforeLong}
                  min={2}
                  max={12}
                  onCommit={(n) => updatePomodoroConfig({ cyclesBeforeLong: n })}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-2.5">
              <ToggleRow
                label="Auto-transition"
                desc="Start the next phase automatically"
                checked={pomodoroConfig.autoStart}
                onChange={(v) => updatePomodoroConfig({ autoStart: v })}
              />
              <ToggleRow
                label="Chime"
                desc="Play a sound at phase end"
                checked={pomodoroConfig.sound && app.settings.timerSound}
                onChange={(v) => {
                  if (!app.settings.timerSound && v) app.updateSettings({ timerSound: true });
                  updatePomodoroConfig({ sound: v });
                }}
              />
              <ToggleRow
                label="Notifications"
                desc="Browser notification at phase end"
                checked={pomodoroConfig.notifications}
                onChange={(v) => updatePomodoroConfig({ notifications: v })}
              />
            </div>

            <div className="rounded-xl border border-line bg-surface p-3.5">
              <div className="grid sm:grid-cols-[minmax(0,1fr)_auto] gap-2.5 sm:items-end">
                <Field
                  label="Focus task (optional)"
                  htmlFor="pomo-task"
                  hint={
                    pomoTask
                      ? `Focus sessions will be linked to “${pomoTask.title}”.`
                      : "Without a task, focus sessions are saved under the “Pomodoro” subject."
                  }
                >
                  <select
                    id="pomo-task"
                    className="input"
                    value={pomoTask ? pomoTask.id : ""}
                    onChange={(e) => setPomoTaskId(e.target.value)}
                    disabled={active}
                  >
                    <option value="">No specific task</option>
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.subject} › {t.chapter} › {t.title}
                        {t.status === "completed" ? " (done)" : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                <Btn
                  variant="primary"
                  icon="hourglass"
                  className="h-11"
                  disabled={active}
                  title={active ? "Finish or cancel the current timer first" : "Start a focus phase"}
                  onClick={() => startPomodoro(pomoTask?.id)}
                >
                  Start focus · {fmtDur(pomodoroConfig.focusMs)}
                </Btn>
              </div>
              <p className="mt-2.5 text-[11.5px] text-mut leading-snug">
                {active
                  ? "A timer is already running — finish or cancel it before starting a Pomodoro."
                  : `Focus ${fmtDur(pomodoroConfig.focusMs)} → short break ${fmtDur(pomodoroConfig.shortBreakMs)} → next focus cycle; long break ${fmtDur(pomodoroConfig.longBreakMs)} after every ${pomodoroConfig.cyclesBeforeLong} focus cycles.`}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-raise/60 px-3.5 py-3">
                <p className="tick-label">Focus today</p>
                <p className="mt-1.5 font-mono font-extrabold text-[19px] tabular leading-none">
                  {pomodoroStatsToday.focusSessions}
                </p>
                <p className="text-[11px] text-mut mt-1">{fmtDur(pomodoroStatsToday.focusMs)} study</p>
              </div>
              <div className="rounded-xl bg-raise/60 px-3.5 py-3">
                <p className="tick-label">Breaks today</p>
                <p className="mt-1.5 font-mono font-extrabold text-[19px] tabular leading-none">
                  {pomodoroStatsToday.breaks}
                </p>
                <p className="text-[11px] text-mut mt-1">{fmtDur(pomodoroStatsToday.breakMs)} rested</p>
              </div>
            </div>

            <div>
              <p className="tick-label mb-2">Recent phases</p>
              {pomodoroLogs.length === 0 ? (
                <p className="text-[12.5px] text-mut">
                  No Pomodoro phases logged yet. Completed focus and break phases will appear here.
                </p>
              ) : (
                <ul className="space-y-1.5 max-h-[230px] overflow-y-auto pr-1">
                  {[...pomodoroLogs]
                    .slice(-8)
                    .reverse()
                    .map((l) => {
                      const col = PHASE_COLOR[l.phase];
                      return (
                        <li key={l.id} className="flex items-center gap-2.5 rounded-lg border border-line px-3 py-2">
                          <span className="h-2 w-2 rounded-full shrink-0" style={{ background: col.text }} />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12.5px] font-semibold truncate">
                              {phaseLabel(l.phase)} <span className="text-mut font-normal">· cycle {l.cycle}</span>
                            </p>
                            <p className="font-mono text-[10.5px] text-mut">
                              {fmtTime(l.startedAt)} · {fmtDate(l.startedAt)}
                            </p>
                          </div>
                          <span className="font-mono text-[12px] font-bold tabular shrink-0">{fmtDur(l.durationMs)}</span>
                        </li>
                      );
                    })}
                </ul>
              )}
            </div>

            <p className="text-[11.5px] text-mut flex items-start gap-1.5">
              <I n="info" className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              Phases use wall-clock timestamps, so refresh, sleep or crossing midnight never changes their true length.
              Breaks are never saved as study sessions.
            </p>
          </div>
        </div>
      </section>

      <Confirm
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={app.cancelTimer}
        title="Cancel this session?"
        body={
          <>
            The elapsed time ({activeTimer ? fmtDurLong(getElapsed(activeTimer, Date.now())) : "0 seconds"}) will be{" "}
            <strong className="text-ink">discarded</strong> and nothing will be written to History.
          </>
        }
        confirmLabel="Cancel session"
      />

    </div>
  );
}
