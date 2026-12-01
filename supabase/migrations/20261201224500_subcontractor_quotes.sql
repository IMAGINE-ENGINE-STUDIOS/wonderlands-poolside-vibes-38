-- Subcontractor quotes (Command Center) — founder addition 2026-12-01.
-- Every quote a subcontractor sends for a project area, by email, text,
-- the platform, Yelp or Facebook, is recorded on their registry profile
-- (public.subcontractor_contacts) with the project, the area, the
-- amount, the date received and the channel it came through. Quotes
-- carry the project association so a project's quotes can be read per
-- project from the registry. Admin-only, same RLS pattern as the
-- contacts table (is_main_admin()).
-- Run once in the Supabase dashboard SQL editor for project
-- bwngxlbnavnhbtahyzbf (or through the Management API SQL endpoint).

CREATE TABLE IF NOT EXISTS public.subcontractor_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid NOT NULL REFERENCES public.subcontractor_contacts(id) ON DELETE CASCADE,
  project_id uuid,
  project_name text,
  area text,
  amount numeric(12,2),
  received_at date NOT NULL DEFAULT CURRENT_DATE,
  channel text NOT NULL DEFAULT 'email'
    CHECK (channel IN ('email','text','platform','yelp','facebook','other')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subcontractor_quotes_contact_idx ON public.subcontractor_quotes(contact_id);
CREATE INDEX IF NOT EXISTS subcontractor_quotes_project_idx ON public.subcontractor_quotes(project_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subcontractor_quotes TO authenticated;
GRANT ALL ON public.subcontractor_quotes TO service_role;
ALTER TABLE public.subcontractor_quotes ENABLE ROW LEVEL SECURITY;
DO $do$ BEGIN
  CREATE POLICY "subcontractor_quotes admin rw" ON public.subcontractor_quotes FOR ALL TO authenticated
    USING (public.is_main_admin())
    WITH CHECK (public.is_main_admin());
EXCEPTION WHEN duplicate_object THEN NULL; END $do$;
DROP TRIGGER IF EXISTS update_subcontractor_quotes_updated_at ON public.subcontractor_quotes;
CREATE TRIGGER update_subcontractor_quotes_updated_at BEFORE UPDATE ON public.subcontractor_quotes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
