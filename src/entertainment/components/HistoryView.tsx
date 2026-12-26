import { useMemo, useState } from "react";
import { Btn, EmptyState, Field, I, Segmented } from "../../components/ui";
import { Confirm, Modal } from "./EntModal";
import { useEntertainment } from "../EntertainmentContext";
import type { EntertainmentWatchSession, SessionStatus } from "../types";
import {
  downloadTextFile,
  entSegmentsOf,
  fmtEntDateTime,
  fmtEntDur,
  fmtEntHours,
  fromEntLocalInput,
  toEntLocalInput,
  watchSessionsToCSV,
} from "../utils";

type HistoryTab = "all" | "movie" | "series" | "episode" | "custom";
type ViewMode = "grouped" | "list";

interface TitleGroup {
  key: string;
  title: string;
  itemId?: string;
  kindLabel: string;
  progressText: string;
  totalMs: number;
  latestAt: number;
  sessions: EntertainmentWatchSession[];
}

export function EntertainmentHistoryView({
  onContinueToTimer,
}: {
  onContinueToTimer?: (targetKey: string) => void;
} = {}) {
  const {
    sessions,
    items,
    seasons,
    episodes,
    categories,
    laps,
    getCategoryLabel,
    deleteSession,
    updateWatchSession,
    continueWatchSession,
  } = useEntertainment();

  const [tab, setTab] = useState<HistoryTab>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grouped");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [openSegments, setOpenSegments] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<EntertainmentWatchSession | null>(null);
  const [delId, setDelId] = useState<string | null>(null);

  // Edit modal state
  const [editing, setEditing] = useState<EntertainmentWatchSession | null>(null);
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editH, setEditH] = useState("0");
  const [editM, setEditM] = useState("0");
  const [editS, setEditS] = useState("0");
  const [editStatus, setEditStatus] = useState<SessionStatus>("completed");
  const [editNotes, setEditNotes] = useState("");

  const openEditModal = (s: EntertainmentWatchSession) => {
    const totalSec = Math.max(0, Math.floor(s.durationMs / 1000));
    setEditing(s);
    setEditStart(toEntLocalInput(s.startedAt));
    setEditEnd(toEntLocalInput(s.endedAt ?? s.startedAt));
    setEditH(String(Math.floor(totalSec / 3600)));
    setEditM(String(Math.floor((totalSec % 3600) / 60)));
    setEditS(String(totalSec % 60));
    setEditStatus(s.status);
    setEditNotes(s.notes ?? "");
  };

  const saveEdit = async () => {
    if (!editing) return;
    const startedAt = fromEntLocalInput(editStart, editing.startedAt);
    const endedAt = fromEntLocalInput(editEnd, startedAt);
    const durationMs =
      ((Math.max(0, Number(editH) || 0) * 3600) +
        (Math.max(0, Number(editM) || 0) * 60) +
        Math.max(0, Number(editS) || 0)) *
      1000;
    await updateWatchSession(editing.id, {
      startedAt,
      endedAt,
      durationMs,
      status: editStatus,
      notes: editNotes.trim(),
    });
    if (detail?.id === editing.id) {
      setDetail({
        ...detail,
        startedAt,
        endedAt,
        durationMs,
        status: editStatus,
        notes: editNotes.trim(),
      });
    }
    setEditing(null);
  };

  const toggleGroup = (key: string) =>
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleSegments = (id: string) =>
    setOpenSegments((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleContinue = async (sessionId: string) => {
    const key = await continueWatchSession(sessionId);
    if (key) onContinueToTimer?.(key);
  };

  const seriesItemIds = useMemo(
    () => new Set(items.filter((i) => i.kind === "series").map((i) => i.id)),
    [items],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

    return sessions
      .filter((s) => {
        if (tab === "movie" && s.sessionKind !== "movie") return false;
        if (tab === "episode" && s.sessionKind !== "episode") return false;
        if (
          tab === "series" &&
          !(s.sessionKind === "series" || s.sessionKind === "episode" || (s.itemId && seriesItemIds.has(s.itemId)))
        ) {
          return false;
        }
        if (tab === "custom" && s.sessionKind !== "custom") return false;
        if (categoryFilter !== "all" && s.categoryId !== categoryFilter) return false;
        if (statusFilter !== "all" && s.status !== statusFilter) return false;
        if (fromMs !== null && s.startedAt < fromMs) return false;
        if (toMs !== null && s.startedAt > toMs) return false;
        if (q) {
          const hay = `${s.titleSnapshot} ${s.subtitleSnapshot ?? ""} ${s.notes ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.startedAt - a.startedAt);
  }, [sessions, tab, categoryFilter, statusFilter, dateFrom, dateTo, search, seriesItemIds]);

  const totalFilteredMs = useMemo(
    () => filtered.reduce((acc, s) => acc + s.durationMs, 0),
    [filtered],
  );

  // Group concisely by title (Movie / Series / Custom Stopwatch)
  const titleGroups = useMemo<TitleGroup[]>(() => {
    const map = new Map<string, { title: string; itemId?: string; sessions: EntertainmentWatchSession[]; totalMs: number; latestAt: number }>();
    for (const s of filtered) {
      const key = s.itemId ?? s.titleSnapshot.toLowerCase();
      const prev = map.get(key);
      if (prev) {
        prev.sessions.push(s);
        prev.totalMs += s.durationMs;
        prev.latestAt = Math.max(prev.latestAt, s.endedAt ?? s.startedAt);
      } else {
        map.set(key, {
          title: s.titleSnapshot,
          itemId: s.itemId,
          sessions: [s],
          totalMs: s.durationMs,
          latestAt: s.endedAt ?? s.startedAt,
        });
      }
    }

    return Array.from(map.entries())
      .map(([key, g]) => {
        const item = g.itemId ? items.find((i) => i.id === g.itemId) : undefined;
        let kindLabel = g.sessions[0]?.sessionKind === "custom" ? "Custom" : "Movie";
        let progressText = `${g.sessions.length} log${g.sessions.length === 1 ? "" : "s"}`;

        if (item?.kind === "series") {
          kindLabel = getCategoryLabel(item.categoryId);
          const sCount = seasons.filter((sn) => sn.itemId === item.id).length || item.plannedSeasons || 0;
          const itemEps = episodes.filter((ep) => ep.itemId === item.id);
          const doneEps = itemEps.filter((ep) => ep.status === "completed").length;
          const totalEps = itemEps.length || item.plannedTotalEpisodes || 0;
          const parts: string[] = [];
          if (sCount > 0) parts.push(`${sCount} Season${sCount === 1 ? "" : "s"}`);
          if (totalEps > 0) parts.push(`${doneEps}/${totalEps} Eps done`);
          parts.push(`${g.sessions.length} log${g.sessions.length === 1 ? "" : "s"}`);
          progressText = parts.join(" · ");
        } else if (item?.kind === "movie") {
          kindLabel = getCategoryLabel(item.categoryId);
          progressText = `${item.status === "completed" ? "Completed" : item.status === "watching" ? "Watching" : "In library"} · ${g.sessions.length} log${g.sessions.length === 1 ? "" : "s"}`;
        }

        return {
          key,
          title: g.title,
          itemId: g.itemId,
          kindLabel,
          progressText,
          totalMs: g.totalMs,
          latestAt: g.latestAt,
          sessions: g.sessions.sort((a, b) => b.startedAt - a.startedAt),
        };
      })
      .sort((a, b) => b.latestAt - a.latestAt);
  }, [filtered, items, seasons, episodes, getCategoryLabel]);

  const detailLaps = useMemo(() => {
    if (!detail) return [];
    return laps.filter((l) => l.sessionId === detail.id).sort((a, b) => a.lapNumber - b.lapNumber);
  }, [laps, detail]);

  const renderSessionRow = (s: EntertainmentWatchSession, nested = false) => {
    const segs = entSegmentsOf(s);
    const isSegOpen = openSegments.has(s.id);
    const isManual = s.durationMs === 0 && s.status === "completed";
    const canContinue = s.status !== "running";

    return (
      <div key={s.id} className={nested ? "bg-raise/18 hover:bg-raise/35 transition-colors" : "hover:bg-raise/30 transition-colors"}>
        <div className={`${nested ? "px-5 py-3" : "px-4 py-3.5"} flex items-center gap-3 flex-wrap`}>
          <button
            type="button"
            onClick={() => setDetail(s)}
            className="flex-1 min-w-[200px] text-left"
          >
            <p className="font-display font-bold text-[14px] flex items-center gap-2 flex-wrap">
              <span>{nested ? (s.subtitleSnapshot || s.titleSnapshot) : s.titleSnapshot}</span>
              {!nested && s.subtitleSnapshot && (
                <span className="font-sans font-semibold text-[12px] text-mut">{s.subtitleSnapshot}</span>
              )}
              <span className="rounded bg-raise px-1.5 py-0.5 text-[10px] font-bold uppercase text-mut">
                {s.sessionKind}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                  s.status === "completed" ? "bg-pine/12 text-pine" : "bg-study/12 text-study"
                }`}
              >
                {s.status}
              </span>
              {isManual && (
                <span className="rounded bg-other/12 px-1.5 py-0.5 text-[10px] font-bold text-other">
                  Manual click
                </span>
              )}
              {segs.length > 1 && (
                <span className="rounded bg-other/12 px-1.5 py-0.5 text-[10px] font-bold text-other">
                  {segs.length} runs
                </span>
              )}
            </p>
            <p className="text-[11.5px] text-mut mt-0.5">
              {isManual
                ? `Completed ${fmtEntDateTime(s.endedAt ?? s.startedAt)}`
                : `${fmtEntDateTime(s.startedAt)}${s.endedAt ? ` → ${fmtEntDateTime(s.endedAt)}` : ""}`}
              {s.notes && s.notes !== "Marked completed manually" ? ` · ${s.notes}` : ""}
              {s.pauseTimestamps.length > 0 && ` · ${s.pauseTimestamps.length} pause(s)`}
            </p>
          </button>

          <span className="font-mono font-extrabold text-[14px] text-pine tabular shrink-0">
            {isManual ? "—" : fmtEntDur(s.durationMs)}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {segs.length > 1 && (
              <button
                type="button"
                onClick={() => toggleSegments(s.id)}
                className="btn-ghost h-8 px-2 text-[11.5px]"
              >
                <I n="chevronDown" className={`h-3.5 w-3.5 transition-transform ${isSegOpen ? "rotate-180" : ""}`} />
                Log
              </button>
            )}
            <button
              type="button"
              onClick={() => openEditModal(s)}
              className="icon-btn h-8 w-8 hover:text-pine"
              title="Edit date, time, duration or notes"
              aria-label="Edit watch log"
            >
              <I n="pencil" className="h-3.5 w-3.5" />
            </button>
            {canContinue && (
              <Btn
                variant={isManual ? "outline" : "primary"}
                size="sm"
                icon="play"
                onClick={() => handleContinue(s.id)}
                title={isManual ? "Start timer for this entry" : `Continue from ${fmtEntDur(s.durationMs)}`}
              >
                {isManual ? "Timer" : "Continue"}
              </Btn>
            )}
            <button
              type="button"
              onClick={() => setDelId(s.id)}
              className="icon-btn h-8 w-8 hover:text-danger"
              aria-label="Delete watch log"
            >
              <I n="trash" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Expandable Start → Stop segment timeline */}
        {isSegOpen && (
          <div className={`${nested ? "px-5" : "px-4"} pb-3`}>
            <div className="rounded-lg border border-line bg-surface divide-y divide-line">
              {segs.map((sg, i) => (
                <div
                  key={`${s.id}-sg-${i}`}
                  className="px-3 py-2 flex items-center justify-between gap-3 text-[11.5px] flex-wrap"
                >
                  <span className="font-mono font-bold text-pine">Run #{i + 1}</span>
                  <span className="flex-1 text-mut font-mono">
                    Started {fmtEntDateTime(sg.startedAt)} →{" "}
                    {sg.endedAt ? `Stopped ${fmtEntDateTime(sg.endedAt)}` : "Watching live"}
                    {sg.pausedMs >= 1000 && ` (paused ${fmtEntDur(sg.pausedMs)})`}
                  </span>
                  <span className="font-mono font-bold tabular text-ink">{fmtEntDur(sg.durationMs)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Tabs + export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "All Activity"],
              ["movie", "Movies"],
              ["series", "Series"],
              ["episode", "Episodes"],
              ["custom", "Custom Stopwatches"],
            ] as Array<[HistoryTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={tab === id ? "chip-on h-8 px-3 text-[12px]" : "chip-off h-8 px-3 text-[12px]"}
            >
              {label}
            </button>
          ))}
        </div>
        <Btn
          variant="outline"
          size="sm"
          icon="download"
          disabled={filtered.length === 0}
          onClick={() =>
            downloadTextFile(
              `entertainment-history-${new Date().toISOString().slice(0, 10)}.csv`,
              watchSessionsToCSV(filtered),
              "text/csv",
            )
          }
        >
          Export CSV
        </Btn>
      </div>

      {/* Filters (fixed layout — zero overflow) */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            className="input h-10 sm:col-span-2 min-w-0"
            placeholder="Filter by title or notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="input h-10 text-[13px] min-w-0"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            className="input h-10 text-[13px] min-w-0"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="running">Running</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
            <option value="stopped">Stopped</option>
          </select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center gap-2 text-[12px] font-semibold text-mut min-w-0">
            <span className="shrink-0 w-10">From</span>
            <input
              type="date"
              className="input h-9 text-[12.5px] px-2.5 flex-1 min-w-0"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="From date"
            />
          </label>
          <label className="flex items-center gap-2 text-[12px] font-semibold text-mut min-w-0">
            <span className="shrink-0 w-10">To</span>
            <input
              type="date"
              className="input h-9 text-[12.5px] px-2.5 flex-1 min-w-0"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To date"
            />
          </label>
        </div>
      </div>

      {/* Summary strip + Concise/List toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="text-[13px] text-mut flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            <strong className="text-ink font-mono">{titleGroups.length}</strong> title
            {titleGroups.length === 1 ? "" : "s"} ·{" "}
            <strong className="text-ink font-mono">{filtered.length}</strong> watch log
            {filtered.length === 1 ? "" : "s"}
          </span>
          <span>
            Total: <strong className="text-pine font-mono">{fmtEntDur(totalFilteredMs)}</strong>{" "}
            <span className="font-mono text-[12px]">({fmtEntHours(totalFilteredMs)})</span>
          </span>
        </div>

        <div className="w-[210px]">
          <Segmented<ViewMode>
            size="sm"
            ariaLabel="History layout"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: "grouped", label: "Concise" },
              { value: "list", label: "All Logs" },
            ]}
          />
        </div>
      </div>

      {/* Concise grouped view (default) OR flat chronological list */}
      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="history"
            title="No matching watch logs"
            body="Every timed watch session, manual completion click, pause, resume, and custom stopwatch run appears here."
          />
        </div>
      ) : viewMode === "grouped" ? (
        <div className="space-y-3">
          {titleGroups.map((g) => {
            const isOpen = expandedGroups.has(g.key);
            return (
              <div key={g.key} className="card overflow-hidden">
                {/* Concise title row */}
                <div className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display font-bold text-[17px] leading-tight truncate">{g.title}</h3>
                      <span className="rounded bg-raise px-2 py-0.5 text-[10.5px] font-bold uppercase text-mut">
                        {g.kindLabel}
                      </span>
                    </div>
                    <p className="text-[12.5px] text-mut mt-1">
                      {g.progressText} · Last updated {fmtEntDateTime(g.latestAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <p className="font-mono font-extrabold text-[16px] text-pine tabular leading-none">
                        {fmtEntDur(g.totalMs)}
                      </p>
                      <p className="font-mono text-[10.5px] text-mut tabular mt-0.5">{fmtEntHours(g.totalMs)}</p>
                    </div>
                    <Btn
                      variant={isOpen ? "soft" : "outline"}
                      size="sm"
                      onClick={() => toggleGroup(g.key)}
                    >
                      <I
                        n="chevronDown"
                        className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                      {isOpen ? "Hide" : "Details"}
                    </Btn>
                  </div>
                </div>

                {/* Expanded list of ALL episodes / sessions for this title */}
                {isOpen && (
                  <div className="border-t border-line divide-y divide-line">
                    {g.sessions.map((s) => renderSessionRow(s, true))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-hidden divide-y divide-line">
          {filtered.map((s) => renderSessionRow(s, false))}
        </div>
      )}

      {/* Session Detail Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title="Watch Log Details"
        wide
        footer={
          detail && (
            <>
              <Btn
                variant="outline"
                size="sm"
                icon="pencil"
                onClick={() => {
                  const s = detail;
                  setDetail(null);
                  openEditModal(s);
                }}
              >
                Edit
              </Btn>
              {detail.status !== "running" && (
                <Btn
                  variant="primary"
                  size="sm"
                  icon="play"
                  onClick={() => {
                    const id = detail.id;
                    setDetail(null);
                    void handleContinue(id);
                  }}
                >
                  {detail.durationMs > 0 ? `Continue from ${fmtEntDur(detail.durationMs)}` : "Start Timer"}
                </Btn>
              )}
            </>
          )
        }
      >
        {detail && (
          <div className="space-y-4">
            <div>
              <h3 className="font-display font-bold text-[18px]">{detail.titleSnapshot}</h3>
              {detail.subtitleSnapshot && <p className="text-[13px] text-mut">{detail.subtitleSnapshot}</p>}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12.5px]">
              <div className="rounded-lg border border-line bg-raise/30 p-3">
                <p className="tick-label">Active Duration</p>
                <p className="font-mono font-extrabold text-[17px] text-pine mt-1">{fmtEntDur(detail.durationMs)}</p>
              </div>
              <div className="rounded-lg border border-line bg-raise/30 p-3">
                <p className="tick-label">Paused Time</p>
                <p className="font-mono font-extrabold text-[17px] mt-1">{fmtEntDur(detail.pausedMs)}</p>
              </div>
              <div className="rounded-lg border border-line bg-raise/30 p-3">
                <p className="tick-label">Cycle</p>
                <p className="font-mono font-extrabold text-[17px] mt-1">
                  {detail.rewatchCycle === 1 ? "First Watch" : `Rewatch #${detail.rewatchCycle - 1}`}
                </p>
              </div>
            </div>

            <div className="space-y-1.5 text-[12.5px] text-mut">
              <p>
                <strong className="text-ink">Started:</strong> {fmtEntDateTime(detail.startedAt)}
              </p>
              <p>
                <strong className="text-ink">Completed / Stopped:</strong>{" "}
                {detail.endedAt ? fmtEntDateTime(detail.endedAt) : "In progress"}
              </p>
              {detail.notes && (
                <p>
                  <strong className="text-ink">Notes:</strong> {detail.notes}
                </p>
              )}
              {detail.deviceInfo && (
                <p>
                  <strong className="text-ink">Device:</strong> {detail.deviceInfo}
                </p>
              )}
            </div>

            {/* Full Start → Stop Segments Log */}
            <div className="pt-2 space-y-1.5">
              <p className="tick-label">
                Start & Stop History ({entSegmentsOf(detail).length} run{entSegmentsOf(detail).length === 1 ? "" : "s"})
              </p>
              <div className="rounded-lg border border-line bg-raise/30 divide-y divide-line">
                {entSegmentsOf(detail).map((sg, i) => (
                  <div
                    key={`${detail.id}-dseg-${i}`}
                    className="px-3 py-2 flex items-center justify-between gap-3 text-[12px] flex-wrap"
                  >
                    <span className="font-mono font-bold text-pine">Run #{i + 1}</span>
                    <span className="flex-1 text-mut font-mono text-[11.5px]">
                      {fmtEntDateTime(sg.startedAt)} → {sg.endedAt ? fmtEntDateTime(sg.endedAt) : "Live now"}
                      {sg.pausedMs >= 1000 && ` · paused ${fmtEntDur(sg.pausedMs)}`}
                    </span>
                    <span className="font-mono font-bold tabular text-ink">{fmtEntDur(sg.durationMs)}</span>
                  </div>
                ))}
              </div>
            </div>

            {detailLaps.length > 0 && (
              <div className="space-y-1.5">
                <p className="tick-label">Recorded Laps</p>
                <div className="rounded-lg border border-line divide-y divide-line">
                  {detailLaps.map((l) => (
                    <div key={l.id} className="px-3 py-2 flex items-center justify-between text-[12.5px]">
                      <span className="font-mono font-bold">#{l.lapNumber}</span>
                      <span className="flex-1 px-2 truncate">{l.label || "Lap"}</span>
                      <span className="font-mono text-pine">+{fmtEntDur(l.lapDurationMs)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edit Watch Log Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit Watch Log"
        footer={
          <>
            <Btn variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Btn>
            <Btn variant="primary" onClick={saveEdit}>
              Save Changes
            </Btn>
          </>
        }
      >
        {editing && (
          <div className="space-y-4">
            <div className="rounded-lg border border-line bg-raise/30 px-3.5 py-2.5">
              <p className="font-display font-bold text-[15px]">{editing.titleSnapshot}</p>
              {editing.subtitleSnapshot && <p className="text-[12px] text-mut">{editing.subtitleSnapshot}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Start Date & Time" htmlFor="edit-ent-start">
                <input
                  id="edit-ent-start"
                  type="datetime-local"
                  className="input text-[13px]"
                  value={editStart}
                  onChange={(e) => setEditStart(e.target.value)}
                />
              </Field>
              <Field label="Completed / Stop Date & Time" htmlFor="edit-ent-end">
                <input
                  id="edit-ent-end"
                  type="datetime-local"
                  className="input text-[13px]"
                  value={editEnd}
                  onChange={(e) => setEditEnd(e.target.value)}
                />
              </Field>
            </div>

            <div>
              <p className="label">Duration (edit to add actual watch time)</p>
              <div className="grid grid-cols-3 gap-2.5">
                <Field label="Hours" htmlFor="edit-ent-h">
                  <input
                    id="edit-ent-h"
                    type="number"
                    min={0}
                    className="input font-mono text-center"
                    value={editH}
                    onChange={(e) => setEditH(e.target.value)}
                  />
                </Field>
                <Field label="Minutes" htmlFor="edit-ent-m">
                  <input
                    id="edit-ent-m"
                    type="number"
                    min={0}
                    max={59}
                    className="input font-mono text-center"
                    value={editM}
                    onChange={(e) => setEditM(e.target.value)}
                  />
                </Field>
                <Field label="Seconds" htmlFor="edit-ent-s">
                  <input
                    id="edit-ent-s"
                    type="number"
                    min={0}
                    max={59}
                    className="input font-mono text-center"
                    value={editS}
                    onChange={(e) => setEditS(e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <Field label="Status" htmlFor="edit-ent-status">
              <select
                id="edit-ent-status"
                className="input"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as SessionStatus)}
              >
                <option value="completed">Completed</option>
                <option value="stopped">Stopped</option>
                <option value="paused">Paused</option>
              </select>
            </Field>

            <Field label="Notes" htmlFor="edit-ent-notes">
              <textarea
                id="edit-ent-notes"
                rows={2}
                className="input h-auto py-2"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="e.g. Watched on Netflix, marked done manually…"
              />
            </Field>
          </div>
        )}
      </Modal>

      <Confirm
        open={Boolean(delId)}
        onClose={() => setDelId(null)}
        onConfirm={() => {
          if (delId) void deleteSession(delId);
        }}
        title="Delete watch log?"
        confirmLabel="Delete"
        body={<p>This permanently removes the selected watch log from History and Heatmap.</p>}
      />
    </div>
  );
}
