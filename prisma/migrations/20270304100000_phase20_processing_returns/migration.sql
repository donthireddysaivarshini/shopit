-- Processing milestone, products that cannot be returned, the terms of an order, and reports of damaged
-- or wrong items. Only additions.
ALTER TABLE "Order" ADD COLUMN "processingAt" TIMESTAMP(3),
ADD COLUMN "returnConditions" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "returnTerms" JSONB;
ALTER TABLE "Product" ADD COLUMN "isReturnable" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "ProblemReport" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "customerId" TEXT,
    "kind" TEXT NOT NULL,
    "note" TEXT,
    "photos" JSONB,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "merchantNote" TEXT,
    "handledByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "ProblemReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProblemReportItem" (
    "reportId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "ProblemReportItem_pkey" PRIMARY KEY ("reportId","orderItemId")
);

CREATE INDEX "ProblemReport_storeId_status_createdAt_idx" ON "ProblemReport"("storeId", "status", "createdAt" DESC);
CREATE INDEX "ProblemReport_orderId_idx" ON "ProblemReport"("orderId");

ALTER TABLE "ProblemReport" ADD CONSTRAINT "ProblemReport_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProblemReport" ADD CONSTRAINT "ProblemReport_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProblemReportItem" ADD CONSTRAINT "ProblemReportItem_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ProblemReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProblemReportItem" ADD CONSTRAINT "ProblemReportItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
