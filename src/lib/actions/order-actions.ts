"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { addressFields, mobileField, stateCodeOf } from "@/lib/checkout/address";
import { checkItems } from "@/lib/checkout/bag";
import { quoteBag } from "@/lib/checkout/quote";
import { prisma } from "@/lib/db";
import { rupeesToPaise } from "@/lib/money";
import { placeOrderTx } from "@/lib/orders/place-order";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { OutOfStockError } from "@/lib/inventory";
import { itemKey } from "@/lib/cart";
import { cleanNote, MAX_CHOICES } from "@/lib/catalog/choices";
import { InvoiceNotPossibleError, issueInvoice } from "@/lib/gst/invoices";
import { cancelOrder } from "@/lib/orders/cancel";
import { changeOrderStep } from "@/lib/orders/steps";
import { ownParcel } from "@/lib/shipping/own-parcel";
import { addOrderEventTx, confirmOrder, lockOrderTx, ORDER_TX, OrderError, type Actor } from "@/lib/orders/service";
import { isLiveShipment } from "@/lib/orders/states";
import type { StorePermission } from "@/lib/rbac";

export type OrderFormState = { error: string | null; success?: string | null };

type Done = { ok: boolean; error?: string; message?: string };

/** Runs an order step for staff and turns refusals into messages. */
async function asStaff(storeId: string, permission: StorePermission, work: (actor: Actor & { userId: string }) => Promise<{ message?: string } | void>): Promise<Done> {
  try {
    const { user } = await requireStorePermission(storeId, permission);
    const result = await work({ type: "STAFF", userId: user.id });
    for (const page of ["orders", "inventory"]) revalidatePath(`/dashboard/stores/${storeId}/${page}`, "layout");
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof OrderError || err instanceof InvoiceNotPossibleError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0].message };
    throw err;
  }
}

/** A cash order that was held, or a paid order after missing stock came in. Everything else follows from payments and parcels. */
export async function confirmOrderAction(storeId: string, orderId: string): Promise<Done> {
  return asStaff(storeId, "ORDERS_FULFILL", async (actor) => {
    await confirmOrder(storeId, orderId, actor);
    await logActivity({ storeId, actorUserId: actor.userId, action: "ORDER_CONFIRMED", entityType: "Order", entityId: orderId });
  });
}

/** Each order on its own: one refusal does not stop the others (§9.4). */
export async function bulkConfirmOrdersAction(storeId: string, orderIds: string[]): Promise<Done> {
  return asStaff(storeId, "ORDERS_FULFILL", async (actor) => {
    const ids = z.array(z.string().min(1).max(60)).min(1, "Choose orders first.").max(50, "Choose at most 50 orders.").parse(orderIds);
    const refused: string[] = [];
    for (const id of ids) {
      await confirmOrder(storeId, id, actor).catch(async (err: unknown) => {
        if (!(err instanceof OrderError)) throw err;
        const order = await prisma.order.findFirst({ where: { id, storeId }, select: { orderNumber: true } });
        refused.push(`${order?.orderNumber ?? "Unknown order"}: ${err.message}`);
      });
    }
    return { message: `${ids.length - refused.length} confirmed.${refused.length > 0 ? ` Not confirmed: ${refused.join(" ")}` : ""}` };
  });
}

const reasonField = z.string().trim().min(3, "Write a reason of at least 3 letters.").max(300);
const MONEY_WORDS = { NONE: "", REFUNDED: " The money was sent back.", WAITING: " The refund is on its way; we check it for you.", OPEN: " The money still has to go back: use Refund on this page." };

export async function cancelOrderAction(storeId: string, orderId: string, input: { reason: string; restock: boolean; refund: "NONE" | "FULL" }): Promise<Done> {
  return asStaff(storeId, "ORDERS_CANCEL_REFUND", async (actor) => {
    const data = z.object({ reason: reasonField, restock: z.boolean(), refund: z.enum(["NONE", "FULL"]) }).parse(input);
    const { money } = await cancelOrder({ storeId, orderId, actor, ...data });
    await logActivity({ storeId, actorUserId: actor.userId, action: "ORDER_CANCELLED", entityType: "Order", entityId: orderId, metadata: { ...data, money } });
    return { message: `Order cancelled.${MONEY_WORDS[money]}` };
  });
}

const stepSchema = z.object({
  to: z.enum(["CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED"]), seen: z.string().max(40), own: ownParcel.optional(),
  cancel: z.object({ reason: reasonField, restock: z.boolean(), refund: z.enum(["NONE", "FULL"]) }).optional(),
});
/** The status list in the orders table and on the page of an order. Cancelling needs its own permission. */
export async function changeOrderStatusAction(storeId: string, orderId: string, input: z.input<typeof stepSchema>): Promise<Done> {
  return asStaff(storeId, input?.to === "CANCELLED" ? "ORDERS_CANCEL_REFUND" : "ORDERS_FULFILL", async (actor) => {
    const { own, ...data } = stepSchema.parse(input);
    const result = await changeOrderStep({ storeId, orderId, actor, ...data, own: own ?? { courierName: "Own delivery", trackingNumber: "", trackingUrl: null } });
    await logActivity({ storeId, actorUserId: actor.userId, action: data.to === "CANCELLED" ? "ORDER_CANCELLED" : "ORDER_STATUS_CHANGED", entityType: "Order", entityId: orderId, metadata: { from: data.seen, to: data.to } });
    return { message: result ? `Order cancelled.${MONEY_WORDS[result.money]}` : "Status saved. The customer sees it in the order." };
  });
}

export async function issueInvoiceAction(storeId: string, orderId: string): Promise<Done> {
  return asStaff(storeId, "ORDERS_FULFILL", async (actor) => ({ message: `Invoice ${(await issueInvoice(storeId, orderId, actor)).invoiceNumber} issued.` }));
}

export async function addOrderNoteAction(storeId: string, orderId: string, note: string, isCustomerVisible = false): Promise<Done> {
  return asStaff(storeId, "ORDERS_FULFILL", async (actor) => {
    const message = z.string().trim().min(1, "Note cannot be empty.").max(500, "Note must be 500 characters or fewer.").parse(note);
    const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, select: { id: true, storeId: true } });
    if (!order) throw new OrderError("Order not found.");
    await prisma.$transaction((tx) => addOrderEventTx(tx, order, { type: "NOTE_ADDED", message, actor, visible: isCustomerVisible === true }));
    return { message: "Note added." };
  });
}

const contactSchema = z.object({ customerName: z.string().trim().min(1, "Customer name is required.").max(120), customerEmail: z.string().trim().toLowerCase().pipe(z.email("Valid email required.").max(254)), customerPhone: mobileField, ...addressFields });

/** Name, contact and address, until the first parcel is booked. Items and amounts never change (§9.2). */
export async function editOrderContactAction(storeId: string, orderId: string, input: Record<string, string>): Promise<Done> {
  return asStaff(storeId, "ORDERS_FULFILL", async (actor) => {
    const { customerName, customerEmail, customerPhone, ...address } = contactSchema.parse(input);
    await prisma.$transaction(async (tx) => {
      const order = await lockOrderTx(tx, storeId, orderId);
      const parcels = await tx.shipment.findMany({ where: { orderId }, select: { status: true, direction: true } });
      if (!["PENDING_PAYMENT", "PAID", "CONFIRMED"].includes(order.status) || parcels.some(isLiveShipment)) throw new OrderError("The address can only be changed before the order is packed.");
      const before = order.shippingAddress as Record<string, string | null>;
      const stateCode = stateCodeOf(address.state)!;
      const invoice = await tx.invoice.findUnique({ where: { orderId }, select: { buyerStateCode: true } });
      if (invoice && invoice.buyerStateCode !== stateCode) throw new OrderError("The invoice was made for another state, so its tax would be wrong. Please cancel this order and make a new one.");
      await tx.order.update({
        where: { id: orderId },
        data: {
          customerName, customerEmail, customerPhone, shippingAddress: { ...address, recipientName: customerName, phone: customerPhone, stateCode },
          // The invoice keeps the address it was made with.
          ...(invoice && !order.billingAddress ? { billingAddress: { ...before, recipientName: before.recipientName ?? order.customerName, phone: before.phone ?? order.customerPhone } } : {}),
        },
      });
      await addOrderEventTx(tx, order, { type: "ORDER_EDITED", message: "Contact or address changed.", actor, metadata: { before: { ...before, customerName: order.customerName, customerEmail: order.customerEmail, customerPhone: order.customerPhone }, after: { ...address, customerName, customerEmail, customerPhone } } });
    }, ORDER_TX);
    return { message: "Saved." };
  });
}

const manualOrderSchema = z.object({
  lines: z.string().transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Add at least one product." });
      return z.NEVER;
    }
  }).pipe(z.array(z.object({ productId: z.string().min(1, "Select a product.").max(60), variantId: z.string().max(60).optional(), quantity: z.number().int().min(1).max(99), optionIds: z.array(z.string().max(40)).max(MAX_CHOICES).default([]), note: z.string().max(500).default("").transform(cleanNote) })).min(1, "Add at least one product.").max(50, "At most 50 different items.")),
  source: z.enum(["MANUAL", "WHATSAPP"]).default("MANUAL"),
  /** Cash at the door, paid already, or paid later by bank or UPI. */
  payment: z.enum(["COD", "PAID", "LATER"]).default("COD"),
  paymentReference: z.string().trim().max(100).optional(),
  discountRupees: z.coerce.number("Enter the discount in rupees.").min(0).max(10_000_000).default(0),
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
  if (data.payment === "PAID" && (data.paymentReference?.length ?? 0) < 3) return { error: "Enter the bank or UPI reference of the payment." };
  const lines = [...data.lines.reduce((all, l) => {
    const key = itemKey(l);
    return all.set(key, { ...l, variantId: l.variantId || undefined, quantity: (all.get(key)?.quantity ?? 0) + l.quantity });
  }, new Map<string, (typeof data.lines)[number]>()).values()];
  const bag = await checkItems(store, lines, { forStaff: true });
  if (bag.unavailable[0]) return { error: `${bag.unavailable[0].name}: ${bag.unavailable[0].message}` };
  const short = bag.lines.find((l) => l.quantity < (lines.find((w) => itemKey(w) === l.key)?.quantity ?? 0));
  if (short) return { error: `Insufficient stock: only ${short.max} of ${short.name}.` };

  const stateCode = stateCodeOf(data.state)!;
  const buyer = { customerId: null, email: data.customerEmail, phone: data.customerPhone, name: data.customerName };
  const quote = await quoteBag(store, bag, {
    code: null, buyer, paymentMethod: null, stateCode, useAutomaticDiscounts: false, staffDiscountInPaise: rupeesToPaise(data.discountRupees),
    shipping: { flatInPaise: data.shippingRupees === undefined ? 0 : rupeesToPaise(data.shippingRupees), freeFromInPaise: 0, rules: [] },
  });
  if (rupeesToPaise(data.discountRupees) > quote.totals.itemsInPaise) return { error: "The discount is higher than the items cost." };
  const isPaid = data.payment === "PAID";
  const paymentMethod = data.payment === "COD" ? "COD" : "MANUAL";
  let placed: { id: string; orderNumber: string };
  try {
    placed = await prisma.$transaction(
      (tx) =>
        placeOrderTx(tx, {
          store, bag, quote, buyer, customer: null, billingAddress: null, paymentMethod, paymentReference: isPaid ? data.paymentReference : undefined, source: data.source, status: "CONFIRMED", paid: isPaid, takeStockNow: true,
          shippingAddress: { recipientName: data.customerName, phone: data.customerPhone, addressLine: data.addressLine, addressLine2: data.addressLine2, landmark: data.landmark, city: data.city, state: data.state, stateCode, pincode: data.pincode },
          notes: data.notes || null, actorUserId: ctx.user.id, message: `Manual ${data.source.toLowerCase()} order created (${paymentMethod})`,
        }),
      { maxWait: 15_000, timeout: 30_000 }
    );
  } catch (err) {
    if (err instanceof OutOfStockError) return { error: "Insufficient stock for one of the items." };
    throw err;
  }

  await logActivity({
    storeId, actorUserId: ctx.user.id, action: "MANUAL_ORDER_CREATED", entityType: "Order", entityId: placed.id,
    metadata: { orderNumber: placed.orderNumber, source: data.source, paymentMethod },
  });
  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
  redirect(`/dashboard/stores/${storeId}/orders/${placed.id}`);
}
