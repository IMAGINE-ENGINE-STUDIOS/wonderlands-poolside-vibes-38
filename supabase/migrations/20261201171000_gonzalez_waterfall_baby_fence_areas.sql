-- González procurement project, two new areas (founder orders, 2026-12-01)
-- The founder ordered the waterfall and the baby fence added to the list
-- of trades on the procurement platform for project
-- a5d6bdf0-4fe7-43aa-9374-e12dc032f094, "Astoria 14 - Gonzales Family",
-- 5425 Foley Sq, Port Richey, FL 34652. The waterfall was named in the
-- project description from the start (raised feature on the north edge
-- of the pool, 23 feet 3 inches long by 3 feet wide, half round spill
-- basin) and the baby fence is the pool safety barrier shown on the
-- revised plan. Each new area follows the exact pattern of the seven
-- areas loaded by 20261117210000: one phase item in the existing
-- "Procurement Areas" phase plus one open procurement listing, same
-- location and start date, and every quote must include site cleaning
-- and dumping. The waterfall render from the client gallery folder
-- "Roberto Final" (FINAL.jpg, top view of the pool with the waterfall
-- on its north edge) is attached to the new Waterfall item as well, so
-- the render shows inside its own area; it stays attached to the
-- Fiberglass Pool Installation item too. The project level listing
-- description is corrected from seven areas to nine. Idempotent: each
-- insert is guarded on the area not existing yet. The other record,
-- 46630e63-7756-4ff1-bb0c-ec9506c4b407, is NOT touched.
-- NOTE: migrations in this repo do not apply themselves. Run this file
-- once in the Supabase dashboard SQL editor for project
-- bwngxlbnavnhbtahyzbf (or through the Management API SQL endpoint).

DO $$
DECLARE
  v_project_id uuid := 'a5d6bdf0-4fe7-43aa-9374-e12dc032f094';
  v_phase_id uuid;
  v_item_id uuid;
  rec record;
BEGIN
  SELECT id INTO v_phase_id
  FROM public.project_phases
  WHERE project_id = v_project_id AND phase_name = 'Procurement Areas';

  IF v_phase_id IS NULL THEN
    RAISE NOTICE 'Gonzalez areas: Procurement Areas phase not found for project %, nothing loaded', v_project_id;
    RETURN;
  END IF;

  FOR rec IN
    SELECT * FROM (VALUES
      (7, 'Waterfall Construction',
       'Construction of the raised waterfall feature on the north edge of the pool, 23 feet 3 inches long by 3 feet wide, with a half round spill basin into the pool, as shown on the site plan. Your quote must include site cleaning and dumping in its price, including hauling off and disposing of all dirt and debris from your area.'),
      (8, 'Baby Fence Installation',
       'Installation of a removable mesh pool safety fence, the pool safety barrier shown on the site plan, around the pool area at 5425 Foley Sq, Port Richey, FL 34652. The fence must meet the Florida pool barrier requirements. Your quote must include site cleaning and dumping in its price, including hauling off and disposing of all debris from your area.')
    ) AS t(item_order, item_name, item_description)
    ORDER BY t.item_order
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.phase_items
      WHERE phase_id = v_phase_id AND item_name = rec.item_name
    ) THEN
      RAISE NOTICE 'Gonzalez areas: % already exists, skipped', rec.item_name;
      CONTINUE;
    END IF;

    INSERT INTO public.phase_items (phase_id, item_name, item_order, notes)
    VALUES (v_phase_id, rec.item_name, rec.item_order, rec.item_description)
    RETURNING id INTO v_item_id;

    INSERT INTO public.procurement_listings
      (project_id, phase_item_id, title, description, location, start_date, status)
    VALUES
      (v_project_id, v_item_id, rec.item_name, rec.item_description,
       '5425 Foley Sq, Port Richey, FL 34652', DATE '2026-12-01', 'open');

    RAISE NOTICE 'Gonzalez areas: added %', rec.item_name;
  END LOOP;

  -- Attach the waterfall render to the new Waterfall Construction item.
  SELECT id INTO v_item_id
  FROM public.phase_items
  WHERE phase_id = v_phase_id AND item_name = 'Waterfall Construction';

  IF v_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.item_documents d
    WHERE d.item_id = v_item_id
      AND d.file_url = 'https://bwngxlbnavnhbtahyzbf.supabase.co/storage/v1/object/public/gallery-files/fe501d72-be54-4b45-9bed-17fbbce46996/1779908474870-t0ruxyryyn.jpg'
  ) THEN
    INSERT INTO public.item_documents (item_id, file_name, file_url, file_type)
    VALUES (v_item_id, 'FINAL.jpg',
      'https://bwngxlbnavnhbtahyzbf.supabase.co/storage/v1/object/public/gallery-files/fe501d72-be54-4b45-9bed-17fbbce46996/1779908474870-t0ruxyryyn.jpg',
      'image/jpeg');
  END IF;

  -- Keep the project level description true: seven areas become nine.
  UPDATE public.procurement_listings
  SET description = replace(description, 'divided into seven areas', 'divided into nine areas')
  WHERE project_id = v_project_id
    AND phase_item_id IS NULL
    AND description LIKE '%divided into seven areas%';

  RAISE NOTICE 'Gonzalez areas: done for project %', v_project_id;
END $$;
