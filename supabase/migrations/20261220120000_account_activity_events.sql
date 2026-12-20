-- Account activity events (Command Center) — founder order 2026-12-20.
-- Every signed-in account's activity on wonderlandsworld.com: page views
-- (URL, title, seconds on page), clicks (element label, destination URL),
-- session start/end and key actions (profile completed, bid sent, message
-- sent, checkout opened, ...). Written by the client tracker
-- (src/lib/accountTracking.ts), read only in the Command Center
-- "Account Activity" section (src/components/admin/AccountActivityPanel.tsx).
-- Labels and URLs only — the tracker never captures form contents,
-- passwords or payment data.
-- RLS: a signed-in user can INSERT only their own events; reads are
-- gated on public.is_main_admin() like the other Command Center tables.
-- company_id defaults to public.current_company_id() (the signed-in
-- user's company, platform company as fallback) per the repo pattern.
-- Run once in the Supabase dashboard SQL editor for project
-- bwngxlbnavnhbtahyzbf (or through the Management API SQL endpoint).
-- NOTE: this project has NO GitHub integration — pushing this file does
-- NOT create the table. The SQL above must be run live for tracking
-- to start.

CREATE TABLE IF NOT EXISTS public.account_activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id uuid DEFAULT public.current_company_id() REFERENCES public.companies(id) ON DELETE SET NULL,
  session_id text NOT NULL,
  event_type text NOT NULL
    CHECK (event_type IN ('page_view','click','session_start','session_end','action')),
  page_url text,
  target_url text,
  element_label text,
  duration_seconds integer,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_activity_events_user_idx
  ON public.account_activity_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS account_activity_events_company_idx
  ON public.account_activity_events(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS account_activity_events_session_idx
  ON public.account_activity_events(session_id);
GRANT INSERT, SELECT ON public.account_activity_events TO authenticated;
GRANT ALL ON public.account_activity_events TO service_role;
ALTER TABLE public.account_activity_events ENABLE ROW LEVEL SECURITY;
DO $do$ BEGIN
  CREATE POLICY "account_activity_events insert own" ON public.account_activity_events
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
EXCEPTION WHEN duplicate_object THEN NULL; END $do$;
DO $do$ BEGIN
  CREATE POLICY "account_activity_events admin read" ON public.account_activity_events
    FOR SELECT TO authenticated
    USING (public.is_main_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $do$;
