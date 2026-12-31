/* Shared goal / streak / recovery presentation primitives. */
import { useState, type ReactNode } from "react";
import { useApp } from "../state/AppContext";
import { I } from "./ui";
import { fmtGoalDuration, type GoalDayStatus } from "../lib/goals";
import { fmtDate } from "../lib/core";

const DISMISSED_WARNING_KEY = "tempo.dismissedWarning.v1";

function readDismissedWarning(): string | null {
  try {
    return localStorage.getItem(DISMISSED_WARNING_KEY);
  } catch {
    return null;
  }
}

function saveDismissedWarning(key: string): void {
  try {
    localStorage.setItem(DISMISSED_WARNING_KEY, key);
  } catch {
    /* ignore */
  }
}

export const STATUS_META: Record<GoalDayStatus, { label: string; cls: string; dot: string }> = {
  complete: { label: "Goal met", cls: "text-pine bg-pine/12 border-pine/30", dot: "bg-pine" },
  recovered: { label: "Recovered", cls: "text-other bg-other/12 border-other/30", dot: "bg-other" },
  partial: { label: "Partial", cls: "text-study bg-study/12 border-study/30", dot: "bg-study" },
  missed: { label: "Missed", cls: "text-danger bg-danger/10 border-danger/30", dot: "bg-danger" },
  pending: { label: "In progress", cls: "text-mut bg-raise border-line", dot: "bg-mut" },
  rest: { label: "Rest day", cls: "text-mut bg-raise border-line", dot: "bg-line" },
};

export function StatusBadge({
  status,
  label,
  className = "",
}: {
  status: GoalDayStatus;
  label?: string;
  className?: string;
}) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] whitespace-nowrap ${meta.cls} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {label ?? meta.label}
    </span>
  );
}

export function GoalRing({
  percent,
  size = 148,
  stroke = 11,
  color = "rgb(var(--pine))",
  track = "rgb(var(--line))",
  children,
  ariaLabel,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
  ariaLabel: string;
}) {
  const pct = Math.min(1, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - pct);
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.6s cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

export function MeterBar({
  value,
  color = "bg-pine",
  height = "h-2",
  className = "",
}: {
  value: number;
  color?: string;
  height?: string;
  className?: string;
}) {
  const pct = Math.min(100, Math.max(0, value * 100));
  return (
    <div className={`${height} rounded-full bg-raise overflow-hidden ${className}`}>
      <div
        className={`h-full rounded-full ${color} transition-[width] duration-500`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/**
 * Recovery / streak warning strip. Renders nothing when everything is on track.
 * Shown on the Dashboard and Garden so the single source of truth is visible
 * wherever growth or streaks are displayed.
 */
export function RecoveryNotice({ compact = false }: { compact?: boolean }) {
  const { goalTimeline } = useApp();
  const { recovery, streak, warning, today, week } = goalTimeline;
  const [dismissedKey, setDismissedKey] = useState<string | null>(() => readDismissedWarning());

  const blocks: ReactNode[] = [];
  const warningVisible = Boolean(warning && !compact && dismissedKey !== warning.key);

  if (recovery.pendingDays.length > 0) {
    const first = recovery.pendingDays[0];
    const dueToday = recovery.recoveryDaysRemaining === 0;
    const suggestedToday = week.activeDaysRemaining > 0 ? week.cappedDailyMs : 0;
    blocks.push(
      <div
        key="pending"
        className="rounded-xl border border-study/35 bg-study/8 p-3.5 flex items-start gap-3"
        role="status"
      >
        <span className="h-9 w-9 rounded-lg bg-study/15 text-study grid place-items-center shrink-0">
          <I n="flame" className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-[13.5px] leading-tight">
            {recovery.pendingDays.length} day{recovery.pendingDays.length === 1 ? "" : "s"} awaiting recovery ·{" "}
            {fmtGoalDuration(recovery.pendingDeficitMs)} behind
          </p>
          <p className="text-[12.5px] text-mut mt-1 leading-snug">
            {suggestedToday > 0 ? (
              <>
                Aim for up to <strong className="text-ink">{fmtGoalDuration(suggestedToday)}</strong> today
                {!week.attainable && " (your daily cap)"}.{" "}
              </>
            ) : (
              <>No active study days left this week. </>
            )}
            Finish above your daily requirement to recover {first.dayKey === today.dayKey ? "today" : fmtDate(first.dayStart)} —
            your streak is frozen and garden growth is paused until the deficit is cleared.{" "}
            {dueToday
              ? "The grace window closes today."
              : `${recovery.recoveryDaysRemaining} day${recovery.recoveryDaysRemaining === 1 ? "" : "s"} left (until ${fmtDate(
                  recovery.nextDeadline,
                )}).`}
          </p>
        </div>
      </div>,
    );
  } else if (streak.frozen) {
    blocks.push(
      <div key="frozen" className="rounded-xl border border-study/35 bg-study/8 p-3.5 flex items-start gap-3" role="status">
        <span className="h-9 w-9 rounded-lg bg-study/15 text-study grid place-items-center shrink-0">
          <I n="flame" className="h-[18px] w-[18px]" />
        </span>
        <p className="text-[13px] leading-snug">
          Your streak is frozen while a missed day awaits recovery. Clear the deficit to unlock it.
        </p>
      </div>,
    );
  }

  if (warning && warningVisible) {
    blocks.push(
      <div
        key={warning.key}
        className={`rounded-xl border p-3.5 flex items-start gap-3 ${
          warning.level === "high" ? "border-danger/35 bg-danger/6" : "border-study/35 bg-study/6"
        }`}
        role="alert"
      >
        <span
          className={`h-9 w-9 rounded-lg grid place-items-center shrink-0 ${
            warning.level === "high" ? "bg-danger/12 text-danger" : "bg-study/15 text-study"
          }`}
        >
          <I n="alert" className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-[13.5px] leading-tight">{warning.title}</p>
          <p className="text-[12.5px] text-mut mt-1 leading-snug">{warning.body}</p>
          {!week.attainable && (
            <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11.5px]">
              <div className="rounded-lg bg-surface/80 border border-line px-2.5 py-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-mut">Weekly goal</span>
                <strong className="font-mono text-ink">{fmtGoalDuration(week.targetMs)}</strong>
              </div>
              <div className="rounded-lg bg-surface/80 border border-line px-2.5 py-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-mut">Remaining time</span>
                <strong className="font-mono text-ink">{fmtGoalDuration(week.remainingMs)}</strong>
              </div>
              <div className="rounded-lg bg-surface/80 border border-line px-2.5 py-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-mut">Max achievable</span>
                <strong className="font-mono text-ink">{fmtGoalDuration(week.remainingAchievableMs)}</strong>
              </div>
              <div className="rounded-lg bg-surface/80 border border-line px-2.5 py-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-mut">Daily cap</span>
                <strong className="font-mono text-ink">{fmtGoalDuration(week.dailyCapMs)}</strong>
              </div>
            </div>
          )}
          {warning.suggestedAction && (
            <p className="mt-2 text-[12px] text-ink font-semibold">
              Suggested action: <span className="font-normal text-mut">{warning.suggestedAction}</span>
            </p>
          )}
        </div>
        <button
          type="button"
          className="icon-btn h-8 w-8 shrink-0 -mr-1 -mt-1"
          onClick={() => {
            saveDismissedWarning(warning.key);
            setDismissedKey(warning.key);
          }}
          aria-label="Dismiss warning for this week"
          title="Dismiss until status changes"
        >
          <I n="x" className="h-4 w-4" />
        </button>
      </div>,
    );
  }

  if (blocks.length === 0) return null;
  return <div className="space-y-2.5">{blocks}</div>;
}
