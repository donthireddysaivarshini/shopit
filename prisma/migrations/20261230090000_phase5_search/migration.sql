-- Search with small spelling mistakes (SF-SRCH-02), and the sorts of listing pages (schema document §7).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "Product_name_trgm_idx" ON "Product" USING GIN (lower("name") gin_trgm_ops);
CREATE INDEX "Product_tags_idx" ON "Product" USING GIN ("tags");
