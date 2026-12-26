import { useMemo, useState } from "react";
import { Btn, EmptyState, Field, I } from "../../components/ui";
import { Confirm, Modal } from "./EntModal";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import {
  MAIN_STOPWATCH_KEY,
  customTimerKey,
  fmtEntClock,
  fmtEntDateTime,
  fmtEntDur,
  getEntElapsed,
} from "../utils";

function SingleStopwatchCard({
  targetKey,
  title,
  subtitle,
  onStart,
  onDelete,
  savedTotalMs = 0,
  sessionCount = 0,
}: {
  targetKey: string;
  title: string;
  subtitle?: string;
  onStart: () => void | Promise<void>;
  onDelete?: () => void;
  savedTotalMs?: number;
  sessionCount?: number;
}) {
  const { timers, laps, settings, pauseTimer, resumeTimer, stopTimer, resetTimer, recordLap } =
    useEntertainment();
  const timer = timers[targetKey];
  const now = useEntNow(timer?.status === "running", 100);
  const [lapLabel, setLapLabel] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

  const elapsed = timer ? getEntElapsed(timer, now) : 0;
  const isRunning = timer?.status === "running";
  const isPaused = timer?.status === "paused";

  const currentLaps = useMemo(() => {
    if (!timer) return [];
    return laps
      .filter((l) => l.sessionId === timer.sessionId)
      .sort((a, b) => b.lapNumber - a.lapNumber);
  }, [laps, timer]);

  const handleReset = () => {
    if (settings.confirmResetTimer) setConfirmReset(true);
    else void resetTimer(targetKey);
  };

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display font-bold text-[16px] truncate">{title}</h3>
          <p className="text-[12px] text-mut truncate">
            {subtitle || "Independent entertainment stopwatch"}
            {savedTotalMs > 0 && ` · Total logged ${fmtEntDur(savedTotalMs)} (${sessionCount} sessions)`}
          </p>
        </div>
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="icon-btn hover:text-danger"
            aria-label={`Delete ${title}`}
          >
            <I n="trash" className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="bg-screen px-5 py-5 text-center border-b border-screenline">
        <p
          className={`font-mono font-extrabold text-[34px] sm:text-[44px] tracking-[0.04em] text-lcd tabular leading-none ${
            isRunning ? "lcd-run" : ""
          }`}
        >
          {fmtEntClock(elapsed, true)}
        </p>
        <p className="mt-2 text-[11px] font-mono text-lcddim">
          {isRunning
            ? "RUNNING"
            : isPaused
              ? "PAUSED · STATE SAVED"
              : "IDLE"}
          {timer && ` · Started ${fmtEntDateTime(timer.startedAt)}`}
        </p>
      </div>

      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-center gap-2">
          {!timer && (
            <Btn variant="primary" size="md" icon="play" onClick={onStart}>
              Start
            </Btn>
          )}
          {isRunning && (
            <Btn variant="soft" size="md" icon="pause" onClick={() => pauseTimer(targetKey)}>
              Pause
            </Btn>
          )}
          {isPaused && (
            <Btn variant="primary" size="md" icon="play" onClick={() => resumeTimer(targetKey)}>
              Resume
            </Btn>
          )}
          {timer && (
            <>
              <Btn
                variant="outline"
                size="md"
                icon="flag"
                onClick={() => {
                  void recordLap(targetKey, lapLabel);
                  setLapLabel("");
                }}
              >
                Lap
              </Btn>
              <Btn variant="primary" size="md" icon="stop" onClick={() => stopTimer(targetKey)}>
                Stop & Save
              </Btn>
              <Btn variant="dangersoft" size="md" icon="rotate" onClick={handleReset}>
                Reset
              </Btn>
            </>
          )}
        </div>

        {timer && (
          <input
            className="input h-9 text-[13px]"
            placeholder="Optional label for next lap (e.g. Episode 2 done)…"
            value={lapLabel}
            onChange={(e) => setLapLabel(e.target.value)}
          />
        )}

        {currentLaps.length > 0 && (
          <div className="rounded-lg border border-line bg-raise/30 divide-y divide-line max-h-48 overflow-y-auto">
            {currentLaps.map((l) => (
              <div key={l.id} className="px-3.5 py-2 flex items-center justify-between gap-3 text-[12.5px]">
                <span className="font-mono font-bold text-mut">#{l.lapNumber}</span>
                <span className="flex-1 truncate font-semibold">{l.label || "Lap"}</span>
                <span className="font-mono text-pine font-bold tabular">+{fmtEntClock(l.lapDurationMs)}</span>
                <span className="font-mono text-mut tabular">{fmtEntClock(l.totalElapsedMs)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <Confirm
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => resetTimer(targetKey)}
        title="Reset stopwatch?"
        confirmLabel="Reset"
        body={<p>Discard the current stopwatch run ({fmtEntDur(elapsed)}) and its unsaved laps?</p>}
      />
    </div>
  );
}

export function StopwatchPanel() {
  const {
    categories,
    customStopwatches,
    startStopwatch,
    startCustomStopwatch,
    addCustomStopwatch,
    deleteCustomStopwatch,
    getCategoryLabel,
  } = useEntertainment();

  const [modalOpen, setModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCat, setNewCat] = useState("movies");
  const [newDesc, setNewDesc] = useState("");
  const [delId, setDelId] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!newTitle.trim()) return;
    await addCustomStopwatch(newTitle, newCat, newDesc);
    setNewTitle("");
    setNewDesc("");
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <SingleStopwatchCard
        targetKey={MAIN_STOPWATCH_KEY}
        title="Entertainment Stopwatch"
        subtitle="General watch stopwatch with persistent lap recording"
        onStart={startStopwatch}
      />

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-[18px]">Custom Stopwatches</h2>
            <p className="text-[13px] text-mut">
              Create dedicated stopwatches for marathons, rewatches, or any viewing session.
            </p>
          </div>
          <Btn variant="primary" size="sm" icon="plus" onClick={() => setModalOpen(true)}>
            New Custom
          </Btn>
        </div>

        {customStopwatches.length === 0 ? (
          <div className="card">
            <EmptyState
              icon="clock"
              title="No custom stopwatches yet"
              body="Track movie rewatches, anime marathons, or weekend binges with their own independent history and laps."
            >
              <Btn variant="outline" size="sm" icon="plus" onClick={() => setModalOpen(true)}>
                Create Custom Stopwatch
              </Btn>
            </EmptyState>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {customStopwatches.map((cw) => (
              <SingleStopwatchCard
                key={cw.id}
                targetKey={customTimerKey(cw.id)}
                title={cw.title}
                subtitle={`${getCategoryLabel(cw.categoryId)}${cw.description ? ` · ${cw.description}` : ""}`}
                onStart={() => startCustomStopwatch(cw.id)}
                onDelete={() => setDelId(cw.id)}
                savedTotalMs={cw.totalDurationMs}
                sessionCount={cw.sessionCount}
              />
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create Custom Stopwatch"
        footer={
          <>
            <Btn variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Btn>
            <Btn variant="primary" onClick={handleCreate} disabled={!newTitle.trim()}>
              Create
            </Btn>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Title *" htmlFor="cw-title">
            <input
              id="cw-title"
              className="input"
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Anime Marathon, Lord of the Rings Rewatch"
            />
          </Field>
          <Field label="Category" htmlFor="cw-cat">
            <select id="cw-cat" className="input" value={newCat} onChange={(e) => setNewCat(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Description (optional)" htmlFor="cw-desc">
            <input
              id="cw-desc"
              className="input"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Optional notes or goal"
            />
          </Field>
        </div>
      </Modal>

      <Confirm
        open={Boolean(delId)}
        onClose={() => setDelId(null)}
        onConfirm={() => {
          if (delId) void deleteCustomStopwatch(delId);
        }}
        title="Delete custom stopwatch?"
        confirmLabel="Delete"
        body={<p>This removes the custom stopwatch card. Past saved sessions remain preserved in Watch History.</p>}
      />
    </div>
  );
}
