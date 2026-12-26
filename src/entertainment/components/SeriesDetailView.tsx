import { useMemo, useState } from "react";
import { Btn, EmptyState, Field, I } from "../../components/ui";
import { Confirm, Modal } from "./EntModal";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import {
  entSegmentsOf,
  episodeTimerKey,
  fmtEntClock,
  fmtEntDate,
  fmtEntDateTime,
  fmtEntDur,
  fmtEpisodeCode,
  getEntElapsed,
  seriesTimerKey,
} from "../utils";
import { ItemFormModal } from "./ItemFormModal";
import { EpisodeStatusBadge, PosterArt, RatingBadge, WatchStatusBadge } from "./PosterCard";
import { StopwatchPanel } from "./StopwatchPanel";
import { TimerWidget } from "./TimerWidget";

export function SeriesDetailView({ itemId, onBack }: { itemId: string; onBack: () => void }) {
  const {
    items,
    timers,
    getCategoryLabel,
    getSeasonsForItem,
    getEpisodesForSeason,
    getEpisodesForItem,
    getItemSessions,
    getItemWatchMs,
    getEpisodeSessions,
    getEpisodeWatchMs,
    addSeason,
    deleteSeason,
    addEpisode,
    bulkAddEpisodes,
    updateEpisode,
    deleteEpisode,
    startSeriesTimer,
    startEpisodeTimer,
    pauseTimer,
    resumeTimer,
    markEpisodeCompleted,
    rewatchEpisode,
    rewatchSeason,
    restartSeries,
    continueWatchSession,
    deleteItem,
    hasRunningTimer,
  } = useEntertainment();

  const item = items.find((i) => i.id === itemId);
  const now = useEntNow(hasRunningTimer, 500);
  const seasons = useMemo(() => getSeasonsForItem(itemId), [getSeasonsForItem, itemId]);
  const allEpisodes = useMemo(() => getEpisodesForItem(itemId), [getEpisodesForItem, itemId]);
  const allSessions = useMemo(() => getItemSessions(itemId), [getItemSessions, itemId]);

  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [showStopwatch, setShowStopwatch] = useState(false);
  const [expandedSeason, setExpandedSeason] = useState<string | null>(null);
  const [focusedEpId, setFocusedEpId] = useState<string | null>(null);

  // Add season modal
  const [seasonModalOpen, setSeasonModalOpen] = useState(false);
  const [newSeasonTitle, setNewSeasonTitle] = useState("");
  const [newSeasonNum, setNewSeasonNum] = useState("1");

  // Add episode modal
  const [epModalSeasonId, setEpModalSeasonId] = useState<string | null>(null);
  const [newEpTitle, setNewEpTitle] = useState("");
  const [newEpDuration, setNewEpDuration] = useState("45");
  const [bulkCount, setBulkCount] = useState("5");

  const activeSeasonId = expandedSeason ?? seasons[0]?.id ?? null;
  const focusedEp = allEpisodes.find((e) => e.id === focusedEpId) ?? null;

  const completedEpCount = allEpisodes.filter((e) => e.status === "completed").length;
  const totalWatchMs = getItemWatchMs(itemId, now);
  const progressPct = allEpisodes.length > 0 ? Math.round((completedEpCount / allEpisodes.length) * 100) : 0;
  const seriesTKey = seriesTimerKey(itemId);
  const seriesActiveTimer = timers[seriesTKey];
  const seriesSavedOnlyMs = useMemo(
    () =>
      allSessions
        .filter((s) => !seriesActiveTimer || s.id !== seriesActiveTimer.sessionId)
        .reduce((acc, s) => acc + s.durationMs, 0),
    [allSessions, seriesActiveTimer],
  );

  if (!item) {
    return (
      <div className="card">
        <EmptyState icon="tv" title="Series not found" body="This series may have been removed from your library.">
          <Btn variant="outline" onClick={onBack}>
            Back to Library
          </Btn>
        </EmptyState>
      </div>
    );
  }

  const handleAddSeason = async () => {
    const num = Math.max(1, Math.floor(Number(newSeasonNum) || seasons.length + 1));
    const s = await addSeason(item.id, num, newSeasonTitle || `Season ${num}`);
    setExpandedSeason(s.id);
    setNewSeasonTitle("");
    setSeasonModalOpen(false);
  };

  const handleAddSingleEpisode = async () => {
    if (!epModalSeasonId) return;
    const season = seasons.find((s) => s.id === epModalSeasonId);
    if (!season) return;
    const eps = getEpisodesForSeason(season.id);
    const nextNum = eps.reduce((max, e) => Math.max(max, e.episodeNumber), 0) + 1;
    await addEpisode({
      itemId: item.id,
      seasonId: season.id,
      seasonNumber: season.seasonNumber,
      episodeNumber: nextNum,
      title: newEpTitle.trim() || `Episode ${nextNum}`,
      durationMinutes: newEpDuration ? Math.max(1, Math.floor(Number(newEpDuration))) : undefined,
    });
    setNewEpTitle("");
    setEpModalSeasonId(null);
  };

  const handleBulkEpisodes = async () => {
    if (!epModalSeasonId) return;
    const season = seasons.find((s) => s.id === epModalSeasonId);
    if (!season) return;
    await bulkAddEpisodes(
      item.id,
      season.id,
      season.seasonNumber,
      Math.max(1, Math.floor(Number(bulkCount) || 1)),
      newEpDuration ? Math.max(1, Math.floor(Number(newEpDuration))) : undefined,
    );
    setEpModalSeasonId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Btn variant="ghost" size="sm" onClick={onBack}>
          ← Back
        </Btn>
        <div className="flex items-center gap-2 flex-wrap">
          <Btn variant="outline" size="sm" icon="refresh" onClick={() => setConfirmRestart(true)}>
            Restart Series
          </Btn>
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
        <PosterArt title={item.title} posterUrl={item.posterUrl} kind="series" className="w-28 h-40 rounded-xl" />
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <WatchStatusBadge status={item.status} />
            <span className="chip-off h-6 px-2.5 text-[11px] pointer-events-none">
              {getCategoryLabel(item.categoryId)}
            </span>
            <RatingBadge rating={item.rating} />
          </div>
          <h1 className="font-display font-extrabold text-[24px] sm:text-[28px] tracking-tight leading-tight">
            {item.title}
          </h1>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-mut">
            {item.releaseYear && <span>{item.releaseYear}</span>}
            {item.genre && <span>{item.genre}</span>}
            <span>
              {seasons.length} season{seasons.length === 1 ? "" : "s"} · {allEpisodes.length} episode
              {allEpisodes.length === 1 ? "" : "s"}
            </span>
            <span>Added {fmtEntDate(item.dateAdded)}</span>
          </div>
          {item.description && <p className="text-[13.5px] text-ink/85 leading-relaxed">{item.description}</p>}

          {/* Overall progress bar */}
          <div className="pt-2 space-y-1.5 max-w-md">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-bold">
                {completedEpCount} / {allEpisodes.length} episodes watched
              </span>
              <span className="font-mono font-bold text-pine tabular">{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-raise overflow-hidden">
              <div
                className="h-full rounded-full bg-pine transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Direct series timer & stopwatch actions */}
          <div className="pt-2 flex flex-wrap gap-2">
            {!seriesActiveTimer && (
              <Btn variant="primary" size="sm" icon="play" onClick={() => startSeriesTimer(item.id)}>
                {allSessions.length > 0 ? "Resume Timer" : "Start Timer"}
              </Btn>
            )}
            {seriesActiveTimer?.status === "running" && (
              <Btn variant="soft" size="sm" icon="pause" onClick={() => pauseTimer(seriesTKey)}>
                Pause Timer
              </Btn>
            )}
            {seriesActiveTimer?.status === "paused" && (
              <Btn variant="primary" size="sm" icon="play" onClick={() => resumeTimer(seriesTKey)}>
                Resume Timer
              </Btn>
            )}
            <Btn variant="outline" size="sm" icon="clock" onClick={() => setShowStopwatch((v) => !v)}>
              {showStopwatch ? "Hide Stopwatch" : "Stopwatch & Custom"}
            </Btn>
          </div>
        </div>
      </div>

      {/* Series-level Watch Timer */}
      <TimerWidget
        targetKey={seriesTKey}
        title={item.title}
        subtitle={`Series · ${getCategoryLabel(item.categoryId)}`}
        badgeLabel="SERIES"
        onStart={() => startSeriesTimer(item.id)}
        completeLabel="Complete Series"
        previousElapsedMs={seriesSavedOnlyMs}
      />

      {showStopwatch && <StopwatchPanel />}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card p-3.5">
          <p className="tick-label">Series Total</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular text-pine">{fmtEntDur(totalWatchMs)}</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Episodes Done</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">
            {completedEpCount}/{allEpisodes.length}
          </p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Sessions</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">{allSessions.length}</p>
        </div>
        <div className="card p-3.5">
          <p className="tick-label">Completions</p>
          <p className="mt-1 font-mono font-extrabold text-[20px] tabular">{item.completionHistory.length}</p>
        </div>
      </div>

      {/* Focused Episode Independent Timer */}
      {focusedEp && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="tick-label text-pine">
              Active Episode Timer · {fmtEpisodeCode(focusedEp.seasonNumber, focusedEp.episodeNumber)} {focusedEp.title}
            </p>
            <button
              type="button"
              onClick={() => setFocusedEpId(null)}
              className="text-[12px] text-mut hover:text-ink font-semibold"
            >
              Close panel
            </button>
          </div>
          <TimerWidget
            targetKey={episodeTimerKey(focusedEp.id)}
            title={`${item.title} · ${fmtEpisodeCode(focusedEp.seasonNumber, focusedEp.episodeNumber)}`}
            subtitle={focusedEp.title}
            badgeLabel="EPISODE"
            onStart={() => startEpisodeTimer(focusedEp.id)}
            completeLabel="Complete Episode"
            previousElapsedMs={getEpisodeSessions(focusedEp.id)
              .filter((s) => s.id !== timers[episodeTimerKey(focusedEp.id)]?.sessionId)
              .reduce((acc, s) => acc + s.durationMs, 0)}
            targetDurationMs={focusedEp.durationMinutes ? focusedEp.durationMinutes * 60_000 : undefined}
          />
        </div>
      )}

      {/* Seasons & Episodes Manager */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="font-display font-bold text-[19px]">Seasons & Episodes</h2>
          <Btn
            variant="primary"
            size="sm"
            icon="plus"
            onClick={() => {
              setNewSeasonNum(String(seasons.length + 1));
              setNewSeasonTitle(`Season ${seasons.length + 1}`);
              setSeasonModalOpen(true);
            }}
          >
            Add Season
          </Btn>
        </div>

        {seasons.length === 0 ? (
          <div className="card">
            <EmptyState
              icon="layers"
              title="No seasons yet"
              body="Add Season 1 and start tracking episodes with independent timers."
            >
              <Btn variant="primary" size="sm" icon="plus" onClick={() => setSeasonModalOpen(true)}>
                Add First Season
              </Btn>
            </EmptyState>
          </div>
        ) : (
          <div className="space-y-3">
            {seasons.map((season) => {
              const eps = getEpisodesForSeason(season.id);
              const done = eps.filter((e) => e.status === "completed").length;
              const isOpen = activeSeasonId === season.id;
              return (
                <div key={season.id} className="card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setExpandedSeason(isOpen ? null : season.id)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-raise/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="font-display font-bold text-[16px] flex items-center gap-2">
                        <span>{season.title}</span>
                        <span className="font-mono text-[12px] text-mut font-semibold">
                          {done}/{eps.length} done
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <I
                        n="chevronDown"
                        className={`h-4 w-4 text-mut transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-line">
                      <div className="px-4 py-2.5 bg-raise/30 border-b border-line flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <Btn
                            variant="outline"
                            size="sm"
                            icon="plus"
                            onClick={() => setEpModalSeasonId(season.id)}
                          >
                            Add Episodes
                          </Btn>
                          {eps.length > 0 && (
                            <Btn
                              variant="ghost"
                              size="sm"
                              icon="refresh"
                              onClick={() => rewatchSeason(season.id)}
                            >
                              Rewatch Season
                            </Btn>
                          )}
                        </div>
                        <Btn
                          variant="dangersoft"
                          size="sm"
                          icon="trash"
                          onClick={() => deleteSeason(season.id)}
                        >
                          Remove Season
                        </Btn>
                      </div>

                      {eps.length === 0 ? (
                        <div className="p-6 text-center text-[13px] text-mut">
                          No episodes in this season yet. Click “Add Episodes” to create them.
                        </div>
                      ) : (
                        <div className="divide-y divide-line">
                          {eps.map((ep) => {
                            const tKey = episodeTimerKey(ep.id);
                            const t = timers[tKey];
                            const liveMs = getEpisodeWatchMs(ep.id, now);
                            const epSessCount = getEpisodeSessions(ep.id).length;
                            const epRunning = t?.status === "running";
                            const epPaused = t?.status === "paused";
                            return (
                              <div
                                key={ep.id}
                                className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 ${
                                  focusedEpId === ep.id ? "bg-pine/6" : ""
                                }`}
                              >
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-mono text-[12px] font-bold text-pine">
                                      {fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber)}
                                    </span>
                                    <span className="font-semibold text-[14px] truncate">{ep.title}</span>
                                    <EpisodeStatusBadge status={ep.status} />
                                    {ep.watchCount > 1 && (
                                      <span className="text-[10.5px] font-bold text-other">
                                        {ep.watchCount}× watched
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[11.5px] text-mut flex flex-wrap gap-x-3 gap-y-0.5">
                                    <span className="font-mono font-semibold text-ink/80">
                                      Watched {fmtEntDur(liveMs)}
                                      {t ? ` (session ${fmtEntClock(getEntElapsed(t, now))})` : ""}
                                    </span>
                                    {ep.durationMinutes && <span>Target {ep.durationMinutes}m</span>}
                                    <span>{epSessCount} session{epSessCount === 1 ? "" : "s"}</span>
                                    {ep.firstWatchedAt && <span>First {fmtEntDate(ep.firstWatchedAt)}</span>}
                                    {ep.completedAt && <span>Done {fmtEntDate(ep.completedAt)}</span>}
                                  </p>
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                                  {!t && ep.status !== "completed" && (
                                    <Btn
                                      variant="primary"
                                      size="sm"
                                      icon="play"
                                      onClick={() => {
                                        setFocusedEpId(ep.id);
                                        void startEpisodeTimer(ep.id);
                                      }}
                                    >
                                      Start
                                    </Btn>
                                  )}
                                  {epRunning && (
                                    <Btn variant="soft" size="sm" icon="pause" onClick={() => pauseTimer(tKey)}>
                                      Pause
                                    </Btn>
                                  )}
                                  {epPaused && (
                                    <Btn
                                      variant="primary"
                                      size="sm"
                                      icon="play"
                                      onClick={() => {
                                        setFocusedEpId(ep.id);
                                        void resumeTimer(tKey);
                                      }}
                                    >
                                      Resume
                                    </Btn>
                                  )}
                                  {ep.status !== "completed" ? (
                                    <Btn
                                      variant="outline"
                                      size="sm"
                                      icon="check"
                                      onClick={() => markEpisodeCompleted(ep.id)}
                                    >
                                      Done
                                    </Btn>
                                  ) : (
                                    <Btn
                                      variant="outline"
                                      size="sm"
                                      icon="refresh"
                                      onClick={() => {
                                        setFocusedEpId(ep.id);
                                        void rewatchEpisode(ep.id);
                                      }}
                                    >
                                      Rewatch
                                    </Btn>
                                  )}
                                  <button
                                    type="button"
                                    className="icon-btn h-8 w-8"
                                    title="Open episode timer"
                                    onClick={() => setFocusedEpId(ep.id)}
                                  >
                                    <I n="timer" className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn h-8 w-8 hover:text-danger"
                                    title="Delete episode"
                                    onClick={() => deleteEpisode(ep.id)}
                                  >
                                    <I n="trash" className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Personal Notes */}
      {item.notes && (
        <div className="card p-4">
          <p className="tick-label mb-1.5">Personal Notes</p>
          <p className="text-[13.5px] whitespace-pre-wrap text-ink/90 leading-relaxed">{item.notes}</p>
        </div>
      )}

      {/* Series Watch Session History (recent 20) */}
      {allSessions.length > 0 && (
        <div className="card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
            <h2 className="font-display font-bold text-[16px]">Recent Series Sessions</h2>
            <span className="text-[12px] text-mut font-mono">{allSessions.length} total</span>
          </div>
          <div className="divide-y divide-line">
            {allSessions.slice(0, 100).map((s) => {
              const segs = entSegmentsOf(s);
              const isManual = s.durationMs === 0 && s.status === "completed";
              return (
                <div key={s.id} className="px-5 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold truncate flex items-center gap-2 flex-wrap">
                        <span>{s.subtitleSnapshot || s.titleSnapshot}</span>
                        {isManual && (
                          <span className="rounded bg-other/12 text-other px-1.5 py-0.5 text-[10px] font-bold">
                            Manual click
                          </span>
                        )}
                        {segs.length > 1 && (
                          <span className="rounded bg-other/12 text-other px-1.5 py-0.5 text-[10px] font-bold">
                            {segs.length} runs
                          </span>
                        )}
                      </p>
                      <p className="text-[11.5px] text-mut">
                        {isManual
                          ? `Completed ${fmtEntDateTime(s.endedAt ?? s.startedAt)}`
                          : `${fmtEntDateTime(s.startedAt)}${s.endedAt ? ` → ${fmtEntDateTime(s.endedAt)}` : ""} · ${s.status}`}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-pine tabular shrink-0">
                      {isManual ? "—" : fmtEntDur(s.durationMs)}
                    </span>
                    {s.status !== "running" && (
                      <Btn variant={isManual ? "outline" : "primary"} size="sm" icon="play" onClick={() => continueWatchSession(s.id)}>
                        {isManual ? "Timer" : "Continue"}
                      </Btn>
                    )}
                  </div>
                  {segs.length > 1 && (
                    <div className="rounded-lg border border-line bg-raise/25 divide-y divide-line">
                      {segs.map((sg, i) => (
                        <div key={`${s.id}-ss-${i}`} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11.5px] font-mono text-mut flex-wrap">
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
        </div>
      )}

      {/* Add Season Modal */}
      <Modal
        open={seasonModalOpen}
        onClose={() => setSeasonModalOpen(false)}
        title="Add Season"
        footer={
          <>
            <Btn variant="ghost" onClick={() => setSeasonModalOpen(false)}>
              Cancel
            </Btn>
            <Btn variant="primary" onClick={handleAddSeason}>
              Add Season
            </Btn>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Season Number" htmlFor="sn-num">
            <input
              id="sn-num"
              type="number"
              min={1}
              className="input font-mono"
              value={newSeasonNum}
              onChange={(e) => setNewSeasonNum(e.target.value)}
            />
          </Field>
          <Field label="Season Title" htmlFor="sn-title">
            <input
              id="sn-title"
              className="input"
              value={newSeasonTitle}
              onChange={(e) => setNewSeasonTitle(e.target.value)}
              placeholder="Season 2"
            />
          </Field>
        </div>
      </Modal>

      {/* Add Episode Modal */}
      <Modal
        open={Boolean(epModalSeasonId)}
        onClose={() => setEpModalSeasonId(null)}
        title="Add Episodes"
      >
        <div className="space-y-5">
          <div className="space-y-3">
            <p className="tick-label">Add Single Episode</p>
            <Field label="Episode Title" htmlFor="ep-title">
              <input
                id="ep-title"
                className="input"
                value={newEpTitle}
                onChange={(e) => setNewEpTitle(e.target.value)}
                placeholder="e.g. Pilot"
              />
            </Field>
            <Field label="Duration (minutes, optional)" htmlFor="ep-dur">
              <input
                id="ep-dur"
                type="number"
                min={1}
                className="input font-mono"
                value={newEpDuration}
                onChange={(e) => setNewEpDuration(e.target.value)}
                placeholder="45"
              />
            </Field>
            <Btn variant="primary" size="sm" icon="plus" onClick={handleAddSingleEpisode}>
              Add Episode
            </Btn>
          </div>

          <div className="border-t border-line pt-4 space-y-3">
            <p className="tick-label">Quick Bulk Add</p>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label="Number of Episodes" htmlFor="ep-bulk">
                  <input
                    id="ep-bulk"
                    type="number"
                    min={1}
                    max={100}
                    className="input font-mono"
                    value={bulkCount}
                    onChange={(e) => setBulkCount(e.target.value)}
                  />
                </Field>
              </div>
              <Btn variant="outline" onClick={handleBulkEpisodes}>
                Generate
              </Btn>
            </div>
          </div>
        </div>
      </Modal>

      {/* Quick inline edit note: edit episode button via updateEpisode kept ready */}
      <span className="hidden" data-update-ep={typeof updateEpisode} />

      <ItemFormModal open={editOpen} onClose={() => setEditOpen(false)} editing={item} />

      <Confirm
        open={confirmRestart}
        onClose={() => setConfirmRestart(false)}
        onConfirm={() => restartSeries(item.id)}
        tone="primary"
        title="Restart entire series for rewatch?"
        confirmLabel="Restart Series"
        body={
          <p>
            This resets episode statuses so you can watch <strong className="text-ink">{item.title}</strong> again. All
            previous completion dates, watch times, and session histories are permanently preserved.
          </p>
        }
      />

      <Confirm
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          void deleteItem(item.id);
          onBack();
        }}
        title="Delete series from library?"
        confirmLabel="Delete"
        body={
          <p>
            Remove <strong className="text-ink">{item.title}</strong> and its seasons/episodes? Past watch sessions stay
            preserved in Watch History & Heatmap.
          </p>
        }
      />
    </div>
  );
}
