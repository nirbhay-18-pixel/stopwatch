-- ============================================================================
-- MyTimer — Independent Entertainment Tracker migration (004)
--
-- Strictly additive & backward-compatible.
-- Does NOT modify, alter, drop, or touch ANY existing productivity table.
--
-- Tables created:
--   1. public.entertainment_items
--   2. public.entertainment_seasons
--   3. public.entertainment_episodes
--   4. public.entertainment_custom_stopwatches
--   5. public.entertainment_watch_sessions
--   6. public.entertainment_timer_states
--   7. public.entertainment_stopwatch_laps
--   8. public.entertainment_snapshots (atomic revision-checked JSONB sync backup)
--
-- Security:
--   - ENABLE + FORCE ROW LEVEL SECURITY on every table
--   - Explicit auth.uid() = user_id policies for SELECT / INSERT / UPDATE / DELETE
--   - REVOKE ALL FROM PUBLIC, anon; GRANT to authenticated only
-- ============================================================================

-- 1. Entertainment Items (Movies, Web Series, TV Shows, Anime, Documentaries, Custom)
CREATE TABLE IF NOT EXISTS public.entertainment_items (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('movie', 'series')),
  title TEXT NOT NULL,
  category_id TEXT NOT NULL DEFAULT 'movies',
  poster_url TEXT NOT NULL DEFAULT '',
  release_year INTEGER,
  genre TEXT NOT NULL DEFAULT '',
  rating NUMERIC(3,1) CHECK (rating IS NULL OR (rating >= 0 AND rating <= 10)),
  description TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'watching', 'paused', 'completed')),
  date_added BIGINT NOT NULL,
  runtime_minutes INTEGER CHECK (runtime_minutes IS NULL OR runtime_minutes > 0),
  planned_seasons INTEGER,
  planned_episodes_per_season INTEGER,
  planned_total_episodes INTEGER,
  rewatch_count INTEGER NOT NULL DEFAULT 0 CHECK (rewatch_count >= 0),
  completion_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_watched_at BIGINT,
  completed_at BIGINT,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ent_items_user_status ON public.entertainment_items(user_id, status);
CREATE INDEX IF NOT EXISTS idx_ent_items_user_kind ON public.entertainment_items(user_id, kind);
CREATE INDEX IF NOT EXISTS idx_ent_items_user_updated ON public.entertainment_items(user_id, updated_at_ms DESC);

-- 2. Entertainment Seasons
CREATE TABLE IF NOT EXISTS public.entertainment_seasons (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.entertainment_items(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL CHECK (season_number >= 1),
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, item_id, season_number)
);

CREATE INDEX IF NOT EXISTS idx_ent_seasons_item ON public.entertainment_seasons(user_id, item_id);

-- 3. Entertainment Episodes
CREATE TABLE IF NOT EXISTS public.entertainment_episodes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.entertainment_items(id) ON DELETE CASCADE,
  season_id UUID NOT NULL REFERENCES public.entertainment_seasons(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL CHECK (season_number >= 1),
  episode_number INTEGER NOT NULL CHECK (episode_number >= 1),
  title TEXT NOT NULL,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'watching', 'completed')),
  total_watch_ms BIGINT NOT NULL DEFAULT 0 CHECK (total_watch_ms >= 0),
  current_cycle_ms BIGINT NOT NULL DEFAULT 0 CHECK (current_cycle_ms >= 0),
  watch_count INTEGER NOT NULL DEFAULT 0 CHECK (watch_count >= 0),
  first_watched_at BIGINT,
  completed_at BIGINT,
  completion_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_watched_at BIGINT,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, season_id, episode_number)
);

CREATE INDEX IF NOT EXISTS idx_ent_episodes_item ON public.entertainment_episodes(user_id, item_id);
CREATE INDEX IF NOT EXISTS idx_ent_episodes_season ON public.entertainment_episodes(user_id, season_id);

-- 4. Custom Stopwatches
CREATE TABLE IF NOT EXISTS public.entertainment_custom_stopwatches (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category_id TEXT NOT NULL DEFAULT 'movies',
  description TEXT NOT NULL DEFAULT '',
  total_duration_ms BIGINT NOT NULL DEFAULT 0 CHECK (total_duration_ms >= 0),
  session_count INTEGER NOT NULL DEFAULT 0 CHECK (session_count >= 0),
  last_used_at BIGINT,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ent_custom_sw_user ON public.entertainment_custom_stopwatches(user_id, updated_at_ms DESC);

-- 5. Watch Sessions (append-only viewing history, never overwritten)
CREATE TABLE IF NOT EXISTS public.entertainment_watch_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_kind TEXT NOT NULL CHECK (session_kind IN ('movie', 'episode', 'custom')),
  item_id UUID REFERENCES public.entertainment_items(id) ON DELETE SET NULL,
  episode_id UUID REFERENCES public.entertainment_episodes(id) ON DELETE SET NULL,
  custom_stopwatch_id UUID REFERENCES public.entertainment_custom_stopwatches(id) ON DELETE SET NULL,
  title_snapshot TEXT NOT NULL,
  subtitle_snapshot TEXT,
  category_id TEXT,
  rewatch_cycle INTEGER NOT NULL DEFAULT 1 CHECK (rewatch_cycle >= 1),
  started_at BIGINT NOT NULL,
  ended_at BIGINT,
  pause_timestamps JSONB NOT NULL DEFAULT '[]'::jsonb,
  resume_timestamps JSONB NOT NULL DEFAULT '[]'::jsonb,
  duration_ms BIGINT NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  paused_ms BIGINT NOT NULL DEFAULT 0 CHECK (paused_ms >= 0),
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'paused', 'completed', 'stopped')),
  device_info TEXT,
  notes TEXT,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ent_sessions_user_started ON public.entertainment_watch_sessions(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_ent_sessions_item ON public.entertainment_watch_sessions(user_id, item_id) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ent_sessions_episode ON public.entertainment_watch_sessions(user_id, episode_id) WHERE episode_id IS NOT NULL;

-- 6. Active / Paused Timer States (one per user + target_key)
CREATE TABLE IF NOT EXISTS public.entertainment_timer_states (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_key TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('movie', 'episode', 'stopwatch', 'custom')),
  session_id UUID NOT NULL,
  item_id UUID REFERENCES public.entertainment_items(id) ON DELETE CASCADE,
  episode_id UUID REFERENCES public.entertainment_episodes(id) ON DELETE CASCADE,
  custom_stopwatch_id UUID REFERENCES public.entertainment_custom_stopwatches(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT,
  category_id TEXT,
  rewatch_cycle INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('running', 'paused')),
  started_at BIGINT NOT NULL,
  resume_at BIGINT,
  accumulated_ms BIGINT NOT NULL DEFAULT 0 CHECK (accumulated_ms >= 0),
  paused_at BIGINT,
  total_paused_ms BIGINT NOT NULL DEFAULT 0 CHECK (total_paused_ms >= 0),
  pause_timestamps JSONB NOT NULL DEFAULT '[]'::jsonb,
  resume_timestamps JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_duration_ms BIGINT,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, target_key)
);

-- 7. Stopwatch Laps
CREATE TABLE IF NOT EXISTS public.entertainment_stopwatch_laps (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_key TEXT NOT NULL,
  session_id UUID NOT NULL,
  custom_stopwatch_id UUID REFERENCES public.entertainment_custom_stopwatches(id) ON DELETE SET NULL,
  lap_number INTEGER NOT NULL CHECK (lap_number >= 1),
  timestamp BIGINT NOT NULL,
  lap_duration_ms BIGINT NOT NULL DEFAULT 0 CHECK (lap_duration_ms >= 0),
  total_elapsed_ms BIGINT NOT NULL DEFAULT 0 CHECK (total_elapsed_ms >= 0),
  label TEXT,
  created_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ent_laps_session ON public.entertainment_stopwatch_laps(user_id, session_id);

-- 8. Entertainment Cloud Snapshot (atomic optimistic-locking sync backup)
CREATE TABLE IF NOT EXISTS public.entertainment_snapshots (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
  client_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT entertainment_snapshots_size_check CHECK (pg_column_size(data) <= 8 * 1024 * 1024)
);

-- Enable & Force RLS + strict ownership policies + updated_at triggers
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'entertainment_items',
    'entertainment_seasons',
    'entertainment_episodes',
    'entertainment_custom_stopwatches',
    'entertainment_watch_sessions',
    'entertainment_timer_states',
    'entertainment_stopwatch_laps',
    'entertainment_snapshots'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tbl);

    EXECUTE format('DROP POLICY IF EXISTS "Users can select own %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Users can select own %1$s" ON public.%1$I FOR SELECT TO authenticated USING (auth.uid() = user_id)', tbl);

    EXECUTE format('DROP POLICY IF EXISTS "Users can insert own %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Users can insert own %1$s" ON public.%1$I FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id)', tbl);

    EXECUTE format('DROP POLICY IF EXISTS "Users can update own %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Users can update own %1$s" ON public.%1$I FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)', tbl);

    EXECUTE format('DROP POLICY IF EXISTS "Users can delete own %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Users can delete own %1$s" ON public.%1$I FOR DELETE TO authenticated USING (auth.uid() = user_id)', tbl);

    IF tbl <> 'entertainment_stopwatch_laps' THEN
      EXECUTE format('DROP TRIGGER IF EXISTS on_%1$s_updated ON public.%1$I', tbl);
      EXECUTE format('CREATE TRIGGER on_%1$s_updated BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', tbl);
    END IF;
  END LOOP;
END $$;
