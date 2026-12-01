-- González procurement areas, description updates (founder, 2026-12-01)
-- Two scope clarifications for project
-- a5d6bdf0-4fe7-43aa-9374-e12dc032f094:
-- 1. Waterfall Construction: the work is concrete construction with
--    finishes (a raised concrete waterfall with a half round spill
--    basin and finished surfaces), not a kit install.
-- 2. Outdoor Shower Installation: the area covers plumbing work plus
--    handyman installation work.
-- Both the procurement listing and its phase item notes carry the area
-- description, so both are updated together. No other area changes.
-- NOTE: migrations in this repo do not apply themselves. Run this file
-- once in the Supabase dashboard SQL editor for project
-- bwngxlbnavnhbtahyzbf (or through the Management API SQL endpoint).

UPDATE public.procurement_listings
SET description = 'Concrete construction of the raised waterfall on the north edge of the pool, 23 feet 3 inches long by 3 feet wide, with a half round spill basin into the pool, as shown on the site plan. The work is built in concrete with finished surfaces, not a kit install. Your quote must include site cleaning and dumping in its price, including hauling off and disposing of all dirt and debris from your area.'
WHERE project_id = 'a5d6bdf0-4fe7-43aa-9374-e12dc032f094'
  AND title = 'Waterfall Construction';

UPDATE public.phase_items
SET notes = 'Concrete construction of the raised waterfall on the north edge of the pool, 23 feet 3 inches long by 3 feet wide, with a half round spill basin into the pool, as shown on the site plan. The work is built in concrete with finished surfaces, not a kit install. Your quote must include site cleaning and dumping in its price, including hauling off and disposing of all dirt and debris from your area.'
WHERE phase_id = '935e8977-2789-4673-94fd-69eb8470eef6'
  AND item_name = 'Waterfall Construction';

UPDATE public.procurement_listings
SET description = 'Installation of one small outdoor shower, 3 feet tall, at the southwest corner of the deck as shown on the site plan. This area covers the plumbing work for the shower plus the handyman installation work to set and finish it. Your quote must include site cleaning and dumping in its price.'
WHERE project_id = 'a5d6bdf0-4fe7-43aa-9374-e12dc032f094'
  AND title = 'Outdoor Shower Installation';

UPDATE public.phase_items
SET notes = 'Installation of one small outdoor shower, 3 feet tall, at the southwest corner of the deck as shown on the site plan. This area covers the plumbing work for the shower plus the handyman installation work to set and finish it. Your quote must include site cleaning and dumping in its price.'
WHERE phase_id = '935e8977-2789-4673-94fd-69eb8470eef6'
  AND item_name = 'Outdoor Shower Installation';
