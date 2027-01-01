import type { StatusControl } from "@/components/dashboard/change-status";
import { formatPaise } from "@/lib/money";
import { merchantStatus, possibleSteps } from "@/lib/orders/states";
import { isOnline } from "@/lib/payments/attempts";
import { hasStorePermission, type StoreRoleType } from "@/lib/rbac";
import { TRACKED_PROVIDERS } from "@/lib/shipping/tracking";

type Row = {
  id: string; orderNumber: string; status: string; paymentStatus: string; fulfillmentStatus: string; paymentMethod: string; fulfilmentType: string; processingAt: Date | null; totalInPaise: number;
  shipments: { status: string; direction: string; provider: string }[];
};

/** What this person may choose for this order. */
export function statusControl(order: Row, role: StoreRoleType): StatusControl {
  const steps = possibleSteps(order, order.shipments, TRACKED_PROVIDERS).filter((s) => hasStorePermission(role, s === "CANCELLED" ? "ORDERS_CANCEL_REFUND" : "ORDERS_FULFILL"));
  return {
    orderId: order.id, orderNumber: order.orderNumber, current: merchantStatus(order), steps, pickup: order.fulfilmentType === "PICKUP",
    cash: order.paymentStatus === "COD_PENDING" ? formatPaise(order.totalInPaise) : null, refundable: isOnline(order.paymentMethod) && ["PAID", "PARTIALLY_REFUNDED"].includes(order.paymentStatus),
  };
}
