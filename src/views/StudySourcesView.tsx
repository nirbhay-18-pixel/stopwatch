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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { Btn, Confirm, EmptyState, Field, I, Modal, Segmented } from "../components/ui";
import { fmtClock, fmtDate, fmtDur, fmtTime } from "../lib/core";
import {
  computeActivityAnalytics,
  extractYouTubeVideoId,
  groupActivityRecords,
  isValidHttpUrl,
  resolvePlaybackState,
  sourceTimeTotals,
  type ActivityGroup,
  type ActivityPeriod,
  type ActivityState,
  type ApprovedVideo,
  type MonitoringMode,
  type SourceKind,
  type StudySource,
} from "../lib/studyActivity";
import { loadYouTubeIframeAPI, type YTPlayer } from "../lib/youtubeApi";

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
  const [tab, setTab] = useState<SubTab>("workspace");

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
    activityRules,
    recordActivity,
    addApprovedVideo,
    toast,
  } = useApp();

  const ytSource = useMemo(() => studySources.find((s) => s.kind === "youtube") ?? null, [studySources]);
  const chatGptSource = useMemo(() => studySources.find((s) => s.kind === "chatgpt") ?? null, [studySources]);
  const notebookSource = useMemo(() => studySources.find((s) => s.kind === "notebooklm") ?? null, [studySources]);
  const enabledCustomSources = useMemo(
    () => studySources.filter((s) => s.kind === "custom" && s.enabled),
    [studySources],
  );
  const approvedList = useMemo(() => approvedVideos.filter((v) => v.approved), [approvedVideos]);

  const [urlInput, setUrlInput] = useState("");
  const [loadedVideoId, setLoadedVideoId] = useState<string | null>(null);
  const [loadedTitle, setLoadedTitle] = useState<string>("");
  const [ytState, setYtState] = useState<number>(-1);
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytReady, setYtReady] = useState(false);

  /* Live monitoring state */
  const [tabHidden, setTabHidden] = useState(() => (typeof document !== "undefined" ? document.hidden : false));
  const [hiddenAt, setHiddenAt] = useState<number | null>(null);
  const [lastInteractionAt, setLastInteractionAt] = useState(() => Date.now());
  const [awaitingResumeConfirm, setAwaitingResumeConfirm] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [liveSegmentMs, setLiveSegmentMs] = useState(0);
  const [sessionProductiveMs, setSessionProductiveMs] = useState(0);
  const [sessionIdleMs, setSessionIdleMs] = useState(0);
  const [sessionDistractedMs, setSessionDistractedMs] = useState(0);

  const playerMountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);

  /* Segment tracking refs (exact wall-clock deltas — never double-counted) */
  const segRef = useRef<{
    classification: "PRODUCTIVE" | "DISTRACTED" | "IDLE";
    verified: boolean;
    startedAt: number;
    lastTickAt: number;
    accumulatedMs: number;
    idleMs: number;
    videoId: string;
    videoTitle: string;
  } | null>(null);

  const approvedIds = useMemo(
    () => new Set(approvedVideos.filter((v) => v.approved).map((v) => v.videoId)),
    [approvedVideos],
  );
  const videoTitleById = useMemo(
    () => new Map(approvedVideos.map((v) => [v.videoId, v.title])),
    [approvedVideos],
  );

  const isApproved = Boolean(loadedVideoId && approvedIds.has(loadedVideoId));
  const youtubeEnabled = ytSource ? ytSource.enabled : true;
  const hiddenForMs = tabHidden && hiddenAt != null ? Math.max(0, clockNow - hiddenAt) : 0;
  const idleForMs = Math.max(0, clockNow - lastInteractionAt);

  const decision = useMemo(
    () =>
      resolvePlaybackState({
        ytState,
        videoId: loadedVideoId,
        isApprovedVideo: isApproved,
        youtubeEnabled,
        tabHidden,
        hiddenForMs,
        idleForMs,
        awaitingResumeConfirm,
        rules: activityRules,
      }),
    [ytState, loadedVideoId, isApproved, youtubeEnabled, tabHidden, hiddenForMs, idleForMs, awaitingResumeConfirm, activityRules],
  );

  const flushSegment = useCallback(async () => {
    const seg = segRef.current;
    segRef.current = null;
    if (!seg) return;
    const now = Date.now();
    const durationMs = Math.round(seg.accumulatedMs);
    const idleMs = Math.round(seg.idleMs);
    setLiveSegmentMs(0);
    if (durationMs < 1000 && idleMs < 1000) return;
    await recordActivity({
      sourceId: ytSource?.id,
      sourceName: ytSource?.name ?? "YouTube",
      sourceKind: "youtube",
      videoId: seg.videoId,
      videoTitle: seg.videoTitle || seg.videoId,
      classification: seg.classification,
      verified: seg.verified && seg.classification === "PRODUCTIVE",
      startedAt: seg.startedAt,
      endedAt: Math.max(seg.startedAt + durationMs, now),
      durationMs,
      idleMs,
    });
  }, [recordActivity, ytSource]);

  /* Keep latest flush and video ID in refs for unload, destroy, and YT event callbacks. */
  const flushRef = useRef(flushSegment);
  flushRef.current = flushSegment;
  const loadedVideoIdRef = useRef<string | null>(loadedVideoId);
  loadedVideoIdRef.current = loadedVideoId;

  /* Transition active segment whenever decision state or video changes. */
  useEffect(() => {
    const now = Date.now();
    const cur = segRef.current;
    const targetClass: "PRODUCTIVE" | "DISTRACTED" | "IDLE" | null =
      decision.state === "PRODUCTIVE"
        ? "PRODUCTIVE"
        : decision.state === "DISTRACTED"
          ? "DISTRACTED"
          : decision.state === "IDLE"
            ? "IDLE"
            : null;

    if (!targetClass || !loadedVideoId) {
      if (cur) void flushRef.current();
      return;
    }

    const displayTitle = loadedTitle || videoTitleById.get(loadedVideoId) || loadedVideoId;
    if (cur && (cur.classification !== targetClass || cur.videoId !== loadedVideoId)) {
      void flushRef.current().then(() => {
        segRef.current = {
          classification: targetClass,
          verified: targetClass === "PRODUCTIVE",
          startedAt: now,
          lastTickAt: now,
          accumulatedMs: 0,
          idleMs: 0,
          videoId: loadedVideoId,
          videoTitle: displayTitle,
        };
      });
      return;
    }
    if (!cur) {
      segRef.current = {
        classification: targetClass,
        verified: targetClass === "PRODUCTIVE",
        startedAt: now,
        lastTickAt: now,
        accumulatedMs: 0,
        idleMs: 0,
        videoId: loadedVideoId,
        videoTitle: displayTitle,
      };
    }
  }, [decision.state, loadedVideoId, loadedTitle, videoTitleById]);

  /* Wall-clock tick (1s): advances active segment counters accurately. */
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setClockNow(now);
      const seg = segRef.current;
      if (!seg) return;
      const delta = Math.max(0, Math.min(now - seg.lastTickAt, 5_000));
      seg.lastTickAt = now;
      if (delta <= 0) return;
      if (seg.classification === "IDLE") {
        seg.idleMs += delta;
        setSessionIdleMs((v) => v + delta);
      } else {
        seg.accumulatedMs += delta;
        if (seg.classification === "PRODUCTIVE") {
          setLiveSegmentMs(seg.accumulatedMs);
          setSessionProductiveMs((v) => v + delta);
        } else if (seg.classification === "DISTRACTED") {
          setSessionDistractedMs((v) => v + delta);
        }
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  /* User interaction listeners for idle timeout (NO keystroke content recorded). */
  useEffect(() => {
    const markActive = () => setLastInteractionAt(Date.now());
    const opts: AddEventListenerOptions = { passive: true };
    window.addEventListener("pointerdown", markActive, opts);
    window.addEventListener("pointermove", markActive, opts);
    window.addEventListener("keydown", markActive, opts);
    window.addEventListener("scroll", markActive, opts);
    window.addEventListener("touchstart", markActive, opts);
    return () => {
      window.removeEventListener("pointerdown", markActive);
      window.removeEventListener("pointermove", markActive);
      window.removeEventListener("keydown", markActive);
      window.removeEventListener("scroll", markActive);
      window.removeEventListener("touchstart", markActive);
    };
  }, []);

  /* Tab visibility grace period + welcome-back resume confirmation. */
  useEffect(() => {
    const onVis = () => {
      const hidden = document.hidden;
      setTabHidden(hidden);
      if (hidden) {
        setHiddenAt(Date.now());
      } else {
        const leftAt = hiddenAt;
        setHiddenAt(null);
        setLastInteractionAt(Date.now());
        if (
          leftAt != null &&
          activityRules.autoPause &&
          Date.now() - leftAt >= activityRules.gracePeriodSec * 1000 &&
          ytState === 1 &&
          activityRules.confirmResume
        ) {
          setAwaitingResumeConfirm(true);
          try {
            playerRef.current?.pauseVideo();
          } catch {
            /* ignore */
          }
        }
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [activityRules.autoPause, activityRules.confirmResume, activityRules.gracePeriodSec, hiddenAt, ytState]);

  /* Flush active segment cleanly before unload or unmount. */
  useEffect(() => {
    const onBeforeUnload = () => {
      void flushRef.current();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      void flushRef.current();
    };
  }, []);

  /* Load & mount official YouTube IFrame Player API when a video is chosen. */
  useEffect(() => {
    if (!loadedVideoId || !playerMountRef.current) return;
    let cancelled = false;
    setYtError(null);

    if (playerRef.current) {
      try {
        const currentVid = playerRef.current.getVideoData?.()?.video_id;
        if (currentVid !== loadedVideoId) {
          playerRef.current.loadVideoById(loadedVideoId);
        }
      } catch {
        /* fall through */
      }
      return;
    }

    loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled || !playerMountRef.current) return;
        playerRef.current = new YT.Player(playerMountRef.current, {
          videoId: loadedVideoId,
          width: "100%",
          height: "100%",
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              try {
                const iframe = ev.target.getIframe?.();
                if (iframe) {
                  iframe.setAttribute(
                    "allow",
                    "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
                  );
                  iframe.setAttribute("allowfullscreen", "true");
                  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
                }
              } catch {
                /* ignore */
              }
              setYtReady(true);
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              setYtState(ev.data);
              try {
                const data = ev.target.getVideoData?.();
                if (data?.video_id && data.video_id !== loadedVideoIdRef.current) {
                  void flushRef.current();
                  setLoadedVideoId(data.video_id);
                }
                if (data?.title) setLoadedTitle(data.title);
              } catch {
                /* ignore */
              }
            },
            onError: () => {
              if (!cancelled) setYtError("This YouTube video cannot be embedded or failed to load.");
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) setYtError(err instanceof Error ? err.message : "Couldn't load YouTube Player API.");
      });

    return () => {
      cancelled = true;
    };
  }, [loadedVideoId]);

  useEffect(() => {
    return () => {
      try {
        playerRef.current?.destroy();
      } catch {
        /* ignore */
      }
      playerRef.current = null;
    };
  }, []);

  const loadVideo = (videoId: string, title = "") => {
    if (loadedVideoId && loadedVideoId !== videoId) {
      void flushSegment();
    }
    setAwaitingResumeConfirm(false);
    setYtError(null);
    setLoadedVideoId(videoId);
    setLoadedTitle(title || videoTitleById.get(videoId) || "");
    setYtState(-1);
    setLastInteractionAt(Date.now());
  };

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

  const confirmResume = () => {
    setAwaitingResumeConfirm(false);
    setLastInteractionAt(Date.now());
    try {
      playerRef.current?.playVideo();
    } catch {
      /* ignore */
    }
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
                {fmtClock(sessionProductiveMs)}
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
              Welcome back — productive tracking paused while you were away. Resume verified playback?
            </p>
            <div className="flex gap-2">
              <Btn size="sm" variant="primary" icon="play" onClick={confirmResume}>
                Resume
              </Btn>
              <Btn size="sm" variant="ghost" onClick={() => setAwaitingResumeConfirm(false)}>
                Keep paused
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

            <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-line bg-screen">
              <div ref={playerMountRef} className={loadedVideoId ? "w-full h-full" : "hidden"} />
              {!loadedVideoId && (
                <div className="absolute inset-0 grid place-items-center p-6 text-center">
                  <div className="max-w-sm space-y-2">
                    <span className="mx-auto h-12 w-12 rounded-2xl bg-white/10 text-lcd grid place-items-center">
                      <I n="play" className="h-5 w-5" />
                    </span>
                    <p className="font-display font-bold text-[16px] text-white">Official YouTube Study Player</p>
                    <p className="text-[12.5px] text-white/70">
                      Load an approved educational video above or from your library. Only real playback of approved
                      video IDs counts as verified productive time.
                    </p>
                  </div>
                </div>
              )}
              {ytError && (
                <div className="absolute inset-0 grid place-items-center p-6 bg-screen/95 text-center">
                  <div className="max-w-sm space-y-2">
                    <I n="alert" className="h-6 w-6 text-danger mx-auto" />
                    <p className="text-[13px] text-white font-semibold">{ytError}</p>
                  </div>
                </div>
              )}
            </div>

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

            {loadedVideoId && ytReady && (
              <p className="text-[11.5px] text-mut">
                Video ID <span className="font-mono font-bold text-ink">{loadedVideoId}</span> ·{" "}
                {isApproved ? "Approved for verified study time" : "Not approved (distracted if playing)"} · Buffering and
                paused intervals are excluded automatically.
              </p>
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
