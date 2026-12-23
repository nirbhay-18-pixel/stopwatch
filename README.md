# MyTimer — Offline Study Tracker

An offline-first study & activity time tracker and focus garden, installable as a PWA.

- Stopwatch, countdown and Pomodoro sessions with exact timestamps, pauses and laps
- Subjects, custom categories, history, statistics, heatmap and daily timeline
- Task manager (Subject → Chapter → Task → Subtask) with activity history
- Goal commitment, streaks and a virtual garden with 66 species
- Completion chime for countdowns and Pomodoro phases (pre-scheduled on the audio clock; toggle + test in Settings)
- Everything is stored locally in IndexedDB — the app works fully offline with no account
- Optional private cloud backup & sync via Supabase — an **Account** button in the sidebar
  (and mobile header) opens sign in / register; once signed in, progress saves to Supabase
  automatically

## Run locally

```bash
npm install
npm run dev      # development server
npm run test     # unit tests (Vitest)
npm run build    # production build → dist/
npm run preview  # serve the production build
```

On Windows PowerShell use `npm.cmd` instead of `npm` if script execution is blocked.

## Local-first data model

| Scope | IndexedDB database |
| --- | --- |
| Signed out (guest) | `tempo-tracker` (the original database — existing data is kept) |
| Signed-in account | `tempo-tracker-u-<user id>` (private per account) |

- Without Supabase environment variables the app runs in local-only mode; the Cloud Sync
  section in Settings simply explains how to enable it.
- On first sign-in, if local guest data exists and the account is empty, MyTimer offers to
  **move** it into the account (copy → verify → clear guest → reload). It never happens
  silently.
- Signing out syncs once, then removes that account's local database from the device. The
  cloud backup stays under the account.
- JSON export/import in Settings is always available as a manual backup.

## Optional cloud sync & login (Supabase)

The quickest path — no rebuild needed:

1. Create a free Supabase project (or use an existing one).
2. In the Supabase **SQL Editor → New query**, paste the whole contents of
   [`supabase/setup.sql`](supabase/setup.sql) and press **Run** (fresh projects only; it
   is migrations `001` → `002` → `003` combined).
3. In **Authentication → URL Configuration**, add your app URL (and
   `http://localhost:5173` for local dev) to **Redirect URLs**.
4. In **Project Settings → API**, copy the **Project URL** and the **anon public** key.
5. In the app press **Sign in** (sidebar / mobile header) → paste the URL and anon key →
   **Connect & enable login** → create an account or sign in.

Prefer environment variables (recommended for a hosted deploy)? Create `.env.local` (see
`.env.example`):

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

For Vercel, add the same two variables under **Project → Settings → Environment
Variables** and redeploy; then just sign in from the Account dialog or
**Settings → Cloud Sync**. If neither env vars nor the in-app connection are set, the app
stays in local-only mode.

See [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md) for the full security model, sync rules and
troubleshooting.

> **Never** put the `service_role` / secret key in `.env*` or in any `VITE_*` variable.
> Only the anon public key belongs in the frontend; Row Level Security protects every row.

## Deploying to Vercel

The repository is ready for Vercel (Vite static build, output directory `dist`):

- Build command: `npm run build`
- Output directory: `dist`
- `vercel.json` adds security headers (CSP, HSTS, X-Content-Type-Options,
  Referrer-Policy, Permissions-Policy, frame-ancestors `none`), immutable caching for
  hashed assets, no-cache for `sw.js`, and an SPA fallback rewrite.
- The CSP allows connections only to the app's own origin and `https://*.supabase.co`
  (`wss://*.supabase.co` for realtime), plus Google Fonts for the stylesheet/font files.
- The service worker (`public/sw.js`) only caches same-origin static assets and never
  intercepts Supabase/API requests.

## Privacy & security notes

- Cloud traffic uses HTTPS. Passwords are handled by Supabase Auth and never stored by
  MyTimer. This is **not** end-to-end encryption — the JSON backup export in Settings is
  always available.
- Each account's cloud data lives in `public.cloud_snapshots` (one JSONB document per
  user) and is isolated by Row Level Security (`auth.uid() = user_id`). Every client query
  also filters by the signed-in user id.
- Writes use optimistic concurrency (`revision`) so two devices cannot silently overwrite
  each other; conflicting writes re-pull, merge and retry.
- See `supabase/migrations/003_security_hardening.sql` for the hardening changes (removal
  of the legacy `upsert_session` RPC, forced RLS, revoked `anon` table access, explicit
  `WITH CHECK` policies, hardened trigger functions).
