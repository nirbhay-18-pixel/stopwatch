# MyTimer — Study Platform (v2)

MyTimer began as an offline study/activity stopwatch. v2 turns it into a local-first
study productivity platform while preserving every existing session, category and
setting. All new data lives in the same IndexedDB database (`tempo-tracker`), which
is upgraded **additively** from v1 to v2 — no store is dropped, cleared or rewritten.

> This document is the reference for what changed, how data migrates, what is
> intentionally not included, and how to verify/deploy the app.

---

## 1. Feature overview

### Goals, recovery & streaks (`src/lib/goals.ts`)
- Configurable **daily** (default 10h) and **weekly** (default 70h) targets, plus
  per-weekday **active/rest days** (default all 7 active).
- **Dynamic daily requirement**: `(week target − study this week) / remaining active days`,
  recomputed from sessions on every tick. A missed Monday (6h of 10h) automatically
  raises the requirement for the rest of the week (e.g. 64h over 6 days = 10h 40m/day).
- **Recovery engine**: a past incomplete day (partial or missed) can be recovered by
  surplus study on a later active day within the grace window (default 7 days).
  Recovered days keep the streak alive but **do not** earn garden credit.
- **Recovery warning**: flags weeks whose adjusted daily requirement is unusually high
  (soft cap setting + relative threshold) and shows the recovery deadline.
- **Streaks**: deterministic state machine driven by the same timeline — complete or
  recovered days advance the streak, a past incomplete day inside grace *freezes* it,
  the first expired incomplete day resets it, rest days are neutral and **today is
  always neutral** (a partially studied today never freezes or resets the streak).
  Longest streak is persisted (`meta.streakRecord`).
- **First week prorated** from the day tracking began; once the weekly target is met,
  remaining active days are "free" (no requirement, no penalty).
- `growthBlocked = true` while any past day is awaiting recovery — garden credits are
  held until the day is recovered or the grace window expires.

### Tasks (`src/lib/tasks.ts`, `src/views/TasksView.tsx`)
- **Subject → Chapter → Task → Subtask** hierarchy with status, priority, schedule,
  deadline, estimate, tags, notes, reminders, actual focus time and completion time.
- Subtasks can be added, reordered, completed, **reopened** and annotated with notes.
- Append-only, timestamped **activity timeline** per task (created, edited, started,
  paused, focused, completed, subtask changes, …).
- Daily / weekly / monthly planner tabs, status + subject + chapter filters, search.
- Timer integration: start the stopwatch or a Pomodoro directly from a task. Focus
  time is derived from sessions linked by `taskId` (keyed `focus-<sessionId>`), so
  editing or deleting a session never double-counts.

### Pomodoro (`src/lib/pomodoro.ts`, `src/views/TimerView.tsx`)
- Presets: **Classic** 25/5/15 ×4, **Extended** 50/10/25 ×3, **Deep Work** 90/15/30 ×2,
  plus fully custom focus / short break / long break / cycle length.
- Focus phases are saved as normal study sessions flagged `pomodoro: true`
  (so they count toward goals and tasks). **Breaks are logged only to the `pomodoro`
  store and are never study sessions.**
- Timestamp-based timing (`resumeAt`, `accumulatedMs`) survives refresh, sleep and
  midnight. Auto-transition, chime and optional browser notifications.
- Pause / resume / finish-focus / cancel. Cancelling a phase does not log it as study.

### Garden (`src/lib/garden.ts`, `src/components/GardenCanvas.tsx`, `src/views/GardenView.tsx`)
- One **qualifying study day = one virtual month** of garden growth, applied across
  every planted species. Recovered days do not count; growth pauses while recovery is
  pending.
- **66 species** (trees, palms, flowers, shrubs, greens & herbs, crops & vines) across
  all **24 growth habits** (round, umbrella, weeping, conical, columnar, palm, banana,
  bamboo, fern, shrub, bush, cactus, rosette, sword, crop, vine, disc, rose, tulip, pom,
  spike, star, trumpet, lotus) × **6 growth stages** (seed, germination, seedling, young,
  developing, mature). Every species has its own palette (trunk, leaf, accent, blossom /
  fruit colours) and a distinct procedural drawing for every stage, so varieties are
  visually distinguishable as sprouts and at maturity. All 66 species are available from
  the start — the long-horizon trees simply take more study days to mature. The picker
  groups them into **All / Trees / Palms / Flowers / Shrubs / Greens & herbs / Crops &
  vines** (`SPECIES_GROUPS`, `speciesGroup`). Legacy species ids are unchanged.
- **Realistic garden scene**: the plot is a raised organic lawn/field on a soil rim set
  in a wider meadow with a ring of mature outer trees, a picket fence, stepping-stone
  path, patio, raised soil beds, a pond with reeds and lily pads, and a garden shed.
  The lawn carries diagonal mowing stripes, clumped grass blades, a ribbon of small
  flowers around its edge and dew glints; the meadow adds tonal grass drifts, wildflower
  drifts in loose colour clumps, a shaggy far fringe and low shrubs around the tree ring.
  Ambient details: drifting petals by day, fireflies at night, and clouds, sun/moon,
  stars per light phase. Lighting modes: auto / sunrise / day / sunset / night. Quality
  auto/high/medium/low (adapts DPR and detail), reduced-motion support. Camera controls:
  drag to pan, wheel or pinch to zoom, buttons to rotate/zoom/reset. New plants are kept
  out of the pond. Expandable plot, desktop + mobile layout.
- **Goal commitment lock**: when planting, *“Lock goal hours until the plant matures”*
  (on by default) stores `lockGoal: true` on the plant. While **any** lock-goal plant is
  immature (`goalLockInfo(garden)` reports `locked` plus keepers sorted by soonest
  maturity), the daily streak hours, weekly target, active days, recovery and grace
  settings cannot be changed:
  - in the Garden view the daily-hours editor is replaced by a lock summary listing
    each keeper with its remaining months;
  - in Settings the goal & recovery inputs are disabled with a lock banner naming the
    next plant to mature;
  - `updateGoalConfig` enforces the same guard in the app context, so no UI path can
    bypass it.
  The lock releases **automatically** the moment every keeper matures (toast:
  “Plant matured — goal settings are unlocked again.”), or immediately if the last
  immature keeper is removed (the remove confirmation warns when removing would release
  the lock). Plant inspection shows whether a plant is still holding or has released its
  commitment. Plants without the flag (legacy records) never lock; `sanitizeGarden`
  defaults `lockGoal` to `false` and `mergeGarden` ORs the flag so an import can never
  drop a commitment.
- Progress is **permanent**: `creditsApplied` only ever increases, credits are applied
  idempotently by day key, and growth events are recorded once per qualifying day.

### Unified Dashboard, Statistics, History, Heatmap
- **Dashboard** brings together today's goal ring, streak, weekly goal + dynamic
  requirement, recovery notice, tasks snapshot, Pomodoro summary, garden snapshot,
  7-day rhythm chart and the preserved heatmap preview. Every day is inspectable in a
  modal (goal status, study time, sessions).
- **Statistics** adds goal-performance grid, 30-day status strip, period selector,
  subject breakdown, daily study-vs-requirement chart, Pomodoro/garden tiles.
- **History** keeps the original session list and adds goal-status badges, Pomodoro
  and linked-task chips, and a heatmap link.
- **Heatmap** is preserved with a back-to-dashboard button and goal status in its day modal.

### Settings & Data
- Goal & recovery settings, Pomodoro presets/custom settings, garden defaults.
- JSON backup (v2 payload includes sessions, categories, tasks, garden, goal config,
  Pomodoro config, growth events) and CSV history export.
- Import with **Merge** (duplicate sessions skipped, garden progress merged
  monotonically, tasks/plants de-duplicated by id) or **Replace everything**.
- Clear-all remains behind an explicit confirmation.

---

## 2. Persistence & migration

### IndexedDB `tempo-tracker` — v1 → v2 (additive)
Existing v1 stores (`sessions`, `categories`, `meta`) are untouched. v2 creates only
the missing stores:

| Store | Key | Purpose |
| --- | --- | --- |
| `sessions` | `id` | Existing sessions (+ optional `taskId`, `pomodoro`, `pomodoroPhase`) |
| `categories` | `id` | Existing categories |
| `meta` | `key` | Settings, active timer, streak record, goal & Pomodoro config |
| `tasks` | `id` | Tasks with embedded subtasks + append-only activity |
| `garden` | `key` | Garden document (`plants`, `creditsApplied`, `growthEvents`, `settings`) |
| `pomodoro` | `id` | Pomodoro phase log (focus + breaks) |
| `growthEvents` | `key` | Idempotent garden credit audit trail |

- The upgrade handler only creates stores that do not exist; opening an existing v1
  database keeps every row. There is no reset path that runs automatically.
- **Garden monotonicity**: `reconcileGarden` applies only `creditsEarned − creditsApplied`
  and never lowers `creditsApplied`. Imports merge with `max(creditsApplied)`.
- **Duplicate rewards**: one credit per complete day key; `growthEvents` is keyed by
  day; `creditsApplied` is monotonic.

### Cloud Sync (optional; Supabase backend)
- Sync is implemented in `src/lib/sync.ts` and covers **sessions, tasks, custom
  categories, garden (plants, credits, growth events, settings), Pomodoro logs,
  goal/Pomodoro configs and the best streak record**, with tombstones and a `resetAt`
  epoch for deletes and authoritative resets. See `SUPABASE_SETUP.md`.
- It is active only when a cloud connection is configured (Supabase env vars or the
  in-app **MyTimer Account → Connect Cloud Account** form) **and** the user signs in from
  **MyTimer Account** (sidebar / mobile header) or **Settings → Cloud Sync**. Without a
  connection the app runs fully local and never blocks on auth.
- The user interface uses MyTimer terminology only (**MyTimer Account**, **Cloud Sync**,
  **Cloud Storage**, **Connected / Not Connected**, **Syncing**, **Sync Failed**); the
  provider name is confined to developer docs, SQL, env vars and internal identifiers.
- Storage is one private JSONB row per user in `public.cloud_snapshots` (RLS
  `auth.uid() = user_id`, optimistic `revision` concurrency, size limit).
- Migrations: `001_initial_schema.sql` → `002_study_platform.sql` →
  `003_security_hardening.sql` (drops legacy `upsert_session`, forces RLS, revokes anon
  table access, hardens trigger functions, creates `cloud_snapshots`). They are applied
  manually in the Supabase SQL Editor; the app never runs SQL.

---

## 3. External assets & fallbacks

- **3D garden**: no Three.js / WebGL / GLB model or texture assets are bundled or
  fetched. The realistic garden scene (lawn, soil rim, meadow, outer trees, fence,
  pond, reeds, lily pads, shed, paths, beds) and all 66 species across 24 habits and
  6 stages are rendered procedurally on a 2D `<canvas>` with an isometric projection
  (`src/components/GardenCanvas.tsx`), so it works offline and on low-end devices. This
  is the deliberate fallback for unavailable external 3D assets. No external images,
  fonts or audio files were added.
  Requires a modern browser with `CanvasRenderingContext2D.roundRect` (Chrome/Edge 99+,
  Safari 15.4+, Firefox 112+).
- **Sounds**: Completion chimes (countdown, Pomodoro focus, Pomodoro break) are synthesized
  with the Web Audio API in `src/lib/sound.ts`; no audio files. They are pre-scheduled on
  the audio clock at timer start/resume so they still fire in throttled background tabs,
  with a timer-loop fallback if the audio clock was suspended. Toggle + "Test sound" live
  in Settings → Sound; Pomodoro's own chime toggle is in the Pomodoro card. Browsers
  require a user gesture before audio; muted tabs/devices and OS sleep silence it.
- **Notifications**: browser Notification API (permission requested only when the user
  enables notifications); falls back silently if denied/unsupported.
- **Icons**: inline SVG icon set in `src/components/ui.tsx`.

---

## 4. Known limitations

- Cloud Sync requires a Supabase backend with migrations 001–003 applied and a cloud
  connection configured (see `SUPABASE_SETUP.md`); without one, data is local-only.
- A cancelled Pomodoro phase is not logged and does not save a session; only
  completed focus phases count.
- Backup restore (`parseBackup`) preserves `startedAt`, `endedAt`, `duration`, but the
  legacy `segments` array is not restored (a single synthetic segment is derived).
- Some secondary views (Tasks, Statistics) refresh relative dates on render/state
  changes; the 60-second global clock tick keeps goals, streaks and dashboard current.
- The garden is a procedural 2.5D canvas scene, not a full WebGL/GLB engine.

---

## 5. Verification

### Automated (run from the project root, PowerShell)
```powershell
npm.cmd run typecheck   # tsc --noEmit — passes
npm.cmd run test        # vitest run — 2 files, 45 tests passing
npm.cmd run build       # vite build — passes
```
Test suites:
- `src/lib/__tests__/goals.test.ts` — goal config, dynamic recovery, rest days,
  recovery/grace/streak state machine, free days, proration, study attribution.
- `src/lib/__tests__/platform.test.ts` — task hierarchy/activity/focus sync, garden
  species/stages/reconciliation/monotonicity/import merge, species catalogue integrity
  (all habits + picker groups, valid palettes), goal commitment lock (lock while
  growing, remaining months, release at maturity, release on removal, multiple keepers
  sorted soonest-first, legacy default + merge OR), Pomodoro presets/phase
  transitions/stats, analytics, backup parsing.

### Browser smoke test performed (production build, Chromium)
- Dashboard renders with goal ring, streak, week strip, tasks/Pomodoro/garden cards,
  rhythm chart; no console errors.
- Tasks: created a task with subtasks and notes, toggled a subtask, verified the
  activity timeline, opened detail modal.
- Timer/Pomodoro: linked the task to a focus phase, started focus from the task,
  finished it; session appeared in History with **POMODORO** badge and linked task,
  and task focus time updated.
- Garden: planted a plant on the canvas, reloaded the page and confirmed the plant
  persisted; inspected the canvas state; no console errors.
- Garden realism & catalogue (v2.2): temporarily seeded a 42-plant scene mixing trees,
  palms, flowers, shrubs, greens and crops at all growth stages; verified distinct
  procedural visuals, the realistic scene (fence, pond/reeds, shed, beds, path, meadow
  and outer tree ring), species group chips, and day / sunset / night lighting at high
  and low quality; planted a new species by clicking the canvas and confirmed it saved
  with `lockGoal` on. All temporary records were removed and the user's original
  garden/goal state restored.
- Goal commitment lock (browser): with lock-goal plants growing, the Garden view showed
  “Locked” with keeper progress and hid the hours editor, and Settings disabled the
  goal/recovery inputs with a lock banner. After maturing the keepers (temporary data)
  the lock released, the daily hours editor returned, changing 10h → 6.5h persisted
  `dailyTargetMs` and synced the weekly target (46h), and Settings showed the new values.
- Statistics, History, Heatmap, Settings render without console errors.
- JSON export produced a v2 backup containing sessions, tasks, garden, growth events,
  goal and Pomodoro config; merge-import correctly skipped the duplicate session.
- Settings: toggling Sunday off updated the dynamic daily requirement immediately
  (11h 40m/day), toggling it back restored 10h.
- Mobile check in a 390×844 viewport: sidebar hidden, header + 7-item bottom nav
  visible, no horizontal page overflow on any section, content clears the bottom nav.

### Manual checklist (recommended after deployment)
1. Existing v1 data: open the app with pre-existing sessions and confirm History and
   Statistics still show them after the v1→v2 upgrade.
2. Goal: set daily/weekly targets and rest days; confirm the daily requirement
   recalculates and rest days are neutral.
3. Recovery: create a past partial day (or use a short daily target) and verify the
   recovery notice, frozen streak, and that garden credits are withheld until recovered.
4. Streak: complete today's goal (or lower the target) and confirm the streak starts at
   Day 1, the growth toast appears once, and reloading does not duplicate the credit.
5. Pomodoro: use a 1-minute custom focus and 1-minute break; confirm focus is saved as
   study, the break is not, auto-transition works, and refresh mid-phase keeps time.
6. Garden: plant several species, move one, remove one, change time-of-day/quality,
   rotate/zoom/pan on desktop and touch-drag/pinch on mobile.
7. Goal commitment: plant with “Lock goal hours until the plant matures” on, confirm
   the Garden hours editor disappears and Settings goal inputs are disabled, then
   confirm the lock releases when the plant matures (or when the last immature
   keeper is removed) and goal hours can be edited again.
8. Data: export JSON, clear/change data, re-import (merge and replace), confirm tasks,
   garden progress (including lock-goal flags) and settings restore.
9. Accessibility/responsive: keyboard-tab through nav and dialogs, check 390px width.

---

## 6. Deployment checklist

- [ ] Confirm `npm.cmd run typecheck`, `npm.cmd run test`, `npm.cmd run build` pass.
- [ ] Run `npm.cmd run dev` locally for a final smoke test (or `npm.cmd run build`
      followed by `npm.cmd run preview`).
- [ ] Deploy the static `dist/` output to Vercel (`vercel.json` adds security headers,
      asset caching and SPA rewrite). Other static hosts work too.
- [ ] No environment variables are required for local-only mode. Set
      `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` locally (in git-ignored `.env.local`)
      and in Vercel only if you want optional Cloud Sync.
- [ ] If enabling Cloud Sync: apply `001_initial_schema.sql`,
      `002_study_platform.sql` and `003_security_hardening.sql` in the Supabase SQL
      Editor (or `supabase/setup.sql` once on a fresh project), and add the app URL to
      Authentication → URL Configuration. Never commit `.env*` files or service-role keys;
      only the publishable anon key belongs in the client.
- [ ] Remind users to export a JSON backup before upgrading/deploying major changes.
- [ ] This workspace is not a git repository; all changes are currently uncommitted.
      Review changed files before committing/pushing.
