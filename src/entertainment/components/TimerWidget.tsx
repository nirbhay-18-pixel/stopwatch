import { useState } from "react";
import { Btn, I } from "../../components/ui";
import { Confirm } from "./EntModal";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import type { EntertainmentTimerState } from "../types";
import { fmtEntDate, fmtEntDateTime, fmtEntDur, getEntElapsed, getEntPausedMs } from "../utils";

const LCD = "#9ef0d2";
const LCD_PAUSED = "#eec27a";
const LCD_DANGER = "#ff9d8b";
const LCD_DIM = "#5b8a74";

const pad2 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

export function EntClockDigits({
  ms,
  running,
  color = LCD,
}: {
  ms: number;
  running: boolean;
  color?: string;
}) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return (
    <div
      role="timer"
      aria-label={fmtEntDur(ms)}
      className={`font-mono font-extrabold tabular leading-none tracking-[-0.03em] text-[48px] sm:text-[68px] flex items-baseline justify-center ${
        running ? "lcd-run" : ""
      }`}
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

export function TimerWidget({
  targetKey,
  title,
  subtitle,
  badgeLabel = "MEDIA",
  onStart,
  completeLabel = "Complete",
  showComplete = true,
  previousElapsedMs = 0,
  targetDurationMs,
}: {
  targetKey: string;
  title: string;
  subtitle?: string;
  badgeLabel?: string;
  onStart: () => void | Promise<void>;
  completeLabel?: string;
  showComplete?: boolean;
  previousElapsedMs?: number;
  targetDurationMs?: number;
}) {
  const { timers, laps, settings, pauseTimer, resumeTimer, stopTimer, resetTimer, recordLap } =
    useEntertainment();
  const timer: EntertainmentTimerState | undefined = timers[targetKey];
  const now = useEntNow(timer?.status === "running", 250);
  const [confirmReset, setConfirmReset] = useState(false);

  const sessionElapsed = timer ? getEntElapsed(timer, now) : 0;
  const pausedMs = timer ? getEntPausedMs(timer, now) : 0;
  const isRunning = timer?.status === "running";
  const isPaused = timer?.status === "paused";
  const isCountdown = timer?.timerMode === "countdown" && Boolean(timer.countdownMs);
  const displayMs = isCountdown
    ? Math.max(0, (timer?.countdownMs ?? 0) - sessionElapsed)
    : sessionElapsed;
  const lowTime = isCountdown && displayMs > 0 && displayMs <= 60_000;
  const digitColor = !timer ? LCD : isPaused ? LCD_PAUSED : lowTime ? LCD_DANGER : LCD;
  const totalWithPrevious = previousElapsedMs + (timer?.continuesSessionId ? Math.max(0, sessionElapsed - (timer.previousSegmentsMs ?? 0)) : sessionElapsed);

  const sessionLaps = timer
    ? laps.filter((l) => l.sessionId === timer.sessionId).sort((a, b) => b.lapNumber - a.lapNumber)
    : [];

  const handleReset = () => {
    if (settings.confirmResetTimer) {
      setConfirmReset(true);
    } else {
      void resetTimer(targetKey);
    }
  };

  return (
    <div className="card overflow-hidden">
      {/* Exact Field-Instrument LCD Display matching main Timer */}
      <div className="p-4 sm:p-5 pb-0">
        <div
          className="rounded-xl border px-5 py-6 relative overflow-hidden"
          style={{
            background: "radial-gradient(120% 100% at 50% 0%, #10261d 0%, #07120e 70%, #040a08 100%)",
            borderColor: "rgb(var(--screenline))",
          }}
        >
          {/* Top bar */}
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-[0.16em]">
            <span
              className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5"
              style={{
                color: "#f0b46a",
                borderColor: "rgba(233,163,82,0.35)",
                background: "rgba(233,163,82,0.12)",
              }}
            >
              <I n={badgeLabel === "SERIES" ? "tv" : "film"} className="h-3 w-3" />
              {badgeLabel}
            </span>
            <span className="font-mono flex items-center gap-1.5" style={{ color: LCD_DIM }}>
              <span
                className={`h-2 w-2 rounded-full ${
                  isRunning ? "pulse-dot" : ""
                }`}
                style={{
                  background: isRunning ? LCD : isPaused ? LCD_PAUSED : LCD_DIM,
                }}
              />
              {isRunning
                ? `LIVE · ${isCountdown ? "COUNTDOWN" : "STOPWATCH"}`
                : isPaused
                  ? "PAUSED · SAVED"
                  : `READY · ${isCountdown ? "COUNTDOWN" : "STOPWATCH"}`}
            </span>
          </div>

          {/* Title & continued badge */}
          <div className="mt-4 text-center">
            {timer?.continuesSessionId && (
              <span
                className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.14em] mb-1"
                style={{ color: "#7fd8c6" }}
              >
                <I n="rotate" className="h-3 w-3" />
                Continued session
              </span>
            )}
            <p className="text-[13.5px] font-semibold truncate px-2" style={{ color: "#c8e9da" }}>
              {title}
              {subtitle && <span style={{ color: LCD_DIM }}> · {subtitle}</span>}
            </p>
          </div>

          {/* Big LCD Digits */}
          <div className="mt-4 sm:mt-5">
            <EntClockDigits ms={displayMs} running={Boolean(isRunning)} color={digitColor} />
          </div>

          {/* Countdown or target progress bar */}
          {(isCountdown || (targetDurationMs && targetDurationMs > 0)) && (
            <div className="mt-4 max-w-md mx-auto">
              <div
                className="h-1.5 rounded-full overflow-hidden"
                style={{ background: "rgba(158,240,210,0.12)" }}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-300 ease-linear"
                  style={{
                    width: `${
                      isCountdown && timer?.countdownMs
                        ? Math.min(100, (displayMs / timer.countdownMs) * 100)
                        : targetDurationMs
                          ? Math.min(100, (totalWithPrevious / targetDurationMs) * 100)
                          : 0
                    }%`,
                    background: lowTime ? LCD_DANGER : LCD,
                  }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] font-mono" style={{ color: LCD_DIM }}>
                <span>
                  {isCountdown && timer?.countdownMs
                    ? `${Math.round((displayMs / timer.countdownMs) * 100)}% left`
                    : `${Math.min(100, Math.round((totalWithPrevious / (targetDurationMs ?? 1)) * 100))}% of ${fmtEntDur(targetDurationMs ?? 0)}`}
                </span>
                {previousElapsedMs > 0 && <span>Total: {fmtEntDur(totalWithPrevious)}</span>}
              </div>
            </div>
          )}

          {/* Bottom info line */}
          <div
            className="mt-5 pt-3.5 border-t flex items-center justify-between gap-2 flex-wrap"
            style={{ borderColor: "rgba(158,240,210,0.12)" }}
          >
            <p className="text-[11.5px] font-mono" style={{ color: LCD_DIM }}>
              {timer
                ? `Started ${fmtEntDateTime(timer.startedAt)}`
                : "Session starts on press — exact to the second"}
            </p>
            {pausedMs >= 1000 && (
              <span
                className="text-[11px] font-mono rounded px-2 py-0.5"
                style={{ color: LCD_PAUSED, background: "rgba(238,194,122,0.1)" }}
              >
                paused {fmtEntDur(pausedMs)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Live Laps */}
      {timer && sessionLaps.length > 0 && (
        <div className="mx-4 sm:mx-5 mt-3 rounded-lg border border-line bg-raise/30 divide-y divide-line max-h-36 overflow-y-auto">
          {sessionLaps.map((l) => (
            <div key={l.id} className="px-3 py-1.5 flex items-center justify-between text-[12px] font-mono">
              <span className="font-bold text-mut">Lap #{l.lapNumber}</span>
              <span className="text-pine font-bold tabular">+{fmtEntDur(l.lapDurationMs)}</span>
              <span className="text-mut tabular">{fmtEntDur(l.totalElapsedMs)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Controls matching main Timer */}
      <div className="p-4 sm:p-5 space-y-2.5">
        {!timer ? (
          <Btn variant="primary" size="lg" icon="play" className="w-full" onClick={onStart}>
            Start watching
          </Btn>
        ) : isRunning ? (
          <>
            <Btn
              variant="primary"
              size="lg"
              icon="stop"
              className="w-full"
              onClick={() => stopTimer(targetKey, { complete: false })}
            >
              Stop & Save
            </Btn>
            <button
              type="button"
              onClick={() => recordLap(targetKey)}
              className="btn w-full h-[46px] px-5 text-[14px] rounded-xl border border-pine/45 bg-pine/8 text-pine hover:bg-pine/14"
            >
              <I n="flag" className="h-[17px] w-[17px]" />
              Lap
              {sessionLaps.length > 0 && (
                <span className="font-mono text-[12px] font-bold rounded px-1.5 py-0.5 bg-pine/15">
                  #{sessionLaps.length + 1}
                </span>
              )}
            </button>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <Btn variant="soft" size="md" icon="pause" onClick={() => pauseTimer(targetKey)}>
                Pause
              </Btn>
              {showComplete && (
                <Btn
                  variant="outline"
                  size="md"
                  icon="check"
                  onClick={() => stopTimer(targetKey, { complete: true })}
                >
                  {completeLabel}
                </Btn>
              )}
              <Btn variant="dangersoft" size="md" icon="x" onClick={handleReset}>
                Reset
              </Btn>
            </div>
          </>
        ) : (
          <>
            <Btn variant="primary" size="lg" icon="play" className="w-full" onClick={() => resumeTimer(targetKey)}>
              Resume
            </Btn>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <Btn
                variant="outline"
                size="md"
                icon="stop"
                onClick={() => stopTimer(targetKey, { complete: false })}
              >
                Stop & Save
              </Btn>
              {showComplete && (
                <Btn
                  variant="soft"
                  size="md"
                  icon="check"
                  onClick={() => stopTimer(targetKey, { complete: true })}
                >
                  {completeLabel}
                </Btn>
              )}
              <Btn variant="dangersoft" size="md" icon="x" onClick={handleReset}>
                Reset
              </Btn>
            </div>
          </>
        )}

        <p className="pt-1 flex items-center justify-center gap-1.5 text-[11.5px] text-mut text-center">
          <I n="database" className="h-3.5 w-3.5 shrink-0" />
          Anchored to your device clock — stays exact through refreshes, tab switches and sleep.
        </p>

        {timer && timer.pauseTimestamps.length > 0 && (
          <p className="text-[11px] text-mut text-center font-mono">
            {timer.pauseTimestamps.length} pause{timer.pauseTimestamps.length === 1 ? "" : "s"} logged · Started{" "}
            {fmtEntDate(timer.startedAt)}
          </p>
        )}
      </div>

      <Confirm
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => resetTimer(targetKey)}
        title="Reset active watch timer?"
        confirmLabel="Reset timer"
        body={
          <p>
            This discards the current un-saved session ({fmtEntDur(sessionElapsed)}) for{" "}
            <strong className="text-ink">{title}</strong>. Previous completed sessions remain untouched.
          </p>
        }
      />
    </div>
  );
}
