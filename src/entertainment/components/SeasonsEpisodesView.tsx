import { useMemo, useState } from "react";
import { Btn, EmptyState } from "../../components/ui";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import { episodeTimerKey, fmtEntDur, fmtEpisodeCode } from "../utils";
import { EpisodeStatusBadge, PosterArt } from "./PosterCard";

export function SeasonsEpisodesView({
  onOpenSeries,
  onAddSeries,
}: {
  onOpenSeries: (id: string) => void;
  onAddSeries: () => void;
}) {
  const {
    items,
    seasons,
    episodes,
    timers,
    getEpisodeWatchMs,
    startEpisodeTimer,
    pauseTimer,
    resumeTimer,
    markEpisodeCompleted,
    hasRunningTimer,
  } = useEntertainment();
  const now = useEntNow(hasRunningTimer, 1000);
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "not_started" | "watching" | "completed">("all");

  const seriesItems = useMemo(() => items.filter((i) => i.kind === "series"), [items]);

  const filteredEpisodes = useMemo(() => {
    return episodes
      .filter((e) => selectedSeriesId === "all" || e.itemId === selectedSeriesId)
      .filter((e) => statusFilter === "all" || e.status === statusFilter)
      .sort((a, b) => {
        if (a.itemId !== b.itemId) return a.itemId.localeCompare(b.itemId);
        if (a.seasonNumber !== b.seasonNumber) return a.seasonNumber - b.seasonNumber;
        return a.episodeNumber - b.episodeNumber;
      });
  }, [episodes, selectedSeriesId, statusFilter]);

  if (seriesItems.length === 0) {
    return (
      <div className="card">
        <EmptyState
          icon="layers"
          title="No series added yet"
          body="Add a web series, TV show, or anime to manage seasons and individual episode timers."
        >
          <Btn variant="primary" size="sm" icon="plus" onClick={onAddSeries}>
            Add Series
          </Btn>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <select
          className="input h-10 w-auto min-w-[200px]"
          value={selectedSeriesId}
          onChange={(e) => setSelectedSeriesId(e.target.value)}
        >
          <option value="all">All Series ({seriesItems.length})</option>
          {seriesItems.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap gap-1.5">
          {(["all", "not_started", "watching", "completed"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={statusFilter === st ? "chip-on h-8 px-3 text-[12px]" : "chip-off h-8 px-3 text-[12px]"}
            >
              {st === "all"
                ? "All"
                : st === "not_started"
                  ? "Not Started"
                  : st === "watching"
                    ? "Watching"
                    : "Completed"}
            </button>
          ))}
        </div>
      </div>

      {/* Series summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {seriesItems
          .filter((s) => selectedSeriesId === "all" || s.id === selectedSeriesId)
          .map((s) => {
            const sSeasons = seasons.filter((x) => x.itemId === s.id).length;
            const sEps = episodes.filter((x) => x.itemId === s.id);
            const sDone = sEps.filter((e) => e.status === "completed").length;
            const pct = sEps.length > 0 ? Math.round((sDone / sEps.length) * 100) : 0;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onOpenSeries(s.id)}
                className="card p-3.5 flex items-center gap-3.5 text-left hover:border-pine/50 transition-colors"
              >
                <PosterArt title={s.title} posterUrl={s.posterUrl} kind="series" className="w-12 h-16 rounded-lg" />
                <div className="flex-1 min-w-0">
                  <p className="font-display font-bold text-[15px] truncate">{s.title}</p>
                  <p className="text-[12px] text-mut">
                    {sSeasons} seasons · {sDone}/{sEps.length} episodes completed
                  </p>
                  <div className="mt-2 h-1.5 rounded-full bg-raise overflow-hidden">
                    <div className="h-full rounded-full bg-pine" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <span className="font-mono text-[13px] font-bold text-pine tabular">{pct}%</span>
              </button>
            );
          })}
      </div>

      {/* Episode list */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
          <h2 className="font-display font-bold text-[16px]">Episodes</h2>
          <span className="font-mono text-[12px] text-mut">{filteredEpisodes.length} shown</span>
        </div>
        {filteredEpisodes.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-mut">No episodes match the current filters.</div>
        ) : (
          <div className="divide-y divide-line max-h-[540px] overflow-y-auto">
            {filteredEpisodes.slice(0, 100).map((ep) => {
              const parent = items.find((i) => i.id === ep.itemId);
              const tKey = episodeTimerKey(ep.id);
              const t = timers[tKey];
              const watchMs = getEpisodeWatchMs(ep.id, now);
              return (
                <div key={ep.id} className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-bold flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenSeries(ep.itemId)}
                        className="hover:text-pine underline-offset-2 hover:underline"
                      >
                        {parent?.title ?? "Series"}
                      </button>
                      <span className="font-mono text-[12px] text-pine">
                        {fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber)}
                      </span>
                      <span className="font-normal text-mut truncate">{ep.title}</span>
                      <EpisodeStatusBadge status={ep.status} />
                    </p>
                    <p className="text-[11.5px] text-mut font-mono mt-0.5">
                      Watched {fmtEntDur(watchMs)}
                      {ep.durationMinutes ? ` / ${ep.durationMinutes}m` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!t && ep.status !== "completed" && (
                      <Btn variant="primary" size="sm" icon="play" onClick={() => startEpisodeTimer(ep.id)}>
                        Start
                      </Btn>
                    )}
                    {t?.status === "running" && (
                      <Btn variant="soft" size="sm" icon="pause" onClick={() => pauseTimer(tKey)}>
                        Pause
                      </Btn>
                    )}
                    {t?.status === "paused" && (
                      <Btn variant="primary" size="sm" icon="play" onClick={() => resumeTimer(tKey)}>
                        Resume
                      </Btn>
                    )}
                    {ep.status !== "completed" && (
                      <Btn variant="outline" size="sm" icon="check" onClick={() => markEpisodeCompleted(ep.id)}>
                        Done
                      </Btn>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
