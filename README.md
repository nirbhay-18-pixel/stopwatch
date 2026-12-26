# MyTimer — Offline Study Tracker

An offline-first study & activity time tracker and focus garden, installable as a PWA.

- Stopwatch, countdown and Pomodoro sessions with exact timestamps, pauses and laps
- Subjects, custom categories, history, statistics, heatmap and daily timeline
- Task manager (Subject → Chapter → Task → Subtask) with activity history
- Goal commitment, streaks and a virtual garden with 66 species
- Completion chime for countdowns and Pomodoro phases (pre-scheduled on the audio clock; toggle + test in Settings)
- Everything is stored locally in IndexedDB — the app works fully offline with no account
- Optional **MyTimer Account** with private **Cloud Sync** — open it from the sidebar
  (or the cloud icon in the mobile header) to sign in or create an account; once signed in,
  progress saves to Cloud Storage automatically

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
| Not signed in (guest) | `tempo-tracker` (the original database — existing data is kept) |
| Signed-in MyTimer Account | `tempo-tracker-u-<user id>` (private per account) |

- Without a configured cloud connection the app runs in local-only mode; **MyTimer
  Account** / **Settings → Cloud Sync** explains how to connect Cloud Sync.
- On first sign-in, if local guest data exists and the account is empty, MyTimer offers to
  **move** it into the account (copy → verify → clear guest → reload). It never happens
  silently.
- Signing out syncs once, then removes that account's local database from the device. The
  Cloud Storage copy stays under the account.
- JSON export/import in Settings is always available as a manual backup.

## MyTimer Account & Cloud Sync (optional)

MyTimer stays fully offline by default. Signing in to your **MyTimer Account** turns on
**Cloud Sync**: sessions, tasks, custom categories, garden progress, Pomodoro logs and
settings are merged into your private Cloud Storage document and restored on any device
where you sign in.

- **From the app:** click **MyTimer Account** in the sidebar (or the cloud icon in the
  mobile header) → **Sign in** or **Create account**. On a deployment that already has a
  cloud connection configured, that is all you need.
- **Connecting a deployment:** if no connection is configured yet, the same dialog offers
  **Connect Cloud Account** (Cloud Connection URL + publishable key). The project owner
  can also configure the connection with environment variables (recommended for hosted
  deploys) — see the developer section below.

### For developers & self-hosters

MyTimer does not operate its own hosted cloud service. Cloud Sync is powered by a
**Supabase** project that you create and configure for your deployment:

1. Create a free Supabase project (or use an existing one).
2. In the Supabase **SQL Editor → New query**, paste the whole contents of
   [`supabase/setup.sql`](supabase/setup.sql) and press **Run** (fresh projects only; it
   is migrations `001` → `002` → `003` combined).
3. In **Authentication → URL Configuration**, add your app URL (and
   `http://localhost:5173` for local dev) to **Redirect URLs**.
4. In **Project Settings → API**, copy the **Project URL** and the **anon public** key.
5. Connect it in one of two ways:
   - **Environment variables (recommended for Vercel):** create `.env.local` (see
     `.env.example`) and/or add the variables in Vercel under **Project → Settings →
     Environment Variables**, then redeploy:

     ```bash
     VITE_SUPABASE_URL=https://your-project.supabase.co
     VITE_SUPABASE_ANON_KEY=your-anon-public-key
     ```

   - **In-app:** click **MyTimer Account → Connect Cloud Account** and paste the Project
     URL + anon public key (stored in that browser's `localStorage` as
     `tempo.supabase.config.v1`; no rebuild needed).

Environment variables take precedence over an in-app connection. If neither is set, the
app stays in local-only mode. The UI presents this as **MyTimer Account / Cloud Sync** and
does not display the backend provider's name to end users; provider-specific setup lives
in this README and [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md).

> **Never** put the `service_role` / secret key in `.env*`, in any `VITE_*` variable, or in
> the in-app connection form. Only the anon public (publishable) key belongs in the
> frontend; Row Level Security protects every account's rows.

## Deploying to Vercel

The repository is ready for Vercel (Vite static build, output directory `dist`):

- Build command: `npm run build`
- Output directory: `dist`
- `vercel.json` adds security headers (CSP, HSTS, X-Content-Type-Options,
  Referrer-Policy, Permissions-Policy, frame-ancestors `none`), immutable caching for
  hashed assets, no-cache for `sw.js`, and an SPA fallback rewrite.
- The CSP allows connections only to the app's own origin and the cloud backend
  (`https://*.supabase.co`, `wss://*.supabase.co` for realtime), plus Google Fonts for the
  stylesheet/font files.
- The service worker (`public/sw.js`) only caches same-origin static assets and never
  intercepts cloud API or font requests.

## Privacy & security notes

- Cloud traffic uses HTTPS. Passwords are handled by the configured authentication service
  (Supabase Auth on your project) and never stored by MyTimer. This is **not** end-to-end
  encryption — the JSON backup export in Settings is always available.
- Each account's cloud data lives in `public.cloud_snapshots` (one JSONB document per
  user) and is isolated by Row Level Security (`auth.uid() = user_id`). Every client query
  also filters by the signed-in user id.
- Writes use optimistic concurrency (`revision`) so two devices cannot silently overwrite
  each other; conflicting writes re-pull, merge and retry.
- See `supabase/migrations/003_security_hardening.sql` for the hardening changes (removal
  of the legacy `upsert_session` RPC, forced RLS, revoked `anon` table access, explicit
  `WITH CHECK` policies, hardened trigger functions).
