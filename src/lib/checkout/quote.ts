import type { Prisma } from "@/generated/prisma/client";
import type { Bag, BagLine } from "@/lib/checkout/bag";
import { computeTotals, missingForFreeShipping, shippingFor, splitTaxParts, type SellerTax, type ShippingSettings, type Totals } from "@/lib/checkout/totals";
import { prisma } from "@/lib/db";
import { COUPON_INVALID, evaluateDiscount, type DiscountCustomer } from "@/lib/discounts/evaluator";
import { getStoreCheckoutPaymentOptions, type CheckoutPaymentOption } from "@/lib/payments/integrations";
import { readCheckoutSettings } from "@/lib/store-settings";

export type QuoteStore = { id: string; settings: unknown; freeShippingThresholdInPaise: number; flatShippingInPaise: number };
type Db = Prisma.TransactionClient | typeof prisma;

export async function loadSellerTax(storeId: string, db: Db = prisma): Promise<SellerTax & { pricesIncludeTax: boolean }> {
  const [tax, profile] = await Promise.all([db.taxSettings.findUnique({ where: { storeId } }), db.storeProfile.findUnique({ where: { storeId }, select: { gstin: true, stateCode: true } })]);
  return {
    chargesGst: Boolean(tax?.gstin || profile?.gstin) && !tax?.isCompositionScheme,
    stateCode: tax?.stateCode || profile?.stateCode || null,
    defaultTax: { taxClassKey: tax?.defaultTaxClassKey ?? null, gstRatePercent: tax?.defaultGstRatePercent ?? null },
    pricesIncludeTax: tax?.pricesIncludeTax ?? true,
  };
}

export async function loadShipping(store: QuoteStore): Promise<ShippingSettings> {
  const rules = await prisma.shippingRule.findMany({ where: { storeId: store.id, isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] });
  return { flatInPaise: store.flatShippingInPaise, freeFromInPaise: store.freeShippingThresholdInPaise, rules };
}

export type Buyer = { customerId: string | null; email: string | null; phone: string | null };
export const discountLines = (bag: Bag) => bag.lines.map((l) => ({ productId: l.productId, collectionIds: l.collectionIds, grossInPaise: l.unitPriceInPaise * l.quantity }));

/** Earlier orders and uses, by account, email or phone, so that a guest is counted too (§5.6). */
export async function customerFacts(db: Db, storeId: string, buyer: Buyer, discountId: string): Promise<DiscountCustomer> {
  const same: Prisma.OrderWhereInput[] = [...(buyer.customerId ? [{ customerId: buyer.customerId }] : []), ...(buyer.email ? [{ customerEmail: { equals: buyer.email, mode: "insensitive" as const } }] : []), ...(buyer.phone ? [{ customerPhone: buyer.phone }] : [])];
  const signedIn = buyer.customerId !== null;
  if (same.length === 0) return { signedIn, earlierOrders: null, earlierUses: null };
  const [earlierOrders, earlierUses] = await Promise.all([
    db.order.count({ where: { storeId, status: { notIn: ["CANCELLED", "FAILED"] }, OR: same } }),
    db.discountRedemption.count({ where: { storeId, discountId, OR: [...(buyer.email ? [{ customerKey: buyer.email }] : []), { order: { OR: same } }] } }),
  ]);
  return { signedIn, earlierOrders, earlierUses };
}

export type AppliedDiscount = { id: string; code: string; name: string; isAutomatic: boolean; amountInPaise: number; freeShipping: boolean };
export type Quote = {
  totals: Totals;
  /** Null for sellers without GST: the page then says nothing about tax. */
  tax: { totalInPaise: number; split: ReturnType<typeof splitTaxParts> | null } | null;
  missesTaxRate: boolean;
  discount: AppliedDiscount | null;
  /** Why the typed code was not used. */
  couponError: string | null;
  couponNote: string | null;
  missingForFreeShippingInPaise: number | null;
  savedOnMrpInPaise: number;
  paymentOptions: CheckoutPaymentOption[];
  /** A reason why no order is possible at all. */
  blocked: string | null;
};

export async function quoteBag(store: QuoteStore, bag: Bag, input: { code: string | null; buyer: Buyer; paymentMethod?: string | null; stateCode?: string | null; /** The shopper collects the order: no delivery charge. */ pickup?: boolean; at?: Date; useAutomaticDiscounts?: boolean; shipping?: ShippingSettings; staffDiscountInPaise?: number }): Promise<Quote> {
  const at = input.at ?? new Date();
  const code = input.code?.trim().toUpperCase() || null;
  const [seller, shipping, candidates] = await Promise.all([
    loadSellerTax(store.id),
    input.shipping ?? (input.pickup ? { flatInPaise: 0, freeFromInPaise: 0, rules: [] } : loadShipping(store)),
    bag.lines.length === 0 ? [] : prisma.discount.findMany({ where: { storeId: store.id, isActive: true, OR: [...(input.useAutomaticDiscounts === false ? [] : [{ isAutomatic: true }]), ...(code ? [{ code }] : [])] }, include: { targets: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const { minOrderInPaise } = readCheckoutSettings(store.settings);
  const lines = discountLines(bag);
  const total = (discountInPaise: number, eligible: boolean[] | null, freeShippingByDiscount: boolean, codFeeInPaise: number) =>
    computeTotals({ lines: bag.lines.map((l, i) => ({ unitPriceInPaise: l.unitPriceInPaise, quantity: l.quantity, tax: l.tax, discountable: eligible?.[i] ?? true })), discountInPaise, freeShippingByDiscount, shipping, codFeeInPaise, seller, at });

  // Of the typed code and the automatic discounts the one with the lowest total wins; the code on a tie.
  let couponError: string | null = code ? COUPON_INVALID : null;
  let best: { row: (typeof candidates)[number]; amount: number; free: boolean; eligible: boolean[]; totalInPaise: number } | null = null;
  let codeIsValid = false;
  const plain = total(0, null, false, 0);
  for (const row of [...candidates].sort((a, b) => Number(b.code === code) - Number(a.code === code))) {
    const result = evaluateDiscount(row, lines, await customerFacts(prisma, store.id, input.buyer, row.id), at);
    if (row.code === code) {
      codeIsValid = result.valid;
      couponError = result.valid ? null : result.error;
    }
    if (!result.valid) continue;
    const { totalInPaise } = total(result.amountInPaise, result.eligible, result.freeShipping, 0);
    if (totalInPaise < (best?.totalInPaise ?? plain.totalInPaise) || (row.code === code && !best)) best = { row, amount: result.amountInPaise, free: result.freeShipping, eligible: result.eligible, totalInPaise };
  }
  const discount = best && { id: best.row.id, code: best.row.code, name: best.row.title || best.row.code, isAutomatic: best.row.isAutomatic, amountInPaise: best.amount, freeShipping: best.free };

  const netInPaise = best ? plain.itemsInPaise - best.amount : plain.itemsInPaise;
  const { codAllowed } = shippingFor(netInPaise, shipping, best?.free);
  const paymentOptions = (await getStoreCheckoutPaymentOptions(store.id, netInPaise)).map((o) =>
    o.provider === "COD" && !codAllowed ? { ...o, codEligible: false, codFeeInPaise: 0, codIneligibleReason: "Cash on delivery isn't available for this order.", description: "Cash on delivery isn't available for this order." } : o
  );
  const cod = input.paymentMethod === "COD" ? paymentOptions.find((o) => o.provider === "COD" && o.codEligible) : undefined;
  const totals = total(best?.amount ?? input.staffDiscountInPaise ?? 0, best?.eligible ?? null, best?.free ?? false, cod?.codFeeInPaise ?? 0);

  const blocked = !seller.pricesIncludeTax && seller.chargesGst
    ? "This store can't take orders yet. Please contact the seller." // GST-10: the invoice would differ from the amount charged
    : paymentOptions.length === 0 && totals.totalInPaise > 0
      ? "This store can't take orders yet: no way to pay is switched on. Please contact the seller."
      : totals.itemsInPaise < minOrderInPaise ? `The smallest order is ₹${minOrderInPaise / 100}.` : null;
  return {
    totals,
    tax: seller.chargesGst ? { totalInPaise: totals.taxInPaise, split: input.stateCode && seller.stateCode ? splitTaxParts(totals.taxParts, input.stateCode === seller.stateCode) : null } : null,
    missesTaxRate: totals.lines.some((l) => l.ratePercent === null),
    discount,
    couponError,
    couponNote: codeIsValid && discount && discount.code !== code ? `"${discount.name}" saves you more than ${code}, so we used it.` : null,
    missingForFreeShippingInPaise: best?.free || input.pickup ? null : missingForFreeShipping(netInPaise, shipping),
    savedOnMrpInPaise: bag.lines.reduce((sum: number, l: BagLine) => sum + (l.mrpInPaise ? (l.mrpInPaise - l.unitPriceInPaise) * l.quantity : 0), 0),
    paymentOptions,
    blocked,
  };
}

/** What the browser gets. */
export type CheckoutQuote = Pick<Quote, "tax" | "discount" | "couponError" | "couponNote" | "savedOnMrpInPaise" | "blocked" | "missingForFreeShippingInPaise"> & {
  totals: Omit<Quote["totals"], "lines" | "taxParts">;
  paymentOptions: { provider: string; label: string; description: string; disabled: boolean }[];
};

export function toCheckoutQuote(q: Quote): CheckoutQuote {
  const { lines, taxParts, ...totals } = q.totals;
  void [lines, taxParts];
  return {
    totals, tax: q.tax, discount: q.discount, couponError: q.couponError, couponNote: q.couponNote, savedOnMrpInPaise: q.savedOnMrpInPaise, blocked: q.blocked, missingForFreeShippingInPaise: q.missingForFreeShippingInPaise,
    paymentOptions: q.paymentOptions.map((o) => ({ provider: o.provider, label: o.label, description: o.description, disabled: o.codEligible === false })),
  };
}
