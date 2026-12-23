# MyTimer — Cloud Sync (Supabase) Setup & Security Guide

> **Developer / deployment documentation.** The customer-facing app presents this feature
> as **MyTimer Account** and **Cloud Sync** and never shows the backend provider's name.
> Provider details below are for whoever sets up the deployment.

MyTimer is **local-first**. Everything works offline with no account. Cloud backup & sync
is optional and only turns on when a cloud connection is configured *and* the user signs
in — from **MyTimer Account** in the sidebar / mobile header, or **Settings → Cloud Sync**.

You can connect the backend in either of two ways:

- **Environment variables** (recommended for Vercel): set `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY`; env vars take precedence over any in-app connection.
- **In-app "Connect Cloud Account"** (no rebuild): click **MyTimer Account** in the
  sidebar, fill in **Cloud Connection URL** (Project URL) and **Cloud Connection Key**
  (anon public key), and press **Connect Cloud Account**. The connection is stored in that
  browser's `localStorage` (`tempo.supabase.config.v1`); the key is validated (URL shape,
  rejects `service_role` / `sb_secret_` keys). Use **Disconnect this cloud connection
  from this browser** on the sign-in form to remove it. The provider-specific
  instructions live behind the **Setting up Cloud Sync for a deployment?** disclosure.

## 1. What you need

- A Supabase project (free tier is enough).
- The project's **Project URL** and **anon public** key (Project Settings → API).
- Never use the `service_role` / secret key in the frontend. Anything named `VITE_*` is
  bundled into the browser code.

## 2. Configure the connection

Local development — create `.env.local` (already git-ignored):

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

Vercel — Project → Settings → Environment Variables → add the same two variables for
Production (and Preview if wanted), then redeploy. Leave them unset to keep the app in
local-only mode.

If the values are missing, placeholders, or malformed, the app silently stays in
local-only mode.

## 3. Run the database migrations (in order)

Open **Supabase Dashboard → SQL Editor → New query**.

- **Fresh project:** paste the entire `supabase/setup.sql` (migrations 001 → 002 → 003
  combined) and press **Run**.
- **Or run them one by one:**

1. `supabase/migrations/001_initial_schema.sql` — base tables, RLS policies, triggers.
2. `supabase/migrations/002_study_platform.sql` — tasks, garden, pomodoro logs, growth
   events, settings tables.
3. `supabase/migrations/003_security_hardening.sql` — security hardening + the
   `cloud_snapshots` table used by sync.

The migrations are additive; they never drop or rewrite existing user rows.

> If you already ran 001/002 before, you only need to run 003. Do **not** re-run anything
> you are unsure about on a database with real data without taking a backup first
> (Supabase Dashboard → Database → Backups, or Settings → Export in the app).

## 4. Authentication settings

In **Authentication → URL Configuration**:

- **Site URL**: your production URL (e.g. `https://your-app.vercel.app`).
- **Redirect URLs**: add your production URL and `http://localhost:5173` (or your dev
  port) so email-confirmation and password-reset links return to the app.

Email confirmation is optional. If "Confirm email" is enabled, registration shows a
"check your inbox" message and the user signs in after confirming. Password reset works
from the sign-in form ("Forgot password?"); the reset link opens the app and shows a
"Choose a new password" form.

## 5. How sync works

- Each signed-in user has **one private JSONB snapshot** in `public.cloud_snapshots`
  (`user_id` primary key, `data`, `revision`, `client_updated_at`, timestamps).
- The snapshot contains: sessions, tasks, custom categories, garden (plants, credits,
  growth events, settings), goal config, Pomodoro config, Pomodoro logs, best streak
  record, and tombstones for deletions.
- Sync runs:
  - right after sign-in / app load,
  - ~1.5 s after local data changes (debounced),
  - when the browser comes back online or the tab becomes visible,
  - when the user presses **Sync now**,
  - once before signing out.
- **Merge rules** (deterministic, client-side, covered by unit tests):
  - Sessions, tasks: union by id; newest `updatedAt` (fallback `createdAt`) wins.
  - Custom categories: deduplicated by `mode:name`, newest wins. Built-in categories are
    local to each device.
  - Garden: monotonic merge — credits, growth and unlocked species never go backwards;
    plant tombstones remove deleted plants.
  - Goal config / Pomodoro config: last writer wins (timestamped).
  - Pomodoro logs: append-only union.
  - Streak record: highest streak wins.
  - Deletions: tombstones (`sessions`, `tasks`, `categories`, `plants` maps of
    id → deleted-at ms) propagate deletes to other devices; a newer edit beats an older
    tombstone.
  - Clear all / replace import: writes a `resetAt` epoch; older records are discarded on
    merge so other devices also clear.
- **Optimistic concurrency**: updates include `.eq("revision", remoteRevision)` and bump
  the revision. If another device wrote first, the update matches 0 rows; the client
  re-pulls, re-merges and retries (up to 4 attempts). Insert collisions (`23505`) are
  retried the same way.
- **Size limit**: 6 MB serialized snapshot on the client; the database also enforces
  `pg_column_size(data) <= 8 MB`.

## 6. Security model

| Layer | Protection |
| --- | --- |
| Transport | HTTPS (Supabase enforces TLS; Vercel serves HSTS + CSP) |
| Auth | Supabase Auth email/password; sessions stored by supabase-js; PKCE flow |
| Row access | Row Level Security on every table, `auth.uid() = user_id` (or `id` for profiles); `FORCE ROW LEVEL SECURITY` enabled |
| Table grants | `anon` has all table privileges revoked; `authenticated` gets only what RLS allows |
| Policies | Separate SELECT / INSERT / UPDATE / DELETE policies; UPDATE policies carry explicit `WITH CHECK` ownership |
| Client queries | Every `cloud_snapshots` query filters by `.eq("user_id", userId)` as defence in depth |
| Snapshot input | Cloud JSON is sanitized/validated before merging (unknown fields dropped, bad records ignored) |
| Legacy RPC | `public.upsert_session` (SECURITY DEFINER, trusted caller-supplied `p_user_id`) is dropped in 003 |
| Trigger functions | `handle_new_user`, `handle_updated_at`, `guard_garden_monotonic` use `SET search_path = ''`; EXECUTE revoked from PUBLIC / anon / authenticated |
| Service worker | Only caches same-origin static assets; never intercepts Supabase or other cross-origin requests |
| Local isolation | Each account has its own IndexedDB database (`tempo-tracker-u-<id>`); guest data uses `tempo-tracker`; user DB is deleted on sign-out after a final sync |
| Frontend deploy headers | `vercel.json`: CSP (self + `*.supabase.co` + Google Fonts), HSTS, nosniff, Referrer-Policy, Permissions-Policy, frame-ancestors `none` |

### What is *not* protected / limits to know

- This is **not end-to-end encryption**. Data is readable by the project owner in the
  Supabase dashboard and by anyone with access to the account session. Use the JSON export
  for a local backup.
- The anon key is public by design. Security rests on RLS and on keeping the
  `service_role` key out of the frontend.
- Local data in the browser is not encrypted at rest.
- If email confirmation is disabled, anyone can register with any email address.
- The `003` migration drops `upsert_session`. The current app does not use the normalized
  `sessions`/`categories`/`tasks`/... tables for sync; they remain for compatibility and
  are still protected by RLS.

## 7. Local data & accounts

- Guest (signed out): IndexedDB database `tempo-tracker` — existing local data stays here.
- Signed in: `tempo-tracker-u-<user id>` — created empty, then synced from the cloud.
- If the account is empty and guest data exists, Settings shows **"Local data found on
  this device"** with **Move into my account** (copy → verify → clear guest → reload) or
  **Keep separate**.
- Sign out: the app attempts a final sync. If it fails, a dialog lets you stay signed in
  or sign out anyway (discarding unsynced local changes). On success the account's local
  database is removed from the device.
- Clearing all data or importing with "replace" writes an authoritative `resetAt` so the
  reset propagates instead of being resurrected by old cloud records.

## 8. Troubleshooting

| Message / symptom | Likely cause / fix |
| --- | --- |
| MyTimer Account dialog shows **Connect Cloud Account** | No `VITE_SUPABASE_*` env vars — either paste the Cloud Connection URL + publishable key there (no rebuild) or set `.env.local` / Vercel env vars (restart dev server / redeploy) |
| "That looks like a secret key…" | You pasted a secret key — use the **anon public** (publishable) key from Project Settings → API |
| "Cloud Storage isn't set up yet — apply the database migrations from the setup guide" | Migration 003 not applied (missing `cloud_snapshots`) |
| "Cloud rejected the request (permission denied)" | RLS/grants issue — re-run 003, make sure you are signed in |
| "Couldn't reach the cloud" | Offline or blocked network; local data is safe, sync retries when online |
| "Your session expired — please sign in again" | Sign out and sign in again |
| "Your backup is too large to sync" | Snapshot exceeds 6 MB — export JSON and trim old data |
| Confirmation / reset email link opens wrong page | Add the app URL to Supabase Authentication → URL Configuration → Redirect URLs |
| CSP error in browser console after deploy | Check that `vercel.json` CSP includes your Supabase project origin (it allows all `https://*.supabase.co`; a custom Supabase domain needs to be added to `connect-src` in `vercel.json`) |

## 9. Manual verification checklist (after configuring)

1. With no env vars and no in-app connection: app loads straight into the main UI; the
   sidebar **MyTimer Account** chip and Settings → Cloud Sync show the **Connect Cloud
   Account** form ("Not Connected"); no network requests to the backend.
2. After connecting (or with env vars set), signed out: app still loads straight into the
   main UI (no login gate); the MyTimer Account dialog / Settings → Cloud Sync shows the
   sign-in form.
3. Register → confirm email (if enabled) → sign in. Cloud snapshot is created.
4. Create a session/task/plant on device A; wait ~2 s; open device B and sign in with the
   same account → data appears.
5. Delete a session on B; sync; sync on A → it disappears.
6. Try reading another user's row with the anon key + your JWT (e.g. from the browser
   console or REST): RLS returns no rows / permission denied.
7. Sign out → account's local database is gone from IndexedDB (DevTools → Application);
   guest database is untouched; signing in again restores from cloud.
8. Deploy to Vercel → check response headers include CSP/HSTS; service worker does not
   cache `*.supabase.co` requests.
