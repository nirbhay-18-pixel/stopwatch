import { useMemo, useState } from "react";
import { Btn, EmptyState, I } from "../../components/ui";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import type { EntertainmentKind, LibraryFilter, WatchStatus } from "../types";
import { fmtEntDate, fmtEntDur } from "../utils";
import { PosterArt, RatingBadge, WatchStatusBadge } from "./PosterCard";

export function LibraryView({
  initialFilter = "all",
  onlyWatching = false,
  onOpenItem,
  onAdd,
}: {
  initialFilter?: LibraryFilter;
  onlyWatching?: boolean;
  onOpenItem: (id: string) => void;
  onAdd: (kind: EntertainmentKind) => void;
}) {
  const {
    items,
    episodes,
    getCategoryLabel,
    getItemWatchMs,
    startMovieTimer,
    startSeriesTimer,
    hasRunningTimer,
  } = useEntertainment();
  const now = useEntNow(hasRunningTimer, 1000);

  const [filter, setFilter] = useState<LibraryFilter>(initialFilter);
  const [statusFilter, setStatusFilter] = useState<WatchStatus | "all">(onlyWatching ? "watching" : "all");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "title" | "rating" | "watch">("recent");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (onlyWatching && item.status !== "watching" && item.status !== "paused") return false;
      if (!onlyWatching && statusFilter !== "all" && item.status !== statusFilter) return false;
      if (filter === "movies" && item.kind !== "movie" && item.categoryId !== "movies") return false;
      if (filter === "series" && item.kind !== "series" && item.categoryId !== "web_series") return false;
      if (filter === "tv_shows" && item.categoryId !== "tv_shows") return false;
      if (filter === "anime" && item.categoryId !== "anime") return false;
      if (filter === "documentaries" && item.categoryId !== "documentaries") return false;
      if (
        filter === "other" &&
        ["movies", "web_series", "tv_shows", "anime", "documentaries"].includes(item.categoryId)
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.genre} ${getCategoryLabel(item.categoryId)} ${item.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "rating") return (b.rating ?? -1) - (a.rating ?? -1);
      if (sortBy === "watch") return getItemWatchMs(b.id, now) - getItemWatchMs(a.id, now);
      return (b.lastWatchedAt ?? b.updatedAt) - (a.lastWatchedAt ?? a.updatedAt);
    });
  }, [items, filter, statusFilter, onlyWatching, search, sortBy, getCategoryLabel, getItemWatchMs, now]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <I n="search" className="h-4 w-4 text-mut absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            className="input h-10 pl-10"
            placeholder="Search movies, series, genres…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            className="input h-10 w-auto text-[13px]"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort library"
          >
            <option value="recent">Recently Active</option>
            <option value="watch">Most Watched</option>
            <option value="rating">Highest Rated</option>
            <option value="title">Title A–Z</option>
          </select>
          <Btn variant="outline" size="sm" icon="plus" onClick={() => onAdd("movie")}>
            Add Movie
          </Btn>
          <Btn variant="primary" size="sm" icon="plus" onClick={() => onAdd("series")}>
            Add Series
          </Btn>
        </div>
      </div>

      {/* Category tabs */}
      {!onlyWatching && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All"],
                ["movies", "Movies"],
                ["series", "Series"],
                ["tv_shows", "TV Shows"],
                ["anime", "Anime"],
                ["documentaries", "Docs"],
                ["other", "Custom"],
              ] as Array<[LibraryFilter, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={filter === val ? "chip-on h-8 px-3 text-[12px]" : "chip-off h-8 px-3 text-[12px]"}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            className="input h-9 w-auto text-[12.5px]"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            aria-label="Filter status"
          >
            <option value="all">All Statuses</option>
            <option value="planned">Planned</option>
            <option value="watching">Watching</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      )}

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={onlyWatching ? "play" : "film"}
            title={onlyWatching ? "Nothing currently watching" : "No titles found"}
            body={
              onlyWatching
                ? "Start watching a movie or series episode and it will appear here with quick Resume controls."
                : "Add your first movie, web series, TV show, anime, or documentary to start tracking."
            }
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
          {filtered.map((item) => {
            const watchMs = getItemWatchMs(item.id, now);
            const itemEps = item.kind === "series" ? episodes.filter((e) => e.itemId === item.id) : [];
            const doneEps = itemEps.filter((e) => e.status === "completed").length;
            const progress =
              item.kind === "series" && itemEps.length > 0
                ? `${doneEps}/${itemEps.length} episodes`
                : item.runtimeMinutes
                  ? `${Math.min(100, Math.round((watchMs / (item.runtimeMinutes * 60_000)) * 100))}%`
                  : item.status === "completed"
                    ? "100%"
                    : "In progress";

            return (
              <div
                key={item.id}
                className="card p-4 flex gap-3.5 hover:border-pine/45 transition-colors"
              >
                <PosterArt
                  title={item.title}
                  posterUrl={item.posterUrl}
                  kind={item.kind}
                  className="w-16 h-24 rounded-lg"
                />
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenItem(item.id)}
                        className="font-display font-bold text-[16px] leading-snug text-left hover:text-pine truncate"
                      >
                        {item.title}
                      </button>
                      <RatingBadge rating={item.rating} />
                    </div>
                    <p className="mt-1 text-[12px] text-mut flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{getCategoryLabel(item.categoryId)}</span>
                      {item.releaseYear && <span>· {item.releaseYear}</span>}
                      <span>· {progress}</span>
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                      <WatchStatusBadge status={item.status} />
                      <span className="font-mono text-[11.5px] font-bold text-pine tabular">
                        {fmtEntDur(watchMs)}
                      </span>
                      {item.lastWatchedAt && (
                        <span className="text-[11px] text-mut">Last {fmtEntDate(item.lastWatchedAt)}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Btn variant="outline" size="sm" onClick={() => onOpenItem(item.id)}>
                      View Details
                    </Btn>
                    {item.kind === "movie" && item.status !== "completed" && (
                      <Btn variant="primary" size="sm" icon="play" onClick={() => startMovieTimer(item.id)}>
                        {watchMs > 0 ? "Resume" : "Start Timer"}
                      </Btn>
                    )}
                    {item.kind === "series" && (
                      <>
                        <Btn variant="primary" size="sm" icon="play" onClick={() => startSeriesTimer(item.id)}>
                          {watchMs > 0 ? "Resume" : "Start Timer"}
                        </Btn>
                        <Btn variant="soft" size="sm" onClick={() => onOpenItem(item.id)}>
                          Episodes
                        </Btn>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
