import { describe, expect, it } from "vitest";
import migration003 from "../../../supabase/migrations/003_security_hardening.sql?raw";
import { emptyTombstones, mergeSnapshots, sanitizeSnapshot, type SyncSnapshot } from "../sync";
import { defaultGarden, plantSpecies, removePlant, type GardenState } from "../garden";
import { createTask, type Task } from "../tasks";
import { DEFAULT_GOAL_CONFIG, type GoalConfig } from "../goals";
import { DEFAULT_POMODORO_CONFIG } from "../pomodoro";
import type { Session } from "../core";

const T0 = 1_700_000_000_000;

function session(id: string, createdAt: number, overrides: Partial<Session> = {}): Session {
  return {
    id,
    mode: "study",
    category: "Physics",
    topic: "",
    task: "",
    timerType: "stopwatch",
    startedAt: createdAt,
    endedAt: createdAt + 60_000,
    duration: 60_000,
    pausedMs: 0,
    createdAt,
    ...overrides,
  };
}

function task(id: string, at: number, title = "Task"): Task {
  const t = createTask({ title, subject: "Maths", chapter: "Algebra" });
  return { ...t, id, createdAt: at, updatedAt: at };
}

function snapshot(partial: Partial<SyncSnapshot> = {}): SyncSnapshot {
  return {
    version: 2,
    resetAt: 0,
    sessions: [],
    tasks: [],
    categories: [],
    garden: defaultGarden(T0),
    goalConfig: null,
    goalConfigAt: 0,
    pomodoroConfig: null,
    pomodoroConfigAt: 0,
    pomodoroLogs: [],
    streakRecord: null,
    deleted: emptyTombstones(),
    ...partial,
  };
}

describe("cloud snapshot merge", () => {
  it("unions sessions and keeps the newest edit of the same id", () => {
    const a = snapshot({
      sessions: [session("s1", T0, { topic: "old", updatedAt: T0 + 10 }), session("s2", T0 + 5)],
    });
    const b = snapshot({
      sessions: [session("s1", T0, { topic: "new", updatedAt: T0 + 20 }), session("s3", T0 + 7)],
    });
    const merged = mergeSnapshots(a, b, T0 + 100);
    expect(merged.sessions.map((s) => s.id).sort()).toEqual(["s1", "s2", "s3"]);
    expect(merged.sessions.find((s) => s.id === "s1")?.topic).toBe("new");
  });

  it("propagates session, task and category tombstones", () => {
    const a = snapshot({
      sessions: [session("s1", T0)],
      tasks: [task("t1", T0)],
      categories: [{ id: "c1", mode: "study", name: "Physics", isCustom: true, createdAt: T0 }],
      deleted: {
        sessions: { s1: T0 + 50 },
        tasks: { t1: T0 + 50 },
        categories: { c1: T0 + 50 },
        plants: {},
      },
    });
    const b = snapshot({
      sessions: [session("s1", T0)],
      tasks: [task("t1", T0)],
      categories: [{ id: "c1", mode: "study", name: "Physics", isCustom: true, createdAt: T0 }],
    });
    const merged = mergeSnapshots(a, b, T0 + 100);
    expect(merged.sessions).toHaveLength(0);
    expect(merged.tasks).toHaveLength(0);
    expect(merged.categories).toHaveLength(0);
    expect(merged.deleted.sessions.s1).toBe(T0 + 50);
  });

  it("an edit newer than the tombstone survives", () => {
    const a = snapshot({ deleted: { ...emptyTombstones(), sessions: { s1: T0 + 10 } } });
    const b = snapshot({ sessions: [session("s1", T0, { updatedAt: T0 + 20 })] });
    const merged = mergeSnapshots(a, b, T0 + 100);
    expect(merged.sessions.map((s) => s.id)).toEqual(["s1"]);
  });

  it("deduplicates custom categories by mode + name", () => {
    const a = snapshot({
      categories: [{ id: "c1", mode: "study", name: "Physics", isCustom: true, createdAt: T0 + 10 }],
    });
    const b = snapshot({
      categories: [
        { id: "c2", mode: "study", name: "physics", isCustom: true, createdAt: T0 + 20 },
        { id: "c3", mode: "other", name: "Physics", isCustom: true, createdAt: T0 + 5 },
      ],
    });
    const merged = mergeSnapshots(a, b, T0 + 100);
    expect(merged.categories).toHaveLength(2);
    expect(merged.categories.find((c) => c.mode === "study")?.id).toBe("c2");
    expect(merged.categories.find((c) => c.mode === "other")?.id).toBe("c3");
  });

  it("merges tasks newest-wins and keeps independent tasks from both sides", () => {
    const a = snapshot({ tasks: [task("t1", T0, "Old title"), task("t2", T0, "A only")] });
    const b = snapshot({ tasks: [task("t1", T0 + 5, "New title"), task("t3", T0, "B only")] });
    const merged = mergeSnapshots(a, b, T0 + 100);
    expect(merged.tasks.map((t) => t.id).sort()).toEqual(["t1", "t2", "t3"]);
    expect(merged.tasks.find((t) => t.id === "t1")?.title).toBe("New title");
  });

  it("merges the garden monotonically and respects plant tombstones", () => {
    const grown = (g: GardenState): GardenState => {
      const planted = plantSpecies(g, "sunflower", 50, 50, T0 + 1);
      if (!planted.plant) throw new Error("plant failed");
      return planted.garden;
    };
    const a = grown(defaultGarden(T0));
    const b: GardenState = { ...grown(defaultGarden(T0)), plants: a.plants.map((p) => ({ ...p })) };
    const removed = removePlant(a, a.plants[0].id, T0 + 10);
    const tomb = { ...emptyTombstones(), plants: { [a.plants[0].id]: T0 + 10 } };
    const merged = mergeSnapshots(snapshot({ garden: removed, deleted: tomb }), snapshot({ garden: b }), T0 + 100);
    expect(merged.garden.plants).toHaveLength(0);

    /* A different plant on the remote side survives, and newer growth wins. */
    const other = grown(defaultGarden(T0));
    const merged2 = mergeSnapshots(snapshot({ garden: removed, deleted: tomb }), snapshot({ garden: other }), T0 + 100);
    expect(merged2.garden.plants.map((p) => p.id)).toEqual(other.plants.map((p) => p.id));
  });

  it("resetAt removes records older than the reset", () => {
    const resetAt = T0 + 100;
    const a = snapshot({
      resetAt,
      sessions: [session("old", T0), session("new", T0 + 200)],
      deleted: { ...emptyTombstones(), sessions: { old: T0 + 50 } },
    });
    const b = snapshot({
      sessions: [session("old", T0), session("remote-new", T0 + 150)],
      deleted: { ...emptyTombstones(), sessions: { remoteNew: T0 + 90 } },
    });
    const merged = mergeSnapshots(a, b, T0 + 300);
    expect(merged.resetAt).toBe(resetAt);
    expect(merged.sessions.map((s) => s.id).sort()).toEqual(["new", "remote-new"]);
  });

  it("picks newest configs, best streak and unions pomodoro logs", () => {
    const goalA: GoalConfig = { ...DEFAULT_GOAL_CONFIG, weeklyTargetMs: 10 * 3_600_000 };
    const goalB: GoalConfig = { ...DEFAULT_GOAL_CONFIG, weeklyTargetMs: 20 * 3_600_000 };
    const a = snapshot({
      goalConfig: goalA,
      goalConfigAt: T0 + 5,
      pomodoroConfig: { ...DEFAULT_POMODORO_CONFIG, focusMs: 30 * 60_000 },
      pomodoroConfigAt: T0 + 5,
      streakRecord: { longest: 5, achievedAt: T0 },
      pomodoroLogs: [{ id: "l1", phase: "focus", cycle: 1, startedAt: T0, endedAt: T0 + 1000, durationMs: 1000 }],
    });
    const b = snapshot({
      goalConfig: goalB,
      goalConfigAt: T0 + 10,
      pomodoroConfig: { ...DEFAULT_POMODORO_CONFIG, focusMs: 50 * 60_000 },
      pomodoroConfigAt: T0 + 1,
      streakRecord: { longest: 8, achievedAt: T0 + 1 },
      pomodoroLogs: [
        { id: "l1", phase: "focus", cycle: 1, startedAt: T0, endedAt: T0 + 1000, durationMs: 1000 },
        { id: "l2", phase: "short", cycle: 1, startedAt: T0 + 2000, endedAt: T0 + 3000, durationMs: 1000 },
      ],
    });
    const merged = mergeSnapshots(a, b, T0 + 100);
    expect(merged.goalConfig?.weeklyTargetMs).toBe(20 * 3_600_000);
    expect(merged.pomodoroConfig?.focusMs).toBe(30 * 60_000);
    expect(merged.streakRecord?.longest).toBe(8);
    expect(merged.pomodoroLogs.map((l) => l.id)).toEqual(["l1", "l2"]);
  });

  it("is idempotent: merging the same snapshot twice changes nothing", () => {
    const a = snapshot({
      sessions: [session("s1", T0, { updatedAt: T0 + 5 })],
      tasks: [task("t1", T0 + 5)],
    });
    const b = snapshot({
      sessions: [session("s1", T0, { topic: "remote", updatedAt: T0 + 9 }), session("s2", T0 + 2)],
      tasks: [task("t2", T0 + 3)],
    });
    const once = mergeSnapshots(a, b, T0 + 100);
    const twice = mergeSnapshots(once, b, T0 + 200);
    expect(twice.sessions).toEqual(once.sessions);
    expect(twice.tasks).toEqual(once.tasks);
    expect(twice.deleted).toEqual(once.deleted);
  });
});

describe("snapshot sanitization", () => {
  it("drops malformed records and hostile fields from cloud data", () => {
    const raw = {
      version: 2,
      sessions: [
        null,
        { id: "ok", mode: "study", timerType: "stopwatch", startedAt: T0, endedAt: T0 + 10, duration: 10, pausedMs: 0 },
        { id: "bad-mode", mode: "admin", timerType: "stopwatch", startedAt: T0, endedAt: T0 + 10 },
        { id: "bad-type", mode: "study", timerType: "timer", startedAt: T0, endedAt: T0 + 10 },
        { id: "", mode: "study", timerType: "stopwatch", startedAt: T0, endedAt: T0 + 10 },
      ],
      categories: [
        { id: "c1", mode: "study", name: "Physics", isCustom: false },
        { id: "c2", mode: "study", name: "  Physics  ", isCustom: true, createdAt: T0 },
      ],
      goalConfig: "nope",
      streakRecord: { longest: -5, achievedAt: T0 },
      deleted: { sessions: { a: "not-a-number", b: T0 }, bogus: { x: 1 } },
    };
    const snap = sanitizeSnapshot(raw, T0 + 500);
    expect(snap.sessions.map((s) => s.id)).toEqual(["ok"]);
    expect(snap.categories.map((c) => c.name)).toEqual(["Physics"]);
    expect(snap.goalConfig).toBeNull();
    expect(snap.streakRecord).toBeNull();
    expect(snap.deleted.sessions).toEqual({ b: T0 });
    expect(Object.keys(snap.deleted)).toEqual(["sessions", "tasks", "categories", "plants"]);
  });
});

describe("security hardening migration (003)", () => {
  const sql = migration003;

  it("drops the legacy upsert_session RPC", () => {
    expect(sql).toMatch(/DROP FUNCTION/);
    expect(sql).toMatch(/upsert_session/);
  });

  it("locks definer/trigger functions to an empty search_path and revokes execute", () => {
    expect(sql).toMatch(/SET search_path = ''/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.handle_new_user\(\) FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.handle_updated_at\(\) FROM PUBLIC, anon, authenticated/);
  });

  it("forces RLS, revokes anon and creates an own-row cloud_snapshots table", () => {
    expect(sql).toMatch(/REVOKE ALL ON TABLE[\s\S]*?FROM anon;/);
    expect(sql).toMatch(/ALTER TABLE public\.cloud_snapshots FORCE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/CREATE POLICY "Users can view own cloud snapshot"[\s\S]*?auth\.uid\(\) = user_id/);
    expect(sql).toMatch(/CREATE POLICY "Users can insert own cloud snapshot"[\s\S]*?WITH CHECK \(auth\.uid\(\) = user_id\)/);
    expect(sql).toMatch(/CREATE POLICY "Users can update own cloud snapshot"[\s\S]*?WITH CHECK \(auth\.uid\(\) = user_id\)/);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.cloud_snapshots FROM PUBLIC, anon/);
  });
});
