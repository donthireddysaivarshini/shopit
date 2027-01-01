"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { itemKey, MAX_CART_LINES, updateCart } from "@/lib/cart";
import { readChosen } from "@/lib/catalog/choices";
import { checkItems } from "@/lib/checkout/bag";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { normalizeIndianPhone } from "@/lib/gstin";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import { canAccessOrder, createOrderAccessToken } from "@/lib/order-access";
import { cancelOrder } from "@/lib/orders/cancel";
import { REASONS_WITH_PHOTO, requestReturn, RETURN_REASONS } from "@/lib/orders/returns";
import { OrderError } from "@/lib/orders/service";
import { reportProblem } from "@/lib/orders/problems";
import { loadTracking, type TrackingView } from "@/lib/orders/tracking";
import { getOrigin } from "@/lib/request-origin";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import { readCancelSettings } from "@/lib/store-settings";
import { storefrontPath } from "@/lib/storefront-url";

export type ShopperResult = { error: string | null; message?: string };

/** The order must belong to the store of the host and to this customer or browser (API-26). */
async function ownOrder(param: string, orderId: string) {
  const target = await getActionStore(param);
  if (!target || target.isPreview) return { error: STORE_UNAVAILABLE } as const;
  const order = await prisma.order.findFirst({ where: { id: String(orderId), storeId: target.storeId }, include: { items: true } });
  if (!order || !(await canAccessOrder(order))) return { error: "We couldn't find this order." } as const;
  return { error: null, target, order } as const;
}

const failed = (err: unknown): ShopperResult => {
  if (err instanceof OrderError) return { error: err.message };
  if (err instanceof z.ZodError) return { error: err.issues[0].message };
  throw err;
};

const cancelSchema = z.object({ reason: z.enum(["Ordered by mistake", "Found it cheaper", "Delivery takes too long", "Want to change the order", "Other"], "Choose a reason."), note: z.string().trim().max(300).default("") });

/** SF-ORD-05. Same service as for staff; stock, coupon and money follow by themselves. */
export async function cancelMyOrderAction(param: string, orderId: string, input: { reason: string; note?: string }): Promise<ShopperResult> {
  const own = await ownOrder(param, orderId);
  if (own.error !== null) return { error: own.error };
  const { target, order } = own;
  if (readCancelSettings(target.store.settings).customerCanCancelUntil === "NEVER") return { error: "Please contact the store to cancel this order." };
  try {
    const { reason, note } = cancelSchema.parse(input);
    const { money } = await cancelOrder({ storeId: target.storeId, orderId: order.id, actor: { type: "CUSTOMER" }, reason: note ? `${reason}: ${note}`.slice(0, 300) : reason, restock: true, refund: "FULL" });
    revalidatePath(target.path, "layout");
    const words = { NONE: "", REFUNDED: " Your money was sent back. Your bank may need 5 to 7 days to show it.", WAITING: " Your refund is on its way.", OPEN: " The store will send your money back." };
    return { error: null, message: `Order cancelled.${words[money]}` };
  } catch (err) {
    return failed(err);
  }
}

const returnSchema = z
  .object({
    items: z.array(z.object({ orderItemId: z.string().min(1).max(60), quantity: z.number().int().min(1).max(999) })).min(1, "Choose the items you want to return.").max(100),
    type: z.enum(["RETURN", "EXCHANGE"]),
    reason: z.enum(RETURN_REASONS, "Choose a reason."),
    note: z.string().trim().max(500, "Write at most 500 characters.").default(""),
    photoMediaIds: z.array(z.string().min(1).max(60)).max(4, "Add at most 4 photos.").default([]),
  })
  .refine((r) => r.reason !== "Other" || r.note.length >= 3, "Tell us what is wrong.")
  .refine((r) => r.type !== "EXCHANGE" || r.note.length >= 1, "Write which size or colour you want.")
  .refine((r) => !REASONS_WITH_PHOTO.includes(r.reason) || r.photoMediaIds.length > 0, "Please add a photo of the item.");

export type ReturnInput = z.input<typeof returnSchema>;

export async function requestOrderReturnAction(param: string, orderId: string, input: ReturnInput): Promise<ShopperResult> {
  const own = await ownOrder(param, orderId);
  if (own.error !== null) return { error: own.error };
  const { target, order } = own;
  try {
    const { photoMediaIds, ...data } = returnSchema.parse(input);
    if (!(await allowAttempt("return", { limit: 10, windowSeconds: 900 }, { key: order.id, limit: 5, windowSeconds: 86_400 }))) return { error: TOO_MANY };
    await requestReturn({ storeId: target.storeId, storeSettings: target.store.settings, orderId: order.id, ...data, note: data.note || null, photoIds: photoMediaIds, actor: { type: "CUSTOMER" } });
    revalidatePath(target.path, "layout");
    return { error: null, message: "Return requested. The store will answer soon; you can follow it on this page." };
  } catch (err) {
    return failed(err);
  }
}

const problemSchema = z.object({
  items: z.array(z.object({ orderItemId: z.string().min(1).max(60), quantity: z.number().int().min(1).max(999) })).min(1, "Choose the items the report is about.").max(100),
  kind: z.enum(["DAMAGED", "DEFECTIVE", "WRONG_ITEM"], "Choose what is wrong."),
  note: z.string().trim().max(500, "Write at most 500 characters.").default(""),
  photoMediaIds: z.array(z.string().min(1).max(60)).min(1, "Please add a photo, so that the store can see the problem.").max(4, "Add at most 4 photos."),
});
export type ProblemInput = z.input<typeof problemSchema>;

/** Damaged, faulty or wrong item: possible in every store, also without returns (ADR-047). */
export async function reportProblemAction(param: string, orderId: string, input: ProblemInput): Promise<ShopperResult> {
  const own = await ownOrder(param, orderId);
  if (own.error !== null) return { error: own.error };
  const { target, order } = own;
  try {
    const { photoMediaIds, note, ...data } = problemSchema.parse(input);
    if (!(await allowAttempt("return", { limit: 10, windowSeconds: 900 }, { key: order.id, limit: 5, windowSeconds: 86_400 }))) return { error: TOO_MANY };
    await reportProblem({ storeId: target.storeId, storeSettings: target.store.settings, orderId: order.id, ...data, note: note || null, photoIds: photoMediaIds, actor: { type: "CUSTOMER" } });
    revalidatePath(target.path, "layout");
    return { error: null, message: "Report sent. The store looks at it and answers here." };
  } catch (err) {
    return failed(err);
  }
}

/** SF-ORD-08: at today's price and by the normal rules of the bag. */
export async function buyAgainAction(param: string, orderId: string): Promise<ShopperResult> {
  const own = await ownOrder(param, orderId);
  if (own.error !== null) return { error: own.error };
  const { target, order } = own;
  // The extras of then, by their names: a price or an id may have changed since.
  const offered = await prisma.productModifierGroup.findMany({ where: { productId: { in: order.items.flatMap((i) => i.productId ?? []) }, group: { storeId: target.storeId } }, include: { group: { include: { options: true } } } });
  const optionIdsOf = (productId: string, chosen: unknown) =>
    readChosen(chosen).flatMap((c) => offered.find((o) => o.productId === productId && o.group.name === c.group)?.group.options.find((o) => o.name === c.name)?.id ?? []);
  const wanted = order.items.flatMap((i) => (i.productId ? [{ productId: i.productId, variantId: i.variantId ?? undefined, quantity: i.quantity, note: i.note ?? undefined, optionIds: optionIdsOf(i.productId, i.modifiersSnapshot) }] : []));
  const { lines, unavailable } = await checkItems(target.store, wanted);
  const missing = [...order.items.filter((i) => !i.productId).map((i) => i.productNameSnapshot), ...unavailable.map((u) => u.name)];
  if (lines.length > 0) {
    await updateCart(target.storeId, (items) => {
      const next = [...items];
      for (const line of lines) {
        const at = next.findIndex((i) => itemKey(i) === line.key);
        const quantity = Math.min(line.max, line.quantity + (at >= 0 ? next[at].quantity : 0));
        const item = { productId: line.productId, variantId: line.variantId ?? undefined, quantity, seenPriceInPaise: line.unitPriceInPaise, ...(line.optionIds.length ? { optionIds: line.optionIds } : {}), ...(line.note ? { note: line.note } : {}) };
        if (at >= 0) next[at] = item;
        else if (next.length < MAX_CART_LINES) next.push(item);
      }
      return next;
    });
    revalidatePath(target.path, "layout");
  }
  if (missing.length > 0) return { error: `${missing.join(", ")}: no longer available.${lines.length > 0 ? " The other items are in your bag." : ""}` };
  redirect(storefrontPath(param, "/cart"));
}

const MISS = "We couldn't find an order with those details.";
const lookupSchema = z.object({ orderNumber: z.string().trim().min(1, "Enter your order number.").max(40), contact: z.string().trim().min(3, "Enter the email or phone number you ordered with.").max(254) });

export type LookupState = { error: string | null; view?: TrackingView; message?: string };

async function findByContact(storeId: string, formData: FormData) {
  const { orderNumber, contact } = lookupSchema.parse(Object.fromEntries(formData));
  if (!(await allowAttempt("order-lookup", { limit: 10, windowSeconds: 600 }, { key: `${storeId}:${orderNumber.toUpperCase()}`, limit: 5, windowSeconds: 3600 }))) return TOO_MANY;
  const order = await prisma.order.findFirst({ where: { storeId, orderNumber: { equals: orderNumber, mode: "insensitive" } } });
  const phone = normalizeIndianPhone(contact);
  const fits = order && (order.customerEmail.trim().toLowerCase() === contact.toLowerCase() || (phone !== null && normalizeIndianPhone(order.customerPhone) === phone));
  return fits ? order : MISS;
}

/** SF-TRK-01 to 03: by POST, one answer for every miss, and only what may be shown without proof. */
export async function lookupOrderAction(param: string, _prev: LookupState, formData: FormData): Promise<LookupState> {
  const target = await getActionStore(param);
  if (!target || target.isPreview) return { error: STORE_UNAVAILABLE };
  try {
    const order = await findByContact(target.storeId, formData);
    if (typeof order === "string") return { error: order };
    // The full page opens only with the private link from the email (SF-TRK-04).
    if (formData.get("intent") !== "link") return { error: null, view: await loadTracking(target.storeId, order.id) };
    const view = await loadTracking(target.storeId, order.id);
    if (await allowAttempt("order-link", null, { key: order.id, limit: 3, windowSeconds: 3600 })) {
      const orderUrl = `${await getOrigin()}${storefrontPath(param, `/order/${order.id}/access`)}?t=${createOrderAccessToken(order)}`;
      await deliverSoon(await queueEmail(prisma, { type: "SHOPPER_ORDER_LINK", vars: { storeName: target.store.name, orderNumber: order.orderNumber }, secrets: { orderUrl }, to: order.customerEmail, storeId: target.storeId, dedupeKey: `order-link:${order.id}:${Date.now()}` }));
    }
    const [name, domain] = order.customerEmail.split("@");
    return { error: null, view, message: `We've sent a private link to ${name.slice(0, 1)}***@${domain}.` };
  } catch (err) {
    return failed(err);
  }
}
