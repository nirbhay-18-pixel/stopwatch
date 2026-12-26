import { useMemo } from "react";
import { Btn, EmptyState, I } from "../../components/ui";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import type { EntertainmentKind, EntertainmentSubView } from "../types";
import { fmtEntDate, fmtEntDur, fmtEntHours } from "../utils";
import { PosterArt, WatchStatusBadge } from "./PosterCard";

function KpiCard({ label, value, sub, tone = "text-ink" }: { label: string; value: string | number; sub?: string; tone?: string }) {
  return (
    <div className="card p-4">
      <p className="tick-label">{label}</p>
      <p className={`mt-1.5 font-mono font-extrabold text-[22px] sm:text-[24px] tabular leading-none ${tone}`}>
        {value}
      </p>
      {sub && <p className="mt-1.5 text-[11.5px] text-mut">{sub}</p>}
    </div>
  );
}

export function EntertainmentOverview({
  onOpenItem,
  onNavigate,
  onAdd,
}: {
  onOpenItem: (id: string) => void;
  onNavigate: (sub: EntertainmentSubView) => void;
  onAdd: (kind: EntertainmentKind) => void;
}) {
  const {
    items,
    episodes,
    sessions,
    activeTimersList,
    hasRunningTimer,
    getCategoryLabel,
    getItemWatchMs,
    startMovieTimer,
    startSeriesTimer,
  } = useEntertainment();
  const now = useEntNow(hasRunningTimer, 1000);

  const stats = useMemo(() => {
    const moviesWatched = items.filter((i) => i.kind === "movie" && i.status === "completed").length;
    const seriesCompleted = items.filter((i) => i.kind === "series" && i.status === "completed").length;
    const episodesWatched = episodes.filter((e) => e.status === "completed").length;
    const currentlyWatching = items.filter((i) => i.status === "watching").length;
    const currentlyPaused = items.filter((i) => i.status === "paused").length;
    const completedTitles = items.filter((i) => i.status === "completed").length;

    const activeIds = new Set(activeTimersList.map((t) => t.sessionId));
    const savedMs = sessions
      .filter((s) => !activeIds.has(s.id))
      .reduce((acc, s) => acc + s.durationMs, 0);
    const liveMs = activeTimersList.reduce((acc, t) => {
      const running = t.status === "running" && t.resumeAt ? Math.max(0, now - t.resumeAt) : 0;
      return acc + t.accumulatedMs + running;
    }, 0);
    const totalMs = savedMs + liveMs;
    const totalDays = totalMs / 86_400_000;

    return {
      moviesWatched,
      seriesCompleted,
      episodesWatched,
      totalMs,
      totalDays,
      currentlyWatching,
      currentlyPaused,
      completedTitles,
    };
  }, [items, episodes, sessions, activeTimersList, now]);

  const watchingList = useMemo(
    () =>
      items
        .filter((i) => i.status === "watching" || i.status === "paused")
        .sort((a, b) => (b.lastWatchedAt ?? b.updatedAt) - (a.lastWatchedAt ?? a.updatedAt)),
    [items],
  );

  const recentlyCompleted = useMemo(
    () =>
      items
        .filter((i) => i.status === "completed")
        .sort((a, b) => (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt))
        .slice(0, 6),
    [items],
  );

  return (
    <div className="space-y-6">
      {/* Quick Actions */}
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="tick-label text-pine">Quick Actions</p>
          <p className="text-[13px] text-mut mt-0.5">
            Track movies, series, anime & marathons completely separate from your study timer.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" size="sm" icon="plus" onClick={() => onAdd("movie")}>
            Add Movie
          </Btn>
          <Btn variant="outline" size="sm" icon="plus" onClick={() => onAdd("series")}>
            Add Series
          </Btn>
          <Btn variant="soft" size="sm" icon="play" onClick={() => onNavigate("timer")}>
            Start Watching
          </Btn>
          <Btn variant="ghost" size="sm" icon="history" onClick={() => onNavigate("history")}>
            View History
          </Btn>
          <Btn variant="ghost" size="sm" icon="heatmap" onClick={() => onNavigate("heatmap")}>
            View Heatmap
          </Btn>
        </div>
      </div>

      {/* 8 Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCard label="Movies Watched" value={stats.moviesWatched} tone="text-pine" />
        <KpiCard label="Series Completed" value={stats.seriesCompleted} tone="text-other" />
        <KpiCard label="Episodes Watched" value={stats.episodesWatched} />
        <KpiCard label="Entertainment Hours" value={fmtEntHours(stats.totalMs)} tone="text-pine" sub={fmtEntDur(stats.totalMs)} />
        <KpiCard label="Days Watched" value={`${stats.totalDays.toFixed(1)}d`} />
        <KpiCard label="Currently Watching" value={stats.currentlyWatching} tone="text-pine" />
        <KpiCard label="Currently Paused" value={stats.currentlyPaused} tone="text-study" />
        <KpiCard label="Completed Titles" value={stats.completedTitles} tone="text-other" />
      </div>

      {/* Currently Watching */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-bold text-[19px]">Currently Watching</h2>
          <button
            type="button"
            onClick={() => onNavigate("watching")}
            className="text-[12.5px] font-bold text-pine hover:underline"
          >
            See all →
          </button>
        </div>

        {watchingList.length === 0 ? (
          <div className="card">
            <EmptyState
              icon="play"
              title="Nothing in progress yet"
              body="Add a movie or series and hit Start Watching to track sessions, pause/resume across days, and build your heatmap."
            >
              <div className="flex gap-2">
                <Btn variant="outline" size="sm" icon="plus" onClick={() => onAdd("movie")}>
                  Add Movie
                </Btn>
                <Btn variant="primary" size="sm" icon="plus" onClick={() => onAdd("series")}>
                  Add Series
                </Btn>
              </div>
            </EmptyState>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {watchingList.slice(0, 6).map((item) => {
              const watchMs = getItemWatchMs(item.id, now);
              const eps = item.kind === "series" ? episodes.filter((e) => e.itemId === item.id) : [];
              const done = eps.filter((e) => e.status === "completed").length;
              const progress =
                item.kind === "series" && eps.length > 0
                  ? `${done} / ${eps.length} eps`
                  : item.runtimeMinutes
                    ? `${Math.min(100, Math.round((watchMs / (item.runtimeMinutes * 60_000)) * 100))}%`
                    : "In progress";
              return (
                <div key={item.id} className="card p-4 flex gap-3.5">
                  <PosterArt title={item.title} posterUrl={item.posterUrl} kind={item.kind} className="w-16 h-24 rounded-lg" />
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                    <div>
                      <p className="font-display font-bold text-[16px] truncate">{item.title}</p>
                      <p className="text-[12px] text-mut">
                        {getCategoryLabel(item.categoryId)} · {progress}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                        <WatchStatusBadge status={item.status} />
                        <span className="font-mono text-[12px] font-bold text-pine tabular">{fmtEntDur(watchMs)}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-mut">
                        Last watched: {fmtEntDate(item.lastWatchedAt ?? item.updatedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.kind === "movie" ? (
                        <Btn variant="primary" size="sm" icon="play" onClick={() => startMovieTimer(item.id)}>
                          Resume
                        </Btn>
                      ) : (
                        <Btn variant="primary" size="sm" icon="play" onClick={() => startSeriesTimer(item.id)}>
                          Resume
                        </Btn>
                      )}
                      <Btn variant="outline" size="sm" onClick={() => onOpenItem(item.id)}>
                        View Details
                      </Btn>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Completed */}
      <section className="space-y-3">
        <h2 className="font-display font-bold text-[19px]">Recently Completed</h2>
        {recentlyCompleted.length === 0 ? (
          <div className="card p-6 text-center text-[13px] text-mut">
            Completed movies and series will show up here with their completion dates and total watch time.
          </div>
        ) : (
          <div className="card divide-y divide-line overflow-hidden">
            {recentlyCompleted.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenItem(item.id)}
                className="w-full px-4 py-3 flex items-center gap-3.5 text-left hover:bg-raise/40 transition-colors"
              >
                <PosterArt title={item.title} posterUrl={item.posterUrl} kind={item.kind} className="w-10 h-14 rounded-md" />
                <div className="flex-1 min-w-0">
                  <p className="font-display font-bold text-[14.5px] truncate">{item.title}</p>
                  <p className="text-[12px] text-mut">
                    {getCategoryLabel(item.categoryId)} · Completed {fmtEntDate(item.completedAt)}
                    {item.rewatchCount > 0 && ` · Rewatched ${item.rewatchCount}×`}
                  </p>
                </div>
                <span className="font-mono text-[13.5px] font-bold text-pine tabular shrink-0">
                  {fmtEntDur(getItemWatchMs(item.id, now))}
                </span>
                <I n="arrowRight" className="h-4 w-4 text-mut shrink-0" />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
