-- CreateIndex
CREATE INDEX "AnalyticsEvent_storeId_createdAt_idx" ON "AnalyticsEvent"("storeId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Order_storeId_placedAt_idx" ON "Order"("storeId", "placedAt" DESC);

-- CreateIndex
CREATE INDEX "Refund_storeId_processedAt_idx" ON "Refund"("storeId", "processedAt");

