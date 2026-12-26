import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, type TaskPatch } from "../state/AppContext";
import { useNav } from "../state/nav";
import { Btn, Confirm, EmptyState, Field, I, Modal, Segmented } from "../components/ui";
import {
  fmtDate,
  fmtDur,
  fromLocalInput,
  toLocalInput,
  startOfDay,
  addDays,
  nextDayStart,
} from "../lib/core";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  deriveTaskStatus,
  estimatedHours,
  focusPercent,
  groupBySubjectChapter,
  isTaskOverdue,
  sortTasks,
  subtaskStats,
  taskMatches,
  type Task,
  type TaskInput,
  type TaskPriority,
  type TaskStatus,
  type TaskFilters,
} from "../lib/tasks";
import { taskSummary } from "../lib/analytics";

type PlannerView = "all" | "today" | "week" | "month" | "overdue" | "completed";

const VIEWS: Array<{ v: PlannerView; label: string }> = [
  { v: "today", label: "Today" },
  { v: "week", label: "This week" },
  { v: "month", label: "This month" },
  { v: "overdue", label: "Overdue" },
  { v: "completed", label: "Completed" },
  { v: "all", label: "All tasks" },
];

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  low: "text-mut bg-raise border-line",
  medium: "text-other bg-other/10 border-other/30",
  high: "text-study bg-study/12 border-study/30",
  urgent: "text-danger bg-danger/10 border-danger/30",
};

function fmtWhen(ts: number | undefined): string {
  if (ts == null) return "";
  return new Date(ts).toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function relativeDeadline(ts: number, now: number): string {
  const d = new Date(ts);
  const n = new Date(now);
  const ds = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ns = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const diff = Math.round((ds - ns) / 86_400_000);
  if (diff === 0) return `today ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  if (diff === 1) return `tomorrow ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  if (diff === -1) return `yesterday ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  if (diff < 0) return `${Math.abs(diff)} days overdue`;
  if (diff < 7) return `${d.toLocaleDateString([], { weekday: "short" })} ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  return fmtWhen(ts);
}

/* ------------------------------ task form -------------------------------- */

interface FormState {
  title: string;
  description: string;
  subject: string;
  chapter: string;
  topic: string;
  priority: TaskPriority;
  estH: string;
  estM: string;
  scheduledAt: string;
  deadlineAt: string;
  reminderAt: string;
  tags: string;
  notes: string;
  subtasks: string;
}

function emptyForm(subject = ""): FormState {
  return {
    title: "",
    description: "",
    subject,
    chapter: "",
    topic: "",
    priority: "medium",
    estH: "1",
    estM: "0",
    scheduledAt: "",
    deadlineAt: "",
    reminderAt: "",
    tags: "",
    notes: "",
    subtasks: "",
  };
}

function formFromTask(task: Task): FormState {
  const totalMin = Math.round(task.estimatedMs / 60_000);
  return {
    title: task.title,
    description: task.description,
    subject: task.subject,
    chapter: task.chapter,
    topic: task.topic ?? "",
    priority: task.priority,
    estH: String(Math.floor(totalMin / 60)),
    estM: String(totalMin % 60),
    scheduledAt: task.scheduledAt != null ? toLocalInput(task.scheduledAt) : "",
    deadlineAt: task.deadlineAt != null ? toLocalInput(task.deadlineAt) : "",
    reminderAt: task.reminderAt != null ? toLocalInput(task.reminderAt) : "",
    tags: task.tags.join(", "),
    notes: task.notes,
    subtasks: "",
  };
}

function TaskFormModal({
  open,
  onClose,
  task,
  existingSubjects,
  existingChapters,
  defaultSubject,
}: {
  open: boolean;
  onClose: () => void;
  task: Task | null;
  existingSubjects: string[];
  existingChapters: string[];
  defaultSubject?: string;
}) {
  const { createTask, updateTask, toast } = useApp();
  const [form, setForm] = useState<FormState>(() => emptyForm());
  const [error, setError] = useState("");
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setForm(task ? formFromTask(task) : emptyForm(defaultSubject ?? ""));
      setError("");
    }
    wasOpen.current = open;
  }, [open, task, defaultSubject]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const title = form.title.trim();
    const subject = form.subject.trim();
    const chapter = form.chapter.trim();
    if (!title) return setError("Give the task a title.");
    if (!subject) return setError("Subject is required (e.g. Physics).");
    if (!chapter) return setError("Chapter is required (e.g. Rotational Motion).");
    const h = Math.max(0, Math.min(99, Math.trunc(Number(form.estH) || 0)));
    const m = Math.max(0, Math.min(59, Math.trunc(Number(form.estM) || 0)));
    const estimatedMs = (h * 60 + m) * 60_000;
    const scheduledAt = form.scheduledAt ? fromLocalInput(form.scheduledAt) ?? undefined : undefined;
    const deadlineAt = form.deadlineAt ? fromLocalInput(form.deadlineAt) ?? undefined : undefined;
    const reminderAt = form.reminderAt ? fromLocalInput(form.reminderAt) ?? undefined : undefined;
    if (scheduledAt && deadlineAt && deadlineAt < scheduledAt) {
      return setError("Deadline can't be before the scheduled start.");
    }
    const tags = form.tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 12);

    if (task) {
      const patch: TaskPatch = {
        title,
        description: form.description,
        subject,
        chapter,
        topic: form.topic.trim(),
        priority: form.priority,
        estimatedMs,
        scheduledAt,
        deadlineAt,
        reminderAt,
        tags,
        notes: form.notes,
      };
      await updateTask(task.id, patch);
      toast("success", "Task updated — changes logged to its activity timeline.");
    } else {
      const input: TaskInput = {
        title,
        description: form.description,
        subject,
        chapter,
        topic: form.topic,
        priority: form.priority,
        estimatedMs,
        scheduledAt,
        deadlineAt,
        reminderAt,
        tags,
        notes: form.notes,
        subtasks: form.subtasks.split("\n").map((s) => s.trim()).filter(Boolean),
      };
      await createTask(input);
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? "Edit task" : "New task"}
      wide
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn variant="primary" icon={task ? "check" : "plus"} onClick={() => void submit()}>
            {task ? "Save changes" : "Create task"}
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <p role="alert" className="flex items-center gap-2 rounded-lg border border-danger/35 bg-danger/8 px-3 py-2 text-[12.5px] font-semibold text-danger">
            <I n="alert" className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}
        <Field label="Title" htmlFor="task-title">
          <input
            id="task-title"
            className="input"
            placeholder="e.g. Solve 20 rotational motion PYQs"
            value={form.title}
            maxLength={120}
            autoFocus
            onChange={(e) => set("title", e.target.value)}
          />
        </Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Subject" htmlFor="task-subject" hint="Top level — e.g. Physics, Mathematics.">
            <input
              id="task-subject"
              className="input"
              list="task-subject-list"
              placeholder="Physics"
              value={form.subject}
              maxLength={40}
              onChange={(e) => set("subject", e.target.value)}
            />
            <datalist id="task-subject-list">
              {existingSubjects.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <Field label="Chapter" htmlFor="task-chapter" hint="Second level — e.g. Rotational Motion.">
            <input
              id="task-chapter"
              className="input"
              list="task-chapter-list"
              placeholder="Rotational Motion"
              value={form.chapter}
              maxLength={60}
              onChange={(e) => set("chapter", e.target.value)}
            />
            <datalist id="task-chapter-list">
              {existingChapters.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Topic (optional)" htmlFor="task-topic">
            <input
              id="task-topic"
              className="input"
              placeholder="Moment of inertia"
              value={form.topic}
              maxLength={60}
              onChange={(e) => set("topic", e.target.value)}
            />
          </Field>
          <Field label="Priority" htmlFor="task-priority">
            <select
              id="task-priority"
              className="input"
              value={form.priority}
              onChange={(e) => set("priority", e.target.value as TaskPriority)}
            >
              {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Description (optional)" htmlFor="task-desc">
          <textarea
            id="task-desc"
            className="input h-auto min-h-[64px] py-2.5 resize-y"
            placeholder="What exactly needs to be done?"
            value={form.description}
            maxLength={400}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Estimated time" htmlFor="task-est-h" hint="Hours / minutes">
            <div className="flex gap-2">
              <input
                id="task-est-h"
                className="input font-mono text-center"
                inputMode="numeric"
                aria-label="Estimated hours"
                value={form.estH}
                onChange={(e) => set("estH", e.target.value.replace(/\D/g, "").slice(0, 2))}
              />
              <input
                className="input font-mono text-center"
                inputMode="numeric"
                aria-label="Estimated minutes"
                value={form.estM}
                onChange={(e) => set("estM", e.target.value.replace(/\D/g, "").slice(0, 2))}
              />
            </div>
          </Field>
          <Field label="Scheduled start" htmlFor="task-sched" hint="Planner slot (optional)">
            <input
              id="task-sched"
              type="datetime-local"
              step={60}
              className="input"
              value={form.scheduledAt}
              onChange={(e) => set("scheduledAt", e.target.value)}
            />
          </Field>
          <Field label="Deadline" htmlFor="task-deadline" hint="Overdue after this">
            <input
              id="task-deadline"
              type="datetime-local"
              step={60}
              className="input"
              value={form.deadlineAt}
              onChange={(e) => set("deadlineAt", e.target.value)}
            />
          </Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Reminder" htmlFor="task-remind" hint="In-app + browser notification while MyTimer is open">
            <input
              id="task-remind"
              type="datetime-local"
              step={60}
              className="input"
              value={form.reminderAt}
              onChange={(e) => set("reminderAt", e.target.value)}
            />
          </Field>
          <Field label="Tags" htmlFor="task-tags" hint="Comma separated — e.g. jee, revision">
            <input
              id="task-tags"
              className="input"
              placeholder="jee, revision"
              value={form.tags}
              onChange={(e) => set("tags", e.target.value)}
            />
          </Field>
        </div>
        {!task && (
          <Field label="Subtasks" htmlFor="task-subtasks" hint="One per line. You can reorder, edit and add notes after creating.">
            <textarea
              id="task-subtasks"
              className="input h-auto min-h-[84px] py-2.5 resize-y font-mono text-[13.5px]"
              placeholder={"Read theory\nSolve 20 PYQs\nReview mistakes"}
              value={form.subtasks}
              onChange={(e) => set("subtasks", e.target.value)}
            />
          </Field>
        )}
        <Field label="Notes" htmlFor="task-notes">
          <textarea
            id="task-notes"
            className="input h-auto min-h-[64px] py-2.5 resize-y"
            placeholder="Formulae, page numbers, reminders to yourself…"
            value={form.notes}
            onChange={(e) => set("notes", e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

/* ---------------------------- task detail -------------------------------- */

function SubtaskRow({
  taskId,
  subtask,
  index,
  total,
}: {
  taskId: string;
  subtask: Task["subtasks"][number];
  index: number;
  total: number;
}) {
  const { toggleSubtask, editSubtask, deleteSubtask, moveSubtask } = useApp();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(subtask.title);
  const [notes, setNotes] = useState(subtask.notes);
  const [showNotes, setShowNotes] = useState(Boolean(subtask.notes));

  const save = async () => {
    await editSubtask(taskId, subtask.id, { title: title.trim() || subtask.title, notes });
    setEditing(false);
  };

  return (
    <li className="rounded-lg border border-line bg-surface px-3 py-2.5">
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          role="checkbox"
          aria-checked={subtask.done}
          aria-label={`${subtask.done ? "Reopen" : "Complete"} subtask ${subtask.title}`}
          onClick={() => void toggleSubtask(taskId, subtask.id)}
          className={`mt-0.5 h-5 w-5 rounded-md border grid place-items-center shrink-0 transition-colors ${
            subtask.done ? "bg-pine border-pine text-bg dark:text-[#08130f]" : "border-line hover:border-pine/60"
          }`}
        >
          {subtask.done && <I n="check" className="h-3.5 w-3.5" />}
        </button>
        <div className="flex-1 min-w-0">
          {editing ? (
            <div className="space-y-2">
              <input
                className="input h-9 text-[13.5px]"
                value={title}
                aria-label="Subtask title"
                onChange={(e) => setTitle(e.target.value)}
              />
              <textarea
                className="input h-auto min-h-[52px] py-2 text-[12.5px] resize-y"
                placeholder="Notes for this subtask…"
                value={notes}
                aria-label="Subtask notes"
                onChange={(e) => setNotes(e.target.value)}
              />
              <div className="flex gap-2">
                <Btn size="sm" variant="primary" onClick={() => void save()}>
                  Save
                </Btn>
                <Btn size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Btn>
              </div>
            </div>
          ) : (
            <>
              <p className={`text-[13.5px] font-semibold leading-snug break-words ${subtask.done ? "line-through text-mut" : ""}`}>
                {subtask.title}
              </p>
              {subtask.notes && showNotes && (
                <p className="text-[12px] text-mut mt-1 whitespace-pre-wrap break-words">{subtask.notes}</p>
              )}
              {subtask.done && subtask.completedAt && (
                <p className="text-[10.5px] text-mut mt-1 font-mono">Completed {fmtWhen(subtask.completedAt)}</p>
              )}
            </>
          )}
        </div>
        {!editing && (
          <div className="flex items-center gap-0.5 shrink-0">
            {subtask.notes && (
              <button
                type="button"
                className="icon-btn h-8 w-8"
                onClick={() => setShowNotes((v) => !v)}
                aria-label={showNotes ? `Hide notes for ${subtask.title}` : `Show notes for ${subtask.title}`}
                title="Toggle notes"
              >
                <I n="eye" className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              className="icon-btn h-8 w-8"
              disabled={index === 0}
              onClick={() => void moveSubtask(taskId, subtask.id, -1)}
              aria-label={`Move ${subtask.title} up`}
              title="Move up"
            >
              <I n="up" className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="icon-btn h-8 w-8"
              disabled={index === total - 1}
              onClick={() => void moveSubtask(taskId, subtask.id, 1)}
              aria-label={`Move ${subtask.title} down`}
              title="Move down"
            >
              <I n="down" className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="icon-btn h-8 w-8"
              onClick={() => {
                setTitle(subtask.title);
                setNotes(subtask.notes);
                setEditing(true);
              }}
              aria-label={`Edit subtask ${subtask.title}`}
              title="Edit subtask"
            >
              <I n="pencil" className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="icon-btn h-8 w-8 hover:text-danger"
              onClick={() => void deleteSubtask(taskId, subtask.id)}
              aria-label={`Delete subtask ${subtask.title}`}
              title="Delete subtask"
            >
              <I n="trash" className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

function TaskDetailModal({
  task,
  onClose,
  onEdit,
  onDelete,
}: {
  task: Task | null;
  onClose: () => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}) {
  const { addSubtask, setTaskStatus, startTask, startPomodoro, activeTimer, toast } = useApp();
  const nav = useNav();
  const [newSub, setNewSub] = useState("");
  const [tab, setTab] = useState<"subtasks" | "activity" | "notes">("subtasks");

  if (!task) return null;
  const stats = subtaskStats(task);
  const status = deriveTaskStatus(task);
  const pct = focusPercent(task);
  const overdue = isTaskOverdue(task);

  const focusNow = (pomodoro: boolean) => {
    const ok = pomodoro ? startPomodoro(task.id) : startTask(task.id);
    if (ok) {
      onClose();
      nav.go("timer");
    }
  };

  return (
    <Modal open onClose={onClose} title={task.title} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] ${PRIORITY_STYLE[task.priority]}`}>
            {PRIORITY_LABEL[task.priority]}
          </span>
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] ${
            status === "completed" ? "text-pine bg-pine/10 border-pine/30" : overdue ? "text-danger bg-danger/10 border-danger/30" : "text-mut bg-raise border-line"
          }`}>
            {overdue ? "Overdue" : STATUS_LABEL[status]}
          </span>
          <span className="text-[12px] text-mut">
            {task.subject} <span className="text-mut/60">›</span> {task.chapter}
            {task.topic && <> <span className="text-mut/60">›</span> {task.topic}</>}
          </span>
        </div>
        {task.description && <p className="text-[13.5px] text-mut leading-relaxed">{task.description}</p>}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-lg bg-raise/60 px-3 py-2.5">
            <p className="tick-label">Subtasks</p>
            <p className="mt-1 font-mono font-bold text-[15px] tabular">{stats.done}/{stats.total}</p>
          </div>
          <div className="rounded-lg bg-raise/60 px-3 py-2.5">
            <p className="tick-label">Focus time</p>
            <p className="mt-1 font-mono font-bold text-[15px] tabular">{fmtDur(task.actualFocusMs)}</p>
          </div>
          <div className="rounded-lg bg-raise/60 px-3 py-2.5">
            <p className="tick-label">Estimate</p>
            <p className="mt-1 font-mono font-bold text-[15px] tabular">{task.estimatedMs > 0 ? fmtDur(task.estimatedMs) : "—"}</p>
          </div>
          <div className="rounded-lg bg-raise/60 px-3 py-2.5">
            <p className="tick-label">Focus vs est.</p>
            <p className="mt-1 font-mono font-bold text-[15px] tabular">{task.estimatedMs > 0 ? `${pct}%` : "—"}</p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px]">
          <p className="text-mut"><span className="font-semibold text-ink">Created</span> · {fmtWhen(task.createdAt)}</p>
          <p className="text-mut"><span className="font-semibold text-ink">Updated</span> · {fmtWhen(task.updatedAt)}</p>
          {task.scheduledAt != null && <p className="text-mut"><span className="font-semibold text-ink">Scheduled</span> · {fmtWhen(task.scheduledAt)}</p>}
          {task.deadlineAt != null && <p className={overdue ? "text-danger font-semibold" : "text-mut"}><span className="font-semibold">Deadline</span> · {fmtWhen(task.deadlineAt)}</p>}
          {task.reminderAt != null && <p className="text-mut"><span className="font-semibold text-ink">Reminder</span> · {fmtWhen(task.reminderAt)}</p>}
          {task.startedAt != null && <p className="text-mut"><span className="font-semibold text-ink">Started</span> · {fmtWhen(task.startedAt)}</p>}
          {task.completedAt != null && <p className="text-pine"><span className="font-semibold">Completed</span> · {fmtWhen(task.completedAt)}</p>}
        </div>

        {task.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {task.tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-full bg-raise px-2.5 py-1 text-[11px] font-semibold text-mut">
                #{t}
              </span>
            ))}
          </div>
        )}

        {/* actions */}
        <div className="flex flex-wrap gap-2">
          {task.status !== "completed" && (
            <>
              <Btn
                size="sm"
                variant="primary"
                icon="play"
                disabled={activeTimer !== null}
                title={activeTimer ? "Finish the current timer first" : "Start a stopwatch linked to this task"}
                onClick={() => focusNow(false)}
              >
                Focus now
              </Btn>
              <Btn
                size="sm"
                variant="outline"
                icon="hourglass"
                disabled={activeTimer !== null}
                title={activeTimer ? "Finish the current timer first" : "Start a Pomodoro focus phase for this task"}
                onClick={() => focusNow(true)}
              >
                Pomodoro
              </Btn>
              {task.status !== "in_progress" && (
                <Btn size="sm" variant="soft" icon="play" onClick={() => void setTaskStatus(task.id, "start")}>
                  Mark started
                </Btn>
              )}
              <Btn size="sm" variant="soft" icon="check" onClick={() => void setTaskStatus(task.id, "complete")}>
                Complete
              </Btn>
            </>
          )}
          {task.status === "completed" && (
            <Btn size="sm" variant="soft" icon="rotate" onClick={() => void setTaskStatus(task.id, "reopen")}>
              Reopen task
            </Btn>
          )}
          <Btn size="sm" variant="outline" icon="pencil" onClick={() => onEdit(task)}>
            Edit
          </Btn>
          <Btn size="sm" variant="dangersoft" icon="trash" onClick={() => onDelete(task)}>
            Delete
          </Btn>
        </div>

        <div>
          <Segmented
            size="sm"
            ariaLabel="Task detail section"
            value={tab}
            onChange={setTab}
            options={[
              { value: "subtasks", label: `Subtasks (${stats.total})` },
              { value: "activity", label: `Activity (${task.activity.length})` },
              { value: "notes", label: "Notes" },
            ]}
          />
        </div>

        {tab === "subtasks" && (
          <div className="space-y-3">
            {task.subtasks.length === 0 ? (
              <p className="text-[13px] text-mut">No subtasks yet. Break this task into small, checkable steps.</p>
            ) : (
              <ul className="space-y-2">
                {task.subtasks.map((s, i) => (
                  <SubtaskRow key={s.id} taskId={task.id} subtask={s} index={i} total={task.subtasks.length} />
                ))}
              </ul>
            )}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const title = newSub.trim();
                if (!title) return;
                void addSubtask(task.id, title);
                setNewSub("");
              }}
            >
              <input
                className="input h-10 text-[13.5px]"
                placeholder="Add a subtask…"
                aria-label="New subtask title"
                value={newSub}
                maxLength={120}
                onChange={(e) => setNewSub(e.target.value)}
              />
              <Btn type="submit" size="sm" variant="primary" icon="plus" className="h-10 shrink-0" disabled={!newSub.trim()}>
                Add
              </Btn>
            </form>
          </div>
        )}

        {tab === "activity" && (
          <div>
            {task.activity.length === 0 ? (
              <p className="text-[13px] text-mut">No activity recorded yet.</p>
            ) : (
              <ol className="relative border-l border-line ml-2 space-y-3.5">
                {[...task.activity].reverse().map((a) => (
                  <li key={a.id} className="ml-4">
                    <span className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface ${a.type === "focus" ? "bg-study" : a.type === "completed" ? "bg-pine" : a.type === "paused" || a.type === "cancelled" ? "bg-danger/70" : "bg-mut/60"}`} />
                    <p className="text-[12.5px] font-semibold leading-snug">{a.message}</p>
                    {a.detail && <p className="text-[12px] text-mut mt-0.5 break-words">{a.detail}</p>}
                    <p className="font-mono text-[10.5px] text-mut mt-0.5">{fmtWhen(a.at)}</p>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-3 text-[11.5px] text-mut flex items-center gap-1.5">
              <I n="info" className="h-3.5 w-3.5 shrink-0" />
              Append-only: edits never erase earlier entries, and focus time is de-duplicated per session.
            </p>
          </div>
        )}

        {tab === "notes" && (
          <div className="rounded-xl border border-line bg-raise/40 p-4 min-h-[80px]">
            {task.notes ? (
              <p className="text-[13.5px] whitespace-pre-wrap leading-relaxed">{task.notes}</p>
            ) : (
              <p className="text-[13px] text-mut">No notes yet. Use Edit to add notes.</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------ task card --------------------------------- */

function TaskCard({
  task,
  now,
  onOpen,
  onEdit,
  onDelete,
}: {
  task: Task;
  now: number;
  onOpen: (t: Task) => void;
  onEdit: (t: Task) => void;
  onDelete: (t: Task) => void;
}) {
  const { setTaskStatus, toggleSubtask, startTask, startPomodoro, activeTimer } = useApp();
  const nav = useNav();
  const status = deriveTaskStatus(task, now);
  const overdue = isTaskOverdue(task, now);
  const stats = subtaskStats(task);
  const pct = focusPercent(task);
  const done = task.status === "completed";

  const focusNow = (pomodoro: boolean) => {
    const ok = pomodoro ? startPomodoro(task.id) : startTask(task.id);
    if (ok) nav.go("timer");
  };

  return (
    <article className={`card p-4 transition-colors ${done ? "opacity-70" : "hover:border-mut/45"}`}>
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => void setTaskStatus(task.id, done ? "reopen" : "complete")}
          aria-label={done ? `Reopen task ${task.title}` : `Complete task ${task.title}`}
          title={done ? "Reopen task" : "Mark complete"}
          className={`mt-0.5 h-6 w-6 rounded-lg border grid place-items-center shrink-0 transition-colors ${
            done ? "bg-pine border-pine text-bg dark:text-[#08130f]" : "border-line hover:border-pine/60"
          }`}
        >
          {done && <I n="check" className="h-4 w-4" />}
        </button>

        <div className="flex-1 min-w-0">
          <button type="button" onClick={() => onOpen(task)} className="text-left w-full group">
            <h3 className={`font-bold text-[14.5px] leading-snug break-words group-hover:text-pine transition-colors ${done ? "line-through text-mut" : ""}`}>
              {task.title}
            </h3>
          </button>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] ${PRIORITY_STYLE[task.priority]}`}>
              {PRIORITY_LABEL[task.priority]}
            </span>
            {status === "in_progress" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-pine/30 bg-pine/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-pine">
                <span className="h-1.5 w-1.5 rounded-full bg-pine" />
                In progress
              </span>
            )}
            {overdue && !done && (
              <span className="inline-flex items-center rounded-full border border-danger/30 bg-danger/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-danger">
                Overdue
              </span>
            )}
            {task.tags.slice(0, 3).map((t) => (
              <span key={t} className="text-[11px] text-mut">#{t}</span>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] text-mut flex flex-wrap gap-x-3 gap-y-0.5">
            {task.scheduledAt != null && (
              <span className="inline-flex items-center gap-1">
                <I n="calendar" className="h-3.5 w-3.5" />
                {fmtWhen(task.scheduledAt)}
              </span>
            )}
            {task.deadlineAt != null && (
              <span className={`inline-flex items-center gap-1 ${overdue && !done ? "text-danger font-semibold" : ""}`}>
                <I n="clock" className="h-3.5 w-3.5" />
                Due {relativeDeadline(task.deadlineAt, now)}
              </span>
            )}
            {task.estimatedMs > 0 && (
              <span className="font-mono">
                {fmtDur(task.actualFocusMs)} / {fmtDur(task.estimatedMs)}
                {task.estimatedMs > 0 && task.actualFocusMs > 0 && <> · {pct}%</>}
              </span>
            )}
            {task.estimatedMs === 0 && task.actualFocusMs > 0 && (
              <span className="font-mono">{fmtDur(task.actualFocusMs)} focused</span>
            )}
          </p>

          {stats.total > 0 && (
            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[11px] text-mut mb-1">
                <span>Subtasks {stats.done}/{stats.total}</span>
                <span className="font-mono">{stats.percent}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-raise overflow-hidden">
                <div className={`h-full rounded-full transition-[width] duration-500 ${done ? "bg-pine" : "bg-study"}`} style={{ width: `${stats.percent}%` }} />
              </div>
              <ul className="mt-2 space-y-1">
                {task.subtasks.slice(0, 3).map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => void toggleSubtask(task.id, s.id)}
                      className="flex items-center gap-2 text-left text-[12px] group/sub w-full"
                      aria-label={`${s.done ? "Reopen" : "Complete"} subtask ${s.title}`}
                    >
                      <span className={`h-4 w-4 rounded border grid place-items-center shrink-0 ${s.done ? "bg-pine border-pine text-bg dark:text-[#08130f]" : "border-line group-hover/sub:border-pine/60"}`}>
                        {s.done && <I n="check" className="h-3 w-3" />}
                      </span>
                      <span className={`truncate ${s.done ? "line-through text-mut" : ""}`}>{s.title}</span>
                    </button>
                  </li>
                ))}
                {task.subtasks.length > 3 && (
                  <li>
                    <button type="button" onClick={() => onOpen(task)} className="text-[11.5px] text-pine font-semibold">
                      +{task.subtasks.length - 3} more subtask{task.subtasks.length - 3 === 1 ? "" : "s"}
                    </button>
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1 items-end shrink-0">
          {!done && (
            <div className="flex gap-0.5">
              <button
                type="button"
                className="icon-btn h-8 w-8 text-pine hover:bg-pine/10"
                disabled={activeTimer !== null}
                onClick={() => focusNow(false)}
                aria-label={`Focus on ${task.title} with the stopwatch`}
                title={activeTimer ? "Finish the current timer first" : "Focus with stopwatch"}
              >
                <I n="play" className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="icon-btn h-8 w-8 text-study hover:bg-study/10"
                disabled={activeTimer !== null}
                onClick={() => focusNow(true)}
                aria-label={`Start a Pomodoro for ${task.title}`}
                title={activeTimer ? "Finish the current timer first" : "Focus with Pomodoro"}
              >
                <I n="hourglass" className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="flex gap-0.5">
            <button type="button" className="icon-btn h-8 w-8" onClick={() => onOpen(task)} aria-label={`Open details for ${task.title}`} title="Details & activity">
              <I n="eye" className="h-4 w-4" />
            </button>
            <button type="button" className="icon-btn h-8 w-8" onClick={() => onEdit(task)} aria-label={`Edit ${task.title}`} title="Edit">
              <I n="pencil" className="h-4 w-4" />
            </button>
            <button type="button" className="icon-btn h-8 w-8 hover:text-danger" onClick={() => onDelete(task)} aria-label={`Delete ${task.title}`} title="Delete">
              <I n="trash" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

/* ------------------------------ main view --------------------------------- */

export function TasksView() {
  const app = useApp();
  const { tasks, categories, activeTimer } = app;
  const [view, setView] = useState<PlannerView>("today");
  const [q, setQ] = useState("");
  const [subjectF, setSubjectF] = useState("all");
  const [chapterF, setChapterF] = useState("all");
  const [priorityF, setPriorityF] = useState<TaskPriority | "all">("all");
  const [statusF, setStatusF] = useState<TaskStatus | "all">("all");
  const [tagF, setTagF] = useState("all");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);

  const now = Date.now();
  const detailTask = detailId ? tasks.find((t) => t.id === detailId) ?? null : null;

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) set.add(t.subject);
    for (const c of categories) if (c.mode === "study") set.add(c.name);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [tasks, categories]);

  const chapters = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) if (subjectF === "all" || t.subject === subjectF) set.add(t.chapter);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [tasks, subjectF]);

  const tags = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) for (const tag of t.tags) set.add(tag);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [tasks]);

  /* Planner windows (local calendar days). */
  const plannerFiltered = useMemo(() => {
    const dayStart = startOfDay(now);
    const todayEnd = nextDayStart(dayStart);
    const weekEnd = addDays(dayStart, 7);
    const monthEnd = addDays(dayStart, 30);
    const filters: TaskFilters = {
      search: q,
      subject: subjectF,
      chapter: chapterF,
      priority: priorityF,
      status: statusF,
      tag: tagF,
    };
    return sortTasks(
      tasks.filter((t) => {
        const s = t.scheduledAt;
        const d = t.deadlineAt;
        const inRange = (a: number | undefined, b: number | undefined, from: number, to: number) =>
          (a != null && a >= from && a < to) || (b != null && b >= from && b < to);
        switch (view) {
          case "today":
            if (t.status === "completed") return false;
            // Anything overdue or scheduled/due today belongs in Today's focus list.
            if (isTaskOverdue(t, now)) return true;
            if (t.status === "in_progress") return true;
            return inRange(s, d, dayStart, todayEnd);
          case "week":
            if (t.status === "completed") return false;
            return inRange(s, d, dayStart, weekEnd) || isTaskOverdue(t, now);
          case "month":
            if (t.status === "completed") return false;
            return inRange(s, d, dayStart, monthEnd) || isTaskOverdue(t, now);
          case "overdue":
            return isTaskOverdue(t, now);
          case "completed":
            return t.status === "completed";
          default:
            return true;
        }
      }).filter((t) => taskMatches(t, filters, now)),
      now,
    );
  }, [tasks, view, q, subjectF, chapterF, priorityF, statusF, tagF, now]);

  const grouped = useMemo(() => groupBySubjectChapter(plannerFiltered), [plannerFiltered]);
  const summary = useMemo(() => taskSummary(tasks, now), [tasks, now]);

  const activeFilters =
    q.trim() !== "" || subjectF !== "all" || chapterF !== "all" || priorityF !== "all" || statusF !== "all" || tagF !== "all";

  const clearFilters = () => {
    setQ("");
    setSubjectF("all");
    setChapterF("all");
    setPriorityF("all");
    setStatusF("all");
    setTagF("all");
  };

  const viewCounts: Record<PlannerView, number> = useMemo(() => {
    const dayStart = startOfDay(now);
    const todayEnd = nextDayStart(dayStart);
    const weekEnd = addDays(dayStart, 7);
    const monthEnd = addDays(dayStart, 30);
    const inRange = (a: number | undefined, b: number | undefined, from: number, to: number) =>
      (a != null && a >= from && a < to) || (b != null && b >= from && b < to);
    const counts: Record<PlannerView, number> = { all: tasks.length, today: 0, week: 0, month: 0, overdue: 0, completed: 0 };
    for (const t of tasks) {
      if (t.status === "completed") {
        counts.completed += 1;
        continue;
      }
      const over = isTaskOverdue(t, now);
      if (over) counts.overdue += 1;
      if (over || t.status === "in_progress" || inRange(t.scheduledAt, t.deadlineAt, dayStart, todayEnd)) counts.today += 1;
      if (over || inRange(t.scheduledAt, t.deadlineAt, dayStart, weekEnd)) counts.week += 1;
      if (over || inRange(t.scheduledAt, t.deadlineAt, dayStart, monthEnd)) counts.month += 1;
    }
    return counts;
  }, [tasks, now]);

  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display font-bold text-[22px] tracking-tight leading-none">Tasks</h1>
          <p className="text-[13px] text-mut mt-1.5">
            Subject <span className="text-mut/60">›</span> Chapter <span className="text-mut/60">›</span> Task{" "}
            <span className="text-mut/60">›</span> Subtask — plan, focus, and track every step.
          </p>
        </div>
        <Btn variant="primary" size="sm" icon="plus" onClick={() => setCreating(true)}>
          New task
        </Btn>
      </header>

      {/* summary strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" aria-label="Task summary">
        <div className="card p-3.5">
          <p className="tick-label">Open</p>
          <p className="mt-1.5 font-mono font-extrabold text-[20px] tabular leading-none">{summary.open}</p>
          <p className="text-[11px] text-mut mt-1">{summary.inProgress} in progress</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Completed</p>
          <p className="mt-1.5 font-mono font-extrabold text-[20px] tabular leading-none">{summary.completed}</p>
          <p className="text-[11px] text-mut mt-1">{Math.round(summary.completionRate * 100)}% of all tasks</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Overdue</p>
          <p className={`mt-1.5 font-mono font-extrabold text-[20px] tabular leading-none ${summary.overdue > 0 ? "text-danger" : ""}`}>{summary.overdue}</p>
          <p className="text-[11px] text-mut mt-1">{summary.dueToday} due today</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Focus time</p>
          <p className="mt-1.5 font-mono font-extrabold text-[20px] tabular leading-none">{fmtDur(summary.focusMs)}</p>
          <p className="text-[11px] text-mut mt-1">of {estimatedHours(summary.estimatedMs)}h estimated</p>
        </div>
      </section>

      {/* planner tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Planner view">
        {VIEWS.map((v) => (
          <button
            key={v.v}
            type="button"
            className={view === v.v ? "chip-on" : "chip-off"}
            aria-pressed={view === v.v}
            onClick={() => setView(v.v)}
          >
            {v.label}
            <span className="font-mono text-[11px] opacity-70">{viewCounts[v.v]}</span>
          </button>
        ))}
      </div>

      {/* filters */}
      <section className="card p-3.5 space-y-3" aria-label="Task filters">
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-mut pointer-events-none">
            <I n="search" className="h-[18px] w-[18px]" />
          </span>
          <input
            className="input pl-10"
            placeholder="Search title, chapter, topic, tag, notes or subtasks…"
            aria-label="Search tasks"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button type="button" className="icon-btn absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7" onClick={() => setQ("")} aria-label="Clear search">
              <I n="x" className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          <select
            className="input h-9 text-[13px]"
            aria-label="Filter by subject"
            value={subjectF}
            onChange={(e) => {
              setSubjectF(e.target.value);
              setChapterF("all");
            }}
          >
            <option value="all">All subjects</option>
            {subjects.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select className="input h-9 text-[13px]" aria-label="Filter by chapter" value={chapterF} onChange={(e) => setChapterF(e.target.value)}>
            <option value="all">All chapters</option>
            {chapters.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select className="input h-9 text-[13px]" aria-label="Filter by priority" value={priorityF} onChange={(e) => setPriorityF(e.target.value as TaskPriority | "all")}>
            <option value="all">Any priority</option>
            {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
            ))}
          </select>
          <select className="input h-9 text-[13px]" aria-label="Filter by status" value={statusF} onChange={(e) => setStatusF(e.target.value as TaskStatus | "all")}>
            <option value="all">Any status</option>
            {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </select>
          <select className="input h-9 text-[13px]" aria-label="Filter by tag" value={tagF} onChange={(e) => setTagF(e.target.value)}>
            <option value="all">Any tag</option>
            {tags.map((t) => (
              <option key={t} value={t}>#{t}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[12.5px] text-mut" aria-live="polite">
            <strong className="text-ink font-mono">{plannerFiltered.length}</strong> task{plannerFiltered.length === 1 ? "" : "s"} in this view
            {activeTimer && (
              <span className="ml-2 text-pine font-semibold">· timer running — finish it to start another focus session</span>
            )}
          </p>
          {activeFilters && (
            <Btn size="sm" variant="ghost" icon="rotate" onClick={clearFilters}>
              Clear filters
            </Btn>
          )}
        </div>
      </section>

      {/* list */}
      {tasks.length === 0 ? (
        <section className="card">
          <EmptyState
            icon="tasks"
            title="No tasks yet"
            body="Create your first task under a subject and chapter. Add subtasks, schedule it, then focus on it with the stopwatch or Pomodoro."
          >
            <Btn variant="primary" icon="plus" onClick={() => setCreating(true)}>
              Create a task
            </Btn>
          </EmptyState>
        </section>
      ) : plannerFiltered.length === 0 ? (
        <section className="card">
          <EmptyState
            icon={activeFilters ? "search" : "calendar"}
            title={activeFilters ? "No tasks match these filters" : view === "today" ? "Nothing planned for today" : view === "overdue" ? "Nothing overdue" : view === "completed" ? "No completed tasks yet" : "No tasks in this window"}
            body={
              activeFilters
                ? "Try widening the planner window or clearing a filter."
                : view === "today"
                  ? "Schedule a task for today, set a deadline, or switch to All tasks to plan ahead."
                  : "Switch views or create a new task to fill this space."
            }
          >
            {activeFilters ? (
              <Btn variant="soft" icon="rotate" onClick={clearFilters}>Clear filters</Btn>
            ) : (
              <Btn variant="primary" icon="plus" onClick={() => setCreating(true)}>New task</Btn>
            )}
          </EmptyState>
        </section>
      ) : (
        <div className="space-y-6">
          {grouped.map((group) => (
            <section key={group.subject} aria-label={`${group.subject} tasks`}>
              <div className="flex items-center gap-2 mb-3 px-1">
                <span className="h-7 w-7 rounded-lg bg-pine/12 text-pine grid place-items-center shrink-0">
                  <I n="book" className="h-4 w-4" />
                </span>
                <h2 className="font-display font-bold text-[17px] tracking-tight">{group.subject}</h2>
                <span className="text-[12px] text-mut font-mono">
                  {group.chapters.reduce((n, c) => n + c.tasks.length, 0)} task{group.chapters.reduce((n, c) => n + c.tasks.length, 0) === 1 ? "" : "s"}
                </span>
              </div>
              <div className="space-y-4 pl-1 sm:pl-3">
                {group.chapters.map((ch) => (
                  <div key={ch.chapter}>
                    <div className="flex items-center gap-2 mb-2">
                      <I n="chevronDown" className="h-4 w-4 text-mut" />
                      <h3 className="text-[13px] font-bold uppercase tracking-[0.1em] text-mut">{ch.chapter}</h3>
                      <span className="h-px flex-1 bg-line" />
                      <span className="text-[11.5px] font-mono text-mut">{ch.tasks.length}</span>
                    </div>
                    <div className="space-y-2.5">
                      {ch.tasks.map((t) => (
                        <TaskCard
                          key={t.id}
                          task={t}
                          now={now}
                          onOpen={(task) => setDetailId(task.id)}
                          onEdit={(task) => setEditing(task)}
                          onDelete={(task) => setDeleting(task)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <TaskFormModal
        open={creating}
        onClose={() => setCreating(false)}
        task={null}
        existingSubjects={subjects}
        existingChapters={chapters}
        defaultSubject={subjectF !== "all" ? subjectF : undefined}
      />
      <TaskFormModal
        open={editing !== null}
        onClose={() => setEditing(null)}
        task={editing}
        existingSubjects={subjects}
        existingChapters={chapters}
      />
      <TaskDetailModal
        task={detailTask}
        onClose={() => setDetailId(null)}
        onEdit={(t) => {
          setDetailId(null);
          setEditing(t);
        }}
        onDelete={(t) => {
          setDetailId(null);
          setDeleting(t);
        }}
      />
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) void app.deleteTask(deleting.id);
        }}
        title="Delete this task?"
        confirmLabel="Delete task"
        body={
          <>
            <strong className="text-ink">{deleting?.title}</strong> and its subtasks and activity timeline will be removed. Saved
            sessions that were linked to it stay in History. This can&apos;t be undone.
          </>
        }
      />
    </div>
  );
}
