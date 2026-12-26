import { useMemo, useState } from "react";
import { Btn, EmptyState, I } from "../../components/ui";
import { Confirm } from "./EntModal";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import { entSegmentsOf, fmtEntDate, fmtEntDateTime, fmtEntDur, movieTimerKey } from "../utils";
import { ItemFormModal } from "./ItemFormModal";
import { PosterArt, RatingBadge, WatchStatusBadge } from "./PosterCard";
import { StopwatchPanel } from "./StopwatchPanel";
import { TimerWidget } from "./TimerWidget";

export function MovieDetailView({ itemId, onBack }: { itemId: string; onBack: () => void }) {
  const {
    items,
    timers,
    getCategoryLabel,
    getItemSessions,
    getItemWatchMs,
    startMovieTimer,
    pauseTimer,
    resumeTimer,
    markMovieCompleted,
    rewatchMovie,
    deleteItem,
    deleteSession,
    continueWatchSession,
    hasRunningTimer,
  } = useEntertainment();

  const item = items.find((i) => i.id === itemId);
  const now = useEntNow(hasRunningTimer, 1000);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showStopwatch, setShowStopwatch] = useState(false);
  const [delSessionId, setDelSessionId] = useState<string | null>(null);

  const sessions = useMemo(() => getItemSessions(itemId), [getItemSessions, itemId]);
  const key = movieTimerKey(itemId);
  const activeTimer = timers[key];
  const savedOnlyMs = useMemo(
    () =>
      sessions
        .filter((s) => !activeTimer || s.id !== activeTimer.sessionId)
        .reduce((acc, s) => acc + s.durationMs, 0),
    [sessions, activeTimer],
  );
  const totalWatchMs = getItemWatchMs(itemId, now);

  if (!item) {
    return (
      <div className="card">
        <EmptyState icon="film" title="Movie not found" body="This movie may have been removed from your library.">
          <Btn variant="outline" onClick={onBack}>
            Back to Library
          </Btn>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Btn variant="ghost" size="sm" onClick={onBack}>
          ← Back
        </Btn>
        <div className="flex items-center gap-2">
          <Btn variant="outline" size="sm" icon="pencil" onClick={() => setEditOpen(true)}>
            Edit
          </Btn>
          <Btn variant="dangersoft" size="sm" icon="trash" onClick={() => setConfirmDelete(true)}>
            Delete
          </Btn>
        </div>
      </div>

      {/* Header card */}
      <div className="card p-5 flex flex-col sm:flex-row gap-5">
        <PosterArt title={item.title} posterUrl={item.posterUrl} kind="movie" className="w-28 h-40 rounded-xl" />
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <WatchStatusBadge status={item.status} />
            <span className="chip-off h-6 px-2.5 text-[11px] pointer-events-none">
              {getCategoryLabel(item.categoryId)}
            </span>
            <RatingBadge rating={item.rating} />
            {item.rewatchCount > 0 && (
              <span className="inline-flex items-center rounded-full bg-pine/10 text-pine px-2.5 py-0.5 text-[11px] font-bold">
                Rewatched {item.rewatchCount}×
              </span>
            )}
          </div>
          <h1 className="font-display font-extrabold text-[24px] sm:text-[28px] tracking-tight leading-tight">
            {item.title}
          </h1>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-mut">
            {item.releaseYear && <span>{item.releaseYear}</span>}
            {item.genre && <span>{item.genre}</span>}
            {item.runtimeMinutes && <span>Runtime {item.runtimeMinutes}m</span>}
            <span>Added {fmtEntDate(item.dateAdded)}</span>
            {item.completedAt && <span>Completed {fmtEntDate(item.completedAt)}</span>}
          </div>
          {item.description && <p className="text-[13.5px] text-ink/85 leading-relaxed">{item.description}</p>}

          <div className="pt-2 flex flex-wrap gap-2">
            {!activeTimer && item.status !== "completed" && (
              <Btn variant="primary" size="sm" icon="play" onClick={() => startMovieTimer(item.id)}>
                {sessions.length > 0 ? "Resume Watching" : "Start Watching"}
              </Btn>
            )}
            {activeTimer?.status === "running" && (
              <Btn variant="soft" size="sm" icon="pause" onClick={() => pauseTimer(key)}>
                Pause
              </Btn>
            )}
            {activeTimer?.status === "paused" && (
              <Btn variant="primary" size="sm" icon="play" onClick={() => resumeTimer(key)}>
                Resume
              </Btn>
            )}
            {item.status !== "completed" && (
              <Btn variant="outline" size="sm" icon="check" onClick={() => markMovieCompleted(item.id)}>
                Complete Movie
              </Btn>
            )}
            {item.status === "completed" && (
              <Btn variant="primary" size="sm" icon="refresh" onClick={() => rewatchMovie(item.id)}>
                Watch Again
              </Btn>
            )}
            <Btn variant="ghost" size="sm" icon="clock" onClick={() => setShowStopwatch((v) => !v)}>
              {showStopwatch ? "Hide Stopwatch" : "Stopwatch & Custom"}
            </Btn>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card p-3.5">
          <p className="tick-label">Total Watched</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular text-pine">{fmtEntDur(totalWatchMs)}</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Sessions</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">{sessions.length}</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Completions</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">{item.completionHistory.length}</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Rewatches</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">{item.rewatchCount}</p>
        </div>
      </div>

      {/* Watch Timer */}
      <TimerWidget
        targetKey={key}
        title={item.title}
        subtitle={`Movie · Cycle #${item.completionHistory.length + 1}`}
        badgeLabel="MOVIE"
        onStart={() => startMovieTimer(item.id)}
        completeLabel="Complete Movie"
        previousElapsedMs={savedOnlyMs}
        targetDurationMs={item.runtimeMinutes ? item.runtimeMinutes * 60_000 : undefined}
      />

      {showStopwatch && <StopwatchPanel />}

      {/* Personal Notes */}
      {item.notes && (
        <div className="card p-4">
          <p className="tick-label mb-1.5">Personal Notes</p>
          <p className="text-[13.5px] whitespace-pre-wrap text-ink/90 leading-relaxed">{item.notes}</p>
        </div>
      )}

      {/* Completion Archive */}
      {item.completionHistory.length > 0 && (
        <div className="card p-4 space-y-2.5">
          <p className="tick-label">Completion History</p>
          <div className="divide-y divide-line">
            {[...item.completionHistory].reverse().map((c) => (
              <div key={c.id} className="py-2 flex items-center justify-between gap-3 text-[13px]">
                <span className="font-semibold">
                  {c.cycle === 1 ? "First watch completed" : `Rewatch #${c.cycle - 1} completed`}
                </span>
                <span className="text-mut text-[12px]">{fmtEntDateTime(c.completedAt)}</span>
                <span className="font-mono font-bold tabular text-pine">{fmtEntDur(c.durationMs)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Viewing Session History */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
          <h2 className="font-display font-bold text-[16px]">Watch Session History</h2>
          <span className="text-[12px] text-mut font-mono">{sessions.length} total</span>
        </div>
        {sessions.length === 0 ? (
          <EmptyState
            icon="history"
            title="No viewing sessions yet"
            body="Start watching above to record your first session. Every pause and resume is saved permanently."
          />
        ) : (
          <div className="divide-y divide-line">
            {sessions.map((s, idx) => {
              const segs = entSegmentsOf(s);
              return (
                <div key={s.id} className="px-5 py-3.5 space-y-2">
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex-1 min-w-[200px]">
                      <p className="text-[13.5px] font-bold flex items-center gap-2 flex-wrap">
                        <span>Session #{sessions.length - idx}</span>
                        {s.rewatchCycle > 1 && (
                          <span className="rounded bg-pine/10 text-pine px-1.5 py-0.5 text-[10px] font-bold">
                            Rewatch #{s.rewatchCycle - 1}
                          </span>
                        )}
                        <span className="rounded bg-raise text-mut px-1.5 py-0.5 text-[10px] font-bold uppercase">
                          {s.status}
                        </span>
                        {segs.length > 1 && (
                          <span className="rounded bg-other/12 text-other px-1.5 py-0.5 text-[10px] font-bold">
                            {segs.length} runs
                          </span>
                        )}
                      </p>
                      <p className="text-[12px] text-mut mt-0.5">
                        Started {fmtEntDateTime(s.startedAt)}
                        {s.endedAt && ` · Stopped ${fmtEntDateTime(s.endedAt)}`}
                        {s.pauseTimestamps.length > 0 && ` · ${s.pauseTimestamps.length} pause(s)`}
                        {s.deviceInfo && ` · ${s.deviceInfo}`}
                      </p>
                    </div>
                    <span className="font-mono font-extrabold text-[15px] tabular text-pine">
                      {fmtEntDur(s.durationMs)}
                    </span>
                    {s.status !== "running" && (
                      <Btn variant="primary" size="sm" icon="play" onClick={() => continueWatchSession(s.id)}>
                        Continue
                      </Btn>
                    )}
                    <button
                      type="button"
                      onClick={() => setDelSessionId(s.id)}
                      className="icon-btn h-8 w-8 hover:text-danger"
                      aria-label="Delete session"
                    >
                      <I n="trash" className="h-4 w-4" />
                    </button>
                  </div>
                  {segs.length > 1 && (
                    <div className="rounded-lg border border-line bg-raise/25 divide-y divide-line">
                      {segs.map((sg, i) => (
                        <div key={`${s.id}-ms-${i}`} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11.5px] font-mono text-mut flex-wrap">
                          <span className="font-bold text-pine">Run #{i + 1}</span>
                          <span className="flex-1">
                            {fmtEntDateTime(sg.startedAt)} → {sg.endedAt ? fmtEntDateTime(sg.endedAt) : "Live"}
                          </span>
                          <span className="font-bold text-ink">{fmtEntDur(sg.durationMs)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ItemFormModal open={editOpen} onClose={() => setEditOpen(false)} editing={item} />

      <Confirm
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          void deleteItem(item.id);
          onBack();
        }}
        title="Delete movie from library?"
        confirmLabel="Delete"
        body={
          <p>
            Remove <strong className="text-ink">{item.title}</strong> from your library? Historical watch sessions stay
            preserved in Watch History & Heatmap.
          </p>
        }
      />

      <Confirm
        open={Boolean(delSessionId)}
        onClose={() => setDelSessionId(null)}
        onConfirm={() => {
          if (delSessionId) void deleteSession(delSessionId);
        }}
        title="Delete watch session?"
        confirmLabel="Delete"
        body={<p>Remove this single session record from your watch history? Total watch time will recalculate automatically.</p>}
      />
    </div>
  );
}
