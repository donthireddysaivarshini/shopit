-- DropIndex
DROP INDEX "CreditNote_creditNoteNumber_key";

-- DropIndex
DROP INDEX "Invoice_invoiceNumber_key";

-- AlterTable
ALTER TABLE "CreditNote" ADD COLUMN     "refundId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledBy" TEXT,
ADD COLUMN     "fulfillmentStatus" TEXT NOT NULL DEFAULT 'UNFULFILLED',
ADD COLUMN     "paidAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OrderEvent" ADD COLUMN     "actorType" TEXT NOT NULL DEFAULT 'SYSTEM',
ADD COLUMN     "isCustomerVisible" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "fulfilledQuantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "refundedInPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "returnedQuantity" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "returnRequestId" TEXT;

-- AlterTable
ALTER TABLE "ReturnRequest" ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "photos" JSONB,
ADD COLUMN     "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "resolution" TEXT NOT NULL DEFAULT 'REFUND',
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "type" TEXT NOT NULL DEFAULT 'RETURN';

-- AlterTable
ALTER TABLE "Shipment" ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "direction" TEXT NOT NULL DEFAULT 'FORWARD',
ADD COLUMN     "shippedAt" TIMESTAMP(3),
ADD COLUMN     "trackingUrl" TEXT,
ALTER COLUMN "status" SET DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE "ShipmentItem" (
    "shipmentId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "ShipmentItem_pkey" PRIMARY KEY ("shipmentId","orderItemId")
);

-- CreateIndex
CREATE INDEX "ShipmentItem_orderItemId_idx" ON "ShipmentItem"("orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_refundId_key" ON "CreditNote"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_storeId_creditNoteNumber_key" ON "CreditNote"("storeId", "creditNoteNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_storeId_invoiceNumber_key" ON "Invoice"("storeId", "invoiceNumber");

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentItem" ADD CONSTRAINT "ShipmentItem_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentItem" ADD CONSTRAINT "ShipmentItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Existing data (PAYMENT_AND_ORDER_WORKFLOWS §2.7)

-- Retired: REFUNDED becomes where the goods really are.
UPDATE "Order" o SET status = (CASE
  WHEN EXISTS (SELECT 1 FROM "OrderEvent" e WHERE e."orderId" = o.id AND e."toStatus" = 'RETURNED') THEN 'RETURNED'
  WHEN EXISTS (SELECT 1 FROM "OrderEvent" e WHERE e."orderId" = o.id AND e."toStatus" IN ('SHIPPED', 'FULFILLED', 'DELIVERED'))
    OR EXISTS (SELECT 1 FROM "Shipment" s WHERE s."orderId" = o.id AND s.status = 'DELIVERED') THEN 'DELIVERED'
  ELSE 'CANCELLED' END)::"OrderStatus"
WHERE o.status = 'REFUNDED';
-- Retired: FULFILLED was the old "mark fulfilled" button.
UPDATE "Order" SET status = 'SHIPPED' WHERE status = 'FULFILLED';
-- PAID now only means: paid, but some stock is missing.
UPDATE "Order" o SET status = 'CONFIRMED'
WHERE o.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM "OrderEvent" e WHERE e."orderId" = o.id AND e.type = 'STOCK_SHORTFALL');

UPDATE "Shipment" SET status = 'BOOKED' WHERE status = 'MANIFESTED';
UPDATE "Shipment" SET status = 'RTO_INITIATED' WHERE status = 'RTO';

-- Orders that were moved by button have no parcel yet; the parcels are the record from now on.
INSERT INTO "Shipment" ("id", "storeId", "orderId", "provider", "awbNumber", "courierName", "status", "codAmountInPaise", "createdAt", "updatedAt")
SELECT 'shp_' || o.id, o."storeId", o.id, 'SELF_SHIP', COALESCE(o."trackingNumber", ''), COALESCE(o."courierName", 'Own delivery'), 'BOOKED',
  CASE WHEN o."paymentMethod" = 'COD' THEN o."totalInPaise" ELSE 0 END, o."updatedAt", o."updatedAt"
FROM "Order" o
WHERE o.status IN ('READY_TO_SHIP', 'SHIPPED', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED')
  AND NOT EXISTS (SELECT 1 FROM "Shipment" s WHERE s."orderId" = o.id AND s.status <> 'CANCELLED');

UPDATE "Shipment" s SET status = 'DELIVERED' FROM "Order" o
WHERE o.id = s."orderId" AND o.status IN ('DELIVERED', 'RETURN_REQUESTED', 'RETURNED') AND s.status NOT IN ('CANCELLED', 'DELIVERED');
UPDATE "Shipment" s SET status = 'PICKED_UP' FROM "Order" o
WHERE o.id = s."orderId" AND o.status = 'SHIPPED' AND s.status = 'BOOKED';
UPDATE "Shipment" SET "shippedAt" = "createdAt" WHERE status NOT IN ('PENDING', 'BOOKED', 'CANCELLED');
UPDATE "Shipment" s SET "deliveredAt" = COALESCE((SELECT MIN(e."createdAt") FROM "OrderEvent" e WHERE e."orderId" = s."orderId" AND e."toStatus" = 'DELIVERED'), s."updatedAt")
WHERE s.status = 'DELIVERED';

INSERT INTO "ShipmentItem" ("shipmentId", "orderItemId", "quantity")
SELECT s.id, i.id, i.quantity FROM "Shipment" s JOIN "OrderItem" i ON i."orderId" = s."orderId";

UPDATE "OrderItem" i SET "fulfilledQuantity" = i.quantity
WHERE EXISTS (SELECT 1 FROM "Shipment" s WHERE s."orderId" = i."orderId" AND s.status <> 'CANCELLED');
UPDATE "OrderItem" i SET "returnedQuantity" = i.quantity FROM "Order" o WHERE o.id = i."orderId" AND o.status = 'RETURNED';

UPDATE "Order" o SET "fulfillmentStatus" = CASE
  WHEN o.status = 'RETURNED' THEN 'RETURNED'
  WHEN o.status IN ('DELIVERED', 'RETURN_REQUESTED') THEN 'DELIVERED'
  WHEN EXISTS (SELECT 1 FROM "Shipment" s WHERE s."orderId" = o.id AND s.status = 'RTO_INITIATED') THEN 'RTO'
  WHEN o.status = 'SHIPPED' THEN 'IN_TRANSIT'
  WHEN o.status = 'READY_TO_SHIP' THEN 'FULFILLED'
  ELSE 'UNFULFILLED' END;

UPDATE "Order" o SET "paidAt" = p.at FROM (SELECT "orderId", MIN("capturedAt") AS at FROM "Payment" WHERE status = 'SUCCESS' AND NOT "isSurplus" GROUP BY 1) p
WHERE p."orderId" = o.id;
UPDATE "Order" o SET "cancelledAt" = COALESCE((SELECT MAX(e."createdAt") FROM "OrderEvent" e WHERE e."orderId" = o.id AND e."toStatus" = 'CANCELLED'), o."updatedAt")
WHERE o.status = 'CANCELLED';

UPDATE "OrderEvent" SET "actorType" = 'STAFF' WHERE "actorUserId" IS NOT NULL;
UPDATE "OrderEvent" SET "isCustomerVisible" = true WHERE type IN ('CREATED', 'PAYMENT_CONFIRMED', 'STATUS_CHANGED', 'TRACKING_UPDATED', 'CANCELLED', 'REFUNDED');

UPDATE "ReturnRequest" r SET "requestedAt" = r."createdAt", "customerId" = o."customerId", "resolvedAt" = CASE WHEN r.status IN ('REFUNDED', 'REJECTED') THEN r."updatedAt" END
FROM "Order" o WHERE o.id = r."orderId";
