-- Chosen plan on companies (Command Center) — founder order 2026-12-20.
-- The registration wiring (gate dc8e386) records the plan a visitor built
-- on /memberships in the account's auth user metadata at signup
-- (chosen_plan_licenses, chosen_plan_bidding, written by
-- supabase.auth.signUp options.data — see src/lib/chosenPlan.ts and
-- src/components/AuthPage.tsx). Nothing surfaces it. This step lifts the
-- plan onto the company record so the Command Center "Chosen Plans"
-- section (src/components/admin/ChosenPlansPanel.tsx) can read it with
-- the company data it already loads:
--   1. Three plan columns on public.companies.
--   2. handle_new_user copies the plan onto the company it creates for
--      a business signup (function body otherwise verbatim from the
--      newest migration that defines it, 20261004221704).
--   3. A backfill lifts the plan for companies whose owner already
--      signed up with one recorded in their auth metadata.
-- Display only: nothing in this step bills or charges from the plan.
-- Reads need no new grants or policies: companies already grants SELECT
-- to authenticated, and the Command Center reads under the standing
-- "Platform admins manage companies" policy (public.is_main_admin()).
-- IDEMPOTENT: safe to run more than once. The column adds are guarded,
-- the function replace is by definition, and the backfill only touches
-- companies whose plan has not been recorded yet.
-- Run once in the Supabase dashboard SQL editor for project
-- bwngxlbnavnhbtahyzbf (or through the Management API SQL endpoint).
-- NOTE: this project has NO GitHub integration — pushing this file does
-- NOT change the database. The SQL must be run live for plans to show.

-- 1. Plan columns on the company record.
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS chosen_plan_licenses integer,
  ADD COLUMN IF NOT EXISTS chosen_plan_bidding boolean,
  ADD COLUMN IF NOT EXISTS chosen_plan_recorded_at timestamptz;

COMMENT ON COLUMN public.companies.chosen_plan_licenses IS
  'Licenses in the plan the company picked on /memberships when they signed up. Null when no plan was chosen.';
COMMENT ON COLUMN public.companies.chosen_plan_bidding IS
  'Whether the chosen plan includes procurement bidding. Null when no plan was chosen.';
COMMENT ON COLUMN public.companies.chosen_plan_recorded_at IS
  'When the chosen plan was recorded (the signup moment). Null when no plan was chosen.';

-- 2. handle_new_user: copy the plan onto the company a business signup
--    creates. Body verbatim from 20261004221704 except the two plan
--    declarations and the plan columns in the company INSERT.
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _raw text := lower(coalesce(NEW.raw_user_meta_data ->> 'role', 'consumer'));
  _type text := lower(coalesce(NEW.raw_user_meta_data ->> 'account_type', ''));
  _role public.user_role;
  _cid uuid;
  _trades text[];
  _plan_licenses integer := CASE
    WHEN (NEW.raw_user_meta_data ->> 'chosen_plan_licenses') ~ '^[0-9]+$'
    THEN (NEW.raw_user_meta_data ->> 'chosen_plan_licenses')::integer END;
  _plan_bidding boolean := CASE
    WHEN (NEW.raw_user_meta_data ->> 'chosen_plan_bidding') IN ('true', 'false')
    THEN (NEW.raw_user_meta_data ->> 'chosen_plan_bidding')::boolean END;
BEGIN
  IF _type = 'business' THEN _raw := 'supplier'; END IF;
  _role := CASE
    WHEN _raw = 'sales_rep' THEN 'sales_rep'::public.user_role
    WHEN _raw IN ('supplier','installer','contractor','business') THEN 'supplier'::public.user_role
    ELSE 'consumer'::public.user_role END;

  INSERT INTO public.profiles (id, email, first_name, last_name, role, company_name)
  VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data ->> 'first_name', NEW.raw_user_meta_data ->> 'last_name', _role, NEW.raw_user_meta_data ->> 'company_name')
  ON CONFLICT (id) DO NOTHING;

  IF _role = 'supplier' THEN
    BEGIN
      SELECT coalesce(array_agg(x), '{}') INTO _trades
      FROM jsonb_array_elements_text(coalesce(NEW.raw_user_meta_data -> 'trades', '[]'::jsonb)) x;
      INSERT INTO public.companies (name, trades, phone, email, city, state, license_number, team_size, created_by,
                                    chosen_plan_licenses, chosen_plan_bidding, chosen_plan_recorded_at)
      VALUES (coalesce(nullif(NEW.raw_user_meta_data ->> 'company_name',''), split_part(NEW.email,'@',1) || ' Company'),
              _trades, NEW.raw_user_meta_data ->> 'phone', lower(NEW.email),
              NEW.raw_user_meta_data ->> 'city', NEW.raw_user_meta_data ->> 'state',
              NEW.raw_user_meta_data ->> 'license_number', NEW.raw_user_meta_data ->> 'team_size', NEW.id,
              _plan_licenses, _plan_bidding,
              CASE WHEN _plan_licenses IS NOT NULL OR _plan_bidding IS NOT NULL THEN now() END)
      RETURNING id INTO _cid;
      INSERT INTO public.company_members (company_id, user_id, role) VALUES (_cid, NEW.id, 'owner');
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'company creation failed for %: %', NEW.email, SQLERRM;
    END;
  ELSIF _role = 'sales_rep' THEN
    INSERT INTO public.company_members (company_id, user_id, role)
    VALUES (public.platform_company_id(), NEW.id, 'sales') ON CONFLICT DO NOTHING;
  END IF;

  IF _role = 'consumer' AND NEW.email IS NOT NULL THEN
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM public.clients WHERE lower(email) = lower(NEW.email)) THEN
        INSERT INTO public.clients (first_name, last_name, email, phone, status, source, assigned_sales_rep_id, company_id)
        VALUES (
          coalesce(nullif(NEW.raw_user_meta_data ->> 'first_name',''), split_part(NEW.email,'@',1)),
          coalesce(NEW.raw_user_meta_data ->> 'last_name',''),
          lower(NEW.email), NEW.raw_user_meta_data ->> 'phone', 'new', 'website_registration',
          (SELECT id FROM public.profiles WHERE id = '5e64621c-83c4-48c8-a3b0-dd317d7e7336'),
          public.platform_company_id());
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'client sync failed for %: %', NEW.email, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;

-- 3. Backfill: companies whose owner signed up with a plan before this
--    step ran. The owner is the company_members row with role 'owner'
--    whose user also created the company (companies.created_by, set by
--    handle_new_user). The recorded date is the owner's signup date
--    (auth.users.created_at), the moment the plan was recorded. Values
--    are lifted with the same guards the trigger uses, so a malformed
--    metadata value can never fail the run; it simply stays unrecorded.
UPDATE public.companies c
SET chosen_plan_licenses = CASE
      WHEN (u.raw_user_meta_data ->> 'chosen_plan_licenses') ~ '^[0-9]+$'
      THEN (u.raw_user_meta_data ->> 'chosen_plan_licenses')::integer END,
    chosen_plan_bidding = CASE
      WHEN (u.raw_user_meta_data ->> 'chosen_plan_bidding') IN ('true', 'false')
      THEN (u.raw_user_meta_data ->> 'chosen_plan_bidding')::boolean END,
    chosen_plan_recorded_at = u.created_at
FROM public.company_members m
JOIN auth.users u ON u.id = m.user_id
WHERE m.company_id = c.id
  AND m.role = 'owner'
  AND c.created_by = u.id
  AND c.chosen_plan_recorded_at IS NULL
  AND (u.raw_user_meta_data ? 'chosen_plan_licenses'
       OR u.raw_user_meta_data ? 'chosen_plan_bidding');
