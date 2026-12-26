/* ---------------------------------------------------------------------------
   Entertainment Timer Workspace — mirrors the main Timer's two-column
   Activity + Instrument LCD Clock layout, completely isolated to Entertainment.
--------------------------------------------------------------------------- */
import { useEffect, useMemo, useState } from "react";
import { Btn, Field, I, Segmented } from "../../components/ui";
import { useEntertainment, useEntNow } from "../EntertainmentContext";
import {
  MAIN_STOPWATCH_KEY,
  episodeTimerKey,
  fmtEntDateTime,
  fmtEntDur,
  fmtEpisodeCode,
  getEntElapsed,
  getEntPausedMs,
  movieTimerKey,
  seriesTimerKey,
} from "../utils";
import { Confirm } from "./EntModal";
import { EntClockDigits } from "./TimerWidget";

const LCD = "#9ef0d2";
const LCD_PAUSED = "#eec27a";
const LCD_DANGER = "#ff9d8b";
const LCD_DIM = "#5b8a74";

type PickKind = "movie" | "series";
type ClockMode = "stopwatch" | "countdown";

export function EntTimerWorkspace({
  focusedTargetKey,
  onClearFocus,
}: {
  focusedTargetKey?: string | null;
  onClearFocus?: () => void;
}) {
  const {
    items,
    timers,
    laps,
    activeTimersList,
    getEpisodesForItem,
    getCategoryLabel,
    startMovieTimer,
    startSeriesTimer,
    startEpisodeTimer,
    startStopwatch,
    pauseTimer,
    resumeTimer,
    stopTimer,
    resetTimer,
    recordLap,
  } = useEntertainment();

  const [pickKind, setPickKind] = useState<PickKind>("series");
  const [selectedItemId, setSelectedItemId] = useState("");
  const [selectedEpisodeId, setSelectedEpisodeId] = useState("");
  const [note, setNote] = useState("");
  const [clockMode, setClockMode] = useState<ClockMode>("stopwatch");
  const [cdH, setCdH] = useState("0");
  const [cdM, setCdM] = useState("45");
  const [cdS, setCdS] = useState("0");
  const [confirmReset, setConfirmReset] = useState(false);

  const kindItems = useMemo(
    () => items.filter((i) => i.kind === pickKind),
    [items, pickKind],
  );

  useEffect(() => {
    if (kindItems.length === 0) {
      setSelectedItemId("");
      return;
    }
    if (!kindItems.some((i) => i.id === selectedItemId)) {
      setSelectedItemId(kindItems[0].id);
    }
  }, [kindItems, selectedItemId]);

  const episodes = useMemo(
    () => (pickKind === "series" && selectedItemId ? getEpisodesForItem(selectedItemId) : []),
    [pickKind, selectedItemId, getEpisodesForItem],
  );

  useEffect(() => {
    if (selectedEpisodeId && !episodes.some((e) => e.id === selectedEpisodeId)) {
      setSelectedEpisodeId("");
    }
  }, [episodes, selectedEpisodeId]);

  // Determine which timer is displayed on the big LCD screen
  const activeTimer =
    (focusedTargetKey && timers[focusedTargetKey]) ||
    activeTimersList[0] ||
    null;

  const selectedItem = items.find((i) => i.id === selectedItemId) ?? null;
  const selectedEp = episodes.find((e) => e.id === selectedEpisodeId) ?? null;

  const now = useEntNow(activeTimer?.status === "running", 250);
  const running = activeTimer?.status === "running";
  const paused = activeTimer?.status === "paused";
  const elapsed = activeTimer ? getEntElapsed(activeTimer, now) : 0;
  const pausedMs = activeTimer ? getEntPausedMs(activeTimer, now) : 0;

  const isCountdown = activeTimer
    ? activeTimer.timerMode === "countdown" && Boolean(activeTimer.countdownMs)
    : clockMode === "countdown";

  const cdTargetMs = Math.max(
    0,
    ((Number(cdH) || 0) * 3600 + (Number(cdM) || 0) * 60 + (Number(cdS) || 0)) * 1000,
  );
  const activeTotalMs = activeTimer?.countdownMs ?? cdTargetMs;
  const displayMs = activeTimer
    ? isCountdown
      ? Math.max(0, activeTotalMs - elapsed)
      : elapsed
    : isCountdown
      ? cdTargetMs
      : 0;
  const lowTime = Boolean(activeTimer) && isCountdown && displayMs > 0 && displayMs <= 60_000;
  const digitColor = !activeTimer ? LCD : paused ? LCD_PAUSED : lowTime ? LCD_DANGER : LCD;

  const sessionLaps = activeTimer
    ? laps.filter((l) => l.sessionId === activeTimer.sessionId).sort((a, b) => b.lapNumber - a.lapNumber)
    : [];

  const handleStart = async () => {
    const opts = {
      timerMode: clockMode,
      countdownMs: clockMode === "countdown" && cdTargetMs > 0 ? cdTargetMs : undefined,
      notes: note.trim() || undefined,
    };
    if (selectedItem) {
      if (selectedItem.kind === "movie") {
        await startMovieTimer(selectedItem.id, opts);
      } else if (selectedEp) {
        await startEpisodeTimer(selectedEp.id, opts);
      } else {
        await startSeriesTimer(selectedItem.id, opts);
      }
      onClearFocus?.();
      setNote("");
    } else {
      await startStopwatch();
      onClearFocus?.();
    }
  };

  const badgeText = activeTimer
    ? activeTimer.targetType.toUpperCase()
    : selectedItem
      ? selectedEp
        ? "EPISODE"
        : selectedItem.kind.toUpperCase()
      : "ENTERTAINMENT";

  const displayTitle = activeTimer
    ? activeTimer.title
    : selectedItem
      ? selectedItem.title
      : "Pick a Movie or Series";

  const displaySubtitle = activeTimer
    ? activeTimer.subtitle
    : selectedItem
      ? selectedEp
        ? `${fmtEpisodeCode(selectedEp.seasonNumber, selectedEp.episodeNumber)} · ${selectedEp.title}`
        : getCategoryLabel(selectedItem.categoryId)
      : "Or press Start for a general stopwatch";

  const activeKey = activeTimer?.targetKey ?? (selectedItem ? (selectedItem.kind === "movie" ? movieTimerKey(selectedItem.id) : selectedEp ? episodeTimerKey(selectedEp.id) : seriesTimerKey(selectedItem.id)) : MAIN_STOPWATCH_KEY);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] gap-5 items-start">
      {/* ----------------------------- Left: Activity card ----------------------------- */}
      <section className="order-2 lg:order-1 card p-4 sm:p-5 space-y-4" aria-label="Entertainment activity">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-bold text-[17px] tracking-tight">Activity</h2>
          {activeTimer && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-study">
              <I n="timer" className="h-3.5 w-3.5" />
              {running ? "Running" : "Paused"}
            </span>
          )}
        </div>

        {/* Movie / Series cards matching Study / Other */}
        <div>
          <p className="label">Mode</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setPickKind("movie")}
              className={`text-left rounded-xl border p-3.5 transition-all ${
                pickKind === "movie"
                  ? "border-study/55 bg-study/10 ring-1 ring-study/25"
                  : "border-line bg-surface hover:border-mut/50"
              }`}
            >
              <span className={`inline-grid place-items-center h-8 w-8 rounded-lg mb-2 ${pickKind === "movie" ? "bg-study/15 text-study" : "bg-raise text-mut"}`}>
                <I n="film" className="h-4 w-4" />
              </span>
              <p className="font-display font-bold text-[14.5px] leading-tight">Movie</p>
              <p className="text-[11.5px] text-mut mt-0.5 truncate">Films, docs, rewatches…</p>
            </button>
            <button
              type="button"
              onClick={() => setPickKind("series")}
              className={`text-left rounded-xl border p-3.5 transition-all ${
                pickKind === "series"
                  ? "border-pine/55 bg-pine/10 ring-1 ring-pine/25"
                  : "border-line bg-surface hover:border-mut/50"
              }`}
            >
              <span className={`inline-grid place-items-center h-8 w-8 rounded-lg mb-2 ${pickKind === "series" ? "bg-pine/15 text-pine" : "bg-raise text-mut"}`}>
                <I n="tv" className="h-4 w-4" />
              </span>
              <p className="font-display font-bold text-[14.5px] leading-tight">Web Series</p>
              <p className="text-[11.5px] text-mut mt-0.5 truncate">Shows, anime, dramas…</p>
            </button>
          </div>
        </div>

        {/* Saved title dropdown */}
        <Field label={pickKind === "movie" ? "Saved Movie" : "Saved Series / Show"} htmlFor="ent-ws-item">
          <select
            id="ent-ws-item"
            className="input"
            value={selectedItemId}
            onChange={(e) => {
              setSelectedItemId(e.target.value);
              setSelectedEpisodeId("");
            }}
          >
            {kindItems.length === 0 ? (
              <option value="">No saved {pickKind === "movie" ? "movies" : "series"} yet (general timer)</option>
            ) : (
              kindItems.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.title}
                </option>
              ))
            )}
          </select>
        </Field>

        {/* Optional episode selector for series */}
        {pickKind === "series" && episodes.length > 0 && (
          <Field label="Episode (Optional)" htmlFor="ent-ws-ep">
            <select
              id="ent-ws-ep"
              className="input"
              value={selectedEpisodeId}
              onChange={(e) => setSelectedEpisodeId(e.target.value)}
            >
              <option value="">Whole series timer ({selectedItem?.title})</option>
              {episodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {fmtEpisodeCode(ep.seasonNumber, ep.episodeNumber)} · {ep.title}
                </option>
              ))}
            </select>
          </Field>
        )}

        {/* Optional note */}
        <Field label="Session Note (Optional)" htmlFor="ent-ws-note">
          <input
            id="ent-ws-note"
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Episode 1–2 marathon, rewatch"
          />
        </Field>

        {/* Stopwatch / Countdown toggle */}
        <div>
          <p className="label">Timer</p>
          <Segmented<ClockMode>
            ariaLabel="Timer mode"
            value={clockMode}
            onChange={setClockMode}
            options={[
              { value: "stopwatch", label: "Stopwatch", icon: "timer" },
              { value: "countdown", label: "Countdown", icon: "hourglass" },
            ]}
          />
          {clockMode === "countdown" && !activeTimer && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Field label="Hours" htmlFor="ent-cd-h">
                <input
                  id="ent-cd-h"
                  className="input font-mono text-center"
                  inputMode="numeric"
                  value={cdH}
                  onChange={(e) => setCdH(e.target.value.replace(/\D/g, "").slice(0, 2))}
                />
              </Field>
              <Field label="Minutes" htmlFor="ent-cd-m">
                <input
                  id="ent-cd-m"
                  className="input font-mono text-center"
                  inputMode="numeric"
                  value={cdM}
                  onChange={(e) => setCdM(e.target.value.replace(/\D/g, "").slice(0, 2))}
                />
              </Field>
              <Field label="Seconds" htmlFor="ent-cd-s">
                <input
                  id="ent-cd-s"
                  className="input font-mono text-center"
                  inputMode="numeric"
                  value={cdS}
                  onChange={(e) => setCdS(e.target.value.replace(/\D/g, "").slice(0, 2))}
                />
              </Field>
            </div>
          )}
        </div>
      </section>

      {/* ------------------------- Right: LCD Clock card ------------------------- */}
      <section className="order-1 lg:order-2 card overflow-hidden" aria-label="Entertainment clock">
        <div className="p-4 sm:p-5 pb-0">
          <div
            className="rounded-xl border px-5 py-6 sm:py-7 relative overflow-hidden"
            style={{
              background: "radial-gradient(120% 100% at 50% 0%, #10261d 0%, #07120e 70%, #040a08 100%)",
              borderColor: "rgb(var(--screenline))",
            }}
          >
            {/* Header badge */}
            <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-[0.16em]">
              <span
                className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5"
                style={{
                  color: "#f0b46a",
                  borderColor: "rgba(233,163,82,0.35)",
                  background: "rgba(233,163,82,0.12)",
                }}
              >
                <I n={badgeText === "SERIES" ? "tv" : "film"} className="h-3 w-3" />
                {badgeText}
              </span>
              <span className="font-mono" style={{ color: LCD_DIM }}>
                {running
                  ? `WATCHING · ${isCountdown ? "COUNTDOWN" : "STOPWATCH"}`
                  : paused
                    ? "PAUSED · SAVED"
                    : `READY · ${isCountdown ? "COUNTDOWN" : "STOPWATCH"}`}
              </span>
            </div>

            {/* Title & Continued marker */}
            <div className="mt-4 text-center">
              {activeTimer?.continuesSessionId && (
                <span
                  className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.14em] mb-1"
                  style={{ color: "#7fd8c6" }}
                >
                  <I n="rotate" className="h-3 w-3" />
                  Continued session
                </span>
              )}
              <p className="text-[13.5px] font-semibold truncate px-2" style={{ color: "#c8e9da" }}>
                {displayTitle}
                {displaySubtitle && <span style={{ color: LCD_DIM }}> · {displaySubtitle}</span>}
              </p>
            </div>

            {/* Digits */}
            <div className="mt-4 sm:mt-5">
              <EntClockDigits ms={displayMs} running={Boolean(running)} color={digitColor} />
            </div>

            {/* Countdown bar */}
            {activeTimer && isCountdown && activeTotalMs > 0 && (
              <div className="mt-5">
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(158,240,210,0.12)" }}>
                  <div
                    className="h-full rounded-full transition-[width] duration-300 ease-linear"
                    style={{
                      width: `${Math.min(100, (displayMs / activeTotalMs) * 100)}%`,
                      background: lowTime ? LCD_DANGER : LCD,
                    }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between text-[11px] font-mono" style={{ color: LCD_DIM }}>
                  <span>{Math.round((displayMs / activeTotalMs) * 100)}% left</span>
                  <span>elapsed {fmtEntDur(elapsed)}</span>
                </div>
              </div>
            )}

            {/* Status footer line */}
            <div
              className="mt-5 pt-3.5 border-t flex items-center justify-between gap-3 flex-wrap"
              style={{ borderColor: "rgba(158,240,210,0.12)" }}
            >
              <p className="text-[12px] font-mono" style={{ color: LCD_DIM }}>
                {activeTimer
                  ? `Started ${fmtEntDateTime(activeTimer.startedAt)}`
                  : "Session starts on press — exact to the second"}
              </p>
              {activeTimer && pausedMs >= 1000 && (
                <span
                  className="text-[11px] font-mono rounded px-2 py-0.5"
                  style={{ color: LCD_PAUSED, background: "rgba(238,194,122,0.1)" }}
                >
                  paused {fmtEntDur(pausedMs)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Live Laps */}
        {activeTimer && sessionLaps.length > 0 && (
          <div className="mx-4 sm:mx-5 mt-3 rounded-lg border border-line bg-raise/30 divide-y divide-line max-h-36 overflow-y-auto">
            {sessionLaps.map((l) => (
              <div key={l.id} className="px-3 py-1.5 flex items-center justify-between text-[12px] font-mono">
                <span className="font-bold text-mut">Lap #{l.lapNumber}</span>
                <span className="text-pine font-bold tabular">+{fmtEntDur(l.lapDurationMs)}</span>
                <span className="text-mut tabular">{fmtEntDur(l.totalElapsedMs)}</span>
              </div>
            ))}
          </div>
        )}

        {/* Action buttons */}
        <div className="p-4 sm:p-5 space-y-2.5">
          {!activeTimer ? (
            <Btn variant="primary" size="lg" icon="play" className="w-full" onClick={handleStart}>
              {clockMode === "countdown" ? "Start countdown" : "Start watching"}
            </Btn>
          ) : running ? (
            <>
              <Btn
                variant="primary"
                size="lg"
                icon="stop"
                className="w-full"
                onClick={() => stopTimer(activeKey, { complete: false })}
              >
                Stop & Save
              </Btn>
              <button
                type="button"
                onClick={() => recordLap(activeKey)}
                className="btn w-full h-[46px] px-5 text-[14px] rounded-xl border border-pine/45 bg-pine/8 text-pine hover:bg-pine/14"
              >
                <I n="flag" className="h-[17px] w-[17px]" />
                Lap
                {sessionLaps.length > 0 && (
                  <span className="font-mono text-[12px] font-bold rounded px-1.5 py-0.5 bg-pine/15">
                    #{sessionLaps.length + 1}
                  </span>
                )}
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <Btn variant="soft" size="lg" icon="pause" onClick={() => pauseTimer(activeKey)}>
                  Pause
                </Btn>
                <Btn variant="dangersoft" size="lg" icon="x" onClick={() => setConfirmReset(true)}>
                  Cancel
                </Btn>
              </div>
            </>
          ) : (
            <>
              <Btn variant="primary" size="lg" icon="play" className="w-full" onClick={() => resumeTimer(activeKey)}>
                Resume
              </Btn>
              <div className="grid grid-cols-2 gap-2.5">
                <Btn
                  variant="outline"
                  size="lg"
                  icon="stop"
                  onClick={() => stopTimer(activeKey, { complete: false })}
                >
                  Stop & Save
                </Btn>
                <Btn variant="dangersoft" size="lg" icon="x" onClick={() => setConfirmReset(true)}>
                  Cancel
                </Btn>
              </div>
            </>
          )}

          <p className="pt-1 flex items-center justify-center gap-1.5 text-[11.5px] text-mut text-center">
            <I n="database" className="h-3.5 w-3.5 shrink-0" />
            Anchored to your device clock — stays exact through refreshes, tab switches and sleep.
          </p>
        </div>
      </section>

      <Confirm
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          if (activeTimer) void resetTimer(activeTimer.targetKey);
        }}
        title="Discard active watch session?"
        confirmLabel="Discard"
        body={
          <p>
            This discards the current unsaved run ({fmtEntDur(elapsed)}) for{" "}
            <strong className="text-ink">{activeTimer?.title}</strong>. Previous saved sessions stay safe in History.
          </p>
        }
      />
    </div>
  );
}
