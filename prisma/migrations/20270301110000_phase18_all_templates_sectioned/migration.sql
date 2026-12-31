-- A dish that is finished for today comes back by itself.
ALTER TABLE "Product" ADD COLUMN "soldOutUntil" TIMESTAMP(3);

-- All templates are made of sections now; the words on the template cards follow.
UPDATE "Template" SET "kind" = 'SECTIONED' WHERE "key" IN ('classic', 'minimal', 'bold', 'food', 'electronics');
UPDATE "Template" SET "description" = 'A shop with many departments: search first, offers, budgets and filters, everything where shoppers expect it.' WHERE "key" = 'classic';
UPDATE "Template" SET "description" = 'Few things, shown well: large photos, plenty of space and words that tell the story of an object.' WHERE "key" = 'minimal';
UPDATE "Template" SET "description" = 'Posters, very large words and launches with a countdown, for streetwear, sport and loud brands.' WHERE "key" = 'bold';
UPDATE "Template" SET "description" = 'A menu to order from: extras with prices, veg marks, opening hours, delivery and pickup.' WHERE "key" = 'food';
UPDATE "Template" SET "description" = 'Facts first: specifications, filters by them, a comparison side by side, brands and warranty.' WHERE "key" = 'electronics';
