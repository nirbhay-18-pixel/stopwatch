import { describe, expect, it } from "vitest";
import { parseBackup, uid, type Session } from "../core";
import {
  addSubtaskState,
  completeTaskState,
  createTask,
  deleteSubtaskState,
  moveSubtaskState,
  reopenTaskState,
  sanitizeTask,
  syncTaskFocus,
  toggleSubtaskState,
  type Task,
} from "../tasks";
import {
  GROWTH_STAGES,
  SPECIES,
  SPECIES_GROUPS,
  canPlant,
  defaultGarden,
  getSpecies,
  goalLockInfo,
  mergeGarden,
  movePlant,
  plantSpecies,
  reconcileGarden,
  removePlant,
  sanitizeGarden,
  speciesById,
  speciesGroup,
  stageFor,
  type GardenState,
} from "../garden";
import {
  DEFAULT_POMODORO_CONFIG,
  POMODORO_PRESETS,
  configFromPreset,
  nextPomodoroPhase,
  normalizePomodoroConfig,
  pomodoroStats,
  type PomodoroLog,
} from "../pomodoro";
import { subjectBreakdown, taskSummary } from "../analytics";

function makeSession(start: number, durationMs: number, overrides: Partial<Session> = {}): Session {
  return {
    id: uid(),
    mode: "study",
    category: "Physics",
    topic: "Vectors",
    task: "Practice",
    timerType: "stopwatch",
    startedAt: start,
    endedAt: start + durationMs,
    duration: durationMs,
    pausedMs: 0,
    createdAt: start,
    ...overrides,
  };
}

describe("task hierarchy and activity timeline", () => {
  it("creates Subject → Chapter → Task → Subtask with an append-only timeline", () => {
    const task = createTask({
      title: "Rotational motion drill",
      subject: "Physics",
      chapter: "Rotational Motion",
      topic: "Moment of inertia",
      priority: "high",
      estimatedMs: 90 * 60_000,
      tags: ["jee", "revision"],
      subtasks: ["Read theory", "Solve 20 PYQs", "Review mistakes"],
    });
    expect(task.subject).toBe("Physics");
    expect(task.chapter).toBe("Rotational Motion");
    expect(task.subtasks.map((s) => s.title)).toEqual(["Read theory", "Solve 20 PYQs", "Review mistakes"]);
    expect(task.activity[0].type).toBe("created");
    const firstEventId = task.activity[0].id;

    const toggled = toggleSubtaskState(task, task.subtasks[1].id, 2_000);
    expect(toggled.subtasks[1].done).toBe(true);
    expect(toggled.subtasks[1].completedAt).toBe(2_000);
    expect(toggled.activity.map((a) => a.type)).toContain("subtask_completed");
    expect(toggled.activity[0].id).toBe(firstEventId); // history is never rewritten

    const reopened = toggleSubtaskState(toggled, task.subtasks[1].id, 3_000);
    expect(reopened.subtasks[1].done).toBe(false);
    expect(reopened.subtasks[1].completedAt).toBeUndefined();
    expect(reopened.activity.map((a) => a.type)).toContain("subtask_reopened");
  });

  it("supports subtask reorder, notes and delete", () => {
    let task = createTask({
      title: "T",
      subject: "Maths",
      chapter: "Calculus",
      subtasks: ["A", "B", "C"],
    });
    const [a, b, c] = task.subtasks;
    task = moveSubtaskState(task, c.id, -1, 10);
    expect(task.subtasks.map((s) => s.title)).toEqual(["A", "C", "B"]);
    expect(task.subtasks.map((s) => s.order)).toEqual([0, 1, 2]);
    expect(moveSubtaskState(task, a.id, -1, 11)).toBe(task); // no-op at boundary
    task = moveSubtaskState(task, a.id, 1, 12);
    expect(task.subtasks.map((s) => s.title)).toEqual(["C", "A", "B"]);
    task = deleteSubtaskState(task, a.id, 13);
    expect(task.subtasks.map((s) => s.title)).toEqual(["C", "B"]);
    const withNew = addSubtaskState(task, "D", 14);
    expect(withNew.subtasks.map((s) => s.title)).toEqual(["C", "B", "D"]);
    expect(withNew.subtasks.map((s) => s.order)).toEqual([0, 1, 2]);
  });

  it("complete → reopen preserves an append-only log", () => {
    let task = createTask({ title: "T", subject: "Physics", chapter: "Optics" });
    task = completeTaskState(task, 100);
    expect(task.status).toBe("completed");
    expect(task.completedAt).toBe(100);
    const done = completeTaskState(task, 200);
    expect(done).toBe(task); // idempotent
    task = reopenTaskState(task, 300);
    expect(task.status).toBe("in_progress");
    expect(task.completedAt).toBeUndefined();
    expect(task.activity.filter((a) => a.type === "completed")).toHaveLength(1);
    expect(task.activity.filter((a) => a.type === "reopened")).toHaveLength(1);
  });

  it("counts a session's focus time exactly once even if synced twice", () => {
    const task = createTask({ title: "T", subject: "Physics", chapter: "Optics" });
    const s1 = makeSession(1_000, 25 * 60_000, { taskId: task.id });
    const s2 = makeSession(2_000_000, 50 * 60_000, { taskId: task.id });
    let synced = syncTaskFocus(task, s1, 10);
    synced = syncTaskFocus(synced, s1, 20);
    expect(synced.actualFocusMs).toBe(25 * 60_000);
    expect(synced.activity.filter((a) => a.type === "focus")).toHaveLength(1);
    synced = syncTaskFocus(synced, s2, 30);
    expect(synced.actualFocusMs).toBe(75 * 60_000);
    expect(synced.activity.filter((a) => a.type === "focus")).toHaveLength(2);
  });

  it("sanitizes imported tasks safely", () => {
    const raw = { title: "  Imported  ", subject: "Chem", chapter: "Thermo", priority: "nope", subtasks: [{ title: "x" }], activity: [{ at: 5, type: "created", message: "hi" }] };
    const t = sanitizeTask(raw, 1000);
    expect(t).not.toBeNull();
    expect(t!.title).toBe("Imported");
    expect(t!.priority).toBe("medium");
    expect(t!.subtasks).toHaveLength(1);
    expect(t!.activity).toHaveLength(1);
    expect(sanitizeTask({ title: "" }, 1000)).toBeNull();
    expect(sanitizeTask(null, 1000)).toBeNull();
  });

  it("summarizes task progress", () => {
    const a = completeTaskState(createTask({ title: "A", subject: "P", chapter: "C", estimatedMs: 100 }), 10);
    const b = createTask({ title: "B", subject: "P", chapter: "C", estimatedMs: 50, deadlineAt: 5 });
    const s = taskSummary([a, b], 1000);
    expect(s.total).toBe(2);
    expect(s.completed).toBe(1);
    expect(s.overdue).toBe(1);
    expect(s.completionRate).toBe(0.5);
    expect(s.estimatedMs).toBe(150);
  });
});

describe("garden growth engine", () => {
  it("has six growth stages and multiple species", () => {
    expect(GROWTH_STAGES.map((s) => s.id)).toEqual(["seed", "germination", "seedling", "young", "developing", "mature"]);
    expect(SPECIES.length).toBeGreaterThanOrEqual(12);
    const species = SPECIES[0];
    expect(stageFor(species, 0).stage.id).toBe("seed");
    expect(stageFor(species, species.monthsToMature).stage.id).toBe("mature");
    expect(stageFor(species, species.monthsToMature * 0.5).index).toBe(3);
  });

  it("applies one credit per complete day to every plant and is idempotent", () => {
    let garden = defaultGarden(0);
    garden = plantSpecies(garden, "sunflower", 0, 0, 10).garden;
    garden = plantSpecies(garden, "rose", 1, 1, 10).garden;

    const first = reconcileGarden(garden, 3, ["2026-01-05", "2026-01-06", "2026-01-07"], 100);
    expect(first.applied).toBe(3);
    expect(first.garden.creditsApplied).toBe(3);
    expect(first.garden.plants.every((p) => p.monthsGrown === 3)).toBe(true);
    expect(first.newEvents.map((e) => e.dayKey)).toEqual(["2026-01-05", "2026-01-06", "2026-01-07"]);

    // Calling again with the same credits is a no-op (no duplicate rewards).
    const second = reconcileGarden(first.garden, 3, ["2026-01-05", "2026-01-06", "2026-01-07"], 200);
    expect(second.applied).toBe(0);
    expect(second.garden).toBe(first.garden);

    // Applying more credits grows all plants by exactly the delta.
    const third = reconcileGarden(first.garden, 5, ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"], 300);
    expect(third.applied).toBe(2);
    expect(third.garden.plants.every((p) => p.monthsGrown === 5)).toBe(true);
    expect(third.newEvents).toHaveLength(2);
  });

  it("never shrinks applied progress when earned credits drop (e.g. edited session)", () => {
    const garden = reconcileGarden(defaultGarden(0), 4, ["a", "b", "c", "d"], 10).garden;
    const after = reconcileGarden(garden, 2, ["a", "b"], 20);
    expect(after.applied).toBe(0);
    expect(after.garden.creditsApplied).toBe(4);
    expect(after.garden).toBe(garden);
  });

  it("caps plants at their maturity age and keeps every species available", () => {
    const sunflower = SPECIES.find((s) => s.id === "sunflower")!;
    let garden = plantSpecies(defaultGarden(0), "sunflower", 0, 0, 1).garden;
    garden = reconcileGarden(garden, 50, Array.from({ length: 50 }, (_, i) => `d${i}`), 2).garden;
    expect(garden.plants[0].monthsGrown).toBe(sunflower.monthsToMature);
    expect(stageFor(sunflower, garden.plants[0].monthsGrown).stage.id).toBe("mature");

    // Every species is plantable from the very first day.
    const fresh = defaultGarden(0);
    expect(fresh.unlocked).toHaveLength(SPECIES.length);
    expect(SPECIES.every((s) => canPlant(fresh, s.id).ok)).toBe(true);
    expect(canPlant(fresh, "oak").ok).toBe(true);
    expect(canPlant(fresh, "sunflower").ok).toBe(true);
  });

  it("supports planting, moving, removing and sanitizing", () => {
    let garden = defaultGarden(0);
    const planted = plantSpecies(garden, "guava", 100, 0, 10); // out of bounds → clamped
    expect(planted.plant).not.toBeNull();
    garden = planted.garden;
    expect(Math.hypot(planted.plant!.x, planted.plant!.z)).toBeLessThanOrEqual(9);
    garden = movePlant(garden, planted.plant!.id, 1, 2, 20);
    expect(garden.plants[0].x).toBe(1);
    expect(garden.plants[0].z).toBe(2);
    garden = removePlant(garden, planted.plant!.id, 30);
    expect(garden.plants).toHaveLength(0);

    const bad = plantSpecies(defaultGarden(0), "does-not-exist", 0, 0, 1);
    expect(bad.plant).toBeNull();

    const sanitized = sanitizeGarden({
      creditsApplied: 7,
      plants: [{ speciesId: "mango", x: 1, z: 1, monthsGrown: 9999, name: "Big Mango" }, { speciesId: "bogus" }],
      settings: { timeMode: "night", quality: "low", expanded: true },
    });
    expect(sanitized.creditsApplied).toBe(7);
    expect(sanitized.plants).toHaveLength(1);
    expect(sanitized.plants[0].monthsGrown).toBe(SPECIES.find((s) => s.id === "mango")!.monthsToMature);
    expect(sanitized.settings).toEqual({ timeMode: "night", quality: "low", expanded: true });
    expect(sanitizeGarden(null).plants).toEqual([]);
  });

  it("merges gardens monotonically without losing plants or progress", () => {
    const current: GardenState = reconcileGarden(
      plantSpecies(defaultGarden(0), "rose", 0, 0, 1).garden,
      5,
      ["a", "b", "c", "d", "e"],
      2,
    ).garden;
    const incoming = sanitizeGarden({
      creditsApplied: 3,
      plants: [{ id: "other", speciesId: "tulip", monthsGrown: 2, x: 1, z: 1 }],
      unlocked: ["tulip"],
    });
    const merged = mergeGarden(current, incoming, 5);
    expect(merged.creditsApplied).toBe(5);
    expect(merged.plants).toHaveLength(2);
    expect(merged.unlocked).toContain("tulip");
  });
});

describe("species catalogue and goal commitment lock", () => {
  it("ships a complete, unique catalogue covering all 24 habits and every picker group", () => {
    expect(SPECIES.length).toBeGreaterThanOrEqual(66);
    expect(new Set(SPECIES.map((s) => s.id)).size).toBe(SPECIES.length);
    for (const sp of SPECIES) {
      expect(speciesById(sp.id)).toBe(sp);
      expect(getSpecies(sp.id)).toBe(sp);
      expect(sp.name.length).toBeGreaterThan(0);
      expect(sp.category.length).toBeGreaterThan(0);
      expect(sp.monthsToMature).toBeGreaterThan(0);
      expect(sp.maxHeight).toBeGreaterThan(0);
      expect(sp.spread).toBeGreaterThan(0);
      for (const color of Object.values(sp.palette)) expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(SPECIES_GROUPS.some((g) => g.id === speciesGroup(sp))).toBe(true);
    }
    expect(new Set(SPECIES.map((s) => s.habit)).size).toBe(24);
    expect(new Set(SPECIES.map((s) => s.kind))).toEqual(new Set(["tree", "flower", "small"]));
    // The seven picker chips cover the catalogue: one "all" chip plus six real groups.
    expect(SPECIES_GROUPS).toHaveLength(7);
    expect(new Set(SPECIES.map(speciesGroup)).size).toBe(SPECIES_GROUPS.length - 1);
    expect(speciesGroup(speciesById("coconut")!)).toBe("palms");
    expect(speciesGroup(speciesById("mango")!)).toBe("trees");
    expect(speciesGroup(speciesById("rose")!)).toBe("flowers");
    expect(speciesGroup(speciesById("wheat")!)).toBe("crops");
    expect(speciesGroup(speciesById("mint")!)).toBe("greens");
    expect(speciesById("does-not-exist")).toBeUndefined();
    expect(getSpecies("does-not-exist")).toBeUndefined();
  });

  it("locks goal settings while a commitment plant grows and releases it at maturity", () => {
    const fresh = defaultGarden(0);
    expect(goalLockInfo(fresh)).toEqual({ locked: false, keepers: [] });

    // Ordinary plantings leave lockGoal off and never hold the goal.
    const ordinary = plantSpecies(fresh, "sunflower", 0, 0, 10).garden;
    expect(ordinary.plants[0].lockGoal).toBe(false);
    expect(goalLockInfo(ordinary).locked).toBe(false);

    const rose = speciesById("rose")!;
    const locked = plantSpecies(fresh, "rose", 0, 0, 10, true).garden;
    expect(locked.plants[0].lockGoal).toBe(true);
    const info = goalLockInfo(locked);
    expect(info.locked).toBe(true);
    expect(info.keepers).toHaveLength(1);
    expect(info.keepers[0]).toMatchObject({
      plantId: locked.plants[0].id,
      name: "Rose 1",
      monthsGrown: 0,
      monthsToMature: rose.monthsToMature,
      remainingMonths: rose.monthsToMature,
    });

    // Still locked after partial growth, with the remaining time shrinking.
    const partial = reconcileGarden(locked, 5, ["a", "b", "c", "d", "e"], 20).garden;
    expect(goalLockInfo(partial).locked).toBe(true);
    expect(goalLockInfo(partial).keepers[0].remainingMonths).toBe(rose.monthsToMature - 5);

    // Releases automatically the moment the plant matures.
    const matured = reconcileGarden(
      locked,
      rose.monthsToMature,
      Array.from({ length: rose.monthsToMature }, (_, i) => `day-${i}`),
      30,
    ).garden;
    expect(goalLockInfo(matured)).toEqual({ locked: false, keepers: [] });

    // Removing the last keeper also frees the goal immediately.
    expect(goalLockInfo(removePlant(locked, locked.plants[0].id, 40)).locked).toBe(false);
  });

  it("tracks multiple keepers soonest-maturity-first and ignores legacy plants without the flag", () => {
    let garden = defaultGarden(0);
    garden = plantSpecies(garden, "rose", 0, 0, 10, true).garden; // 12 mo
    garden = plantSpecies(garden, "sunflower", 1, 1, 10, true).garden; // 6 mo
    garden = plantSpecies(garden, "daisy", 2, 2, 10, true).garden; // 4 mo
    garden = plantSpecies(garden, "guava", 3, 3, 10, false).garden;
    const info = goalLockInfo(garden);
    expect(info.locked).toBe(true);
    expect(info.keepers).toHaveLength(3);
    expect(info.keepers.map((k) => k.remainingMonths)).toEqual([4, 6, 12]);
    expect(info.keepers.map((k) => k.species.id)).not.toContain("guava");

    // Once the fastest keeper matures the slower ones still hold the lock.
    const partial = reconcileGarden(garden, 5, ["a", "b", "c", "d", "e"], 20).garden;
    const after = goalLockInfo(partial);
    expect(after.locked).toBe(true);
    expect(after.keepers.map((k) => k.species.id)).toEqual(["sunflower", "rose"]);
    expect(after.keepers.map((k) => k.remainingMonths)).toEqual([1, 7]);

    // A legacy record without lockGoal is normalized to false and never locks.
    const legacy = sanitizeGarden({ plants: [{ speciesId: "rose", x: 0, z: 0, monthsGrown: 2, name: "Old Rose" }] });
    expect(legacy.plants[0].lockGoal).toBe(false);
    expect(goalLockInfo(legacy).locked).toBe(false);
  });

  it("preserves the commitment flag when two gardens are merged, from either side", () => {
    const plain = sanitizeGarden({
      plants: [{ id: "p1", speciesId: "rose", x: 0, z: 0, monthsGrown: 1, lockGoal: false }],
    });
    const committed = sanitizeGarden({
      plants: [{ id: "p1", speciesId: "rose", x: 0, z: 0, monthsGrown: 0, lockGoal: true }],
    });
    const merged = mergeGarden(plain, committed, 5);
    expect(merged.plants[0].lockGoal).toBe(true);
    expect(merged.plants[0].monthsGrown).toBe(1);
    expect(goalLockInfo(merged).locked).toBe(true);

    const reverse = mergeGarden(committed, plain, 6);
    expect(reverse.plants[0].lockGoal).toBe(true);
    expect(reverse.plants[0].monthsGrown).toBe(1);
    expect(goalLockInfo(reverse).locked).toBe(true);
  });
});

describe("pomodoro engine", () => {
  it("offers Classic, Extended and Deep Work presets plus custom normalization", () => {
    expect(POMODORO_PRESETS.map((p) => p.id)).toEqual(["classic", "extended", "deep"]);
    const deep = configFromPreset(POMODORO_PRESETS[2], DEFAULT_POMODORO_CONFIG);
    expect(deep.focusMs).toBe(90 * 60_000);
    expect(deep.shortBreakMs).toBe(15 * 60_000);
    expect(deep.longBreakMs).toBe(30 * 60_000);
    const custom = normalizePomodoroConfig({ focusMs: 1, cyclesBeforeLong: 99 });
    expect(custom.focusMs).toBe(60_000);
    expect(custom.cyclesBeforeLong).toBe(12);
  });

  it("transitions focus → short break → focus, with a long break every N cycles", () => {
    const config = { ...DEFAULT_POMODORO_CONFIG, cyclesBeforeLong: 2 };
    const afterFocus1 = nextPomodoroPhase(config, "focus", 1);
    expect(afterFocus1).toMatchObject({ phase: "short", cycle: 1 });
    const afterShort = nextPomodoroPhase(config, "short", 1);
    expect(afterShort).toMatchObject({ phase: "focus", cycle: 2 });
    const afterFocus2 = nextPomodoroPhase(config, "focus", 2);
    expect(afterFocus2).toMatchObject({ phase: "long", cycle: 2 });
    expect(afterFocus2.durationMs).toBe(config.longBreakMs);
    const afterLong = nextPomodoroPhase(config, "long", 2);
    expect(afterLong).toMatchObject({ phase: "focus", cycle: 3 });
  });

  it("counts focus sessions as study but never counts breaks", () => {
    const start = new Date(2026, 0, 5, 9, 0).getTime();
    const focus = makeSession(start, 25 * 60_000, { pomodoro: true, pomodoroPhase: "focus" });
    const breakLogged: Session = makeSession(start + 30 * 60_000, 5 * 60_000, { mode: "other", category: "Break" });
    const logs: PomodoroLog[] = [
      { id: "1", phase: "focus", cycle: 1, startedAt: start, endedAt: start + 25 * 60_000, durationMs: 25 * 60_000 },
      { id: "2", phase: "short", cycle: 1, startedAt: start + 25 * 60_000, endedAt: start + 30 * 60_000, durationMs: 5 * 60_000 },
    ];
    const stats = pomodoroStats([focus, breakLogged], logs, start, start + 86_400_000);
    expect(stats.focusSessions).toBe(1);
    expect(stats.focusMs).toBe(25 * 60_000);
    expect(stats.breaks).toBe(1);
    expect(stats.breakMs).toBe(5 * 60_000);
  });
});

describe("analytics", () => {
  it("groups study time by subject and chapter with shares", () => {
    const start = new Date(2026, 0, 5, 9, 0).getTime();
    const sessions = [
      makeSession(start, 60 * 60_000, { category: "Physics", topic: "Vectors" }),
      makeSession(start + 1, 30 * 60_000, { category: "Physics", topic: "Optics" }),
      makeSession(start + 2, 30 * 60_000, { category: "Physics", topic: "Vectors" }),
      makeSession(start + 3, 100 * 60_000, { category: "Maths", topic: "Calculus" }),
      makeSession(start + 4, 40 * 60_000, { category: "Coding", topic: "JS", mode: "other" }),
    ];
    const out = subjectBreakdown(sessions, start - 1000, start + 1000);
    expect(out.map((s) => s.subject)).toEqual(["Physics", "Maths"]);
    const physics = out.find((s) => s.subject === "Physics")!;
    expect(physics.ms).toBe(120 * 60_000);
    expect(physics.share).toBeCloseTo(120 / 220);
    expect(physics.chapters.map((c) => c.chapter)).toEqual(["Vectors", "Optics"]);
    expect(physics.chapters[0].ms).toBe(90 * 60_000);
  });
});

describe("backup parsing", () => {
  it("preserves valid multi-segment history and updatedAt timestamps", () => {
    const start1 = 1_700_000_000_000;
    const end1 = start1 + 1_800_000;
    const start2 = start1 + 86_400_000;
    const end2 = start2 + 1_800_000;
    const payload = JSON.stringify({
      app: "tempo-tracker",
      version: 2,
      categories: [],
      sessions: [
        {
          id: "multi-1",
          mode: "study",
          category: "Physics",
          topic: "Optics",
          task: "",
          timerType: "stopwatch",
          startedAt: start1,
          endedAt: end2,
          duration: 3_600_000,
          pausedMs: 0,
          updatedAt: end2 + 500,
          segments: [
            { startedAt: start1, endedAt: end1, duration: 1_800_000, pausedMs: 0 },
            { startedAt: start2, endedAt: end2, duration: 1_800_000, pausedMs: 0 },
          ],
        },
      ],
    });
    const parsed = parseBackup(payload);
    expect(parsed.sessions).toHaveLength(1);
    expect(parsed.sessions[0].segments).toHaveLength(2);
    expect(parsed.sessions[0].updatedAt).toBe(end2 + 500);
  });
});
