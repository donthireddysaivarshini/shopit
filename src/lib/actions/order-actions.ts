"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import {
  convertReservationsAndDeductStockTx,
  OutOfStockError,
  reserveOrDeductStockTx,
  returnOrderStockTx,
} from "@/lib/inventory";
import { resolveSellableLine, SELLABLE_MESSAGES } from "@/lib/catalog/sellable";
import {
  canTransitionOrderStatus,
  requiredPermissionForOrderTransition,
  type OrderStatusKey,
} from "@/lib/orders";
import { normalizeIndianPhone } from "@/lib/gstin";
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

      const claimed = await tx.order.updateMany({
        where: { id: orderId, storeId, status: current.status },
        data: {
          status: nextStatus as OrderStatus,
          ...(nextStatus === "REFUNDED" ? { paymentStatus: "REFUNDED" } : {}),
          ...(nextStatus === "PAID" || nextStatus === "CONFIRMED" ? { paymentStatus: "PAID" } : {}),
          ...(courierName !== undefined ? { courierName } : {}),
          ...(trackingNumber !== undefined ? { trackingNumber } : {}),
        },
      });
      if (claimed.count === 0) {
        return { ok: false as const, error: "Order status changed concurrently. Please refresh." };
      }

      // Confirming an order by hand takes the stock it was holding.
      if (nextStatus === "PAID" || nextStatus === "CONFIRMED") {
        await convertReservationsAndDeductStockTx(tx, orderId);
      }

      if (nextStatus === "CANCELLED") {
        const { restockedUnits } = await returnOrderStockTx(tx, { orderId, reason: "ORDER_CANCELLED", actorUserId: actorId });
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
          type: nextStatus === "CANCELLED" ? "CANCELLED" : nextStatus === "REFUNDED" ? "REFUNDED" : "STATUS_CHANGED",
          fromStatus: current.status,
          toStatus: nextStatus,
          message: messageParts.join(" "),
          actorUserId: actorId,
          metadata: courierName || trackingNumber ? { courierName, trackingNumber } : undefined,
        },
      });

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
  customerEmail: z.string().trim().email("Valid email required.").max(254),
  customerPhone: z.string().trim().regex(/^[+\d\s()-]{7,20}$/, "Valid phone required."),
  addressLine: z.string().trim().min(3, "Address is required.").max(300),
  city: z.string().trim().min(1, "City is required.").max(100),
  pincode: z.string().trim().regex(/^\d{6}$/, "Valid 6-digit pincode required."),
  notes: z.string().trim().max(500).optional().default(""),
});

export async function createManualOrderAction(
  storeId: string,
  _prev: OrderFormState,
  formData: FormData
): Promise<OrderFormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "ORDERS_FULFILL");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const parsed = manualOrderSchema.safeParse({
    productId: formData.get("productId") ?? "",
    variantId: formData.get("variantId") ?? "",
    quantity: formData.get("quantity") ?? 1,
    source: formData.get("source") ?? "MANUAL",
    paymentMethod: formData.get("paymentMethod") ?? "COD",
    paymentStatus: formData.get("paymentStatus") ?? "PENDING",
    customerName: formData.get("customerName") ?? "",
    customerEmail: formData.get("customerEmail") ?? "",
    customerPhone: formData.get("customerPhone") ?? "",
    addressLine: formData.get("addressLine") ?? "",
    city: formData.get("city") ?? "",
    pincode: formData.get("pincode") ?? "",
    notes: formData.get("notes") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check manual order fields." };
  }

  const data = parsed.data;
  const product = await prisma.product.findFirst({
    where: { id: data.productId, storeId, deletedAt: null },
    include: { variants: true },
  });
  if (!product) {
    return { error: "Selected product not found in this store." };
  }

  // Staff may sell a product that is hidden from the storefront, but never a removed variant.
  const line = resolveSellableLine({ ...product, isActive: true }, data.variantId || null);
  if (!line.ok) {
    return { error: SELLABLE_MESSAGES[line.issue] };
  }
  const { variant, unitPriceInPaise: unitPrice } = line;
  const subtotalInPaise = unitPrice * data.quantity;
  const normalizedPhone = normalizeIndianPhone(data.customerPhone) ?? data.customerPhone.trim();
  const orderNumber = `SO-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString("hex").toUpperCase()}`;
  const isPaid = data.paymentStatus === "PAID";

  let orderId: string;
  try {
    orderId = await prisma.$transaction(async (tx) => {
      const preGeneratedOrderId = `ord_${randomBytes(10).toString("hex")}`;

      await reserveOrDeductStockTx(tx, {
        storeId,
        orderId: preGeneratedOrderId,
        lines: [{ productId: product.id, variantId: variant?.id ?? null, quantity: data.quantity }],
        immediateDeduct: true,
      });

      const customer = await tx.customer.upsert({
        where: { storeId_phone: { storeId, phone: normalizedPhone } },
        create: { storeId, phone: normalizedPhone, name: data.customerName, email: data.customerEmail },
        update: {},
      });

      const order = await tx.order.create({
        data: {
          id: preGeneratedOrderId,
          storeId,
          customerId: customer.id,
          orderNumber,
          status: isPaid ? "CONFIRMED" : "PENDING_PAYMENT",
          paymentMethod: data.paymentMethod,
          paymentStatus: isPaid ? "PAID" : "PENDING",
          source: data.source,
          customerName: data.customerName,
          customerEmail: data.customerEmail,
          customerPhone: data.customerPhone,
          shippingAddress: { addressLine: data.addressLine, city: data.city, pincode: data.pincode },
          subtotalInPaise,
          totalInPaise: subtotalInPaise,
          notes: data.notes || null,
          items: {
            create: {
              productId: product.id,
              variantId: variant?.id,
              variantLabelSnapshot: variant
                ? variant.title || `${variant.optionName}: ${variant.optionValue}`
                : null,
              productNameSnapshot: product.name,
              priceInPaiseSnapshot: unitPrice,
              quantity: data.quantity,
            },
          },
        },
      });

      await tx.payment.create({
        data: {
          storeId,
          orderId: order.id,
          purpose: "STOREFRONT_ORDER",
          provider: data.paymentMethod,
          status: isPaid ? "SUCCESS" : "PENDING",
          amountInPaise: subtotalInPaise,
          merchantTransactionId: `ord_${order.id}`,
          verifiedAt: isPaid ? new Date() : null,
          rawResponse: { manualOrder: true, source: data.source },
        },
      });

      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          storeId,
          type: "CREATED",
          toStatus: order.status,
          message: `Manual ${data.source.toLowerCase()} order created (${data.paymentMethod})`,
          actorUserId: actorId,
        },
      });

      return order.id;
    }, { maxWait: 15_000, timeout: 30_000 });
  } catch (err) {
    if (err instanceof OutOfStockError) {
      return { error: "Insufficient stock for the selected product/variant." };
    }
    throw err;
  }

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "MANUAL_ORDER_CREATED",
    entityType: "Order",
    entityId: orderId,
    metadata: { orderNumber, source: data.source, paymentMethod: data.paymentMethod },
  });

  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
  redirect(`/dashboard/stores/${storeId}/orders/${orderId}`);
}
