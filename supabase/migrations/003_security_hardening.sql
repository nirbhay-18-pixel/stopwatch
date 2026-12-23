-- ============================================================================
-- MyTimer — Security hardening migration (003)
--
-- Apply AFTER 001_initial_schema.sql and 002_study_platform.sql.
-- Additive and safe: no existing user rows are dropped, cleared or rewritten.
--
-- What this does
--   1. Removes the legacy public.upsert_session() RPC. It was SECURITY DEFINER
--      and trusted a caller-supplied p_user_id / session id, so any client
--      holding the anon key could overwrite another user's session. The app
--      does not call it anymore (sync uses cloud_snapshots below).
--   2. Hardens SECURITY DEFINER / trigger functions with a fixed search_path
--      and revokes EXECUTE from PUBLIC / anon / authenticated.
--   3. Revokes anon access to all app tables (defence in depth on top of RLS)
--      and enables FORCE ROW LEVEL SECURITY on every app table.
--   4. Adds explicit WITH CHECK clauses to the original UPDATE policies.
--   5. Creates public.cloud_snapshots: one JSONB backup document per user,
--      protected by RLS (auth.uid() = user_id), size-limited, with optimistic
--      concurrency via a revision counter.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Drop every overload of the legacy upsert_session RPC
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'upsert_session'
  LOOP
    EXECUTE 'DROP FUNCTION ' || fn.signature;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Harden functions
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.email)
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_garden_monotonic()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.credits_applied < OLD.credits_applied THEN
    NEW.credits_applied := OLD.credits_applied;
  END IF;
  RETURN NEW;
END;
$$;

-- Trigger functions never need to be called directly through the API.
REVOKE ALL ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_garden_monotonic() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Defence in depth: no anon table access, force RLS everywhere
-- ---------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.profiles,
  public.categories,
  public.sessions,
  public.segments,
  public.laps,
  public.tasks,
  public.garden_state,
  public.pomodoro_logs,
  public.growth_events,
  public.user_settings
FROM anon;

ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.segments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.laps FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.garden_state FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pomodoro_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.growth_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 4. Explicit WITH CHECK on the original UPDATE policies
--    (PostgreSQL falls back to USING when WITH CHECK is omitted, but being
--    explicit keeps the ownership guarantee obvious and auditable.)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own categories" ON public.categories;
CREATE POLICY "Users can update own categories"
  ON public.categories FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own sessions" ON public.sessions;
CREATE POLICY "Users can update own sessions"
  ON public.sessions FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own segments" ON public.segments;
CREATE POLICY "Users can update own segments"
  ON public.segments FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own laps" ON public.laps;
CREATE POLICY "Users can update own laps"
  ON public.laps FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 5. Cloud snapshot table — one private JSONB backup per user
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cloud_snapshots (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
  client_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cloud_snapshots_size_check CHECK (pg_column_size(data) <= 8 * 1024 * 1024)
);

ALTER TABLE public.cloud_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_snapshots FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cloud_snapshots FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cloud_snapshots TO authenticated;

DROP POLICY IF EXISTS "Users can view own cloud snapshot" ON public.cloud_snapshots;
CREATE POLICY "Users can view own cloud snapshot"
  ON public.cloud_snapshots FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own cloud snapshot" ON public.cloud_snapshots;
CREATE POLICY "Users can insert own cloud snapshot"
  ON public.cloud_snapshots FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own cloud snapshot" ON public.cloud_snapshots;
CREATE POLICY "Users can update own cloud snapshot"
  ON public.cloud_snapshots FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own cloud snapshot" ON public.cloud_snapshots;
CREATE POLICY "Users can delete own cloud snapshot"
  ON public.cloud_snapshots FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS on_cloud_snapshots_updated ON public.cloud_snapshots;
CREATE TRIGGER on_cloud_snapshots_updated
  BEFORE UPDATE ON public.cloud_snapshots
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();
