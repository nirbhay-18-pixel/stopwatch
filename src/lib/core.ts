/* ---------------------------------------------------------------------------
   MyTimer — core domain: types, exact timestamp math, formatting, backup/CSV.
   All durations are derived from Date.now() timestamps — never from counters.
--------------------------------------------------------------------------- */

export type Mode = "study" | "other";
export type TimerType = "stopwatch" | "countdown";
export type TimerStatus = "running" | "paused";

export interface Lap {
  lapNumber: number; // 1-based, in recording order
  timestamp: number; // epoch ms — exact instant the lap was taken
  lapDuration: number; // active ms since the previous lap (first lap: since session start)
  totalElapsed: number; // total active elapsed ms at the moment of the lap
  remaining?: number; // countdown only: ms still on the countdown when the lap was taken
}

export interface Segment {
  startedAt: number; // epoch ms — when this segment started
  endedAt: number | null; // epoch ms — when this segment ended (null if still running)
  duration: number; // active ms in this segment (excludes paused time)
  pausedMs: number; // paused ms in this segment
}

export interface Session {
  id: string;
  mode: Mode;
  category: string; // subject (study) or category (other)
  topic: string;
  task: string;
  timerType: TimerType;
  startedAt: number; // epoch ms, exact — first segment start
  endedAt: number; // epoch ms, exact — last segment end
  duration: number; // active ms (excludes paused time) — sum of all segment durations
  pausedMs: number; // total paused ms within the session — sum of all segment pausedMs
  laps?: Lap[]; // subdivisions of `duration` — never extra time
  segments?: Segment[]; // start/pause periods — for backward compat, treat as single segment if missing
  createdAt: number;
  /** Optional link to a Task Manager task. Additive & backward compatible. */
  taskId?: string;
  /** True when this session was produced by a Pomodoro focus phase. */
  pomodoro?: boolean;
  /** Phase marker for forward compatibility (focus sessions only are saved). */
  pomodoroPhase?: "focus";
  /** Last local edit time (epoch ms) — used by cloud sync conflict resolution. */
  updatedAt?: number;
}

/** Laps for a session; old sessions saved before laps existed safely resolve to []. */
export const lapsOf = (s: Session): Lap[] => (Array.isArray(s.laps) ? s.laps : []);

/** Segments for a session; old sessions without segments are treated as having one segment. */
export const segmentsOf = (s: Session): Segment[] => {
  if (Array.isArray(s.segments) && s.segments.length > 0) return s.segments;
  // Backward compat: synthesize a single segment from the session's top-level fields
  return [
    {
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      duration: s.duration,
      pausedMs: s.pausedMs,
    },
  ];
};

export interface Category {
  id: string;
  mode: Mode;
  name: string;
  description?: string;
  isCustom: boolean;
  createdAt: number;
}

export interface PomodoroPhaseMeta {
  phase: "focus" | "short" | "long";
  /** 1-based focus cycle inside the current set. */
  cycle: number;
  taskId?: string;
}

export interface ActiveTimer {
  mode: Mode;
  category: string;
  topic: string;
  task: string;
  timerType: TimerType;
  startedAt: number; // first Start press
  resumeAt: number | null; // set while running (last resume)
  accumulatedMs: number; // active time banked before the current run segment
  pausedAt: number | null;
  countdownMs: number; // 0 for stopwatch
  status: TimerStatus;
  laps: Lap[]; // recorded this session; persisted on every change so refresh never loses them
  continuesSessionId?: string; // if set, Stop&Save updates this existing session instead of creating a new one
  /** Additive: set when the timer is driven by the Pomodoro engine. */
  pomodoro?: PomodoroPhaseMeta;
  /** Additive: task this timer is focused on. */
  taskId?: string;
}

export interface Settings {
  theme: "light" | "dark" | "system";
  defaultTimerType: TimerType;
  defaultMode: Mode;
  /** Master switch for the completion chime (countdown + Pomodoro). */
  timerSound: boolean;
}

export const SETTINGS_KEY = "tempo.settings.v1";
export const VIEW_KEY = "tempo.view.v1";

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  defaultTimerType: "stopwatch",
  defaultMode: "study",
  timerSound: true,
};

export const MODE_LABEL: Record<Mode, string> = { study: "Study", other: "Other" };

export const DEFAULT_CATEGORIES: Array<Omit<Category, "id" | "createdAt">> = [
  { mode: "study", name: "Physics", isCustom: false },
  { mode: "study", name: "Mathematics", isCustom: false },
  { mode: "study", name: "Chemistry", isCustom: false },
  { mode: "study", name: "Biology", isCustom: false },
  { mode: "study", name: "Computer Science", isCustom: false },
  { mode: "study", name: "English", isCustom: false },
  { mode: "study", name: "Other", isCustom: false },
  { mode: "other", name: "Coding", isCustom: false },
  { mode: "other", name: "Reading", isCustom: false },
  { mode: "other", name: "Exercise", isCustom: false },
  { mode: "other", name: "Project", isCustom: false },
  { mode: "other", name: "Gaming", isCustom: false },
  { mode: "other", name: "Entertainment", isCustom: false },
  { mode: "other", name: "Personal", isCustom: false },
  { mode: "other", name: "Other", isCustom: false },
];

/* ------------------------------- ids ------------------------------------ */
export function uid(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ------------------------- timestamp math ------------------------------- */
/** Active elapsed ms for a timer at a given wall-clock instant. */
export function getElapsed(t: ActiveTimer, now: number): number {
  const running = t.status === "running" && t.resumeAt != null ? now - t.resumeAt : 0;
  return Math.max(0, t.accumulatedMs + running);
}

export interface HMS {
  h: number;
  m: number;
  s: number;
}
export function msToHMS(ms: number): HMS {
  const total = Math.max(0, Math.floor(ms / 1000));
  return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

export const pad2 = (n: number): string => String(Math.max(0, Math.floor(n))).padStart(2, "0");

/* ----------------------------- formatting -------------------------------- */
/** 00:00:00 style clock. */
export function fmtClock(ms: number): string {
  const { h, m, s } = msToHMS(ms);
  return `${pad2(Math.min(h, 99))}:${pad2(m)}:${pad2(s)}`;
}

/** Compact duration: 3h 42m · 18m 35s · 42s */
export function fmtDur(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const { h, m, s } = msToHMS(ms);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Long duration: 18 minutes 35 seconds */
export function fmtDurLong(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const { h, m, s } = msToHMS(ms);
  const parts: string[] = [];
  if (h > 0) parts.push(`${h} hour${h === 1 ? "" : "s"}`);
  if (m > 0) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (s > 0 || parts.length === 0) parts.push(`${s} second${s === 1 ? "" : "s"}`);
  return parts.join(" ");
}

/** 5:34:12 PM — seconds preserved, user's local timezone. */
export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** 03 Sep 2026 */
export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" });
}

/** 03 September 2026 */
export function fmtDateLong(ts: number): string {
  return new Date(ts).toLocaleDateString([], { day: "2-digit", month: "long", year: "numeric" });
}

/** Wed */
export function fmtDayShort(ts: number): string {
  return new Date(ts).toLocaleDateString([], { weekday: "short" });
}

/* --------------------------- date boundaries ------------------------------ */
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function startOfWeek(ts: number): number {
  const d = new Date(startOfDay(ts));
  const weekday = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - weekday);
  return d.getTime();
}
export function startOfMonth(ts: number): number {
  const d = new Date(ts);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
/** Local midnight of the next calendar day (DST-safe). */
export function nextDayStart(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  return d.getTime();
}
/** Add whole calendar days in local time (DST-safe). */
export function addDays(ts: number, days: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}
/** Start-of-day for a YYYY-MM-DD key produced by dayKey(). */
export function dayStartFromKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
  return date.getTime();
}
/** 10h 40m — compact hours + minutes (used by goal displays). */
export function fmtHM(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const totalMin = Math.round(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}
/** "HH:MM" (24h) → ms. Returns null on invalid input. */
export function parseHM(value: string): number | null {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return null;
  return (h * 60 + m) * 60_000;
}
export function msToHMInput(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60_000));
  return `${pad2(Math.floor(totalMin / 60))}:${pad2(totalMin % 60)}`;
}
export const isToday = (ts: number, now: number): boolean => dayKey(ts) === dayKey(now);
export const isYesterday = (ts: number, now: number): boolean =>
  dayKey(ts) === dayKey(now - 86_400_000);

/* ---------------------- datetime-local (with seconds) --------------------- */
export function toLocalInput(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours(),
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
export function fromLocalInput(value: string): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

/* ------------------------------ validation -------------------------------- */
export function clampInt(v: string | number, min: number, max: number): number {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
export function cleanText(v: string): string {
  return v.replace(/\s+/g, " ").trim();
}

export function sessionMatches(s: Session, q: string): boolean {
  const hay = `${s.category} ${s.topic} ${s.task} ${s.mode} ${s.timerType}`.toLowerCase();
  return hay.includes(q);
}

/* ------------------------------- downloads -------------------------------- */
export function download(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function csvCell(v: string | number): string {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function sessionsToCSV(sessions: Session[]): string {
  const head = [
    "Session ID",
    "Mode",
    "Category",
    "Topic",
    "Task",
    "Timer Type",
    "Session Start (ISO)",
    "Session Stop (ISO)",
    "Session Start (local)",
    "Session Stop (local)",
    "Session Duration (seconds)",
    "Session Duration",
    "Paused (seconds)",
    "Lap Number",
    "Lap Date",
    "Lap Time",
    "Lap Duration (seconds)",
    "Lap Duration",
    "Lap Total (seconds)",
    "Lap Total",
    "Countdown Remaining (seconds)",
  ].join(",");

  /* One row per lap when a session has laps; one row with blank lap columns
     otherwise, so lap-less sessions still export correctly. */
  const rows: string[] = [];
  for (const s of sessions) {
    const base = [
      s.id,
      MODE_LABEL[s.mode],
      csvCell(s.category),
      csvCell(s.topic),
      csvCell(s.task),
      s.timerType === "countdown" ? "Countdown" : "Stopwatch",
      new Date(s.startedAt).toISOString(),
      new Date(s.endedAt).toISOString(),
      `${fmtDate(s.startedAt)} ${fmtTime(s.startedAt)}`,
      `${fmtDate(s.endedAt)} ${fmtTime(s.endedAt)}`,
      Math.round(s.duration / 1000),
      fmtDurLong(s.duration),
      Math.round(s.pausedMs / 1000),
    ];
    const laps = lapsOf(s);
    if (laps.length === 0) {
      rows.push([...base, "", "", "", "", "", "", ""].join(","));
    } else {
      for (const lap of laps) {
        rows.push(
          [
            ...base,
            lap.lapNumber,
            fmtDate(lap.timestamp),
            fmtTime(lap.timestamp),
            Math.round(lap.lapDuration / 1000),
            fmtDurLong(lap.lapDuration),
            Math.round(lap.totalElapsed / 1000),
            fmtDurLong(lap.totalElapsed),
            lap.remaining != null ? Math.round(lap.remaining / 1000) : "",
          ].join(","),
        );
      }
    }
  }
  return "\uFEFF" + [head, ...rows].join("\r\n");
}

export interface BackupPayload {
  app?: string;
  version?: number;
  exportedAt?: string;
  sessions: Session[];
  categories: Category[];
  settings?: Partial<Settings>;
  /** Additive platform data — sanitized by the feature modules on import. */
  tasks?: unknown[];
  garden?: unknown;
  goalConfig?: unknown;
  pomodoroConfig?: unknown;
  growthEvents?: unknown[];
}

/** Parse + sanitize an imported backup. Throws with a readable message. */
export function parseBackup(text: string): BackupPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  const obj = raw as Partial<BackupPayload>;
  if (!obj || !Array.isArray(obj.sessions) || !Array.isArray(obj.categories)) {
    throw new Error("This doesn't look like a MyTimer backup file.");
  }
  const now = Date.now();
  const sessions: Session[] = [];
  for (const r of obj.sessions as Array<Partial<Session>>) {
    if (!r || typeof r !== "object") continue;
    const startedAt = Number(r.startedAt);
    if (!Number.isFinite(startedAt) || startedAt <= 0) continue;
    let duration = Number(r.duration);
    if (!Number.isFinite(duration) || duration < 0) duration = 0;
    let endedAt = Number(r.endedAt);
    if (!Number.isFinite(endedAt) || endedAt < startedAt) endedAt = startedAt + duration;
    const mode: Mode = r.mode === "other" ? "other" : "study";
    const timerType: TimerType = r.timerType === "countdown" ? "countdown" : "stopwatch";
    const pausedMs = Number.isFinite(Number(r.pausedMs)) && Number(r.pausedMs) > 0 ? Number(r.pausedMs) : 0;
    /* Sanitize imported laps; tolerate backups made before laps existed. */
    const rawLaps = Array.isArray((r as { laps?: unknown }).laps)
      ? ((r as { laps: unknown[] }).laps)
      : [];
    const laps: Lap[] = [];
    for (const rl of rawLaps) {
      if (!rl || typeof rl !== "object") continue;
      const o = rl as Partial<Lap>;
      const ts = Number(o.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) continue;
      const ld = Number(o.lapDuration);
      const te = Number(o.totalElapsed);
      const rem = Number(o.remaining);
      laps.push({
        lapNumber: 0, // renumbered below, in timestamp order
        timestamp: ts,
        lapDuration: Number.isFinite(ld) && ld > 0 ? ld : 0,
        totalElapsed: Number.isFinite(te) && te > 0 ? te : 0,
        ...(Number.isFinite(rem) && rem >= 0 ? { remaining: rem } : {}),
      });
    }
    laps.sort((a, b) => a.timestamp - b.timestamp);
    laps.forEach((l, i) => {
      l.lapNumber = i + 1;
    });
    /* Preserve valid segments from backups so multi-segment history survives export/import. */
    const rawSegments = Array.isArray((r as { segments?: unknown }).segments)
      ? ((r as { segments: unknown[] }).segments)
      : [];
    const segments: Segment[] = [];
    for (const rs of rawSegments) {
      if (!rs || typeof rs !== "object") continue;
      const o = rs as Partial<Segment>;
      const sStart = Number(o.startedAt);
      const sDur = Number(o.duration);
      const sPaused = Number(o.pausedMs);
      if (!Number.isFinite(sStart) || sStart <= 0) continue;
      const safeDur = Number.isFinite(sDur) && sDur >= 0 ? sDur : 0;
      const safePaused = Number.isFinite(sPaused) && sPaused >= 0 ? sPaused : 0;
      const sEnd = o.endedAt == null ? null : Number(o.endedAt);
      segments.push({
        startedAt: sStart,
        endedAt: sEnd != null && Number.isFinite(sEnd) && sEnd >= sStart ? sEnd : sStart + safeDur + safePaused,
        duration: safeDur,
        pausedMs: safePaused,
      });
    }
    const updatedAtRaw = Number((r as { updatedAt?: unknown }).updatedAt);
    sessions.push({
      id: typeof r.id === "string" && r.id ? r.id : uid(),
      mode,
      category: cleanText(String(r.category ?? "")) || "Other",
      topic: cleanText(String(r.topic ?? "")),
      task: cleanText(String(r.task ?? "")),
      timerType,
      startedAt,
      endedAt,
      duration,
      pausedMs,
      ...(segments.length > 0 ? { segments } : {}),
      ...(laps.length > 0 ? { laps } : {}),
      ...(typeof r.taskId === "string" && r.taskId ? { taskId: r.taskId } : {}),
      ...(r.pomodoro === true ? { pomodoro: true, pomodoroPhase: "focus" as const } : {}),
      createdAt: Number.isFinite(Number(r.createdAt)) ? Number(r.createdAt) : now,
      ...(Number.isFinite(updatedAtRaw) && updatedAtRaw > 0 ? { updatedAt: updatedAtRaw } : {}),
    });
  }
  const categories: Category[] = [];
  const seen = new Set<string>();
  for (const c of obj.categories as Array<Partial<Category>>) {
    if (!c || typeof c !== "object") continue;
    const name = cleanText(String(c.name ?? ""));
    const mode: Mode = c.mode === "other" ? "other" : "study";
    if (!name) continue;
    const k = `${mode}:${name.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    categories.push({
      id: typeof c.id === "string" && c.id ? c.id : uid(),
      mode,
      name,
      description: c.description ? cleanText(String(c.description)) : undefined,
      isCustom: Boolean(c.isCustom),
      createdAt: Number.isFinite(Number(c.createdAt)) ? Number(c.createdAt) : now,
    });
  }
  return {
    sessions,
    categories,
    app: obj.app,
    version: obj.version,
    exportedAt: obj.exportedAt,
    ...(Array.isArray(obj.tasks) ? { tasks: obj.tasks } : {}),
    ...(obj.garden && typeof obj.garden === "object" ? { garden: obj.garden } : {}),
    ...(obj.goalConfig && typeof obj.goalConfig === "object" ? { goalConfig: obj.goalConfig } : {}),
    ...(obj.pomodoroConfig && typeof obj.pomodoroConfig === "object" ? { pomodoroConfig: obj.pomodoroConfig } : {}),
    ...(Array.isArray(obj.growthEvents) ? { growthEvents: obj.growthEvents } : {}),
  };
}

export const sessionFingerprint = (s: Session): string =>
  `${s.startedAt}|${s.endedAt}|${Math.round(s.duration)}|${s.category.toLowerCase()}`;
