/* ---------------------------------------------------------------------------
   Study Sources & Intelligent Study Workspace
   Tabs:
     • Workspace  — Official YouTube IFrame Player + video-level monitoring +
                    ChatGPT / NotebookLM launch panels + live state indicator
     • Sources    — Approved websites & YouTube video library CRUD
     • Analytics  — Verified productive vs distracted vs idle vs unverified
                    time, platform/video charts & 12-week heatmap
     • Rules      — Grace period, idle timeout, auto-pause, resume confirmation,
                    strict/flexible mode & transparent privacy notice
   --------------------------------------------------------------------------- */
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { useStudyPlayer } from "../state/StudyPlayerContext";
import { Btn, Confirm, EmptyState, Field, I, Modal, Segmented } from "../components/ui";
import { fmtClock, fmtDate, fmtDur, fmtTime } from "../lib/core";
import {
  computeActivityAnalytics,
  extractYouTubeVideoId,
  fmtVideoTime,
  groupActivityRecords,
  isValidHttpUrl,
  sourceTimeTotals,
  type ActivityGroup,
  type ActivityPeriod,
  type ActivityState,
  type ApprovedVideo,
  type MonitoringMode,
  type SourceKind,
  type StudySource,
} from "../lib/studyActivity";

type SubTab = "workspace" | "sources" | "analytics" | "rules";

const STATE_META: Record<ActivityState, { label: string; cls: string; dot: string }> = {
  PRODUCTIVE: { label: "Productive", cls: "text-pine bg-pine/12 border-pine/35", dot: "bg-pine" },
  IDLE: { label: "Idle", cls: "text-study bg-study/12 border-study/35", dot: "bg-study" },
  DISTRACTED: { label: "Distracted", cls: "text-danger bg-danger/12 border-danger/35", dot: "bg-danger" },
  PAUSED: { label: "Paused", cls: "text-mut bg-raise border-line", dot: "bg-mut" },
  UNVERIFIED: { label: "Unverified", cls: "text-other bg-other/12 border-other/35", dot: "bg-other" },
};

const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  youtube: "YouTube",
  chatgpt: "ChatGPT",
  notebooklm: "NotebookLM",
  custom: "Custom website",
};

const PERIODS: Array<{ v: ActivityPeriod; label: string }> = [
  { v: "today", label: "Today" },
  { v: "week", label: "This week" },
  { v: "month", label: "This month" },
  { v: "year", label: "This year" },
  { v: "all", label: "All time" },
];

function StateBadge({ state }: { state: ActivityState }) {
  const m = STATE_META[state];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.12em] whitespace-nowrap ${m.cls}`}>
      <span className={`h-2 w-2 rounded-full ${m.dot} ${state === "PRODUCTIVE" ? "animate-pulse" : ""}`} />
      {m.label}
    </span>
  );
}

function ActivityGroupList({
  groups,
  showDate = false,
  onDeleteRecord,
  maxHeightClass = "max-h-[340px]",
}: {
  groups: ActivityGroup[];
  showDate?: boolean;
  onDeleteRecord?: (id: string) => void;
  maxHeightClass?: string;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <ul className={`space-y-2 ${maxHeightClass} overflow-y-auto pr-1`}>
      {groups.map((g) => {
        const isOpen = expanded.has(g.key);
        const isUnverifiedLaunch = g.classification === "UNVERIFIED" && g.totalDurationMs === 0;
        const mirroredToHistory =
          g.sourceKind === "youtube" && Boolean(g.videoId) && g.verified && g.classification === "PRODUCTIVE" && g.totalDurationMs >= 1000;
        const count = g.items.length;

        return (
          <li key={g.key} className="rounded-lg border border-line bg-surface px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-semibold truncate">{g.title}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-mut">
                  <span>
                    {g.classification} {g.verified ? "· verified" : "· unverified"}
                  </span>
                  {mirroredToHistory && (
                    <span className="rounded bg-pine/10 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.08em] text-pine">
                      In History
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="font-mono text-[12px] font-extrabold tabular leading-tight">
                  {isUnverifiedLaunch ? "Opened" : fmtDur(g.totalDurationMs)}
                </p>
                <p className="font-mono text-[10px] text-mut mt-0.5">
                  {showDate ? `${fmtDate(g.latestStartedAt)} · ` : ""}
                  {fmtTime(g.latestStartedAt)}
                </p>
              </div>
            </div>

            <div className="mt-2 pt-1.5 border-t border-line/70 flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono text-mut tabular">
                {count} {isUnverifiedLaunch ? (count === 1 ? "launch" : "launches") : count === 1 ? "interval" : "intervals"}
                {count > 1 && !isUnverifiedLaunch ? ` · ${fmtTime(g.firstStartedAt)} – ${fmtTime(g.lastEndedAt)}` : ""}
              </span>
              <button
                type="button"
                onClick={() => toggle(g.key)}
                aria-expanded={isOpen}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-pine hover:underline shrink-0"
              >
                {isOpen ? "Hide details" : "Details"}
                <I
                  n="chevronDown"
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                />
              </button>
            </div>

            {isOpen && (
              <ul className="mt-2 space-y-1.5 animate-view">
                {g.items.map((r) => {
                  const endTs = Math.max(r.endedAt, r.startedAt + Math.max(0, r.durationMs));
                  const isLaunch = r.classification === "UNVERIFIED" && r.durationMs === 0;
                  return (
                    <li
                      key={r.id}
                      className="rounded-md bg-raise/60 px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1 font-mono text-[10.5px] text-mut tabular">
                        {showDate && <span className="mr-1.5">{fmtDate(r.startedAt)}</span>}
                        <span className="text-ink/85">{fmtTime(r.startedAt)}</span>
                        {!isLaunch && (
                          <>
                            <span> – </span>
                            <span className="text-ink/85">{fmtTime(endTs)}</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[11px] font-bold tabular text-ink">
                          {isLaunch ? "Opened" : fmtDur(r.durationMs)}
                        </span>
                        {onDeleteRecord && (
                          <button
                            type="button"
                            className="icon-btn h-6 w-6 hover:text-danger"
                            onClick={() => onDeleteRecord(r.id)}
                            aria-label="Delete activity interval"
                          >
                            <I n="trash" className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* =========================== Main View =================================== */

export function StudySourcesView() {
  const { workspaceFocusTick } = useStudyPlayer();
  const [tab, setTab] = useState<SubTab>("workspace");

  /* Returning via the persistent mini-player always opens the Workspace player slot. */
  useEffect(() => {
    if (workspaceFocusTick > 0) setTab("workspace");
  }, [workspaceFocusTick]);

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display font-bold text-[22px] tracking-tight leading-none">Study Sources</h1>
          <p className="text-[13px] text-mut mt-1.5">
            Browser-safe study workspace with official YouTube video verification. No extensions or external monitoring.
          </p>
        </div>
        <div className="w-full sm:w-auto sm:min-w-[380px]">
          <Segmented
            size="sm"
            ariaLabel="Study Sources section"
            value={tab}
            onChange={setTab}
            options={[
              { value: "workspace", label: "Workspace", icon: "play" },
              { value: "sources", label: "Sources", icon: "globe" },
              { value: "analytics", label: "Analytics", icon: "chart" },
              { value: "rules", label: "Rules", icon: "sliders" },
            ]}
          />
        </div>
      </header>

      {tab === "workspace" && <WorkspaceTab onGoSources={() => setTab("sources")} />}
      {tab === "sources" && <SourcesTab />}
      {tab === "analytics" && <AnalyticsTab />}
      {tab === "rules" && <RulesTab />}
    </div>
  );
}

/* =========================== Workspace Tab =============================== */

function WorkspaceTab({ onGoSources }: { onGoSources: () => void }) {
  const {
    studySources,
    approvedVideos,
    activityRecords,
    recordActivity,
    addApprovedVideo,
    toast,
  } = useApp();

  const {
    loadedVideoId,
    loadedTitle,
    ytState,
    ytReady,
    isPlaying,
    isApproved,
    currentTimeSec,
    durationSec,
    isMuted,
    playbackRate,
    loadVideo,
    restartVideoFromStart,
    togglePlayPause,
    seekTo,
    skipBy,
    toggleMute,
    cyclePlaybackRate,
    toggleFullscreen,
    closePlayer,
    savedPositions,
    decision,
    awaitingResumeConfirm,
    pauseReason,
    liveSegmentMs,
    displayProductiveMs,
    sessionIdleMs,
    sessionDistractedMs,
    flushSegment,
    pauseTracking,
    resumeTracking,
    registerWorkspaceSlot,
  } = useStudyPlayer();

  const ytSource = useMemo(() => studySources.find((s) => s.kind === "youtube") ?? null, [studySources]);
  const chatGptSource = useMemo(() => studySources.find((s) => s.kind === "chatgpt") ?? null, [studySources]);
  const notebookSource = useMemo(() => studySources.find((s) => s.kind === "notebooklm") ?? null, [studySources]);
  const enabledCustomSources = useMemo(
    () => studySources.filter((s) => s.kind === "custom" && s.enabled),
    [studySources],
  );
  const approvedList = useMemo(() => approvedVideos.filter((v) => v.approved), [approvedVideos]);
  const videoTitleById = useMemo(
    () => new Map(approvedVideos.map((v) => [v.videoId, v.title])),
    [approvedVideos],
  );

  const [urlInput, setUrlInput] = useState("");
  const slotRef = useRef<HTMLDivElement | null>(null);

  /* Register the docking slot for the persistent app-level YouTube player.
     Unmounting this tab NEVER destroys or pauses the video — it simply floats
     into the bottom-right mini-player while productive tracking pauses. */
  useEffect(() => {
    registerWorkspaceSlot(slotRef.current);
    return () => registerWorkspaceSlot(null);
  }, [registerWorkspaceSlot]);

  const handleLoadUrl = () => {
    const id = extractYouTubeVideoId(urlInput);
    if (!id) {
      toast("error", "Paste a valid YouTube video URL or 11-character video ID.");
      return;
    }
    loadVideo(id);
    setUrlInput("");
  };

  const handleExternalLaunch = async (source: StudySource) => {
    if (!isValidHttpUrl(source.url)) return;
    window.open(source.url, "_blank", "noopener,noreferrer");
    const now = Date.now();
    await recordActivity({
      sourceId: source.id,
      sourceName: source.name,
      sourceKind: source.kind,
      classification: "UNVERIFIED",
      verified: false,
      startedAt: now,
      endedAt: now,
      durationMs: 0,
      idleMs: 0,
    });
    toast("info", `Opened ${source.name} externally — activity outside MyTimer is marked UNVERIFIED.`);
  };

  const groupedRecent = useMemo(() => groupActivityRecords(activityRecords).slice(0, 10), [activityRecords]);

  return (
    <div className="space-y-4">
      {/* Live status & productive timer strip */}
      <section className="card p-4 sm:p-5" aria-label="Live activity status">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <StateBadge state={decision.state} />
              <span className="text-[12px] font-semibold text-mut truncate">
                {ytSource?.name ?? "YouTube"}
                {loadedVideoId && (
                  <> · <span className="text-ink">{loadedTitle || videoTitleById.get(loadedVideoId) || loadedVideoId}</span></>
                )}
              </span>
            </div>
            <p className="text-[12.5px] text-mut">{decision.reason}</p>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            <div className="text-right">
              <p className="tick-label">Verified productive</p>
              <p className="font-mono font-extrabold text-[26px] tabular leading-none text-pine">
                {fmtClock(displayProductiveMs)}
              </p>
            </div>
            {sessionDistractedMs > 0 && (
              <div className="text-right">
                <p className="tick-label">Distracted</p>
                <p className="font-mono font-bold text-[16px] tabular text-danger leading-none">
                  {fmtDur(sessionDistractedMs)}
                </p>
              </div>
            )}
            {sessionIdleMs > 0 && (
              <div className="text-right">
                <p className="tick-label">Idle</p>
                <p className="font-mono font-bold text-[16px] tabular text-study leading-none">
                  {fmtDur(sessionIdleMs)}
                </p>
              </div>
            )}
            {decision.state === "PRODUCTIVE" && (
              <Btn size="sm" variant="outline" icon="pause" onClick={pauseTracking}>
                Pause timer
              </Btn>
            )}
            {liveSegmentMs >= 1000 && (
              <Btn size="sm" variant="outline" icon="stop" onClick={() => void flushSegment()}>
                Save segment
              </Btn>
            )}
          </div>
        </div>

        {awaitingResumeConfirm && (
          <div className="mt-3 rounded-xl border border-study/40 bg-study/10 p-3 flex flex-wrap items-center justify-between gap-3" role="status">
            <p className="text-[13px] font-semibold">
              {pauseReason === "manual"
                ? "Productive timer is paused. Click Resume tracking when you're ready."
                : pauseReason === "navigation"
                  ? isPlaying
                    ? "Productive tracking paused while you visited another section — your video kept playing. Resume tracking when you're ready."
                    : "Productive tracking paused while you visited another section. Resume tracking when ready."
                  : "Welcome back — productive tracking paused while you were away. Click Resume tracking when ready."}
            </p>
            <div className="flex gap-2">
              <Btn size="sm" variant="primary" icon="play" onClick={resumeTracking}>
                Resume tracking
              </Btn>
            </div>
          </div>
        )}
      </section>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
        {/* Player + URL loader */}
        <div className="space-y-4 min-w-0">
          <section className="card p-4 space-y-3" aria-label="YouTube study player">
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                className="input flex-1 min-w-[200px]"
                placeholder="Paste any YouTube URL or video ID to load in workspace…"
                aria-label="YouTube video URL or ID"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleLoadUrl();
                }}
              />
              <Btn variant="primary" icon="play" onClick={handleLoadUrl}>
                Load video
              </Btn>
            </div>

            {/* Docking slot: the single persistent app-level YT.Player positions over this box. */}
            <div
              ref={slotRef}
              className="relative aspect-video w-full rounded-xl overflow-hidden border border-line bg-screen"
            >
              {!loadedVideoId && (
                <div className="absolute inset-0 grid place-items-center p-6 text-center">
                  <div className="max-w-sm space-y-2">
                    <span className="mx-auto h-12 w-12 rounded-2xl bg-white/10 text-lcd grid place-items-center">
                      <I n="play" className="h-5 w-5" />
                    </span>
                    <p className="font-display font-bold text-[16px] text-white">Official YouTube Study Player</p>
                    <p className="text-[12.5px] text-white/70">
                      Load an approved educational video above or from your library. Playback continues smoothly when
                      you browse other MyTimer sections.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Custom playback controls outside the iframe — keep the paused frame unobstructed. */}
            {loadedVideoId && (
              <div
                className="rounded-xl border border-line bg-raise/60 px-3 py-2.5 space-y-2"
                aria-label="Custom video playback controls"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-[11px] font-bold tabular text-ink/85 w-[44px] shrink-0">
                    {fmtVideoTime(currentTimeSec)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, Math.floor(durationSec))}
                    step={1}
                    value={Math.min(
                      Math.floor(currentTimeSec),
                      Math.max(1, Math.floor(durationSec)),
                    )}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    disabled={!ytReady || durationSec <= 0}
                    aria-label="Seek video timeline"
                    className="flex-1 min-w-0 accent-[rgb(var(--pine))] cursor-pointer disabled:opacity-40"
                  />
                  <span className="font-mono text-[11px] tabular text-mut w-[44px] text-right shrink-0">
                    {durationSec > 0 ? fmtVideoTime(durationSec) : "--:--"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Btn
                      size="sm"
                      variant={isPlaying ? "soft" : "primary"}
                      icon={isPlaying ? "pause" : "play"}
                      disabled={!ytReady}
                      onClick={togglePlayPause}
                    >
                      {isPlaying ? "Pause" : ytState === 0 ? "Replay" : "Play"}
                    </Btn>
                    <button
                      type="button"
                      className="h-8 px-2 rounded-lg border border-line bg-surface font-mono text-[11px] font-bold text-ink hover:border-mut/50 disabled:opacity-40"
                      disabled={!ytReady}
                      onClick={() => skipBy(-10)}
                      aria-label="Rewind 10 seconds"
                    >
                      -10s
                    </button>
                    <button
                      type="button"
                      className="h-8 px-2 rounded-lg border border-line bg-surface font-mono text-[11px] font-bold text-ink hover:border-mut/50 disabled:opacity-40"
                      disabled={!ytReady}
                      onClick={() => skipBy(10)}
                      aria-label="Forward 10 seconds"
                    >
                      +10s
                    </button>
                    <span className="ml-1 text-[11px] font-semibold text-mut hidden sm:inline">
                      {ytState === 1
                        ? "Playing"
                        : ytState === 2
                          ? "Paused"
                          : ytState === 3
                            ? "Buffering…"
                            : ytState === 0
                              ? "Ended"
                              : ytReady
                                ? "Ready"
                                : "Loading…"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="h-8 px-2.5 rounded-lg border border-line bg-surface font-mono text-[11px] font-bold text-ink hover:border-mut/50 disabled:opacity-40"
                      disabled={!ytReady}
                      onClick={cyclePlaybackRate}
                      aria-label="Change playback speed"
                      title="Cycle playback speed"
                    >
                      {playbackRate}x
                    </button>
                    <button
                      type="button"
                      className="h-8 px-2.5 rounded-lg border border-line bg-surface text-[11px] font-semibold text-ink hover:border-mut/50 disabled:opacity-40"
                      disabled={!ytReady}
                      onClick={toggleMute}
                      aria-label={isMuted ? "Unmute video" : "Mute video"}
                    >
                      {isMuted ? "Unmute" : "Mute"}
                    </button>
                    <button
                      type="button"
                      className="h-8 px-2.5 rounded-lg border border-line bg-surface text-[11px] font-semibold text-ink hover:border-mut/50 disabled:opacity-40"
                      disabled={!ytReady}
                      onClick={toggleFullscreen}
                      aria-label="Enter fullscreen"
                    >
                      Fullscreen
                    </button>
                  </div>
                </div>
              </div>
            )}

            {loadedVideoId && !isApproved && (
              <div className="rounded-xl border border-danger/35 bg-danger/8 p-3 flex flex-wrap items-center justify-between gap-2" role="alert">
                <p className="text-[12.5px] text-danger font-semibold">
                  This video ID (<span className="font-mono">{loadedVideoId}</span>) is not approved — productive counting is stopped.
                </p>
                <Btn
                  size="sm"
                  variant="soft"
                  icon="check"
                  onClick={() =>
                    void addApprovedVideo({
                      urlOrId: loadedVideoId,
                      title: loadedTitle || `Video ${loadedVideoId}`,
                      subject: "General",
                      sourceId: ytSource?.id,
                      approved: true,
                    })
                  }
                >
                  Approve video
                </Btn>
              </div>
            )}

            {loadedVideoId && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-mut">
                <p>
                  Video ID <span className="font-mono font-bold text-ink">{loadedVideoId}</span> ·{" "}
                  {ytReady ? (isApproved ? "Approved for verified study time" : "Not approved (distracted if playing)") : "Loading player…"}
                  {savedPositions[loadedVideoId] && (
                    <>
                      {" "}· <span className="font-mono font-semibold text-pine">Resumes at {fmtVideoTime(savedPositions[loadedVideoId].seconds)}</span>
                    </>
                  )}
                </p>
                <div className="flex items-center gap-1">
                  {savedPositions[loadedVideoId] && (
                    <Btn size="sm" variant="ghost" icon="rotate" onClick={() => restartVideoFromStart(loadedVideoId)}>
                      Start over
                    </Btn>
                  )}
                  <Btn size="sm" variant="ghost" icon="x" onClick={closePlayer}>
                    Close player
                  </Btn>
                </div>
              </div>
            )}
          </section>

          {/* External Launch Panels (ChatGPT, NotebookLM, Custom) */}
          <section className="grid sm:grid-cols-2 gap-3" aria-label="External study tools">
            {chatGptSource && chatGptSource.enabled && (
              <div className="card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-[15px]">{chatGptSource.name}</h3>
                  <StateBadge state="UNVERIFIED" />
                </div>
                <p className="text-[12px] text-mut leading-snug">
                  Opens in an external tab. Browsers do not allow monitoring external tabs without extensions, so this
                  launch is logged as unverified — never counted as verified productive time.
                </p>
                <Btn size="sm" variant="outline" icon="arrowRight" onClick={() => void handleExternalLaunch(chatGptSource)}>
                  Open ChatGPT
                </Btn>
              </div>
            )}
            {notebookSource && notebookSource.enabled && (
              <div className="card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-[15px]">{notebookSource.name}</h3>
                  <StateBadge state="UNVERIFIED" />
                </div>
                <p className="text-[12px] text-mut leading-snug">
                  Opens in an external tab. External activity is not monitored and stays strictly separated from verified
                  productive study totals.
                </p>
                <Btn size="sm" variant="outline" icon="arrowRight" onClick={() => void handleExternalLaunch(notebookSource)}>
                  Open NotebookLM
                </Btn>
              </div>
            )}
            {enabledCustomSources.map((src) => (
              <div key={src.id} className="card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-[15px] truncate">{src.name}</h3>
                  <StateBadge state="UNVERIFIED" />
                </div>
                <p className="text-[12px] text-mut leading-snug">{src.category} · opens externally.</p>
                <Btn size="sm" variant="outline" icon="arrowRight" onClick={() => void handleExternalLaunch(src)}>
                  Open {src.name}
                </Btn>
              </div>
            ))}
          </section>
        </div>

        {/* Approved video library + recent session history */}
        <div className="space-y-4 min-w-0">
          <section className="card p-4" aria-label="Approved video library">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-display font-bold text-[15px]">Approved videos</h2>
              <Btn size="sm" variant="ghost" icon="plus" onClick={onGoSources}>
                Manage
              </Btn>
            </div>
            {approvedList.length === 0 ? (
              <p className="text-[12.5px] text-mut">
                No approved videos yet. Add educational YouTube videos in the Sources tab to track verified playback.
              </p>
            ) : (
              <ul className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                {approvedList.map((v) => {
                  const active = loadedVideoId === v.videoId;
                  const saved = savedPositions[v.videoId];
                  return (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => loadVideo(v.videoId, v.title)}
                        className={`w-full text-left rounded-xl border p-2.5 transition-colors ${
                          active ? "border-pine bg-pine/8" : "border-line bg-surface hover:border-mut/50"
                        }`}
                      >
                        <p className="text-[13px] font-bold truncate">{v.title}</p>
                        <p className="text-[11px] text-mut mt-0.5 truncate">
                          {v.subject} · <span className="font-mono">{v.videoId}</span>
                          {saved && (
                            <span className="ml-1.5 font-mono font-semibold text-pine">
                              · {fmtVideoTime(saved.seconds)}
                            </span>
                          )}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="card p-4" aria-label="Recent workspace history">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-display font-bold text-[15px]">Recent activity</h2>
              {groupedRecent.length > 0 && (
                <span className="text-[10.5px] font-semibold text-mut">Grouped total</span>
              )}
            </div>
            {groupedRecent.length === 0 ? (
              <p className="text-[12.5px] text-mut">Recorded study playback and external launches appear here.</p>
            ) : (
              <ActivityGroupList groups={groupedRecent} maxHeightClass="max-h-[340px]" />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/* =========================== Sources & Videos Tab ======================== */

function SourcesTab() {
  const {
    studySources,
    approvedVideos,
    activityRecords,
    addStudySource,
    updateStudySource,
    deleteStudySource,
    addApprovedVideo,
    updateApprovedVideo,
    deleteApprovedVideo,
    toast,
  } = useApp();

  const [sourceModal, setSourceModal] = useState<StudySource | "new" | null>(null);
  const [deletingSource, setDeletingSource] = useState<StudySource | null>(null);
  const [videoTitle, setVideoTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoSubject, setVideoSubject] = useState("Physics");
  const [deletingVideo, setDeletingVideo] = useState<ApprovedVideo | null>(null);

  const ytSource = studySources.find((s) => s.kind === "youtube");

  const handleAddVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoUrl.trim()) return;
    const saved = await addApprovedVideo({
      urlOrId: videoUrl,
      title: videoTitle.trim() || "Untitled lecture",
      subject: videoSubject.trim() || "General",
      sourceId: ytSource?.id,
      approved: true,
    });
    if (saved) {
      setVideoUrl("");
      setVideoTitle("");
    }
  };

  return (
    <div className="space-y-5">
      {/* Sources list */}
      <section className="card p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-display font-bold text-[17px]">Approved Study Platforms</h2>
            <p className="text-[12.5px] text-mut mt-0.5">
              Enable, disable, edit, or add custom study websites. Only in-workspace YouTube playback is verified.
            </p>
          </div>
          <Btn size="sm" variant="primary" icon="plus" onClick={() => setSourceModal("new")}>
            Add source
          </Btn>
        </div>

        <div className="divide-y divide-line">
          {studySources.map((src) => {
            const totals = sourceTimeTotals(activityRecords, src.id);
            return (
              <div key={src.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap sm:flex-nowrap items-center gap-3">
                <span className="h-10 w-10 rounded-lg bg-raise text-pine grid place-items-center shrink-0">
                  <I n={src.kind === "youtube" ? "play" : "globe"} className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-[160px] flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-[14px]">{src.name}</p>
                    <span className="text-[10px] font-bold uppercase tracking-[0.1em] px-1.5 py-0.5 rounded bg-raise text-mut">
                      {SOURCE_KIND_LABEL[src.kind]}
                    </span>
                    <span className="text-[10.5px] text-mut">{src.category}</span>
                  </div>
                  <p className="text-[11.5px] text-mut truncate mt-0.5">{src.url}</p>
                  <p className="text-[11.5px] font-mono text-mut mt-1">
                    {src.kind === "youtube" ? (
                      <>
                        Today <strong className="text-ink">{fmtDur(totals.dailyVerifiedMs)}</strong> · Total verified{" "}
                        <strong className="text-pine">{fmtDur(totals.totalVerifiedMs)}</strong>
                      </>
                    ) : (
                      <>External launch · {totals.totalUnverifiedMs > 0 ? `${fmtDur(totals.totalUnverifiedMs)} unverified` : "not verified in browser"}</>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[rgb(var(--pine))]"
                      checked={src.enabled}
                      onChange={(e) => {
                        void updateStudySource(src.id, { enabled: e.target.checked });
                        toast("info", `${src.name} ${e.target.checked ? "enabled" : "disabled"}.`);
                      }}
                    />
                    {src.enabled ? "On" : "Off"}
                  </label>
                  <button type="button" className="icon-btn h-8 w-8" onClick={() => setSourceModal(src)} aria-label={`Edit ${src.name}`}>
                    <I n="pencil" className="h-4 w-4" />
                  </button>
                  <button type="button" className="icon-btn h-8 w-8 hover:text-danger" onClick={() => setDeletingSource(src)} aria-label={`Delete ${src.name}`}>
                    <I n="trash" className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Approved YouTube videos */}
      <section className="card p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="font-display font-bold text-[17px]">Approved YouTube Video Library</h2>
          <p className="text-[12.5px] text-mut mt-0.5">
            Videos are matched strictly by their unique 11-character YouTube video ID. Unapproved videos never count as
            productive study time.
          </p>
        </div>

        <form onSubmit={handleAddVideo} className="grid sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto] gap-2.5 items-end">
          <Field label="YouTube URL or Video ID" htmlFor="yt-add-url">
            <input
              id="yt-add-url"
              className="input"
              placeholder="https://www.youtube.com/watch?v=..."
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              required
            />
          </Field>
          <Field label="Video title" htmlFor="yt-add-title">
            <input
              id="yt-add-title"
              className="input"
              placeholder="e.g. Laws of Motion"
              value={videoTitle}
              onChange={(e) => setVideoTitle(e.target.value)}
            />
          </Field>
          <Field label="Subject" htmlFor="yt-add-subject">
            <input
              id="yt-add-subject"
              className="input"
              placeholder="Physics"
              value={videoSubject}
              onChange={(e) => setVideoSubject(e.target.value)}
            />
          </Field>
          <Btn type="submit" variant="primary" icon="plus" className="h-11">
            Add video
          </Btn>
        </form>

        {approvedVideos.length === 0 ? (
          <EmptyState
            icon="play"
            title="No approved videos added yet"
            body="Paste an educational YouTube URL above to allow verified study tracking for that video."
          />
        ) : (
          <ul className="divide-y divide-line">
            {approvedVideos.map((v) => (
              <li key={v.id} className="py-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
                <div className="min-w-[160px] flex-1">
                  <p className="font-semibold text-[14px] truncate">{v.title}</p>
                  <p className="text-[11.5px] text-mut">
                    {v.subject} · ID <span className="font-mono text-ink">{v.videoId}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className={v.approved ? "chip-on h-8 px-3 text-[12px]" : "chip-off h-8 px-3 text-[12px]"}
                    onClick={() => void updateApprovedVideo(v.id, { approved: !v.approved })}
                  >
                    {v.approved ? "Approved" : "Blocked"}
                  </button>
                  <button type="button" className="icon-btn h-8 w-8 hover:text-danger" onClick={() => setDeletingVideo(v)} aria-label={`Delete ${v.title}`}>
                    <I n="trash" className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {sourceModal && (
        <SourceFormModal
          source={sourceModal === "new" ? null : sourceModal}
          onClose={() => setSourceModal(null)}
          onSave={async (data) => {
            if (sourceModal === "new") await addStudySource(data);
            else await updateStudySource(sourceModal.id, data);
            setSourceModal(null);
          }}
        />
      )}

      <Confirm
        open={deletingSource !== null}
        onClose={() => setDeletingSource(null)}
        onConfirm={() => {
          if (deletingSource) void deleteStudySource(deletingSource.id);
        }}
        title="Remove study source?"
        body={`Remove ${deletingSource?.name ?? "this source"} from your approved list? Existing historical activity records are preserved.`}
        confirmLabel="Remove"
      />
      <Confirm
        open={deletingVideo !== null}
        onClose={() => setDeletingVideo(null)}
        onConfirm={() => {
          if (deletingVideo) void deleteApprovedVideo(deletingVideo.id);
        }}
        title="Remove video?"
        body={`Remove "${deletingVideo?.title ?? ""}" from your approved video library? Historical records remain intact.`}
        confirmLabel="Remove"
      />
    </div>
  );
}

function SourceFormModal({
  source,
  onClose,
  onSave,
}: {
  source: StudySource | null;
  onClose: () => void;
  onSave: (data: { name: string; url: string; kind: SourceKind; category: string; enabled: boolean; description?: string }) => Promise<void>;
}) {
  const [name, setName] = useState(source?.name ?? "");
  const [url, setUrl] = useState(source?.url ?? "https://");
  const [kind, setKind] = useState<SourceKind>(source?.kind ?? "custom");
  const [category, setCategory] = useState(source?.category ?? "Study");
  const [description, setDescription] = useState(source?.description ?? "");
  const [error, setError] = useState("");

  const submit = async () => {
    if (!name.trim()) return setError("Give this source a name.");
    if (!isValidHttpUrl(url)) return setError("Enter a valid http:// or https:// URL.");
    await onSave({
      name: name.trim(),
      url: url.trim(),
      kind,
      category: category.trim() || "Study",
      enabled: source?.enabled ?? true,
      description: description.trim() || undefined,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={source ? "Edit study source" : "Add study source"}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn variant="primary" icon="check" onClick={() => void submit()}>Save</Btn>
        </>
      }
    >
      <div className="space-y-3.5">
        <Field label="Name" htmlFor="src-name">
          <input id="src-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Khan Academy" />
        </Field>
        <Field label="Website URL" htmlFor="src-url">
          <input id="src-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.khanacademy.org" />
        </Field>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Platform type" htmlFor="src-kind">
            <select id="src-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as SourceKind)}>
              <option value="youtube">YouTube</option>
              <option value="chatgpt">ChatGPT</option>
              <option value="notebooklm">NotebookLM</option>
              <option value="custom">Custom website</option>
            </select>
          </Field>
          <Field label="Category" htmlFor="src-cat">
            <input id="src-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Study" />
          </Field>
        </div>
        <Field label="Notes (optional)" htmlFor="src-desc">
          <input id="src-desc" className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-[12.5px] font-semibold text-danger">{error}</p>}
      </div>
    </Modal>
  );
}

/* =========================== Analytics Tab =============================== */

function AnalyticsTab() {
  const { activityRecords, studySources, approvedVideos, deleteActivityRecord } = useApp();
  const [period, setPeriod] = useState<ActivityPeriod>("week");
  const stats = useMemo(
    () => computeActivityAnalytics(activityRecords, studySources, approvedVideos, period),
    [activityRecords, studySources, approvedVideos, period],
  );
  const maxPlat = Math.max(...stats.byPlatform.map((p) => Math.max(p.verifiedProductiveMs, p.unproductiveMs, p.unverifiedMs)), 1);
  const maxVid = Math.max(...stats.byVideo.map((v) => Math.max(v.verifiedProductiveMs, v.unproductiveMs)), 1);
  const maxHeat = Math.max(...stats.recentDays.map((d) => d.productiveMs), 1);

  return (
    <div className="space-y-5">
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Activity analytics period">
        {PERIODS.map((p) => (
          <button key={p.v} type="button" className={period === p.v ? "chip-on" : "chip-off"} onClick={() => setPeriod(p.v)}>
            {p.label}
          </button>
        ))}
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4">
          <p className="tick-label">Verified productive</p>
          <p className="mt-1.5 font-mono font-extrabold text-[22px] text-pine tabular leading-none">{fmtDur(stats.verifiedProductiveMs)}</p>
          <p className="text-[11px] text-mut mt-1">In-workspace approved playback only</p>
        </div>
        <div className="card p-4">
          <p className="tick-label">Unproductive</p>
          <p className="mt-1.5 font-mono font-extrabold text-[22px] text-danger tabular leading-none">{fmtDur(stats.unproductiveMs)}</p>
          <p className="text-[11px] text-mut mt-1">Unapproved YouTube playback</p>
        </div>
        <div className="card p-4">
          <p className="tick-label">Idle time</p>
          <p className="mt-1.5 font-mono font-extrabold text-[22px] text-study tabular leading-none">{fmtDur(stats.idleMs)}</p>
          <p className="text-[11px] text-mut mt-1">Inactivity paused automatically</p>
        </div>
        <div className="card p-4">
          <p className="tick-label">Unverified external</p>
          <p className="mt-1.5 font-mono font-extrabold text-[22px] text-other tabular leading-none">{fmtDur(stats.unverifiedMs)}</p>
          <p className="text-[11px] text-mut mt-1">Never mixed into productive totals</p>
        </div>
      </section>

      <section className="grid sm:grid-cols-3 gap-3">
        <div className="card p-4">
          <p className="tick-label">Sessions</p>
          <p className="mt-1.5 font-mono font-bold text-[18px] tabular">{stats.sessionCount}</p>
        </div>
        <div className="card p-4">
          <p className="tick-label">Most-used platform</p>
          <p className="mt-1.5 font-bold text-[15px] truncate">{stats.mostUsedPlatform?.name ?? "—"}</p>
        </div>
        <div className="card p-4">
          <p className="tick-label">Most-watched video</p>
          <p className="mt-1.5 font-bold text-[15px] truncate">{stats.mostWatchedVideo?.title ?? "—"}</p>
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-4">
        <section className="card p-5 space-y-3">
          <h2 className="font-display font-bold text-[16px]">By platform</h2>
          {stats.byPlatform.length === 0 ? (
            <p className="text-[13px] text-mut">No activity recorded in this period.</p>
          ) : (
            <ul className="space-y-3">
              {stats.byPlatform.map((p) => (
                <li key={p.sourceId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="font-semibold truncate">{p.name}</span>
                    <span className="font-mono text-[12px] text-mut">
                      {p.verifiedProductiveMs > 0 ? `${fmtDur(p.verifiedProductiveMs)} verified` : `${p.sessions} open${p.sessions === 1 ? "" : "s"} · unverified`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-raise overflow-hidden">
                    <div
                      className={`h-full rounded-full ${p.verifiedProductiveMs > 0 ? "bg-pine" : "bg-other/60"}`}
                      style={{ width: `${Math.max(3, ((p.verifiedProductiveMs || p.unverifiedMs) / maxPlat) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5 space-y-3">
          <h2 className="font-display font-bold text-[16px]">By YouTube video</h2>
          {stats.byVideo.length === 0 ? (
            <p className="text-[13px] text-mut">No YouTube playback recorded in this period.</p>
          ) : (
            <ul className="space-y-3">
              {stats.byVideo.slice(0, 8).map((v) => (
                <li key={v.videoId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="font-semibold truncate">{v.title}</span>
                    <span className={`font-mono text-[12px] font-bold ${v.approved ? "text-pine" : "text-danger"}`}>
                      {fmtDur(v.verifiedProductiveMs || v.unproductiveMs)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-raise overflow-hidden">
                    <div
                      className={`h-full rounded-full ${v.approved ? "bg-pine" : "bg-danger/70"}`}
                      style={{ width: `${Math.max(3, ((v.verifiedProductiveMs || v.unproductiveMs) / maxVid) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* 12-week verified productive activity heatmap */}
      <section className="card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-display font-bold text-[16px]">Verified Productive Heatmap</h2>
          <span className="text-[11.5px] text-mut">Last 12 weeks · approved playback only</span>
        </div>
        <div className="overflow-x-auto pb-1">
          <div className="grid grid-cols-12 gap-1.5 min-w-[360px]">
            {Array.from({ length: 12 }).map((_, wk) => (
              <div key={wk} className="grid gap-1">
                {stats.recentDays.slice(wk * 7, wk * 7 + 7).map((d) => {
                  const ratio = d.productiveMs > 0 ? d.productiveMs / maxHeat : 0;
                  const cls =
                    ratio === 0
                      ? "bg-raise"
                      : ratio < 0.25
                        ? "bg-pine/25"
                        : ratio < 0.55
                          ? "bg-pine/50"
                          : ratio < 0.8
                            ? "bg-pine/75"
                            : "bg-pine";
                  return (
                    <div
                      key={d.key}
                      className={`h-3.5 rounded-sm ${cls}`}
                      title={`${fmtDate(d.ts)}: ${fmtDur(d.productiveMs)} verified`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      {activityRecords.length > 0 && (
        <section className="card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-display font-bold text-[16px]">Activity Log</h2>
            <span className="text-[11.5px] text-mut">Grouped by day &amp; source · expand for exact timestamps</span>
          </div>
          <ActivityGroupList
            groups={groupActivityRecords(activityRecords).slice(0, 30)}
            showDate
            maxHeightClass="max-h-[420px]"
            onDeleteRecord={(id) => void deleteActivityRecord(id)}
          />
        </section>
      )}
    </div>
  );
}

/* =========================== Rules & Privacy Tab ========================= */

function RulesTab() {
  const { activityRules, updateActivityRules, toast } = useApp();

  return (
    <div className="space-y-5 max-w-2xl">
      <section className="card p-5 space-y-4">
        <div>
          <h2 className="font-display font-bold text-[17px]">Monitoring Rules</h2>
          <p className="text-[12.5px] text-mut mt-0.5">
            Fine-tune how MyTimer pauses and classifies study workspace activity.
          </p>
        </div>

        <Field label="Mode" htmlFor="rules-mode" hint="Strict stops productive counting immediately on unapproved videos. Flexible still separates them from verified study totals.">
          <Segmented<MonitoringMode>
            size="sm"
            ariaLabel="Monitoring mode"
            value={activityRules.mode}
            onChange={(mode) => {
              updateActivityRules({ mode });
              toast("info", `Monitoring set to ${mode} mode.`);
            }}
            options={[
              { value: "strict", label: "Strict" },
              { value: "flexible", label: "Flexible" },
            ]}
          />
        </Field>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Tab-switch grace period (seconds)" htmlFor="rules-grace" hint="Wait time after switching away before pausing.">
            <input
              id="rules-grace"
              type="number"
              min={0}
              max={300}
              className="input font-mono font-bold"
              value={activityRules.gracePeriodSec}
              onChange={(e) => updateActivityRules({ gracePeriodSec: Number(e.target.value) })}
            />
          </Field>
          <Field label="Idle timeout (seconds)" htmlFor="rules-idle" hint="Pause as IDLE after no interaction.">
            <input
              id="rules-idle"
              type="number"
              min={15}
              max={3600}
              className="input font-mono font-bold"
              value={activityRules.idleTimeoutSec}
              onChange={(e) => updateActivityRules({ idleTimeoutSec: Number(e.target.value) })}
            />
          </Field>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-line">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[rgb(var(--pine))]"
              checked={activityRules.autoPause}
              onChange={(e) => updateActivityRules({ autoPause: e.target.checked })}
            />
            <span>
              <span className="block text-[13.5px] font-semibold">Automatic pause</span>
              <span className="block text-[12px] text-mut">Pause verified counting when the tab is hidden past the grace period or when idle.</span>
            </span>
          </label>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[rgb(var(--pine))]"
              checked={activityRules.confirmResume}
              onChange={(e) => updateActivityRules({ confirmResume: e.target.checked })}
            />
            <span>
              <span className="block text-[13.5px] font-semibold">Resume confirmation</span>
              <span className="block text-[12px] text-mut">Ask to confirm before resuming productive playback after returning to MyTimer.</span>
            </span>
          </label>
        </div>
      </section>

      <section className="card p-5 space-y-2.5 border-pine/30" aria-label="Privacy guarantees">
        <h2 className="font-display font-bold text-[16px] flex items-center gap-2">
          <I n="lock" className="h-[18px] w-[18px] text-pine" />
          Privacy &amp; Browser Security Guarantees
        </h2>
        <ul className="text-[12.5px] text-mut space-y-1.5 list-disc pl-5 leading-relaxed">
          <li>No browser extension, desktop app, or external monitoring software is required or installed.</li>
          <li>MyTimer does not collect browser history, inspect unrelated tabs, capture screenshots, or record keystrokes.</li>
          <li>Passwords, private conversations, and cross-origin site contents are never accessed or bypassed.</li>
          <li>Only official YouTube IFrame Player API playback inside the Study Workspace counts as verified productive time.</li>
          <li>External tabs (ChatGPT, NotebookLM, custom sites) are always marked <strong className="text-ink">UNVERIFIED</strong>.</li>
        </ul>
      </section>
    </div>
  );
}
