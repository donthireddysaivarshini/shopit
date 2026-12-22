"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { restockCancelledOrderTx } from "@/lib/inventory";

export async function updateOrderStatusAction(
  storeId: string,
  orderId: string,
  status: "FULFILLED" | "CANCELLED"
): Promise<void> {
  const permission = status === "CANCELLED" ? "ORDERS_CANCEL_REFUND" : "ORDERS_FULFILL";
  const { user } = await requireStorePermission(storeId, permission);

  const transitioned = await prisma.$transaction(async (tx) => {
    const claimed = await tx.order.updateMany({
      where: { id: orderId, storeId, status: "PAID" },
      data: { status },
    });
    if (claimed.count === 0) return null;

    if (status === "CANCELLED") {
      await restockCancelledOrderTx(tx, orderId);
    }

    return tx.order.findUnique({ where: { id: orderId }, select: { orderNumber: true } });
  });

  if (!transitioned) return;

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: status === "FULFILLED" ? "ORDER_FULFILLED" : "ORDER_CANCELLED",
    entityType: "Order",
    entityId: orderId,
    metadata: { orderNumber: transitioned.orderNumber, restocked: status === "CANCELLED" },
  });

  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
}
