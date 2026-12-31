"use server";

import { redirect } from "next/navigation";
import { deliveryTo } from "@/lib/shipping/delivery";
import { isValidIndianPincode } from "@/lib/shipping/guards";
import { z } from "zod";
import { clearCart, getCart, getCoupon, itemKey, saveCoupon } from "@/lib/cart";
import { receivingProblem, type OrderingSettings, type Receiving } from "@/lib/ordering/hours";
import { pickupAddress } from "@/lib/ordering/pickup";
import { addressFields, mobileField, stateCodeOf } from "@/lib/checkout/address";
import { checkItems } from "@/lib/checkout/bag";
import { quoteBag, toCheckoutQuote, type CheckoutQuote } from "@/lib/checkout/quote";
import { readAttribution } from "@/lib/tracking/purchase";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { normalizeCustomerEmail } from "@/lib/customers/identity";
import { prisma } from "@/lib/db";
import { DiscountGoneError } from "@/lib/discounts/redemptions";
import { OutOfStockError } from "@/lib/inventory";
import { formatPaise } from "@/lib/money";
import { grantOrderAccess } from "@/lib/order-access";
import { isDemoStore } from "@/lib/demo-stores";
import { placeOrderTx, type OrderAddress } from "@/lib/orders/place-order";
import { startPaymentAttempt } from "@/lib/payments/attempts";
import { getOrigin } from "@/lib/request-origin";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { readCheckoutSettings, readOrderingSettings } from "@/lib/store-settings";
import { storefrontPath } from "@/lib/storefront-url";

/** `refresh`: the bag or the total changed, so the page has to be loaded again before the next try. */
export type CheckoutState = { error: string | null; refresh?: boolean };

const NO_CASH_HERE = "The courier doesn't take cash at this pincode. Please pay online.";

const flag = z.string().optional().transform((v) => v === "on");
const inputSchema = z.object({
  idempotencyKey: z.uuid("Please reload this page and try again."),
  customerName: z.string().trim().min(1, "Enter your full name.").max(120, "The name can have at most 120 characters."),
  customerEmail: z.string().transform((raw, ctx) => {
    const email = normalizeCustomerEmail(raw);
    if (email) return email;
    ctx.addIssue({ code: "custom", message: "Enter a valid email address." });
    return z.NEVER;
  }),
  customerPhone: mobileField,
  ...addressFields,
  billingDiffers: flag,
  customerNote: z.string().trim().max(500, "The note can have at most 500 characters.").default(""),
  acceptsMarketing: flag,
  saveAddress: flag,
  paymentMethod: z.string().trim().toUpperCase().default(""),
  expectedTotalInPaise: z.coerce.number().int().optional(),
  fulfilment: z.enum(["DELIVERY", "PICKUP"]).catch("DELIVERY"),
  scheduledFor: z.string().max(40).default("").transform((v, ctx) => {
    if (!v) return null;
    const at = new Date(v);
    if (!Number.isNaN(at.getTime())) return at;
    ctx.addIssue({ code: "custom", message: "Choose a time from the list." });
    return z.NEVER;
  }),
});
const billingSchema = z.object({ recipientName: z.string().trim().min(1, "Enter the name for the bill.").max(120), ...addressFields });

export async function checkoutAction(subdomainParam: string, _prev: CheckoutState, formData: FormData): Promise<CheckoutState> {
  void _prev;
  const target = await getActionStore(subdomainParam);
  if (!target) return { error: "This store is not currently accepting orders." };
  if (target.isPreview) return { error: "This is a preview. Open your live store to place an order." };
  if (isDemoStore(target.store.subdomain)) return { error: "This is a demo shop, so no order was placed. In your own shop the order would be made now." };
  const { storeId } = target;

  const ordering = readOrderingSettings(target.store.settings);
  // Who collects the order gives no address; the bill then names the place of the shop.
  const collected = formData.get("fulfilment") === "PICKUP" ? await pickupAddress(storeId, ordering) : null;
  if (formData.get("fulfilment") === "PICKUP" && !collected) return { error: "Pickup is not offered at the moment." };
  const parsed = inputSchema.safeParse({ ...Object.fromEntries(formData), ...(collected ? { ...collected, addressLine2: "", landmark: "", saveAddress: undefined } : {}) });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const data = parsed.data;
  if (!(await allowAttempt(`checkout:${storeId}`, { limit: 30, windowSeconds: 600 }))) return { error: TOO_MANY };

  const open = async (orderId: string, query = "") => {
    await grantOrderAccess(storeId, orderId);
    redirect(storefrontPath(subdomainParam, `/order/${orderId}/confirmation${query}`));
  };
  // The key is a secret of this browser, so the order it made may be opened (SF-CHK-07).
  const byKey = { storeId_idempotencyKey: { storeId, idempotencyKey: data.idempotencyKey } };
  const earlier = await prisma.order.findUnique({ where: byKey, select: { id: true } });
  if (earlier) return open(earlier.id) as never;

  const result = await placeFromBag(subdomainParam, target, data, formData, byKey, open);
  // The other click may have finished in between and emptied the bag or sold the last piece: that is no refusal (AC-CHK-02).
  const first = result.error === null ? null : await prisma.order.findUnique({ where: byKey, select: { id: true } });
  return first ? (open(first.id) as never) : result;
}

type ActionStore = NonNullable<Awaited<ReturnType<typeof getActionStore>>>;
type OrderKey = { storeId_idempotencyKey: { storeId: string; idempotencyKey: string } };

async function placeFromBag(subdomainParam: string, { store, storeId }: ActionStore, data: z.infer<typeof inputSchema>, formData: FormData, byKey: OrderKey, open: (orderId: string, query?: string) => Promise<void>): Promise<CheckoutState> {
  const stateCode = stateCodeOf(data.state)!;
  const shippingAddress: OrderAddress = {
    recipientName: data.customerName, phone: data.customerPhone, addressLine: data.addressLine, addressLine2: data.addressLine2, landmark: data.landmark,
    city: data.city, state: data.state, stateCode, pincode: data.pincode,
  };
  let billingAddress: OrderAddress | null = null;
  if (data.billingDiffers) {
    const billing = billingSchema.safeParse(Object.fromEntries([...formData].flatMap(([k, v]) => (k.startsWith("billing_") ? [[k.slice(8), v]] : []))));
    if (!billing.success) return { error: `Billing address: ${billing.error.issues[0].message}` };
    billingAddress = { ...billing.data, phone: data.customerPhone, stateCode: stateCodeOf(billing.data.state)! };
  }

  const [items, code, shopper] = await Promise.all([getCart(storeId), getCoupon(storeId), getAuthenticatedShopper(storeId)]);
  const bag = await checkItems(store, items);
  if (items.length === 0) return { error: "Your bag is empty.", refresh: true };
  // Never drop or lower a line silently: the shopper must see the changed bag before paying (SF-CHK-02).
  if (bag.unavailable.length > 0) return { error: `${bag.unavailable[0].name}: ${bag.unavailable[0].message} Please review your bag.`, refresh: true };
  if (bag.lines.some((l) => items.find((i) => itemKey(i) === l.key)?.quantity !== l.quantity)) {
    return { error: bag.notices[0] ?? "Your bag has changed. Please review it.", refresh: true };
  }

  const ordering = readOrderingSettings(store.settings);
  const receiving: Receiving = { type: data.fulfilment, at: data.scheduledFor };
  const refused = receivingProblem(ordering, receiving, bag.lines);
  if (refused) return { error: refused, refresh: true };

  const buyer = { customerId: shopper?.id ?? null, email: data.customerEmail, phone: data.customerPhone, name: data.customerName };
  const quote = await quoteBag(store, bag, { code, buyer, paymentMethod: data.paymentMethod, stateCode, pickup: receiving.type === "PICKUP" });
  if (quote.blocked) return { error: quote.blocked };
  if (code && quote.couponError) {
    await saveCoupon(storeId, null);
    return { error: `${quote.couponError} We removed the code ${code}. Please check the new total.`, refresh: true };
  }
  const { totals } = quote;
  const isFree = totals.totalInPaise === 0;
  const option = quote.paymentOptions.find((o) => o.provider === data.paymentMethod);
  if (!isFree && !option) return { error: "Payments are not configured for the selected method." };
  if (!isFree && option?.codEligible === false) return { error: option.codIneligibleReason ?? "Cash on delivery isn't available for this order." };
  if (data.expectedTotalInPaise !== undefined && data.expectedTotalInPaise !== totals.totalInPaise) {
    return { error: `The total is now ${formatPaise(totals.totalInPaise)}. Please check it and place your order again.`, refresh: true };
  }

  // "Could not check" never stops an order (SF §5.4).
  const delivery = receiving.type === "PICKUP" ? { state: "UNKNOWN" as const, codAvailable: true } : await deliveryTo(storeId, data.pincode, ordering);
  if (delivery.state === "NO") return { error: `We don't deliver to ${data.pincode} yet. Please choose another address.` };
  if (!isFree && data.paymentMethod === "COD" && delivery.state === "YES" && !delivery.codAvailable) return { error: NO_CASH_HERE };

  const paymentMethod = isFree ? data.paymentMethod || "MANUAL" : data.paymentMethod;
  const isCod = !isFree && paymentMethod === "COD";
  const attribution = await readAttribution(store);
  let placed: { id: string; repeated: boolean; paymentId?: string };
  try {
    placed = await prisma.$transaction(async (tx) => {
      // The second of two clicks waits here and then finds the order of the first (AC-CHK-02).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout:${storeId}:${data.idempotencyKey}`}, 0))`;
      const again = await tx.order.findUnique({ where: byKey, select: { id: true } });
      if (again) return { id: again.id, repeated: true };
      const order = await placeOrderTx(tx, {
        store, bag, quote, buyer, customer: shopper, shippingAddress, billingAddress, paymentMethod, source: "STOREFRONT",
        status: isFree || isCod ? "CONFIRMED" : "PENDING_PAYMENT", paid: isFree, takeStockNow: isFree || isCod, idempotencyKey: data.idempotencyKey, receiving,
        customerNote: readCheckoutSettings(store.settings).orderNotes ? data.customerNote || null : null,
        message: isCod ? "Order placed via Cash on Delivery." : isFree ? "Zero-total order confirmed." : `Order initiated via ${paymentMethod}.`,
      });
      await tx.order.update({ where: { id: order.id }, data: { attribution } });
      // Consent is only ever given here, never taken back by leaving the box empty (SF-CHK-11).
      if (data.acceptsMarketing) await tx.customer.updateMany({ where: { id: order.customerId, acceptsMarketing: false }, data: { acceptsMarketing: true, marketingConsentAt: new Date() } });
      if (data.saveAddress && shopper) {
        const own = await tx.customerAddress.findMany({ where: { storeId, customerId: shopper.id }, select: { addressLine: true, pincode: true } });
        if (own.length < 10 && !own.some((a) => a.addressLine === data.addressLine && a.pincode === data.pincode)) {
          await tx.customerAddress.create({ data: { ...shippingAddress, storeId, customerId: shopper.id, isDefault: own.length === 0 } });
        }
      }
      return { id: order.id, repeated: false, paymentId: order.paymentId };
    }, { maxWait: 15_000, timeout: 30_000 });
  } catch (err) {
    if (err instanceof OutOfStockError) return { error: "Some items in your bag are out of stock or held by another shopper.", refresh: true };
    if (err instanceof DiscountGoneError) return { error: "The discount can't be used any more. Please check the new total.", refresh: true };
    throw err;
  }
  if (placed.repeated) return open(placed.id) as never;
  if (isFree || isCod) {
    await clearCart(storeId);
    return open(placed.id) as never;
  }

  // The order exists; a provider that does not answer must not lose it (B-13).
  const origin = await getOrigin();
  const page = (path: string) => `${origin}${storefrontPath(subdomainParam, `/order/${placed.id}/${path}`)}`;
  const started = await startPaymentAttempt({ storeId, orderId: placed.id, paymentId: placed.paymentId!, orderPageUrl: page("confirmation"), returnUrl: page("payment-return") });
  if (started.kind !== "REDIRECT") return open(placed.id, started.kind === "WINDOW" ? "?payment=open" : "?payment=not-started") as never;
  await grantOrderAccess(storeId, placed.id);
  redirect(started.url);
}

/** The totals for what the shopper has chosen so far. The page never adds up anything itself. */
export async function quoteCheckoutAction(subdomainParam: string, input: { paymentMethod?: string; state?: string; pincode?: string; fulfilment?: string; scheduledFor?: string }): Promise<{ error: string } | { error: null; quote: CheckoutQuote; delivery: { state: "YES" | "NO" | "UNKNOWN"; message: string } | null }> {
  const target = await getActionStore(subdomainParam);
  if (!target) return { error: STORE_UNAVAILABLE };
  const { store, storeId } = target;
  const [items, code, shopper] = await Promise.all([getCart(storeId), getCoupon(storeId), getAuthenticatedShopper(storeId)]);
  const ordering: OrderingSettings = readOrderingSettings(store.settings);
  const pickup = input.fulfilment === "PICKUP" && ordering.pickup;
  const bag = await checkItems(store, items);
  const at = input.scheduledFor ? new Date(String(input.scheduledFor)) : null;
  const refused = receivingProblem(ordering, { type: pickup ? "PICKUP" : "DELIVERY", at: at && !Number.isNaN(at.getTime()) ? at : null }, bag.lines);
  const quote = await quoteBag(store, bag, {
    code, pickup, paymentMethod: String(input.paymentMethod ?? ""), stateCode: stateCodeOf(String(input.state ?? "")),
    // What a guest types is not used here: the answer would tell whether an email has ordered before.
    buyer: { customerId: shopper?.id ?? null, email: shopper?.emailNormalized ?? null, phone: shopper?.phone ?? null },
  });
  const shown = toCheckoutQuote(quote);
  shown.blocked ??= refused;
  if (pickup) {
    shown.paymentOptions = shown.paymentOptions.map((o) => (o.provider === "COD" ? { ...o, label: "Pay when you collect", description: "Cash at the counter." } : o));
    return { error: null, quote: shown, delivery: null };
  }
  const pincode = String(input.pincode ?? "").trim();
  if (!isValidIndianPincode(pincode) || !(await allowAttempt(`pincode:${storeId}`, { limit: 60, windowSeconds: 600 }))) return { error: null, quote: shown, delivery: null };
  const { state, codAvailable, message } = await deliveryTo(storeId, pincode, ordering);
  if (state === "YES" && !codAvailable) shown.paymentOptions = shown.paymentOptions.map((o) => (o.provider === "COD" ? { ...o, disabled: true, description: NO_CASH_HERE } : o));
  return { error: null, quote: shown, delivery: { state, message } };
}
