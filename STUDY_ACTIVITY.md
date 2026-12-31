# Intelligent Study Activity Monitoring

MyTimer includes a browser-safe **Study Sources & Study Workspace** module (`Study Sources` in the navigation bar). It runs entirely inside the existing web app with **no browser extension, desktop installer, or external monitoring software**.

## Features

- **Study Sources CRUD** — manage approved platforms (YouTube, ChatGPT, NotebookLM, custom websites), toggle enabled/disabled, and view daily & total historical time.
- **YouTube Video-Level Monitoring** — uses the official **YouTube IFrame Player API** (`https://www.youtube.com/iframe_api`) to play approved educational videos inside the Study Workspace. Matches videos by their canonical 11-character YouTube video ID.
  - Approved video playing → `PRODUCTIVE` (verified).
  - Unapproved video playing → `DISTRACTED` (productive timer stops immediately).
  - Buffering / paused / ended / unstarted → `PAUSED` (never counted as playback).
- **Unified Productivity Detection Engine** (`src/lib/studyActivity.ts`):
  - States: `PRODUCTIVE`, `IDLE`, `DISTRACTED`, `PAUSED`, `UNVERIFIED`.
  - Tab-switch detection via `document.visibilitychange` with configurable grace period and welcome-back **Resume confirmation**.
  - Inactivity detection via pointer/key/scroll/touch timestamps (no keystroke content recorded).
- **ChatGPT & NotebookLM Launch Panels** — convenient external links honestly labeled **`UNVERIFIED`**. External browser tabs cannot be monitored without extensions, so their launches are strictly separated from verified productive time.
- **Activity Analytics & Heatmap** — daily, weekly, monthly, yearly, and all-time breakdowns by platform and video, plus a 12-week verified productive activity heatmap.
- **Custom Rules** — configure strict/flexible mode, grace period, idle timeout, auto-pause, and resume confirmation.

## Data Persistence & Sync

- Local storage uses additive IndexedDB v3 stores (`studySources`, `approvedVideos`, `activityRecords`) plus meta keys (`studyActivityRules`, `studyActivityRulesAt`, `studyActivityTombstones`). No existing stores are modified or dropped.
- Cross-device sync embeds `studyActivity` optionally inside `public.cloud_snapshots` with deterministic ID-based merging and tombstones.
- An optional additive SQL migration is provided at `supabase/migrations/005_study_activity.sql` with `FORCE ROW LEVEL SECURITY` and strict `auth.uid() = user_id` policies.

## Privacy Guarantees

- Does **not** collect browser history, inspect unrelated tabs, capture screenshots, or record keystrokes.
- Does **not** bypass cross-origin browser restrictions.
- Never mixes `UNVERIFIED` external launches into verified productive study totals.
