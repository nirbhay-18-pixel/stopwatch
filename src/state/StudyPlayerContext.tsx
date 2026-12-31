/* ---------------------------------------------------------------------------
   Persistent app-level YouTube Study Player & independent Tracking Context.

   Key invariant:
   * The single YouTube IFrame Player lives in a fixed container mounted ONCE
     inside `Shell` — NEVER inside the routed `<StudySourcesView />`, and
     NEVER reparented in the DOM. Moving an iframe resets playback; keeping
     one fixed container and repositioning it via CSS guarantees uninterrupted
     playback across every internal navigation (Dashboard, History, Settings,
     Tasks, Garden, Entertainment, Statistics, Heatmap, and Study Sources tabs).
   * Player lifecycle and productive timer lifecycle are strictly independent:
       - Leaving Study Sources → Workspace flushes & pauses productive tracking
         automatically, while YouTube playback CONTINUES uninterrupted.
       - Returning to Study Sources → Workspace re-docks the live iframe at
         its exact playback position, and does NOT auto-restart tracking.
       - Manual resume enables tracking again; counting starts only when an
         approved video is actively playing (ytState === 1).
       - `player.destroy()` is NEVER called on internal navigation — only on
         explicit user close or account sign-out.
   --------------------------------------------------------------------------- */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useApp } from "./AppContext";
import { useAuth } from "./AuthContext";
import { useNav } from "./nav";
import { I } from "../components/ui";
import { fmtDur } from "../lib/core";
import {
  fmtVideoTime,
  readVideoProgressMap,
  resolvePlaybackState,
  updateVideoProgressEntry,
  videoProgressStorageKey,
  writeVideoProgressMap,
  type ActivityState,
  type PlaybackDecision,
  type VideoProgressMap,
} from "../lib/studyActivity";
import { loadYouTubeIframeAPI, type YTPlayer } from "../lib/youtubeApi";

export type TrackingPauseReason = "navigation" | "tab-hidden" | "manual" | null;

interface SlotRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface ActiveSegment {
  classification: "PRODUCTIVE" | "DISTRACTED" | "IDLE";
  verified: boolean;
  startedAt: number;
  lastTickAt: number;
  accumulatedMs: number;
  idleMs: number;
  videoId: string;
  videoTitle: string;
}

const PLAYBACK_RATES = [1, 1.25, 1.5, 1.75, 2, 0.75] as const;

export interface StudyPlayerCtx {
  /* Player state (independent from timer) */
  loadedVideoId: string | null;
  loadedTitle: string;
  ytState: number;
  ytReady: boolean;
  ytError: string | null;
  isPlaying: boolean;
  isApproved: boolean;
  currentTimeSec: number;
  durationSec: number;
  isMuted: boolean;
  playbackRate: number;
  isFullscreen: boolean;
  /* Player controls */
  loadVideo: (videoId: string, title?: string, opts?: { startFromZero?: boolean }) => void;
  restartVideoFromStart: (videoId?: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  togglePlayPause: () => void;
  seekTo: (seconds: number) => void;
  skipBy: (deltaSec: number) => void;
  toggleMute: () => void;
  cyclePlaybackRate: () => void;
  toggleFullscreen: () => void;
  closePlayer: () => void;
  savedPositions: VideoProgressMap;
  /* Tracking state (independent from playback) */
  decision: PlaybackDecision;
  awaitingResumeConfirm: boolean;
  pauseReason: TrackingPauseReason;
  liveSegmentMs: number;
  /** Current-session productive timer (always starts from 00:00:00 for a new session). */
  displayProductiveMs: number;
  sessionProductiveMs: number;
  sessionIdleMs: number;
  sessionDistractedMs: number;
  /* Tracking controls */
  flushSegment: () => Promise<void>;
  pauseTracking: () => void;
  resumeTracking: () => void;
  dismissResumeBanner: () => void;
  /* Slot & mini-player coordination */
  registerWorkspaceSlot: (el: HTMLElement | null) => void;
  workspaceFocusTick: number;
  openFullWorkspace: () => void;
  miniCollapsed: boolean;
  setMiniCollapsed: (collapsed: boolean) => void;
}

const StudyPlayerContext = createContext<StudyPlayerCtx | null>(null);

export function useStudyPlayer(): StudyPlayerCtx {
  const ctx = useContext(StudyPlayerContext);
  if (!ctx) throw new Error("useStudyPlayer must be used inside <StudyPlayerProvider>");
  return ctx;
}

/**
 * Pure helper: decide whether internal navigation away from Workspace should
 * automatically pause productive tracking (never pausing video playback).
 */
export function shouldPauseTrackingOnNav(args: {
  hasLoadedVideo: boolean;
  hasActiveSegment: boolean;
  isVideoPlaying: boolean;
  wasTrackingArmed: boolean;
}): boolean {
  if (!args.hasLoadedVideo) return false;
  return args.hasActiveSegment || args.isVideoPlaying || args.wasTrackingArmed;
}

export function StudyPlayerProvider({ children }: { children: ReactNode }) {
  const { studySources, approvedVideos, activityRules, recordActivity } = useApp();
  const { user } = useAuth();
  const { view, go } = useNav();
  const progressKey = useMemo(() => videoProgressStorageKey(user?.id ?? null), [user?.id]);

  const ytSource = useMemo(() => studySources.find((s) => s.kind === "youtube") ?? null, [studySources]);
  const approvedIds = useMemo(
    () => new Set(approvedVideos.filter((v) => v.approved).map((v) => v.videoId)),
    [approvedVideos],
  );
  const videoTitleById = useMemo(
    () => new Map(approvedVideos.map((v) => [v.videoId, v.title])),
    [approvedVideos],
  );

  /* Player state */
  const [loadedVideoId, setLoadedVideoId] = useState<string | null>(null);
  const [loadedTitle, setLoadedTitle] = useState("");
  const [ytState, setYtState] = useState<number>(-1);
  const [ytReady, setYtReady] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [savedPositions, setSavedPositions] = useState<VideoProgressMap>(() =>
    readVideoProgressMap(videoProgressStorageKey(user?.id ?? null)),
  );
  const savedPositionsRef = useRef<VideoProgressMap>(savedPositions);
  savedPositionsRef.current = savedPositions;
  const pendingSeekRef = useRef<{ videoId: string; targetSeconds: number; startedAt: number } | null>(null);
  const lastSavedSecRef = useRef<{ videoId: string; sec: number; at: number } | null>(null);

  /* Tracking state */
  const [tabHidden, setTabHidden] = useState(() => (typeof document !== "undefined" ? document.hidden : false));
  const [hiddenAt, setHiddenAt] = useState<number | null>(null);
  const [lastInteractionAt, setLastInteractionAt] = useState(() => Date.now());
  const [awaitingResumeConfirm, setAwaitingResumeConfirm] = useState(false);
  const [pauseReason, setPauseReason] = useState<TrackingPauseReason>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [liveSegmentMs, setLiveSegmentMs] = useState(0);
  const [sessionProductiveMs, setSessionProductiveMs] = useState(0);
  const [sessionIdleMs, setSessionIdleMs] = useState(0);
  const [sessionDistractedMs, setSessionDistractedMs] = useState(0);

  /* Docking / mini-player state */
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const [slotRect, setSlotRect] = useState<SlotRect | null>(null);
  const [miniCollapsed, setMiniCollapsed] = useState(false);
  const [workspaceFocusTick, setWorkspaceFocusTick] = useState(0);

  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerMountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const segRef = useRef<ActiveSegment | null>(null);
  const trackingArmedRef = useRef(false);
  const prevDockedRef = useRef(false);

  /* Track fullscreen changes triggered via button or Escape key. */
  useEffect(() => {
    const onFs = () => setIsFullscreen(document.fullscreenElement === playerHostRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  /* Read live player telemetry (position, duration, mute, speed) without reloading. */
  const syncPlayerTelemetry = useCallback(() => {
    const p = playerRef.current;
    if (!p || !loadedVideoIdRef.current) return;
    try {
      const t = Number(p.getCurrentTime?.() ?? NaN);
      if (Number.isFinite(t) && t >= 0) setCurrentTimeSec(t);
      const d = Number(p.getDuration?.() ?? NaN);
      if (Number.isFinite(d) && d > 0) setDurationSec(d);
      if (typeof p.isMuted === "function") setIsMuted(Boolean(p.isMuted()));
      if (typeof p.getPlaybackRate === "function") {
        const r = Number(p.getPlaybackRate());
        if (Number.isFinite(r) && r > 0) setPlaybackRate(r);
      }
    } catch {
      /* ignore */
    }
  }, []);

  /* Persist exact YouTube playback position (guarded against initial 0s overwrite). */
  const persistCurrentPosition = useCallback(
    (force = false, overrideState?: number) => {
      const vid = loadedVideoIdRef.current;
      const p = playerRef.current;
      if (!vid || !p) return;
      const state = overrideState ?? ytStateRef.current;
      if (state === 0) {
        const next = updateVideoProgressEntry(savedPositionsRef.current, vid, 0, 0);
        if (next !== savedPositionsRef.current) {
          savedPositionsRef.current = next;
          setSavedPositions(next);
          writeVideoProgressMap(progressKey, next);
        }
        lastSavedSecRef.current = null;
        return;
      }
      if (!force && state !== 1 && state !== 2 && state !== 3) return;
      let sec = 0;
      let dur = 0;
      try {
        sec = Number(p.getCurrentTime?.() ?? 0);
        dur = Number(p.getDuration?.() ?? 0);
      } catch {
        return;
      }
      if (!Number.isFinite(sec)) return;

      /* Guard: do not wipe a saved 15:00 position with YouTube's initial 0s frame before seek settles. */
      const pending = pendingSeekRef.current;
      if (pending && pending.videoId === vid) {
        if (sec >= Math.max(2, pending.targetSeconds - 5)) {
          pendingSeekRef.current = null;
        } else if (Date.now() - pending.startedAt < 5000) {
          return;
        } else {
          pendingSeekRef.current = null;
        }
      }

      const last = lastSavedSecRef.current;
      const now = Date.now();
      if (
        !force &&
        last &&
        last.videoId === vid &&
        Math.abs(Math.floor(sec) - last.sec) < 2 &&
        now - last.at < 5000
      ) {
        return;
      }
      const next = updateVideoProgressEntry(savedPositionsRef.current, vid, sec, dur, now);
      if (next !== savedPositionsRef.current) {
        savedPositionsRef.current = next;
        setSavedPositions(next);
        writeVideoProgressMap(progressKey, next);
      }
      lastSavedSecRef.current = { videoId: vid, sec: Math.floor(sec), at: now };
    },
    [progressKey],
  );
  const persistPositionRef = useRef(persistCurrentPosition);
  persistPositionRef.current = persistCurrentPosition;

  const isDocked = view === "sources" && slotEl !== null;
  const isApproved = Boolean(loadedVideoId && approvedIds.has(loadedVideoId));
  const youtubeEnabled = ytSource ? ytSource.enabled : true;
  const isPlaying = ytState === 1;
  const hiddenForMs = tabHidden && hiddenAt != null ? Math.max(0, clockNow - hiddenAt) : 0;
  const idleForMs = Math.max(0, clockNow - lastInteractionAt);

  /* Keep latest refs for callbacks */
  const loadedVideoIdRef = useRef<string | null>(loadedVideoId);
  loadedVideoIdRef.current = loadedVideoId;
  const ytSourceRef = useRef(ytSource);
  ytSourceRef.current = ytSource;
  const ytStateRef = useRef(ytState);
  ytStateRef.current = ytState;

  /* Flush active segment exactly once (grab-and-clear prevents duplicates). */
  const flushSegment = useCallback(async () => {
    const seg = segRef.current;
    segRef.current = null;
    if (!seg) return;
    const now = Date.now();
    const durationMs = Math.round(seg.accumulatedMs);
    const idleMs = Math.round(seg.idleMs);
    setLiveSegmentMs(0);
    if (durationMs < 1000 && idleMs < 1000) return;
    const src = ytSourceRef.current;
    await recordActivity({
      sourceId: src?.id,
      sourceName: src?.name ?? "YouTube",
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
  }, [recordActivity]);

  const flushRef = useRef(flushSegment);
  flushRef.current = flushSegment;

  /* Unified playback/tracking decision. Note: when NOT docked (navigated away),
     tracking pauses automatically while video playback continues undisturbed. */
  const decision = useMemo<PlaybackDecision>(() => {
    if (!isDocked && loadedVideoId) {
      if (ytState === 1) {
        return {
          state: "PAUSED",
          countsAsProductive: false,
          reason: "Video keeps playing in mini-player — productive tracking is paused while you browse other tabs.",
        };
      }
      return {
        state: "PAUSED",
        countsAsProductive: false,
        reason: "Productive tracking paused while outside Study Workspace.",
      };
    }
    return resolvePlaybackState({
      ytState,
      videoId: loadedVideoId,
      isApprovedVideo: isApproved,
      youtubeEnabled,
      tabHidden,
      hiddenForMs,
      idleForMs,
      awaitingResumeConfirm,
      rules: activityRules,
      /* Timer state strictly follows actual video playback: paused video = paused timer. */
      keepCountingWhenPaused: false,
    });
  }, [
    isDocked,
    loadedVideoId,
    ytState,
    isApproved,
    youtubeEnabled,
    tabHidden,
    hiddenForMs,
    idleForMs,
    awaitingResumeConfirm,
    activityRules,
  ]);

  /* Track when productive/active tracking was armed for the current video. */
  useEffect(() => {
    if (decision.state === "PRODUCTIVE") {
      trackingArmedRef.current = true;
    }
  }, [decision.state]);

  /* Independent internal navigation rule:
     Leaving Study Sources → Workspace flushes & pauses productive tracking ONLY.
     It NEVER pauses or destroys the YouTube player.
     Returning does NOT auto-restart productive tracking. */
  useEffect(() => {
    const wasDocked = prevDockedRef.current;
    prevDockedRef.current = isDocked;

    if (wasDocked && !isDocked && loadedVideoIdRef.current) {
      const pause = shouldPauseTrackingOnNav({
        hasLoadedVideo: Boolean(loadedVideoIdRef.current),
        hasActiveSegment: segRef.current !== null,
        isVideoPlaying: ytStateRef.current === 1,
        wasTrackingArmed: trackingArmedRef.current,
      });
      if (pause) {
        void flushRef.current();
        setAwaitingResumeConfirm(true);
        setPauseReason("navigation");
      }
    }
  }, [isDocked]);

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
        if (!loadedVideoIdRef.current) return;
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

  /* 1-second wall-clock ticker for exact active segment deltas, telemetry & playback position saving. */
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setClockNow(now);
      if (loadedVideoIdRef.current) {
        if (ytStateRef.current === 1) {
          persistPositionRef.current(false);
        }
        syncPlayerTelemetry();
      }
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
  }, [syncPlayerTelemetry]);

  /* User interaction listeners for idle timeout (no keystroke content recorded). */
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

  /* Browser tab visibility tracking (pauses timer after grace period; asks to resume). */
  useEffect(() => {
    const onVis = () => {
      const hidden = document.hidden;
      setTabHidden(hidden);
      if (hidden) {
        persistPositionRef.current(true);
        setHiddenAt(Date.now());
      } else {
        const awayMs = hiddenAt ? Date.now() - hiddenAt : 0;
        setHiddenAt(null);
        setLastInteractionAt(Date.now());
        if (
          activityRules.autoPause &&
          activityRules.confirmResume &&
          awayMs >= activityRules.gracePeriodSec * 1000 &&
          (ytStateRef.current === 1 || segRef.current !== null)
        ) {
          setAwaitingResumeConfirm(true);
          setPauseReason("tab-hidden");
        }
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [activityRules.autoPause, activityRules.confirmResume, activityRules.gracePeriodSec, hiddenAt]);

  /* Flush active segment & save exact playback timestamp before tab close or refresh. */
  useEffect(() => {
    const onSaveBeforeExit = () => {
      persistPositionRef.current(true);
      void flushRef.current();
    };
    window.addEventListener("beforeunload", onSaveBeforeExit);
    window.addEventListener("pagehide", onSaveBeforeExit);
    return () => {
      window.removeEventListener("beforeunload", onSaveBeforeExit);
      window.removeEventListener("pagehide", onSaveBeforeExit);
    };
  }, []);

  /* Mount ONE persistent YouTube IFrame Player on first video load.
     NEVER destroyed on internal navigation! */
  useEffect(() => {
    if (!loadedVideoId || !playerMountRef.current) return;
    let cancelled = false;
    setYtError(null);

    if (playerRef.current) {
      try {
        const currentVid = playerRef.current.getVideoData?.()?.video_id;
        if (currentVid !== loadedVideoId) {
          const savedSec = savedPositionsRef.current[loadedVideoId]?.seconds ?? 0;
          if (savedSec >= 2) {
            pendingSeekRef.current = { videoId: loadedVideoId, targetSeconds: savedSec, startedAt: Date.now() };
            playerRef.current.loadVideoById({ videoId: loadedVideoId, startSeconds: savedSec });
          } else {
            pendingSeekRef.current = null;
            playerRef.current.loadVideoById(loadedVideoId);
          }
        }
      } catch {
        /* ignore */
      }
      return;
    }

    const initialStartSec = savedPositionsRef.current[loadedVideoId]?.seconds ?? 0;
    if (initialStartSec >= 2) {
      pendingSeekRef.current = { videoId: loadedVideoId, targetSeconds: initialStartSec, startedAt: Date.now() };
    } else {
      pendingSeekRef.current = null;
    }

    loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled || !playerMountRef.current) return;
        playerRef.current = new YT.Player(playerMountRef.current, {
          videoId: loadedVideoId,
          width: "100%",
          height: "100%",
          playerVars: {
            controls: 0,
            fs: 0,
            iv_load_policy: 3,
            disablekb: 1,
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
            ...(initialStartSec >= 2 ? { start: initialStartSec } : {}),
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
                const target = pendingSeekRef.current;
                if (target && target.videoId === loadedVideoIdRef.current && target.targetSeconds >= 2) {
                  const cur = Number(ev.target.getCurrentTime?.() ?? 0);
                  if (cur < 2) ev.target.seekTo?.(target.targetSeconds, true);
                }
              } catch {
                /* ignore */
              }
              setYtReady(true);
              syncPlayerTelemetry();
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              setYtState(ev.data);
              try {
                const data = ev.target.getVideoData?.();
                if (data?.video_id && data.video_id !== loadedVideoIdRef.current) {
                  persistPositionRef.current(true);
                  void flushRef.current();
                  setLoadedVideoId(data.video_id);
                }
                if (data?.title) setLoadedTitle(data.title);
              } catch {
                /* ignore */
              }
              persistPositionRef.current(true, ev.data);
              syncPlayerTelemetry();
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

  /* Destroy the player ONLY if the entire provider unmounts (e.g. account switch / sign-out). */
  useEffect(() => {
    return () => {
      persistPositionRef.current(true);
      void flushRef.current();
      try {
        playerRef.current?.destroy();
      } catch {
        /* ignore */
      }
      playerRef.current = null;
    };
  }, []);

  /* Track the Workspace slot bounding rect cleanly for pixel-perfect docking. */
  useLayoutEffect(() => {
    if (!isDocked || !slotEl) {
      setSlotRect(null);
      return;
    }

    const measure = () => {
      const r = slotEl.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      setSlotRect((prev) => {
        if (
          prev &&
          Math.abs(prev.top - r.top) < 0.5 &&
          Math.abs(prev.left - r.left) < 0.5 &&
          Math.abs(prev.width - r.width) < 0.5 &&
          Math.abs(prev.height - r.height) < 0.5
        ) {
          return prev;
        }
        return { top: r.top, left: r.left, width: r.width, height: r.height };
      });
    };

    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(slotEl);
    /* Observe the surrounding layout container so collapsing banners above the
       slot (e.g. "Resume tracking" or approval alerts) immediately re-sync y/top. */
    const mainEl = slotEl.closest("main") ?? document.body;
    if (mainEl && mainEl !== slotEl) ro?.observe(mainEl);
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);

    /* Track any short view-entry CSS animation so the docked iframe lands flush. */
    let rafId = 0;
    const endAt = performance.now() + 450;
    const tick = () => {
      measure();
      if (performance.now() < endAt) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      ro?.disconnect();
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(rafId);
    };
  }, [isDocked, slotEl, awaitingResumeConfirm, pauseReason, isApproved]);

  /* Player controls */
  const loadVideo = useCallback(
    (videoId: string, title = "", opts?: { startFromZero?: boolean }) => {
      if (loadedVideoIdRef.current) {
        persistPositionRef.current(true);
      }
      if (loadedVideoIdRef.current && loadedVideoIdRef.current !== videoId) {
        void flushRef.current();
      }
      if (opts?.startFromZero) {
        const next = updateVideoProgressEntry(savedPositionsRef.current, videoId, 0, 0);
        savedPositionsRef.current = next;
        setSavedPositions(next);
        writeVideoProgressMap(progressKey, next);
        pendingSeekRef.current = null;
        lastSavedSecRef.current = null;
      }
      trackingArmedRef.current = false;
      if (loadedVideoIdRef.current !== videoId) {
        const nextSaved = opts?.startFromZero ? 0 : (savedPositionsRef.current[videoId]?.seconds ?? 0);
        setCurrentTimeSec(nextSaved);
        setDurationSec(savedPositionsRef.current[videoId]?.duration ?? 0);
        setSessionProductiveMs(0);
        setSessionIdleMs(0);
        setSessionDistractedMs(0);
        setLiveSegmentMs(0);
      }
      setAwaitingResumeConfirm(false);
      setPauseReason(null);
      setYtError(null);
      setMiniCollapsed(false);
      setLoadedVideoId(videoId);
      setLoadedTitle(title || videoTitleById.get(videoId) || "");
      setYtState(-1);
      setLastInteractionAt(Date.now());
    },
    [progressKey, videoTitleById],
  );

  const restartVideoFromStart = useCallback(
    (videoId?: string) => {
      const target = videoId ?? loadedVideoIdRef.current;
      if (!target) return;
      const next = updateVideoProgressEntry(savedPositionsRef.current, target, 0, 0);
      savedPositionsRef.current = next;
      setSavedPositions(next);
      writeVideoProgressMap(progressKey, next);
      pendingSeekRef.current = null;
      lastSavedSecRef.current = null;
      if (loadedVideoIdRef.current === target && playerRef.current) {
        try {
          playerRef.current.seekTo?.(0, true);
          setCurrentTimeSec(0);
        } catch {
          /* ignore */
        }
      }
    },
    [progressKey],
  );

  const playVideo = useCallback(() => {
    try {
      playerRef.current?.playVideo();
    } catch {
      /* ignore */
    }
  }, []);

  const pauseVideo = useCallback(() => {
    try {
      playerRef.current?.pauseVideo();
    } catch {
      /* ignore */
    }
  }, []);

  const togglePlayPause = useCallback(() => {
    if (ytStateRef.current === 1) pauseVideo();
    else playVideo();
  }, [pauseVideo, playVideo]);

  const seekTo = useCallback(
    (seconds: number) => {
      const p = playerRef.current;
      const vid = loadedVideoIdRef.current;
      if (!p || !vid || !Number.isFinite(seconds)) return;
      const dur = durationSec > 0 ? durationSec : Number(p.getDuration?.() ?? 0);
      const clamped = dur > 0 ? Math.max(0, Math.min(seconds, dur)) : Math.max(0, seconds);
      try {
        p.seekTo?.(clamped, true);
      } catch {
        /* ignore */
      }
      setCurrentTimeSec(clamped);
      pendingSeekRef.current = null;
      const next = updateVideoProgressEntry(savedPositionsRef.current, vid, clamped, dur);
      if (next !== savedPositionsRef.current) {
        savedPositionsRef.current = next;
        setSavedPositions(next);
        writeVideoProgressMap(progressKey, next);
      }
    },
    [durationSec, progressKey],
  );

  const skipBy = useCallback(
    (deltaSec: number) => {
      seekTo(currentTimeSec + deltaSec);
    },
    [currentTimeSec, seekTo],
  );

  const toggleMute = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const muted = typeof p.isMuted === "function" ? Boolean(p.isMuted()) : isMuted;
      if (muted) {
        p.unMute?.();
        setIsMuted(false);
      } else {
        p.mute?.();
        setIsMuted(true);
      }
    } catch {
      /* ignore */
    }
  }, [isMuted]);

  const cyclePlaybackRate = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    const idx = PLAYBACK_RATES.indexOf(playbackRate as (typeof PLAYBACK_RATES)[number]);
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    try {
      p.setPlaybackRate?.(nextRate);
      setPlaybackRate(nextRate);
    } catch {
      /* ignore */
    }
  }, [playbackRate]);

  const toggleFullscreen = useCallback(() => {
    const host = playerHostRef.current;
    if (!host) return;
    if (document.fullscreenElement === host) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void host.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const closePlayer = useCallback(() => {
    persistPositionRef.current(true);
    void flushRef.current();
    if (document.fullscreenElement === playerHostRef.current) {
      void document.exitFullscreen?.().catch(() => {});
    }
    trackingArmedRef.current = false;
    setCurrentTimeSec(0);
    setDurationSec(0);
    setIsMuted(false);
    setPlaybackRate(1);
    setSessionProductiveMs(0);
    setSessionIdleMs(0);
    setSessionDistractedMs(0);
    setLiveSegmentMs(0);
    try {
      playerRef.current?.destroy();
    } catch {
      /* ignore */
    }
    playerRef.current = null;
    setLoadedVideoId(null);
    setLoadedTitle("");
    setYtState(-1);
    setYtReady(false);
    setYtError(null);
    setAwaitingResumeConfirm(false);
    setPauseReason(null);
    setMiniCollapsed(false);
  }, []);

  /* Manual tracking pause (independent from YouTube playback). */
  const pauseTracking = useCallback(() => {
    void flushRef.current();
    setAwaitingResumeConfirm(true);
    setPauseReason("manual");
  }, []);

  /* Manual tracking resume: NEVER force-plays a paused video.
     Counting starts only when the approved video is actually playing. */
  const resumeTracking = useCallback(() => {
    setAwaitingResumeConfirm(false);
    setPauseReason(null);
    setLastInteractionAt(Date.now());
  }, []);

  const dismissResumeBanner = useCallback(() => {
    setPauseReason(null);
  }, []);

  const registerWorkspaceSlot = useCallback((el: HTMLElement | null) => {
    setSlotEl(el);
  }, []);

  const openFullWorkspace = useCallback(() => {
    setMiniCollapsed(false);
    setWorkspaceFocusTick((n) => n + 1);
    go("sources");
  }, [go]);

  const displayProductiveMs = sessionProductiveMs;

  const value = useMemo<StudyPlayerCtx>(
    () => ({
      loadedVideoId,
      loadedTitle,
      ytState,
      ytReady,
      ytError,
      isPlaying,
      isApproved,
      currentTimeSec,
      durationSec,
      isMuted,
      playbackRate,
      isFullscreen,
      loadVideo,
      restartVideoFromStart,
      playVideo,
      pauseVideo,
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
      sessionProductiveMs,
      sessionIdleMs,
      sessionDistractedMs,
      flushSegment,
      pauseTracking,
      resumeTracking,
      dismissResumeBanner,
      registerWorkspaceSlot,
      workspaceFocusTick,
      openFullWorkspace,
      miniCollapsed,
      setMiniCollapsed,
    }),
    [
      loadedVideoId,
      loadedTitle,
      ytState,
      ytReady,
      ytError,
      isPlaying,
      isApproved,
      currentTimeSec,
      durationSec,
      isMuted,
      playbackRate,
      isFullscreen,
      loadVideo,
      restartVideoFromStart,
      playVideo,
      pauseVideo,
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
      sessionProductiveMs,
      sessionIdleMs,
      sessionDistractedMs,
      flushSegment,
      pauseTracking,
      resumeTracking,
      dismissResumeBanner,
      registerWorkspaceSlot,
      workspaceFocusTick,
      openFullWorkspace,
      miniCollapsed,
    ],
  );

  const showMini = Boolean(loadedVideoId && !isDocked);
  const showDocked = Boolean(loadedVideoId && isDocked && slotRect);
  const displayTitle = loadedTitle || (loadedVideoId ? videoTitleById.get(loadedVideoId) || loadedVideoId : "");

  return (
    <StudyPlayerContext.Provider value={value}>
      {children}

      {/* Single persistent YouTube player host — NEVER reparented or unmounted across routes. */}
      <div
        ref={playerHostRef}
        aria-label={showMini ? "Persistent YouTube mini-player" : "YouTube study player"}
        className={
          isFullscreen
            ? "fixed inset-0 z-50 bg-black flex flex-col"
            : showDocked
              ? "fixed z-20 rounded-xl overflow-hidden bg-screen border border-line"
              : showMini
                ? miniCollapsed
                  ? "fixed right-3 sm:right-5 bottom-[calc(76px+env(safe-area-inset-bottom))] md:bottom-5 z-30 w-[260px] rounded-xl border border-line bg-surface shadow-xl overflow-hidden"
                  : "fixed right-3 sm:right-5 bottom-[calc(76px+env(safe-area-inset-bottom))] md:bottom-5 z-30 w-[272px] sm:w-[308px] rounded-xl border border-line bg-surface shadow-xl overflow-hidden"
                : "fixed -left-[9999px] top-0 w-px h-px overflow-hidden pointer-events-none opacity-0"
        }
        style={
          !isFullscreen && showDocked && slotRect
            ? {
                top: `${slotRect.top}px`,
                left: `${slotRect.left}px`,
                width: `${slotRect.width}px`,
                height: `${slotRect.height}px`,
              }
            : undefined
        }
      >
        {/* Keep iframe container mounted & non-zero size when collapsed so playback continues smoothly. */}
        <div
          className={
            isFullscreen
              ? "flex-1 min-h-0 w-full bg-black relative"
              : showDocked
                ? "w-full h-full bg-screen relative"
                : showMini && !miniCollapsed
                  ? "w-full aspect-video bg-screen relative"
                  : "w-px h-px overflow-hidden opacity-0 pointer-events-none absolute"
          }
        >
          <div ref={playerMountRef} className="w-full h-full" />
          {ytError && (isFullscreen || showDocked || (showMini && !miniCollapsed)) && (
            <div className="absolute inset-0 grid place-items-center p-4 bg-screen/95 text-center">
              <div className="max-w-xs space-y-1.5">
                <I n="alert" className="h-5 w-5 text-danger mx-auto" />
                <p className="text-[12px] text-white font-semibold">{ytError}</p>
              </div>
            </div>
          )}
        </div>

        {/* Custom control bar shown inside fullscreen wrapper so external controls stay usable. */}
        {isFullscreen && (
          <div className="px-4 py-2.5 bg-zinc-950/95 border-t border-white/10 text-white flex items-center gap-3">
            <button
              type="button"
              onClick={togglePlayPause}
              className="h-9 w-9 rounded-lg bg-pine text-white grid place-items-center hover:opacity-90 shrink-0"
              aria-label={isPlaying ? "Pause video" : "Play video"}
            >
              <I n={isPlaying ? "pause" : "play"} className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => skipBy(-10)}
              className="px-2 h-8 rounded-md text-[11px] font-mono font-bold hover:bg-white/10 shrink-0"
              aria-label="Back 10 seconds"
            >
              -10s
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.floor(durationSec))}
              step={1}
              value={Math.min(Math.floor(currentTimeSec), Math.max(1, Math.floor(durationSec)))}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Seek video"
              className="flex-1 min-w-[100px] accent-[rgb(var(--pine))] cursor-pointer"
            />
            <span className="font-mono text-[11.5px] tabular text-white/80 shrink-0">
              {fmtVideoTime(currentTimeSec)} / {fmtVideoTime(durationSec)}
            </span>
            <button
              type="button"
              onClick={() => skipBy(10)}
              className="px-2 h-8 rounded-md text-[11px] font-mono font-bold hover:bg-white/10 shrink-0"
              aria-label="Forward 10 seconds"
            >
              +10s
            </button>
            <button
              type="button"
              onClick={cyclePlaybackRate}
              className="px-2 h-8 rounded-md text-[11px] font-mono font-bold hover:bg-white/10 shrink-0"
              aria-label="Change playback speed"
            >
              {playbackRate}x
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="px-2 h-8 rounded-md text-[11px] font-semibold hover:bg-white/10 shrink-0"
              aria-label={isMuted ? "Unmute video" : "Mute video"}
            >
              {isMuted ? "Muted" : "Sound"}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="px-2.5 h-8 rounded-md text-[11px] font-semibold bg-white/10 hover:bg-white/20 shrink-0"
              aria-label="Exit fullscreen"
            >
              Exit
            </button>
          </div>
        )}

        {/* Mini-player controls bar (only visible when navigated away from Workspace). */}
        {!isFullscreen && showMini && (
          <div className="px-3 py-2 flex items-center gap-2 border-t border-line/60 bg-surface">
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-bold truncate leading-tight">{displayTitle}</p>
              <p className="text-[10px] text-mut mt-0.5 truncate flex items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    isPlaying ? "bg-pine animate-pulse" : "bg-mut"
                  }`}
                />
                {isPlaying ? "Playing" : ytState === 3 ? "Buffering" : "Paused"} · Tracking paused
                {displayProductiveMs >= 1000 && (
                  <span className="font-mono">({fmtDur(displayProductiveMs)})</span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                className="icon-btn h-7 w-7 text-pine hover:bg-pine/10"
                onClick={togglePlayPause}
                aria-label={isPlaying ? "Pause video" : "Play video"}
                title={isPlaying ? "Pause" : "Play"}
              >
                <I n={isPlaying ? "pause" : "play"} className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="icon-btn h-7 w-7"
                onClick={() => setMiniCollapsed(!miniCollapsed)}
                aria-label={miniCollapsed ? "Show mini-player video" : "Minimize mini-player"}
                title={miniCollapsed ? "Show video" : "Minimize"}
              >
                <I
                  n="chevronDown"
                  className={`h-3.5 w-3.5 transition-transform ${miniCollapsed ? "rotate-180" : ""}`}
                />
              </button>
              <button
                type="button"
                className="icon-btn h-7 w-7 text-ink hover:bg-raise"
                onClick={openFullWorkspace}
                aria-label="Return to Study Sources"
                title="Open Study Sources"
              >
                <I n="arrowRight" className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="icon-btn h-7 w-7 hover:text-danger"
                onClick={closePlayer}
                aria-label="Close YouTube player"
                title="Close player"
              >
                <I n="x" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </StudyPlayerContext.Provider>
  );
}

export function getActivityBadgeClass(state: ActivityState): string {
  switch (state) {
    case "PRODUCTIVE":
      return "text-pine bg-pine/12 border-pine/35";
    case "IDLE":
      return "text-study bg-study/12 border-study/35";
    case "DISTRACTED":
      return "text-danger bg-danger/12 border-danger/35";
    case "UNVERIFIED":
      return "text-other bg-other/12 border-other/35";
    default:
      return "text-mut bg-raise border-line";
  }
}
