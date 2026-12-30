"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { addressFields, mobileField, stateCodeOf } from "@/lib/checkout/address";
import { checkItems } from "@/lib/checkout/bag";
import { quoteBag } from "@/lib/checkout/quote";
import { prisma } from "@/lib/db";
import { releaseDiscountTx } from "@/lib/discounts/redemptions";
import { rupeesToPaise } from "@/lib/money";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { isOnline } from "@/lib/payments/attempts";
import { placeOrderTx } from "@/lib/orders/place-order";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import {
  convertReservationsAndDeductStockTx,
  OutOfStockError,
  returnOrderStockTx,
} from "@/lib/inventory";
import {
  canTransitionOrderStatus,
  requiredPermissionForOrderTransition,
  type OrderStatusKey,
} from "@/lib/orders";
import type { OrderStatus } from "@/generated/prisma/client";

export type OrderFormState = { error: string | null; success?: string | null };

export async function updateOrderStatusAction(
  storeId: string,
  orderId: string,
  status: "FULFILLED" | "CANCELLED"
): Promise<void> {
  const permission = status === "CANCELLED" ? "ORDERS_CANCEL_REFUND" : "ORDERS_FULFILL";
  const { user } = await requireStorePermission(storeId, permission);

  const transitioned = await prisma.$transaction(async (tx) => {
    const current = await tx.order.findFirst({ where: { id: orderId, storeId } });
    if (!current) return null;
    if (!canTransitionOrderStatus(current.status, status)) return null;

    const claimed = await tx.order.updateMany({
      where: { id: orderId, storeId, status: current.status },
      data: { status },
    });
    if (claimed.count === 0) return null;

    let didRestock = false;
    if (status === "CANCELLED") {
      const { restockedUnits } = await returnOrderStockTx(tx, { orderId, reason: "ORDER_CANCELLED", actorUserId: user.id });
      await releaseDiscountTx(tx, orderId);
      if (restockedUnits > 0) {
        didRestock = true;
        await tx.orderEvent.create({
          data: {
            orderId,
            storeId,
            type: "INVENTORY_RESTOCKED",
            message: "Inventory automatically restocked on cancellation.",
            actorUserId: user.id,
          },
        });
      }
    }

    await tx.orderEvent.create({
      data: {
        orderId,
        storeId,
        type: status === "CANCELLED" ? "CANCELLED" : "STATUS_CHANGED",
        fromStatus: current.status,
        toStatus: status,
        message: `Order marked ${status.replace(/_/g, " ")}`,
        actorUserId: user.id,
      },
    });

    await refreshPaymentStatusTx(tx, orderId);
    return { orderNumber: current.orderNumber, didRestock };
  }, { maxWait: 15_000, timeout: 30_000 });

  if (!transitioned) return;

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: status === "FULFILLED" ? "ORDER_FULFILLED" : "ORDER_CANCELLED",
    entityType: "Order",
    entityId: orderId,
    metadata: { orderNumber: transitioned.orderNumber, restocked: transitioned.didRestock },
  });

  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/orders/${orderId}`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
}

export async function updateOrderStatusV2Action(
  storeId: string,
  orderId: string,
  nextStatusRaw: string,
  options?: { courierName?: string; trackingNumber?: string; note?: string }
): Promise<{ ok: boolean; error?: string }> {
  const nextStatus = nextStatusRaw.toUpperCase() as OrderStatusKey;
  const permission = requiredPermissionForOrderTransition(nextStatus);

  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, permission);
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }

  const courierName = options?.courierName?.trim() || undefined;
  const trackingNumber = options?.trackingNumber?.trim() || undefined;
  const note = options?.note?.trim() || undefined;

  let outcome: { ok: true; orderNumber: string } | { ok: false; error: string };
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const current = await tx.order.findFirst({ where: { id: orderId, storeId } });
      if (!current) {
        return { ok: false as const, error: "Order not found." };
      }
      if (!canTransitionOrderStatus(current.status, nextStatus)) {
        return {
          ok: false as const,
          error: `Cannot transition order from ${current.status} to ${nextStatus}.`,
        };
      }

      // Money is never confirmed by hand for an online order (PO-REC-02).
      if (current.status === "PENDING_PAYMENT" && nextStatus === "CONFIRMED" && isOnline(current.paymentMethod)) {
        return { ok: false as const, error: "This order is waiting for its online payment. It is confirmed by itself when the payment arrives." };
      }

      const claimed = await tx.order.updateMany({
        where: { id: orderId, storeId, status: current.status },
        data: {
          status: nextStatus as OrderStatus,
          ...(courierName !== undefined ? { courierName } : {}),
          ...(trackingNumber !== undefined ? { trackingNumber } : {}),
        },
      });
      if (claimed.count === 0) {
        return { ok: false as const, error: "Order status changed concurrently. Please refresh." };
      }

      // Confirming an order by hand takes the stock it was holding.
      if (nextStatus === "CONFIRMED") {
        await convertReservationsAndDeductStockTx(tx, orderId);
      }

      if (nextStatus === "CANCELLED") {
        const { restockedUnits } = await returnOrderStockTx(tx, { orderId, reason: "ORDER_CANCELLED", actorUserId: actorId });
        await releaseDiscountTx(tx, orderId);
        if (restockedUnits > 0) {
          await tx.orderEvent.create({
            data: {
              orderId,
              storeId,
              type: "INVENTORY_RESTOCKED",
              message: "Inventory restocked automatically on order cancellation.",
              actorUserId: actorId,
            },
          });
        }
      }

      const messageParts = [`Status changed from ${current.status.replace(/_/g, " ")} to ${nextStatus.replace(/_/g, " ")}`];
      if (courierName || trackingNumber) {
        messageParts.push(`(${[courierName, trackingNumber].filter(Boolean).join(" · ")})`);
      }
      if (note) {
        messageParts.push(`— ${note}`);
      }

      await tx.orderEvent.create({
        data: {
          orderId,
          storeId,
          type: nextStatus === "CANCELLED" ? "CANCELLED" : "STATUS_CHANGED",
          fromStatus: current.status,
          toStatus: nextStatus,
          message: messageParts.join(" "),
          actorUserId: actorId,
          metadata: courierName || trackingNumber ? { courierName, trackingNumber } : undefined,
        },
      });

      // Delivered by the store itself: the cash was taken at the door (§3.1).
      if (nextStatus === "DELIVERED") await tx.payment.updateMany({ where: { orderId, storeId, provider: "COD", status: { not: "SUCCESS" } }, data: { status: "SUCCESS", capturedAt: new Date(), verifiedAt: new Date() } });
      await refreshPaymentStatusTx(tx, orderId);
      return { ok: true as const, orderNumber: current.orderNumber };
    }, { maxWait: 15_000, timeout: 30_000 });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to update order." };
  }

  if (!outcome.ok) return outcome;

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: `ORDER_${nextStatus}`,
    entityType: "Order",
    entityId: orderId,
    metadata: { orderNumber: outcome.orderNumber, courierName, trackingNumber },
  });

  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/orders/${orderId}`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
  return { ok: true };
}

export async function addOrderNoteAction(
  storeId: string,
  orderId: string,
  noteRaw: string
): Promise<{ ok: boolean; error?: string }> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "ORDERS_FULFILL");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }

  const note = noteRaw.trim();
  if (!note) return { ok: false, error: "Note cannot be empty." };
  if (note.length > 500) return { ok: false, error: "Note must be 500 characters or fewer." };

  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, select: { id: true } });
  if (!order) return { ok: false, error: "Order not found." };

  await prisma.orderEvent.create({
    data: {
      orderId,
      storeId,
      type: "NOTE_ADDED",
      message: note,
      actorUserId: actorId,
    },
  });

  revalidatePath(`/dashboard/stores/${storeId}/orders/${orderId}`);
  return { ok: true };
}

const manualOrderSchema = z.object({
  productId: z.string().min(1, "Select a product."),
  variantId: z.string().optional().default(""),
  quantity: z.coerce.number().int().min(1).max(99),
  source: z.enum(["MANUAL", "WHATSAPP"]).default("MANUAL"),
  paymentMethod: z.enum(["COD", "MANUAL", "PHONEPE", "RAZORPAY"]).default("COD"),
  paymentStatus: z.enum(["PENDING", "PAID"]).default("PENDING"),
  customerName: z.string().trim().min(1, "Customer name is required.").max(120),
  customerEmail: z.string().trim().toLowerCase().pipe(z.email("Valid email required.").max(254)),
  customerPhone: mobileField,
  ...addressFields,
  shippingRupees: z.coerce.number().min(0).max(100_000).optional(),
  notes: z.string().trim().max(500).optional().default(""),
});

/** An order taken by phone or WhatsApp: same calculator and same stock rules as the checkout (§9.3). */
export async function createManualOrderAction(storeId: string, _prev: OrderFormState, formData: FormData): Promise<OrderFormState> {
  void _prev;
  let ctx: Awaited<ReturnType<typeof requireStorePermission>>;
  try {
    ctx = await requireStorePermission(storeId, "ORDERS_FULFILL");
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
  const parsed = manualOrderSchema.safeParse(Object.fromEntries([...formData].filter(([, v]) => v !== "")));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check manual order fields." };
  const data = parsed.data;
  const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });

  // Staff may sell a product that is hidden from the storefront and more than a shopper may take, but never a removed variant.
  const bag = await checkItems(store, [{ productId: data.productId, variantId: data.variantId || undefined, quantity: data.quantity }], { forStaff: true });
  if (bag.unavailable[0]) return { error: bag.unavailable[0].message };
  if (bag.lines[0].quantity < data.quantity) return { error: "Insufficient stock for the selected product/variant." };

  const stateCode = stateCodeOf(data.state)!;
  const buyer = { customerId: null, email: data.customerEmail, phone: data.customerPhone, name: data.customerName };
  const quote = await quoteBag(store, bag, {
    code: null, buyer, paymentMethod: null, stateCode, useAutomaticDiscounts: false,
    shipping: { flatInPaise: data.shippingRupees === undefined ? 0 : rupeesToPaise(data.shippingRupees), freeFromInPaise: 0, rules: [] },
  });
  const isPaid = data.paymentStatus === "PAID";
  let placed: { id: string; orderNumber: string };
  try {
    placed = await prisma.$transaction(
      (tx) =>
        placeOrderTx(tx, {
          store, bag, quote, buyer, customer: null, billingAddress: null, paymentMethod: data.paymentMethod, source: data.source, status: "CONFIRMED", paid: isPaid, takeStockNow: true,
          shippingAddress: { recipientName: data.customerName, phone: data.customerPhone, addressLine: data.addressLine, addressLine2: data.addressLine2, landmark: data.landmark, city: data.city, state: data.state, stateCode, pincode: data.pincode },
          notes: data.notes || null, actorUserId: ctx.user.id, message: `Manual ${data.source.toLowerCase()} order created (${data.paymentMethod})`,
        }),
      { maxWait: 15_000, timeout: 30_000 }
    );
  } catch (err) {
    if (err instanceof OutOfStockError) return { error: "Insufficient stock for the selected product/variant." };
    throw err;
  }

  await logActivity({
    storeId, actorUserId: ctx.user.id, action: "MANUAL_ORDER_CREATED", entityType: "Order", entityId: placed.id,
    metadata: { orderNumber: placed.orderNumber, source: data.source, paymentMethod: data.paymentMethod },
  });
  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
  redirect(`/dashboard/stores/${storeId}/orders/${placed.id}`);
}
