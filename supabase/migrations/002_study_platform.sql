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
