-- Customer files inside the customer dashboard (founder order, 2026-12-09):
-- the customer files page and the customer dashboard become one surface.
-- Project tracking already lives at /account; this adds the one data
-- hook that lets the same dashboard show the customer their own gallery
-- folder next to their quotes, orders and invoices.
--
-- The folder access rule (founder, 2026-11-14) is preserved exactly:
-- a customer opens ONLY their own folder, and only through its share
-- token, read through the token scoped get_shared_gallery RPC. This
-- function never lists folders and never returns a folder list. It
-- resolves the signed in customer's profile name against root gallery
-- folder names with the same matching the app uses for folder
-- contract links (normalized exact match, then a unique containment
-- match) and returns the share token only when exactly one folder
-- matches. Any doubt (no profile name, several matches) returns NULL
-- and the dashboard shows its empty state.

CREATE OR REPLACE FUNCTION public.gallery_norm_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
           regexp_replace(
             regexp_replace(lower(btrim(coalesce(p_name, ''))), '\s+', ' ', 'g'),
             '^(mr|mrs|ms|miss|dr)\.?\s+', ''),
           '\.$', '');
$$;

CREATE OR REPLACE FUNCTION public.get_my_gallery_token()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
  v_token text;
  v_matches integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT public.gallery_norm_name(concat_ws(' ', p.first_name, p.last_name))
    INTO v_norm
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF v_norm IS NULL OR length(v_norm) < 3 THEN
    RETURN NULL;
  END IF;

  -- Exact match on the normalized folder name.
  SELECT count(*), min(f.share_token)
    INTO v_matches, v_token
  FROM public.gallery_folders f
  WHERE f.is_active = true
    AND f.parent_folder_id IS NULL
    AND public.gallery_norm_name(f.name) = v_norm;

  IF v_matches = 1 THEN
    RETURN v_token;
  END IF;
  IF v_matches > 1 THEN
    RETURN NULL;
  END IF;

  -- Unique containment match only (for example folder "Mr. Saleh" vs
  -- the profile name "Saleh Barakat"). Never a guess between several
  -- candidates.
  SELECT count(*), min(f.share_token)
    INTO v_matches, v_token
  FROM public.gallery_folders f
  WHERE f.is_active = true
    AND f.parent_folder_id IS NULL
    AND length(public.gallery_norm_name(f.name)) >= 3
    AND (position(v_norm IN public.gallery_norm_name(f.name)) > 0
         OR position(public.gallery_norm_name(f.name) IN v_norm) > 0);

  IF v_matches = 1 THEN
    RETURN v_token;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_gallery_token() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_gallery_token() TO authenticated;
