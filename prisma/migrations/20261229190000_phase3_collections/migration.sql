-- ADR-017: rules get one fixed shape, and every store gets its two system collections.
UPDATE "Collection" SET "rules" = jsonb_build_object('match', 'ALL', 'conditions',
  (CASE WHEN "rules" ? 'maxPriceInPaise' THEN jsonb_build_array(jsonb_build_object('field', 'price', 'op', 'lte', 'value', "rules" -> 'maxPriceInPaise')) ELSE '[]'::jsonb END)
  || (CASE WHEN "rules" ? 'minPriceInPaise' THEN jsonb_build_array(jsonb_build_object('field', 'price', 'op', 'gte', 'value', "rules" -> 'minPriceInPaise')) ELSE '[]'::jsonb END)
  || (CASE WHEN "rules" ? 'categoryId' THEN jsonb_build_array(jsonb_build_object('field', 'category', 'op', 'is', 'value', "rules" -> 'categoryId')) ELSE '[]'::jsonb END)
  || (CASE WHEN "rules" -> 'inStockOnly' = 'true'::jsonb THEN jsonb_build_array(jsonb_build_object('field', 'inStock', 'op', 'is', 'value', true)) ELSE '[]'::jsonb END))
WHERE "type" = 'SMART' AND jsonb_typeof("rules") = 'object' AND NOT "rules" ? 'conditions';

INSERT INTO "Collection" ("id", "storeId", "name", "slug", "type", "rules", "sortMode", "isSystem", "isActive", "updatedAt")
SELECT 'sys_' || md5(s."id" || c.slug), s."id", c.name, c.slug, 'SMART', c.rules::jsonb, c.sort, true, true, NOW()
FROM "Store" s CROSS JOIN (VALUES
  ('New arrivals', 'new-arrivals', '{"match":"ALL","conditions":[{"field":"createdWithinDays","op":"lte","value":30}]}', 'NEWEST'),
  ('Best sellers', 'best-sellers', '{"match":"ALL","conditions":[{"field":"unitsSold","op":"gte","value":1}]}', 'BEST_SELLING')
) AS c(name, slug, rules, sort)
-- A collection the merchant already made under this address keeps its products and becomes the system one.
ON CONFLICT ("storeId", "slug") DO UPDATE SET "isSystem" = true;

-- Tags are compared without capitals.
UPDATE "Product" SET "tags" = ARRAY(SELECT DISTINCT lower(btrim(t)) FROM unnest("tags") AS t WHERE btrim(t) <> '') WHERE cardinality("tags") > 0;
