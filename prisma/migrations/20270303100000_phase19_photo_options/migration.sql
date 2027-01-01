-- A photo can belong to several choices at once, for example "Feeding" and "Red". Only additions.
CREATE TABLE "ProductMediaOption" (
    "productMediaId" TEXT NOT NULL,
    "optionValueId" TEXT NOT NULL,

    CONSTRAINT "ProductMediaOption_pkey" PRIMARY KEY ("productMediaId","optionValueId")
);

CREATE INDEX "ProductMediaOption_optionValueId_idx" ON "ProductMediaOption"("optionValueId");

ALTER TABLE "ProductMediaOption" ADD CONSTRAINT "ProductMediaOption_productMediaId_fkey" FOREIGN KEY ("productMediaId") REFERENCES "ProductMedia"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductMediaOption" ADD CONSTRAINT "ProductMediaOption_optionValueId_fkey" FOREIGN KEY ("optionValueId") REFERENCES "ProductOptionValue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The links photos have today.
INSERT INTO "ProductMediaOption" ("productMediaId", "optionValueId")
SELECT "id", "optionValueId" FROM "ProductMedia" WHERE "optionValueId" IS NOT NULL;
