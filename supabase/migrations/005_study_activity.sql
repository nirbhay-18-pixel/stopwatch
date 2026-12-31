-- ============================================================================
-- MyTimer — Intelligent Study Activity Monitoring migration (005)
--
-- Strictly additive & backward-compatible.
-- Does NOT modify, alter, drop, or delete ANY existing MyTimer table or row.
--
-- Tables created:
--   1. public.study_sources           — approved websites (YouTube, ChatGPT, NotebookLM, custom)
--   2. public.approved_videos         — approved YouTube video IDs & metadata
--   3. public.study_activity_records  — verified playback & unverified launch logs
--   4. public.study_activity_rules    — per-user monitoring rules & thresholds
--
-- Security:
--   - ENABLE + FORCE ROW LEVEL SECURITY on every table
--   - Strict auth.uid() = user_id policies for SELECT / INSERT / UPDATE / DELETE
--   - REVOKE ALL FROM PUBLIC, anon; GRANT to authenticated only
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.study_sources (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('youtube', 'chatgpt', 'notebooklm', 'custom')),
  category TEXT NOT NULL DEFAULT 'Study',
  enabled BOOLEAN NOT NULL DEFAULT true,
  description TEXT,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_sources_user ON public.study_sources(user_id, created_at_ms ASC);

CREATE TABLE IF NOT EXISTS public.approved_videos (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT 'General',
  source_id TEXT REFERENCES public.study_sources(id) ON DELETE SET NULL,
  url TEXT NOT NULL,
  approved BOOLEAN NOT NULL DEFAULT true,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approved_videos_user_vid ON public.approved_videos(user_id, video_id);

CREATE TABLE IF NOT EXISTS public.study_activity_records (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_id TEXT,
  source_name TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('youtube', 'chatgpt', 'notebooklm', 'custom')),
  video_id TEXT,
  video_title TEXT,
  classification TEXT NOT NULL CHECK (classification IN ('PRODUCTIVE', 'DISTRACTED', 'IDLE', 'UNVERIFIED')),
  verified BOOLEAN NOT NULL DEFAULT false,
  started_at BIGINT NOT NULL,
  ended_at BIGINT NOT NULL,
  duration_ms BIGINT NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  idle_ms BIGINT NOT NULL DEFAULT 0 CHECK (idle_ms >= 0),
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT verified OR classification = 'PRODUCTIVE')
);

CREATE INDEX IF NOT EXISTS idx_study_activity_user_started ON public.study_activity_records(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_study_activity_user_video ON public.study_activity_records(user_id, video_id) WHERE video_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.study_activity_rules (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  grace_period_sec INTEGER NOT NULL DEFAULT 10 CHECK (grace_period_sec BETWEEN 0 AND 300),
  idle_timeout_sec INTEGER NOT NULL DEFAULT 120 CHECK (idle_timeout_sec BETWEEN 15 AND 3600),
  auto_pause BOOLEAN NOT NULL DEFAULT true,
  confirm_resume BOOLEAN NOT NULL DEFAULT true,
  mode TEXT NOT NULL DEFAULT 'strict' CHECK (mode IN ('strict', 'flexible')),
  updated_at_ms BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'study_sources',
    'approved_videos',
    'study_activity_records',
    'study_activity_rules'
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

    EXECUTE format('DROP TRIGGER IF EXISTS on_%1$s_updated ON public.%1$I', tbl);
    EXECUTE format('CREATE TRIGGER on_%1$s_updated BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', tbl);
  END LOOP;
END $$;
