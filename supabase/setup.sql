-- ============================================================================
-- MyTimer - one-shot Supabase setup
--
-- Paste this ENTIRE file into Supabase Dashboard -> SQL Editor -> New query
-- and press Run. It applies, in order:
--   supabase/migrations/001_initial_schema.sql
--   supabase/migrations/002_study_platform.sql
--   supabase/migrations/003_security_hardening.sql
--
-- Intended for a FRESH project. If you already applied some migrations, run
-- only the missing ones from supabase/migrations/ instead of this file.
-- Nothing here deletes existing rows; re-running may fail on already-created
-- policies, which is safe to ignore or resolve by running only 003.
-- ============================================================================

-- ============================================================================
-- Tempo Database Schema Migration
-- Creates tables for cloud sync with Row Level Security
-- ============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- PROFILES TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- RLS Policies for profiles
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

-- ============================================================================
-- CATEGORIES TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('study', 'other')),
  name TEXT NOT NULL,
  description TEXT,
  is_custom BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE(user_id, mode, name)
);

-- Enable RLS
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

-- RLS Policies for categories
CREATE POLICY "Users can view own categories"
  ON public.categories FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own categories"
  ON public.categories FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own categories"
  ON public.categories FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own categories"
  ON public.categories FOR DELETE
  USING (auth.uid() = user_id);

-- ============================================================================
-- SESSIONS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.sessions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('study', 'other')),
  category TEXT NOT NULL,
  topic TEXT DEFAULT '',
  task TEXT DEFAULT '',
  timer_type TEXT NOT NULL CHECK (timer_type IN ('stopwatch', 'countdown')),
  started_at BIGINT NOT NULL,
  ended_at BIGINT NOT NULL,
  duration BIGINT NOT NULL,
  paused_ms BIGINT DEFAULT 0,
  continues_session_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Index for efficient queries
CREATE INDEX IF NOT EXISTS idx_sessions_user_started ON public.sessions(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_user_category ON public.sessions(user_id, category);

-- Enable RLS
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

-- RLS Policies for sessions
CREATE POLICY "Users can view own sessions"
  ON public.sessions FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own sessions"
  ON public.sessions FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own sessions"
  ON public.sessions FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own sessions"
  ON public.sessions FOR DELETE
  USING (auth.uid() = user_id);

-- ============================================================================
-- SEGMENTS TABLE (for continued sessions)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.segments (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  session_id UUID REFERENCES public.sessions(id) ON DELETE CASCADE NOT NULL,
  started_at BIGINT NOT NULL,
  ended_at BIGINT,
  duration BIGINT NOT NULL,
  paused_ms BIGINT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Index for efficient queries
CREATE INDEX IF NOT EXISTS idx_segments_session ON public.segments(session_id);

-- Enable RLS
ALTER TABLE public.segments ENABLE ROW LEVEL SECURITY;

-- RLS Policies for segments
CREATE POLICY "Users can view own segments"
  ON public.segments FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own segments"
  ON public.segments FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own segments"
  ON public.segments FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own segments"
  ON public.segments FOR DELETE
  USING (auth.uid() = user_id);

-- ============================================================================
-- LAPS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.laps (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  session_id UUID REFERENCES public.sessions(id) ON DELETE CASCADE NOT NULL,
  lap_number INTEGER NOT NULL,
  timestamp BIGINT NOT NULL,
  lap_duration BIGINT NOT NULL,
  total_elapsed BIGINT NOT NULL,
  remaining BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE(session_id, lap_number)
);

-- Index for efficient queries
CREATE INDEX IF NOT EXISTS idx_laps_session ON public.laps(session_id);

-- Enable RLS
ALTER TABLE public.laps ENABLE ROW LEVEL SECURITY;

-- RLS Policies for laps
CREATE POLICY "Users can view own laps"
  ON public.laps FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own laps"
  ON public.laps FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own laps"
  ON public.laps FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own laps"
  ON public.laps FOR DELETE
  USING (auth.uid() = user_id);

-- ============================================================================
-- FUNCTIONS
-- ============================================================================

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger for profiles
DROP TRIGGER IF EXISTS on_profiles_updated ON public.profiles;
CREATE TRIGGER on_profiles_updated
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- Trigger for categories
DROP TRIGGER IF EXISTS on_categories_updated ON public.categories;
CREATE TRIGGER on_categories_updated
  BEFORE UPDATE ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- Trigger for sessions
DROP TRIGGER IF EXISTS on_sessions_updated ON public.sessions;
CREATE TRIGGER on_sessions_updated
  BEFORE UPDATE ON public.sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- Trigger for segments
DROP TRIGGER IF EXISTS on_segments_updated ON public.segments;
CREATE TRIGGER on_segments_updated
  BEFORE UPDATE ON public.segments
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- Trigger for laps
DROP TRIGGER IF EXISTS on_laps_updated ON public.laps;
CREATE TRIGGER on_laps_updated
  BEFORE UPDATE ON public.laps
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- AUTO-CREATE PROFILE ON SIGNUP
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.email)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- SYNC HELPER FUNCTIONS
-- ============================================================================

-- Upsert session (conflict resolution based on updated_at)
CREATE OR REPLACE FUNCTION public.upsert_session(
  p_id UUID,
  p_user_id UUID,
  p_mode TEXT,
  p_category TEXT,
  p_topic TEXT,
  p_task TEXT,
  p_timer_type TEXT,
  p_started_at BIGINT,
  p_ended_at BIGINT,
  p_duration BIGINT,
  p_paused_ms BIGINT,
  p_continues_session_id UUID,
  p_updated_at TIMESTAMPTZ
)
RETURNS VOID AS $$
BEGIN
  INSERT INTO public.sessions (
    id, user_id, mode, category, topic, task, timer_type,
    started_at, ended_at, duration, paused_ms, continues_session_id, updated_at
  ) VALUES (
    p_id, p_user_id, p_mode, p_category, p_topic, p_task, p_timer_type,
    p_started_at, p_ended_at, p_duration, p_paused_ms, p_continues_session_id, p_updated_at
  )
  ON CONFLICT (id) DO UPDATE SET
    mode = EXCLUDED.mode,
    category = EXCLUDED.category,
    topic = EXCLUDED.topic,
    task = EXCLUDED.task,
    timer_type = EXCLUDED.timer_type,
    started_at = EXCLUDED.started_at,
    ended_at = EXCLUDED.ended_at,
    duration = EXCLUDED.duration,
    paused_ms = EXCLUDED.paused_ms,
    continues_session_id = EXCLUDED.continues_session_id,
    updated_at = EXCLUDED.updated_at
  WHERE public.sessions.updated_at < EXCLUDED.updated_at;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- ============================================================================
-- Tempo — Study Platform migration (002)
--
-- Additive, backward-compatible evolution of 001_initial_schema.sql.
--
--   * sessions: optional task link + Pomodoro markers (all nullable / defaulted)
--   * tasks: Subject → Chapter → Task → Subtask manager (activity embedded,
--            append-only, keyed by task id)
--   * garden_state: one garden document per user (plants, applied credits,
--            settings). Progress is monotonic — credits_applied never decreases.
--   * pomodoro_logs: focus + break phase log. Breaks are NEVER rows in sessions.
--   * growth_events: idempotent reward audit trail, unique per (user, day_key)
--            and per (user, credit_index).
--   * user_settings: goal config, Pomodoro config and the persisted longest
--            streak record.
--
-- HOW TO APPLY (manual, by the project owner only):
--   Supabase Dashboard → SQL Editor → paste this file → Run, or
--   `supabase db push` once the project is linked.
--
-- This migration is intentionally NOT executed by the app. Tempo is
-- offline-first: everything below is optional cloud backup for users who
-- configure Supabase. Applying it does not touch or delete existing rows.
-- ============================================================================

-- ============================================================================
-- 1. SESSIONS — additive columns (existing rows keep NULL / defaults)
-- ============================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS task_id UUID,
  ADD COLUMN IF NOT EXISTS pomodoro BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pomodoro_phase TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sessions_pomodoro_phase_check'
  ) THEN
    ALTER TABLE public.sessions
      ADD CONSTRAINT sessions_pomodoro_phase_check
      CHECK (pomodoro_phase IS NULL OR pomodoro_phase IN ('focus'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_sessions_user_task ON public.sessions(user_id, task_id)
  WHERE task_id IS NOT NULL;

-- ============================================================================
-- 2. TASKS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  chapter TEXT NOT NULL DEFAULT '',
  topic TEXT,
  status TEXT NOT NULL DEFAULT 'todo'
    CHECK (status IN ('todo', 'in_progress', 'paused', 'completed')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  scheduled_at BIGINT,
  deadline_at BIGINT,
  estimated_ms BIGINT NOT NULL DEFAULT 0,
  actual_focus_ms BIGINT NOT NULL DEFAULT 0,
  reminder_at BIGINT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  subtasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  activity JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  completed_at_ms BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_updated ON public.tasks(user_id, updated_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_user_subject ON public.tasks(user_id, subject, chapter);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON public.tasks(user_id, status);

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own tasks" ON public.tasks;
CREATE POLICY "Users can view own tasks"
  ON public.tasks FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own tasks" ON public.tasks;
CREATE POLICY "Users can insert own tasks"
  ON public.tasks FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own tasks" ON public.tasks;
CREATE POLICY "Users can update own tasks"
  ON public.tasks FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own tasks" ON public.tasks;
CREATE POLICY "Users can delete own tasks"
  ON public.tasks FOR DELETE USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS on_tasks_updated ON public.tasks;
CREATE TRIGGER on_tasks_updated
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 3. GARDEN STATE (one document per user)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.garden_state (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  plants JSONB NOT NULL DEFAULT '[]'::jsonb,
  credits_applied INTEGER NOT NULL DEFAULT 0 CHECK (credits_applied >= 0),
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

ALTER TABLE public.garden_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own garden" ON public.garden_state;
CREATE POLICY "Users can view own garden"
  ON public.garden_state FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own garden" ON public.garden_state;
CREATE POLICY "Users can insert own garden"
  ON public.garden_state FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own garden" ON public.garden_state;
CREATE POLICY "Users can update own garden"
  ON public.garden_state FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own garden" ON public.garden_state;
CREATE POLICY "Users can delete own garden"
  ON public.garden_state FOR DELETE USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS on_garden_state_updated ON public.garden_state;
CREATE TRIGGER on_garden_state_updated
  BEFORE UPDATE ON public.garden_state
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 4. POMODORO LOGS (focus + breaks; breaks never enter public.sessions)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pomodoro_logs (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('focus', 'short', 'long')),
  cycle INTEGER NOT NULL CHECK (cycle >= 1),
  started_at BIGINT NOT NULL,
  ended_at BIGINT NOT NULL,
  duration_ms BIGINT NOT NULL CHECK (duration_ms >= 0),
  task_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pomodoro_user_started ON public.pomodoro_logs(user_id, started_at DESC);

ALTER TABLE public.pomodoro_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own pomodoro logs" ON public.pomodoro_logs;
CREATE POLICY "Users can view own pomodoro logs"
  ON public.pomodoro_logs FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own pomodoro logs" ON public.pomodoro_logs;
CREATE POLICY "Users can insert own pomodoro logs"
  ON public.pomodoro_logs FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own pomodoro logs" ON public.pomodoro_logs;
CREATE POLICY "Users can update own pomodoro logs"
  ON public.pomodoro_logs FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own pomodoro logs" ON public.pomodoro_logs;
CREATE POLICY "Users can delete own pomodoro logs"
  ON public.pomodoro_logs FOR DELETE USING (auth.uid() = user_id);

-- ============================================================================
-- 5. GROWTH EVENTS — idempotent garden reward audit trail
--    One credit per qualifying study day, one event per credit index.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.growth_events (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  credit_index INTEGER NOT NULL CHECK (credit_index >= 1),
  day_key TEXT NOT NULL,
  applied_at BIGINT NOT NULL,
  plants INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (user_id, credit_index),
  UNIQUE (user_id, day_key)
);

CREATE INDEX IF NOT EXISTS idx_growth_events_user_applied ON public.growth_events(user_id, applied_at DESC);

ALTER TABLE public.growth_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own growth events" ON public.growth_events;
CREATE POLICY "Users can view own growth events"
  ON public.growth_events FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own growth events" ON public.growth_events;
CREATE POLICY "Users can insert own growth events"
  ON public.growth_events FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own growth events" ON public.growth_events;
CREATE POLICY "Users can update own growth events"
  ON public.growth_events FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own growth events" ON public.growth_events;
CREATE POLICY "Users can delete own growth events"
  ON public.growth_events FOR DELETE USING (auth.uid() = user_id);

-- ============================================================================
-- 6. USER SETTINGS — goal config, Pomodoro config, persisted streak record
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_config JSONB,
  pomodoro_config JSONB,
  streak_record JSONB,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own settings" ON public.user_settings;
CREATE POLICY "Users can view own settings"
  ON public.user_settings FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own settings" ON public.user_settings;
CREATE POLICY "Users can insert own settings"
  ON public.user_settings FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own settings" ON public.user_settings;
CREATE POLICY "Users can update own settings"
  ON public.user_settings FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own settings" ON public.user_settings;
CREATE POLICY "Users can delete own settings"
  ON public.user_settings FOR DELETE USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS on_user_settings_updated ON public.user_settings;
CREATE TRIGGER on_user_settings_updated
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 7. MONOTONIC GARDEN PROGRESS GUARD
--    Credits applied and species unlocks must never move backwards.
--    (Defence in depth — the client already enforces this in reconcileGarden.)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_garden_monotonic()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.credits_applied < OLD.credits_applied THEN
    NEW.credits_applied := OLD.credits_applied;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS garden_monotonic_credits ON public.garden_state;
CREATE TRIGGER garden_monotonic_credits
  BEFORE UPDATE ON public.garden_state
  FOR EACH ROW EXECUTE FUNCTION public.guard_garden_monotonic();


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
