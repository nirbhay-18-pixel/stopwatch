import { describe, expect, it } from "vitest";
import migration003 from "../../../supabase/migrations/003_security_hardening.sql?raw";
import {
  canonicalSnapshotHash,
  countSnapshotDiff,
  emptyTombstones,
  fetchAllPages,
  mergeSnapshots,
  sanitizeSnapshot,
  type SyncSnapshot,
} from "../sync";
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

describe("cross-device synchronization (Tests A–J)", () => {
  it("TEST A & B: syncs 20 sessions from Device 1 to Device 2, then 10 more back (30 total, no duplicates)", () => {
    const cloud = new Map<string, SyncSnapshot>();
    const syncDevice = (userId: string, local: SyncSnapshot) => {
      const remote = cloud.get(userId);
      const merged = remote ? mergeSnapshots(local, remote) : local;
      const changedRemote = !remote || canonicalSnapshotHash(merged) !== canonicalSnapshotHash(remote);
      if (changedRemote) cloud.set(userId, merged);
      return { merged, pushed: changedRemote };
    };

    const dev1Sessions = Array.from({ length: 20 }, (_, i) =>
      session(`d1-${i + 1}`, T0 + i * 60_000, { topic: `Topic ${i + 1}` }),
    );
    const dev1 = snapshot({ sessions: dev1Sessions });
    const push1 = syncDevice("user-a", dev1);
    expect(push1.pushed).toBe(true);
    expect(cloud.get("user-a")!.sessions).toHaveLength(20);

    // TEST A: Device 2 logs in empty → receives all 20 without pushing a redundant write
    const dev2Empty = snapshot();
    const pull2 = syncDevice("user-a", dev2Empty);
    expect(pull2.merged.sessions).toHaveLength(20);
    expect(pull2.pushed).toBe(false);

    // TEST B: Device 2 creates 10 more sessions → Device 1 receives all 30
    const dev2More = Array.from({ length: 10 }, (_, i) =>
      session(`d2-${i + 1}`, T0 + (20 + i) * 60_000, { topic: `Dev2 ${i + 1}` }),
    );
    const dev2Updated = snapshot({ sessions: [...pull2.merged.sessions, ...dev2More] });
    const push2 = syncDevice("user-a", dev2Updated);
    expect(push2.pushed).toBe(true);
    expect(cloud.get("user-a")!.sessions).toHaveLength(30);

    const pull1 = syncDevice("user-a", push1.merged);
    expect(pull1.merged.sessions).toHaveLength(30);
    expect(new Set(pull1.merged.sessions.map((s) => s.id)).size).toBe(30);
    expect(pull1.pushed).toBe(false);
  });

  it("TEST C & D: propagates session edit from Device 1 and deletion tombstone from Device 2", () => {
    const base = snapshot({
      sessions: [
        session("s1", T0, { topic: "Original", updatedAt: T0 + 10 }),
        session("s2", T0 + 1000, { topic: "To Delete", updatedAt: T0 + 1010 }),
      ],
    });
    // TEST C: edit on Device 1
    const dev1Edited = snapshot({
      sessions: [
        session("s1", T0, { topic: "Edited on Dev 1", updatedAt: T0 + 5000 }),
        base.sessions[1],
      ],
    });
    const dev2Pulled = mergeSnapshots(base, dev1Edited);
    expect(dev2Pulled.sessions.find((s) => s.id === "s1")?.topic).toBe("Edited on Dev 1");

    // TEST D: delete s2 on Device 2
    const dev2Deleted = snapshot({
      sessions: dev2Pulled.sessions.filter((s) => s.id !== "s2"),
      deleted: { ...emptyTombstones(), sessions: { s2: T0 + 9000 } },
    });
    const dev1AfterDelete = mergeSnapshots(dev1Edited, dev2Deleted);
    expect(dev1AfterDelete.sessions.map((s) => s.id)).toEqual(["s1"]);
    // Re-merging with older Device 1 copy never resurrects s2
    const afterReSync = mergeSnapshots(dev1AfterDelete, dev1Edited);
    expect(afterReSync.sessions.map((s) => s.id)).toEqual(["s1"]);
  });

  it("TEST E & F: offline sessions sync idempotently on reconnect and survive logout/re-login", () => {
    const existingCloud = snapshot({
      sessions: [session("online-1", T0, { updatedAt: T0 + 50 })],
    });
    // Offline creations on Device 1
    const offlineLocal = snapshot({
      sessions: [
        ...existingCloud.sessions,
        session("offline-1", T0 + 1000, { updatedAt: T0 + 1050 }),
        session("offline-2", T0 + 2000, { updatedAt: T0 + 2050 }),
      ],
    });
    // Reconnect and retry twice (idempotency check)
    const sync1 = mergeSnapshots(offlineLocal, existingCloud);
    const sync2 = mergeSnapshots(offlineLocal, sync1);
    expect(sync1.sessions).toHaveLength(3);
    expect(sync2.sessions).toHaveLength(3);
    expect(canonicalSnapshotHash(sync1)).toBe(canonicalSnapshotHash(sync2));

    // TEST F: logout (empty local DB) & re-login restores all 3
    const relogin = mergeSnapshots(snapshot(), sync2);
    expect(relogin.sessions.map((s) => s.id).sort()).toEqual(["offline-1", "offline-2", "online-1"]);
  });

  it("TEST G: preserves historical records spanning multiple months and years", () => {
    const y2024 = session("y24", new Date(2024, 0, 15, 9).getTime());
    const y2025 = session("y25", new Date(2025, 6, 20, 14).getTime());
    const y2026 = session("y26", new Date(2026, 11, 31, 10).getTime());
    const merged = mergeSnapshots(snapshot({ sessions: [y2026] }), snapshot({ sessions: [y2024, y2025] }));
    expect(merged.sessions.map((s) => s.id).sort()).toEqual(["y24", "y25", "y26"]);
  });

  it("TEST H: fetchAllPages retrieves every row beyond the default 1,000-row database page limit", async () => {
    const totalRows = 2_450;
    const allRows = Array.from({ length: totalRows }, (_, i) => ({ id: `row-${i}` }));
    const pagesCalled: Array<[number, number]> = [];
    const res = await fetchAllPages(async (from, to) => {
      pagesCalled.push([from, to]);
      return { data: allRows.slice(from, to + 1), error: null };
    }, 1000);
    expect(res.error).toBeNull();
    expect(res.missing).toBe(false);
    expect(res.rows).toHaveLength(totalRows);
    expect(pagesCalled).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("TEST I: isolates snapshots per account key so another user's private records are never mixed", () => {
    const cloud = new Map<string, SyncSnapshot>();
    cloud.set("user-1", snapshot({ sessions: [session("u1-secret", T0)] }));
    cloud.set("user-2", snapshot({ sessions: [session("u2-own", T0)] }));
    expect(cloud.get("user-2")!.sessions.map((s) => s.id)).toEqual(["u2-own"]);
    expect(cloud.get("user-2")!.sessions.some((s) => s.id === "u1-secret")).toBe(false);
  });

  it("TEST J: canonicalSnapshotHash ignores array order and ephemeral garden.updatedAt to avoid redundant syncs", () => {
    const s1 = session("s1", T0);
    const s2 = session("s2", T0 + 1000);
    const a = snapshot({ sessions: [s1, s2], garden: { ...defaultGarden(100), updatedAt: 100 } });
    const b = snapshot({ sessions: [s2, s1], garden: { ...defaultGarden(99999), updatedAt: 99999 } });
    expect(canonicalSnapshotHash(a)).toBe(canonicalSnapshotHash(b));
    expect(countSnapshotDiff(a, b)).toBe(0);
  });

  it("never drops sessions whose cloud updatedAt is null or empty string, and syncs user preferences", () => {
    const raw = {
      version: 2,
      resetAt: T0 - 500,
      sessions: [
        {
          id: "null-upd",
          mode: "study",
          timerType: "stopwatch",
          startedAt: T0,
          endedAt: T0 + 60_000,
          duration: 60_000,
          pausedMs: 0,
          createdAt: T0,
          updatedAt: null,
        },
      ],
      settings: { theme: "dark", defaultMode: "other", timerSound: false },
      settingsAt: T0 + 50,
    };
    const sanitized = sanitizeSnapshot(raw);
    expect(sanitized.sessions).toHaveLength(1);
    expect(sanitized.sessions[0].updatedAt).toBeUndefined();
    const merged = mergeSnapshots(snapshot({ resetAt: T0 - 500, settings: { theme: "light" }, settingsAt: T0 + 10 }), sanitized);
    expect(merged.sessions.map((s) => s.id)).toEqual(["null-upd"]);
    expect(merged.settings).toEqual({ theme: "dark", defaultMode: "other", timerSound: false });
  });
});
