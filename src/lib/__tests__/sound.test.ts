import { describe, expect, it } from "vitest";
import {
  __resetSoundForTests,
  cancelCompletion,
  chimeKindForTimer,
  completeChime,
  isAudioSupported,
  playChime,
  playTestSound,
  scheduleCompletion,
} from "../sound";

describe("timer completion sounds", () => {
  it("uses a distinct chime for countdown, Pomodoro focus and Pomodoro break", () => {
    expect(chimeKindForTimer({})).toBe("countdown");
    expect(chimeKindForTimer({ pomodoro: { phase: "focus" } })).toBe("focus");
    expect(chimeKindForTimer({ pomodoro: { phase: "short" } })).toBe("break");
    expect(chimeKindForTimer({ pomodoro: { phase: "long" } })).toBe("break");
  });

  it("never throws when Web Audio is unavailable (SSR / unsupported browsers)", () => {
    __resetSoundForTests();
    expect(() => {
      scheduleCompletion("countdown", 5_000);
      scheduleCompletion("focus", 100);
      cancelCompletion();
      completeChime("break");
      playChime("countdown");
      playTestSound();
      cancelCompletion();
    }).not.toThrow();
    /* Node test environment has no window → no audio support. */
    expect(isAudioSupported()).toBe(false);
  });
});
