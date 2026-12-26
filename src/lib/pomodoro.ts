/* ---------------------------------------------------------------------------
   Pomodoro engine — presets, phase transitions and daily statistics.
   Focus phases become normal study sessions (so the goal engine counts them);
   breaks are logged separately and never count as study time.
   --------------------------------------------------------------------------- */

import { dayKey, type Session } from "./core";

export interface PomodoroConfig {
  focusMs: number;
  shortBreakMs: number;
  longBreakMs: number;
  /** Focus cycles before a long break. */
  cyclesBeforeLong: number;
  autoStart: boolean;
  sound: boolean;
  notifications: boolean;
}

export const MINUTE = 60_000;

export const DEFAULT_POMODORO_CONFIG: PomodoroConfig = {
  focusMs: 25 * MINUTE,
  shortBreakMs: 5 * MINUTE,
  longBreakMs: 15 * MINUTE,
  cyclesBeforeLong: 4,
  autoStart: true,
  sound: true,
  notifications: false,
};

export interface PomodoroPreset {
  id: "classic" | "extended" | "deep" | "custom";
  label: string;
  description: string;
  focusMs: number;
  shortBreakMs: number;
  longBreakMs: number;
  cyclesBeforeLong: number;
}

export const POMODORO_PRESETS: PomodoroPreset[] = [
  {
    id: "classic",
    label: "Classic",
    description: "25 focus / 5 break · 4 cycles",
    focusMs: 25 * MINUTE,
    shortBreakMs: 5 * MINUTE,
    longBreakMs: 15 * MINUTE,
    cyclesBeforeLong: 4,
  },
  {
    id: "extended",
    label: "Extended",
    description: "50 focus / 10 break · 3 cycles",
    focusMs: 50 * MINUTE,
    shortBreakMs: 10 * MINUTE,
    longBreakMs: 25 * MINUTE,
    cyclesBeforeLong: 3,
  },
  {
    id: "deep",
    label: "Deep Work",
    description: "90 focus / 15 break · 2 cycles",
    focusMs: 90 * MINUTE,
    shortBreakMs: 15 * MINUTE,
    longBreakMs: 30 * MINUTE,
    cyclesBeforeLong: 2,
  },
];

const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));

export function normalizePomodoroConfig(input: Partial<PomodoroConfig> | null | undefined): PomodoroConfig {
  const raw = input ?? {};
  return {
    focusMs: clamp(Number(raw.focusMs ?? DEFAULT_POMODORO_CONFIG.focusMs), 1 * MINUTE, 180 * MINUTE),
    shortBreakMs: clamp(Number(raw.shortBreakMs ?? DEFAULT_POMODORO_CONFIG.shortBreakMs), 1 * MINUTE, 60 * MINUTE),
    longBreakMs: clamp(Number(raw.longBreakMs ?? DEFAULT_POMODORO_CONFIG.longBreakMs), 1 * MINUTE, 120 * MINUTE),
    cyclesBeforeLong: Math.round(clamp(Number(raw.cyclesBeforeLong ?? DEFAULT_POMODORO_CONFIG.cyclesBeforeLong), 2, 12)),
    autoStart: raw.autoStart !== false,
    sound: raw.sound !== false,
    notifications: Boolean(raw.notifications),
  };
}

export function presetForConfig(config: PomodoroConfig): PomodoroPreset["id"] {
  for (const preset of POMODORO_PRESETS) {
    if (
      preset.focusMs === config.focusMs &&
      preset.shortBreakMs === config.shortBreakMs &&
      preset.longBreakMs === config.longBreakMs &&
      preset.cyclesBeforeLong === config.cyclesBeforeLong
    ) {
      return preset.id;
    }
  }
  return "custom";
}

export function configFromPreset(preset: PomodoroPreset, base: PomodoroConfig): PomodoroConfig {
  return normalizePomodoroConfig({
    ...base,
    focusMs: preset.focusMs,
    shortBreakMs: preset.shortBreakMs,
    longBreakMs: preset.longBreakMs,
    cyclesBeforeLong: preset.cyclesBeforeLong,
  });
}

export type PomodoroPhase = "focus" | "short" | "long";

export interface NextPhase {
  phase: PomodoroPhase;
  durationMs: number;
  /** Focus cycle that the next focus phase will be (unchanged for breaks). */
  cycle: number;
}

/**
 * Given a completed phase and its 1-based focus cycle, decide what comes next.
 * Break completion always advances to the next focus cycle.
 */
export function nextPomodoroPhase(
  config: PomodoroConfig,
  completedPhase: PomodoroPhase,
  completedCycle: number,
): NextPhase {
  if (completedPhase === "focus") {
    const long = completedCycle % config.cyclesBeforeLong === 0;
    return {
      phase: long ? "long" : "short",
      durationMs: long ? config.longBreakMs : config.shortBreakMs,
      cycle: completedCycle,
    };
  }
  return {
    phase: "focus",
    durationMs: config.focusMs,
    cycle: completedCycle + 1,
  };
}

export function phaseLabel(phase: PomodoroPhase): string {
  if (phase === "focus") return "Focus";
  if (phase === "long") return "Long break";
  return "Short break";
}

export function phaseDuration(config: PomodoroConfig, phase: PomodoroPhase): number {
  if (phase === "focus") return config.focusMs;
  if (phase === "long") return config.longBreakMs;
  return config.shortBreakMs;
}

export interface PomodoroLog {
  id: string;
  phase: PomodoroPhase;
  cycle: number;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  taskId?: string;
}

export interface PomodoroStats {
  focusSessions: number;
  focusMs: number;
  breaks: number;
  breakMs: number;
  cycles: number;
}

export function pomodoroStats(
  sessions: Session[],
  logs: PomodoroLog[],
  from: number,
  to: number,
): PomodoroStats {
  const focusSessions = sessions.filter(
    (s) => s.pomodoro && s.mode === "study" && s.startedAt >= from && s.startedAt < to,
  );
  const focusMs = focusSessions.reduce((sum, s) => sum + s.duration, 0);
  const dayLogs = logs.filter((l) => l.startedAt >= from && l.startedAt < to);
  const breaks = dayLogs.filter((l) => l.phase !== "focus");
  const breakMs = breaks.reduce((sum, l) => sum + l.durationMs, 0);
  return {
    focusSessions: focusSessions.length,
    focusMs,
    breaks: breaks.length,
    breakMs,
    cycles: focusSessions.length,
  };
}

export function pomodoroStatsForDay(sessions: Session[], logs: PomodoroLog[], now = Date.now()): PomodoroStats {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const start = d.getTime();
  const end = start + 86_400_000;
  return pomodoroStats(sessions, logs, start, end);
}

export function recentPomodoroDays(
  sessions: Session[],
  logs: PomodoroLog[],
  days: number,
  now = Date.now(),
): Array<{ key: string; stats: PomodoroStats }> {
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  const out: Array<{ key: string; stats: PomodoroStats }> = [];
  for (let i = days - 1; i >= 0; i--) {
    const start = base.getTime() - i * 86_400_000;
    const end = start + 86_400_000;
    out.push({ key: dayKey(start), stats: pomodoroStats(sessions, logs, start, end) });
  }
  return out;
}
