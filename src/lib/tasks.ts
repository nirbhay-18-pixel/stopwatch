/* ---------------------------------------------------------------------------
   Task Manager domain — hierarchical study planning with an append-only
   activity timeline. Activity is never rewritten on edit; events are only
   appended. Focus time is derived from focus events (sessionId-deduplicated),
   so a session can never be counted twice.
   --------------------------------------------------------------------------- */

import { cleanText, fmtDur, uid, type Session } from "./core";

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "pending" | "scheduled" | "in_progress" | "paused" | "completed" | "overdue";

export type TaskActivityType =
  | "created"
  | "edited"
  | "scheduled"
  | "deadline"
  | "started"
  | "paused"
  | "resumed"
  | "cancelled"
  | "subtask_added"
  | "subtask_edited"
  | "subtask_completed"
  | "subtask_reopened"
  | "completed"
  | "reopened"
  | "focus"
  | "note";

export interface TaskActivity {
  id: string;
  at: number;
  type: TaskActivityType;
  message: string;
  detail?: string;
  durationMs?: number;
  sessionId?: string;
}

export interface Subtask {
  id: string;
  title: string;
  notes: string;
  done: boolean;
  completedAt?: number;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  subject: string;
  chapter: string;
  topic?: string;
  subtasks: Subtask[];
  scheduledAt?: number;
  deadlineAt?: number;
  estimatedMs: number;
  actualFocusMs: number;
  priority: TaskPriority;
  status: TaskStatus;
  reminderAt?: number;
  tags: string[];
  notes: string;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  pausedAt?: number;
  completedAt?: number;
  activity: TaskActivity[];
}

export interface TaskInput {
  title: string;
  description?: string;
  subject: string;
  chapter: string;
  topic?: string;
  scheduledAt?: number;
  deadlineAt?: number;
  estimatedMs?: number;
  priority?: TaskPriority;
  tags?: string[];
  notes?: string;
  reminderAt?: number;
  subtasks?: string[];
}

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const STATUS_LABEL: Record<TaskStatus, string> = {
  pending: "Pending",
  scheduled: "Scheduled",
  in_progress: "In progress",
  paused: "Paused",
  completed: "Completed",
  overdue: "Overdue",
};

export const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const HOUR = 3_600_000;

export function activity(
  type: TaskActivityType,
  message: string,
  extra: Partial<TaskActivity> = {},
): TaskActivity {
  return {
    id: uid(),
    at: Date.now(),
    type,
    message,
    ...extra,
  };
}

export function makeSubtask(title: string, order: number, now = Date.now()): Subtask {
  return {
    id: uid(),
    title: cleanText(title),
    notes: "",
    done: false,
    order,
    createdAt: now,
    updatedAt: now,
  };
}

export function createTask(input: TaskInput, now = Date.now()): Task {
  const subtasks = (input.subtasks ?? [])
    .map((title) => cleanText(title))
    .filter(Boolean)
    .map((title, index) => makeSubtask(title, index, now));
  const task: Task = {
    id: uid(),
    title: cleanText(input.title) || "Untitled task",
    description: cleanText(input.description ?? ""),
    subject: cleanText(input.subject) || "General",
    chapter: cleanText(input.chapter) || "General",
    ...(input.topic?.trim() ? { topic: cleanText(input.topic) } : {}),
    subtasks,
    ...(input.scheduledAt != null ? { scheduledAt: input.scheduledAt } : {}),
    ...(input.deadlineAt != null ? { deadlineAt: input.deadlineAt } : {}),
    estimatedMs: Math.max(0, Math.round(input.estimatedMs ?? 0)),
    actualFocusMs: 0,
    priority: input.priority ?? "medium",
    status: input.scheduledAt != null ? "scheduled" : "pending",
    ...(input.reminderAt != null ? { reminderAt: input.reminderAt } : {}),
    tags: (input.tags ?? []).map((t) => cleanText(t)).filter(Boolean).slice(0, 12),
    notes: cleanText(input.notes ?? ""),
    createdAt: now,
    updatedAt: now,
    activity: [],
  };
  task.activity.push({
    id: uid(),
    at: now,
    type: "created",
    message: "Task created",
    detail: `${task.subject} › ${task.chapter}`,
  });
  if (task.scheduledAt != null) {
    task.activity.push({
      id: uid(),
      at: now,
      type: "scheduled",
      message: "Task scheduled",
      detail: new Date(task.scheduledAt).toLocaleString(),
    });
  }
  return task;
}

export function appendActivity(task: Task, event: TaskActivity): Task {
  return {
    ...task,
    activity: [...task.activity, event],
    updatedAt: Math.max(task.updatedAt, event.at),
  };
}

export function deriveTaskStatus(task: Task, now = Date.now()): TaskStatus {
  if (task.status === "completed") return "completed";
  if (task.deadlineAt != null && now > task.deadlineAt) return "overdue";
  return task.status;
}

export function isTaskOverdue(task: Task, now = Date.now()): boolean {
  return task.status !== "completed" && task.deadlineAt != null && now > task.deadlineAt;
}

export function subtaskStats(task: Task): { total: number; done: number; remaining: number; percent: number } {
  const total = task.subtasks.length;
  const done = task.subtasks.filter((s) => s.done).length;
  const percent =
    task.status === "completed" ? 100 : total === 0 ? 0 : Math.round((done / total) * 100);
  return { total, done, remaining: total - done, percent };
}

export function focusPercent(task: Task): number {
  if (task.estimatedMs <= 0) return 0;
  return Math.min(100, Math.round((task.actualFocusMs / task.estimatedMs) * 100));
}

export function sortTasks(tasks: Task[], now = Date.now()): Task[] {
  return [...tasks].sort((a, b) => {
    const aDone = a.status === "completed";
    const bDone = b.status === "completed";
    if (aDone !== bDone) return aDone ? 1 : -1;
    const aOver = isTaskOverdue(a, now);
    const bOver = isTaskOverdue(b, now);
    if (aOver !== bOver) return aOver ? -1 : 1;
    const aPri = PRIORITY_RANK[a.priority];
    const bPri = PRIORITY_RANK[b.priority];
    if (aPri !== bPri) return aPri - bPri;
    const aDue = a.deadlineAt ?? Number.POSITIVE_INFINITY;
    const bDue = b.deadlineAt ?? Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.createdAt - b.createdAt;
  });
}

export function tasksOnDay(tasks: Task[], dayStart: number, dayEnd: number): Task[] {
  return tasks.filter((t) => {
    const scheduled = t.scheduledAt != null && t.scheduledAt >= dayStart && t.scheduledAt < dayEnd;
    const due = t.deadlineAt != null && t.deadlineAt >= dayStart && t.deadlineAt < dayEnd;
    return scheduled || due;
  });
}

export function upcomingTasks(tasks: Task[], now: number, days = 14): Task[] {
  const end = now + days * 86_400_000;
  return sortTasks(
    tasks.filter(
      (t) =>
        t.status !== "completed" &&
        ((t.deadlineAt != null && t.deadlineAt >= now && t.deadlineAt <= end) ||
          (t.scheduledAt != null && t.scheduledAt >= now && t.scheduledAt <= end)),
    ),
    now,
  );
}

export function overdueTasks(tasks: Task[], now: number): Task[] {
  return sortTasks(tasks.filter((t) => isTaskOverdue(t, now)), now);
}

export function todaysPriorities(tasks: Task[], now: number): Task[] {
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const start = dayStart.getTime();
  const end = start + 86_400_000;
  const dueToday = tasks.filter(
    (t) =>
      t.status !== "completed" &&
      ((t.scheduledAt != null && t.scheduledAt < end && (t.deadlineAt == null || t.deadlineAt >= start)) ||
        (t.deadlineAt != null && t.deadlineAt < end)),
  );
  return sortTasks(dueToday, now);
}

/* --------------------------- state transitions --------------------------- */

export function startTaskState(task: Task, now = Date.now()): Task {
  if (task.status === "completed") return task;
  return appendActivity(
    {
      ...task,
      status: "in_progress",
      startedAt: task.startedAt ?? now,
      pausedAt: undefined,
    },
    activity("started", "Task started", { at: now }),
  );
}

export function pauseTaskState(task: Task, now = Date.now()): Task {
  if (task.status === "completed" || task.status === "paused") return task;
  return appendActivity(
    { ...task, status: "paused", pausedAt: now },
    activity("paused", "Task paused", { at: now }),
  );
}

export function resumeTaskState(task: Task, now = Date.now()): Task {
  if (task.status === "completed") return task;
  return appendActivity(
    { ...task, status: "in_progress", pausedAt: undefined },
    activity("resumed", "Task resumed", { at: now }),
  );
}

export function completeTaskState(task: Task, now = Date.now()): Task {
  if (task.status === "completed") return task;
  return appendActivity(
    { ...task, status: "completed", completedAt: now, pausedAt: undefined },
    activity("completed", "Task completed", { at: now }),
  );
}

export function reopenTaskState(task: Task, now = Date.now()): Task {
  if (task.status !== "completed") return task;
  return appendActivity(
    {
      ...task,
      status: "in_progress",
      completedAt: undefined,
    },
    activity("reopened", "Task reopened", { at: now }),
  );
}

export function toggleSubtaskState(task: Task, subtaskId: string, now = Date.now()): Task {
  const target = task.subtasks.find((s) => s.id === subtaskId);
  if (!target) return task;
  const nextDone = !target.done;
  const subtasks = task.subtasks.map((s) =>
    s.id === subtaskId
      ? { ...s, done: nextDone, completedAt: nextDone ? now : undefined, updatedAt: now }
      : s,
  );
  const next: Task = { ...task, subtasks, updatedAt: now };
  return appendActivity(
    next,
    activity(
      nextDone ? "subtask_completed" : "subtask_reopened",
      `${nextDone ? "Completed" : "Reopened"} subtask: ${target.title}`,
      { at: now },
    ),
  );
}

export function addSubtaskState(task: Task, title: string, now = Date.now()): Task {
  const clean = cleanText(title);
  if (!clean) return task;
  const subtask = makeSubtask(clean, task.subtasks.length, now);
  return appendActivity(
    { ...task, subtasks: [...task.subtasks, subtask], updatedAt: now },
    activity("subtask_added", `Added subtask: ${clean}`, { at: now }),
  );
}

export function updateSubtaskState(
  task: Task,
  subtaskId: string,
  patch: Partial<Pick<Subtask, "title" | "notes">>,
  now = Date.now(),
): Task {
  const target = task.subtasks.find((s) => s.id === subtaskId);
  if (!target) return task;
  const subtasks = task.subtasks.map((s) =>
    s.id === subtaskId
      ? {
          ...s,
          ...(patch.title != null ? { title: cleanText(patch.title) || s.title } : {}),
          ...(patch.notes != null ? { notes: cleanText(patch.notes) } : {}),
          updatedAt: now,
        }
      : s,
  );
  return appendActivity(
    { ...task, subtasks, updatedAt: now },
    activity("subtask_edited", `Edited subtask: ${target.title}`, { at: now }),
  );
}

export function deleteSubtaskState(task: Task, subtaskId: string, now = Date.now()): Task {
  const target = task.subtasks.find((s) => s.id === subtaskId);
  if (!target) return task;
  const subtasks = task.subtasks
    .filter((s) => s.id !== subtaskId)
    .map((s, index) => ({ ...s, order: index }));
  return appendActivity(
    { ...task, subtasks, updatedAt: now },
    activity("subtask_edited", `Removed subtask: ${target.title}`, { at: now }),
  );
}

export function moveSubtaskState(task: Task, subtaskId: string, direction: -1 | 1, now = Date.now()): Task {
  const index = task.subtasks.findIndex((s) => s.id === subtaskId);
  if (index < 0) return task;
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= task.subtasks.length) return task;
  const subtasks = [...task.subtasks];
  const [moved] = subtasks.splice(index, 1);
  subtasks.splice(nextIndex, 0, moved);
  return {
    ...task,
    subtasks: subtasks.map((s, i) => ({ ...s, order: i })),
    updatedAt: now,
  };
}

/** Record a focus session against a task exactly once (sessionId keyed). */
export function syncTaskFocus(task: Task, session: Session, now = Date.now()): Task {
  if (session.taskId !== task.id) return task;
  const others = task.activity.filter((a) => !(a.type === "focus" && a.sessionId === session.id));
  const focusEvent: TaskActivity = {
    id: `focus-${session.id}`,
    at: session.endedAt,
    type: "focus",
    message: `Focused ${fmtDur(session.duration)}`,
    detail: `${session.category}${session.topic ? ` › ${session.topic}` : ""}`,
    durationMs: session.duration,
    sessionId: session.id,
  };
  const activityList = [...others, focusEvent].sort((a, b) => a.at - b.at);
  const actualFocusMs = activityList
    .filter((a) => a.type === "focus")
    .reduce((sum, a) => sum + Math.max(0, a.durationMs ?? 0), 0);
  return {
    ...task,
    actualFocusMs,
    activity: activityList,
    updatedAt: Math.max(task.updatedAt, now),
  };
}

export function removeSessionFocus(task: Task, sessionId: string): Task {
  const activityList = task.activity.filter(
    (a) => !(a.type === "focus" && a.sessionId === sessionId),
  );
  return {
    ...task,
    activity: activityList,
    actualFocusMs: activityList
      .filter((a) => a.type === "focus")
      .reduce((sum, a) => sum + Math.max(0, a.durationMs ?? 0), 0),
    updatedAt: Date.now(),
  };
}

export interface TaskFilters {
  search?: string;
  subject?: string;
  chapter?: string;
  priority?: TaskPriority | "all";
  status?: TaskStatus | "all";
  tag?: string;
}

export function taskMatches(task: Task, filters: TaskFilters, now = Date.now()): boolean {
  if (filters.subject && filters.subject !== "all" && task.subject !== filters.subject) return false;
  if (filters.chapter && filters.chapter !== "all" && task.chapter !== filters.chapter) return false;
  if (filters.priority && filters.priority !== "all" && task.priority !== filters.priority) return false;
  if (filters.tag && filters.tag !== "all" && !task.tags.includes(filters.tag)) return false;
  if (filters.status && filters.status !== "all") {
    const status = deriveTaskStatus(task, now);
    if (status !== filters.status) return false;
  }
  if (filters.search) {
    const q = filters.search.toLowerCase();
    const hay = `${task.title} ${task.description} ${task.subject} ${task.chapter} ${
      task.topic ?? ""
    } ${task.tags.join(" ")} ${task.notes} ${task.subtasks.map((s) => s.title).join(" ")}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function groupBySubjectChapter(tasks: Task[]): Array<{
  subject: string;
  chapters: Array<{ chapter: string; tasks: Task[] }>;
}> {
  const subjects = new Map<string, Map<string, Task[]>>();
  for (const task of tasks) {
    if (!subjects.has(task.subject)) subjects.set(task.subject, new Map());
    const chapters = subjects.get(task.subject)!;
    if (!chapters.has(task.chapter)) chapters.set(task.chapter, []);
    chapters.get(task.chapter)!.push(task);
  }
  return [...subjects.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([subject, chapters]) => ({
      subject,
      chapters: [...chapters.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([chapter, list]) => ({ chapter, tasks: list })),
    }));
}

/* ------------------------------ import ---------------------------------- */

function toNumberOrUndefined(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function sanitizeTask(raw: unknown, now = Date.now()): Task | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = cleanText(String(r.title ?? ""));
  if (!title) return null;
  const priority: TaskPriority =
    r.priority === "low" || r.priority === "high" || r.priority === "urgent" ? r.priority : "medium";
  const status: TaskStatus =
    r.status === "scheduled" ||
    r.status === "in_progress" ||
    r.status === "paused" ||
    r.status === "completed" ||
    r.status === "overdue"
      ? r.status
      : "pending";
  const subtasksRaw = Array.isArray(r.subtasks) ? r.subtasks : [];
  const subtasks: Subtask[] = [];
  for (const s of subtasksRaw) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    const st = cleanText(String(o.title ?? ""));
    if (!st) continue;
    subtasks.push({
      id: typeof o.id === "string" && o.id ? o.id : uid(),
      title: st,
      notes: cleanText(String(o.notes ?? "")),
      done: Boolean(o.done),
      ...(toNumberOrUndefined(o.completedAt) ? { completedAt: Number(o.completedAt) } : {}),
      order: subtasks.length,
      createdAt: toNumberOrUndefined(o.createdAt) ?? now,
      updatedAt: toNumberOrUndefined(o.updatedAt) ?? now,
    });
  }
  const activityRaw = Array.isArray(r.activity) ? r.activity : [];
  const activityList: TaskActivity[] = [];
  for (const a of activityRaw) {
    if (!a || typeof a !== "object") continue;
    const o = a as Record<string, unknown>;
    const at = toNumberOrUndefined(o.at);
    if (!at) continue;
    const type = String(o.type ?? "note") as TaskActivityType;
    activityList.push({
      id: typeof o.id === "string" && o.id ? o.id : uid(),
      at,
      type,
      message: String(o.message ?? ""),
      ...(o.detail ? { detail: String(o.detail) } : {}),
      ...(toNumberOrUndefined(o.durationMs) ? { durationMs: Number(o.durationMs) } : {}),
      ...(typeof o.sessionId === "string" ? { sessionId: o.sessionId } : {}),
    });
  }
  activityList.sort((a, b) => a.at - b.at);
  return {
    id: typeof r.id === "string" && r.id ? r.id : uid(),
    title,
    description: cleanText(String(r.description ?? "")),
    subject: cleanText(String(r.subject ?? "General")) || "General",
    chapter: cleanText(String(r.chapter ?? "General")) || "General",
    ...(r.topic ? { topic: cleanText(String(r.topic)) } : {}),
    subtasks,
    ...(toNumberOrUndefined(r.scheduledAt) ? { scheduledAt: Number(r.scheduledAt) } : {}),
    ...(toNumberOrUndefined(r.deadlineAt) ? { deadlineAt: Number(r.deadlineAt) } : {}),
    estimatedMs: Math.max(0, Number(r.estimatedMs) || 0),
    actualFocusMs: Math.max(0, Number(r.actualFocusMs) || 0),
    priority,
    status,
    ...(toNumberOrUndefined(r.reminderAt) ? { reminderAt: Number(r.reminderAt) } : {}),
    tags: Array.isArray(r.tags) ? r.tags.map((t) => cleanText(String(t))).filter(Boolean).slice(0, 12) : [],
    notes: cleanText(String(r.notes ?? "")),
    createdAt: toNumberOrUndefined(r.createdAt) ?? now,
    updatedAt: toNumberOrUndefined(r.updatedAt) ?? now,
    ...(toNumberOrUndefined(r.startedAt) ? { startedAt: Number(r.startedAt) } : {}),
    ...(toNumberOrUndefined(r.pausedAt) ? { pausedAt: Number(r.pausedAt) } : {}),
    ...(toNumberOrUndefined(r.completedAt) ? { completedAt: Number(r.completedAt) } : {}),
    activity: activityList,
  };
}

export function estimatedHours(ms: number): number {
  return Math.round((ms / HOUR) * 10) / 10;
}
