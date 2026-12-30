-- AlterTable
ALTER TABLE "ShipmentEvent" ADD COLUMN     "providerStatusCode" TEXT;

-- Exact repeats from before would block the unique key; one of each stays.
DELETE FROM "ShipmentEvent" a USING "ShipmentEvent" b
WHERE a.id > b.id AND a."shipmentId" = b."shipmentId" AND a.status = b.status AND a."occurredAt" = b."occurredAt";

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentEvent_shipmentId_status_occurredAt_key" ON "ShipmentEvent"("shipmentId", "status", "occurredAt");
