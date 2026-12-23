/* ---------------------------------------------------------------------------
   Timer completion sounds — synthesized with Web Audio, no audio files.

   Why the chime is pre-scheduled
   ---------------------------------------------------------------------------
   Browsers throttle JavaScript timers in background / minimised tabs (often
   to once per second, and after a few minutes to once per minute). A chime
   fired from setInterval/setTimeout can therefore arrive late — or not until
   the tab is focused again. Web Audio events are scheduled on the audio
   thread's own clock, which keeps advancing while the tab is hidden. So when
   a countdown starts (and again on every resume) we schedule the chime at
   `ctx.currentTime + remaining`; it then plays on time even when JS timers
   are throttled.

   completeChime() is the safety net: when the JS timer loop notices the
   countdown has finished, it checks the audio clock. If the pre-scheduled
   chime has already rendered (audio clock reached its start time), nothing
   is replayed. If the audio context was suspended (device sleep, browser
   froze/discarded the tab, audio blocked), it plays the chime immediately.

   Caveats (browser limits, not bugs)
   ---------------------------------------------------------------------------
   - Browsers only start audio after a user gesture. The first pointer/key
     press and starting/resuming any timer unlock the shared AudioContext.
   - If the OS suspends audio, the device sleeps, or the browser freezes or
     discards the tab, no sound can play until the page runs again.
   - A muted tab, muted device, or Brave/Chrome "Mute site" setting silences
     everything — no web page can override that.
   --------------------------------------------------------------------------- */

export type ChimeKind = "countdown" | "focus" | "break";

type AudioContextCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let primed = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC: AudioContextCtor | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      return null;
    }
  }
  return ctx;
}

/** True when this browser can synthesize audio (Web Audio API present). */
export function isAudioSupported(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.AudioContext ??
      (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext,
  );
}

/**
 * Call from a user gesture (tap/click/keydown) to allow audio later. Safe to
 * call repeatedly; also resumes a context the browser suspended.
 */
export function unlockAudio(): void {
  const c = getAudioContext();
  if (!c) return;
  try {
    if (c.state === "suspended") void c.resume().catch(() => {});
    if (!primed) {
      /* iOS/Safari only unlock output after a buffer has been started inside
         a gesture. A one-sample silent buffer is inaudible. */
      const buffer = c.createBuffer(1, 1, 22050);
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.connect(c.destination);
      source.start(0);
      primed = true;
    }
  } catch {
    /* audio is a nicety — never break on it */
  }
}

/* ------------------------------- sound design ----------------------------- */

interface Motif {
  /** [frequency Hz, peak gain, decay seconds] per note. */
  notes: Array<[number, number, number]>;
  /** Seconds between note starts. */
  step: number;
}

const MOTIFS: Record<ChimeKind, Motif> = {
  /* Bright rising triad — a plain countdown finished. */
  countdown: {
    notes: [
      [659.25, 0.2, 0.85],
      [830.61, 0.18, 0.85],
      [987.77, 0.22, 1.5],
    ],
    step: 0.17,
  },
  /* Warm four-note rise — focus block complete, time for a break. */
  focus: {
    notes: [
      [523.25, 0.19, 0.8],
      [659.25, 0.19, 0.8],
      [783.99, 0.2, 0.9],
      [1046.5, 0.22, 1.6],
    ],
    step: 0.15,
  },
  /* Gentle descending triad — break over, ready to focus again. */
  break: {
    notes: [
      [783.99, 0.19, 0.85],
      [659.25, 0.19, 0.85],
      [523.25, 0.22, 1.6],
    ],
    step: 0.2,
  },
};

/** Bell-like note: sine fundamental + soft octave partial + triangle body. */
function scheduleNote(
  c: AudioContext,
  freq: number,
  startAt: number,
  gain: number,
  duration: number,
  out: AudioScheduledSourceNode[],
): void {
  const voices: Array<[number, number, OscillatorType]> = [
    [freq, gain, "sine"],
    [freq * 2, gain * 0.26, "sine"],
    [freq * 0.5, gain * 0.2, "triangle"],
  ];
  for (const [f, level, type] of voices) {
    const osc = c.createOscillator();
    const amp = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, startAt);
    amp.gain.setValueAtTime(0.0001, startAt);
    amp.gain.exponentialRampToValueAtTime(level, startAt + 0.02);
    amp.gain.exponentialRampToValueAtTime(level * 0.35, startAt + Math.min(0.35, duration * 0.4));
    amp.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    osc.connect(amp).connect(c.destination);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.04);
    out.push(osc);
  }
}

function buildChime(c: AudioContext, kind: ChimeKind, startAt: number): AudioScheduledSourceNode[] {
  const motif = MOTIFS[kind] ?? MOTIFS.countdown;
  const nodes: AudioScheduledSourceNode[] = [];
  motif.notes.forEach(([freq, gain, duration], i) => {
    scheduleNote(c, freq, startAt + i * motif.step, gain, duration, nodes);
  });
  return nodes;
}

function stopNodes(nodes: AudioScheduledSourceNode[]): void {
  for (const node of nodes) {
    try {
      node.stop(0);
    } catch {
      /* already stopped */
    }
    try {
      node.disconnect();
    } catch {
      /* ignore */
    }
  }
}

function vibrate(kind: ChimeKind): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(kind === "focus" ? [120, 70, 120, 70, 200] : [140, 80, 180]);
    }
  } catch {
    /* unsupported / blocked — ignore */
  }
}

/* ------------------------------ public API -------------------------------- */

/** Play a chime immediately (test button, or fallback when pre-scheduling failed). */
export function playChime(kind: ChimeKind = "countdown", opts: { vibrate?: boolean } = {}): void {
  try {
    const c = getAudioContext();
    if (!c) return;
    unlockAudio();
    if (c.state === "suspended") void c.resume().catch(() => {});
    buildChime(c, kind, c.currentTime + 0.03);
    if (opts.vibrate) vibrate(kind);
  } catch {
    /* audio is a nicety — never break on it */
  }
}

interface ActiveSchedule {
  kind: ChimeKind;
  /** Audio-context time (seconds) at which the pre-scheduled chime starts. */
  targetCtxTime: number;
  nodes: AudioScheduledSourceNode[];
}

let active: ActiveSchedule | null = null;

/**
 * Schedule the completion chime `delayMs` from now on the audio clock.
 * Replaces any previously scheduled chime. Call on timer start/resume and
 * whenever the timer's remaining time changes.
 */
export function scheduleCompletion(kind: ChimeKind, delayMs: number): void {
  cancelCompletion();
  const c = getAudioContext();
  if (!c) return;
  try {
    unlockAudio();
    if (c.state === "suspended") void c.resume().catch(() => {});
    const delay = Math.max(0.02, delayMs / 1000);
    const targetCtxTime = c.currentTime + delay;
    const nodes = buildChime(c, kind, targetCtxTime);
    active = { kind, targetCtxTime, nodes };
    startAudioKeepAlive();
  } catch {
    active = null;
  }
}

/** Cancel a pending pre-scheduled chime (pause, cancel, reset, unmount). */
export function cancelCompletion(): void {
  stopAudioKeepAlive();
  if (!active) return;
  stopNodes(active.nodes);
  active = null;
}

/**
 * Called when the timer finishes. If the pre-scheduled chime already rendered
 * on the audio clock it is left alone (no double chime); otherwise the stale
 * schedule is cancelled and a fallback chime plays immediately.
 */
export function completeChime(kind: ChimeKind, opts: { vibrate?: boolean } = {}): void {
  stopAudioKeepAlive();
  const c = getAudioContext();
  const scheduled = active;
  active = null;
  if (scheduled) {
    const rendered = c !== null && c.currentTime >= scheduled.targetCtxTime - 0.05;
    if (rendered && scheduled.kind === kind) {
      if (opts.vibrate) vibrate(kind);
      return;
    }
    stopNodes(scheduled.nodes);
  }
  playChime(kind, opts);
}

/** Test button: unlocks audio and plays the countdown chime right away. */
export function playTestSound(): void {
  unlockAudio();
  playChime("countdown");
}

/** Map an active countdown timer to the right chime. */
export function chimeKindForTimer(timer: {
  pomodoro?: { phase: "focus" | "short" | "long" };
}): ChimeKind {
  if (!timer.pomodoro) return "countdown";
  return timer.pomodoro.phase === "focus" ? "focus" : "break";
}

/* --------------------------- background keep-alive ------------------------ */
/*
 * Some mobile browsers suspend an AudioContext that has no active sources.
 * While a countdown is running, a silent, looping oscillator keeps the audio
 * thread awake so the scheduled chime still fires on time. It is started only
 * when a completion is scheduled and stopped when it is cancelled/completed.
 */
let keepAliveOsc: OscillatorNode | null = null;
let keepAliveGain: GainNode | null = null;

export function startAudioKeepAlive(): void {
  const c = getAudioContext();
  if (!c || keepAliveOsc) return;
  try {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.frequency.value = 20; // inaudible
    gain.gain.value = 0.00001;
    osc.connect(gain).connect(c.destination);
    osc.start();
    keepAliveOsc = osc;
    keepAliveGain = gain;
  } catch {
    /* ignore */
  }
}

export function stopAudioKeepAlive(): void {
  try {
    keepAliveOsc?.stop();
    keepAliveOsc?.disconnect();
    keepAliveGain?.disconnect();
  } catch {
    /* ignore */
  }
  keepAliveOsc = null;
  keepAliveGain = null;
}

/** For tests: reset module state. */
export function __resetSoundForTests(): void {
  stopAudioKeepAlive();
  cancelCompletion();
  ctx = null;
  primed = false;
}
