import { chargesByRate, shippingFor } from "@/lib/checkout/totals";
import { loadShipping, type QuoteStore } from "@/lib/checkout/quote";
import { prisma } from "@/lib/db";
import { convertReservationsAndDeductStockTx, OutOfStockError } from "@/lib/inventory";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { newAttemptId } from "@/lib/payments/attempts";
import { evaluateCodEligibility } from "@/lib/payments/cod";

export type CodOffer = { feeInPaise: number; totalInPaise: number; taxInPaise: number | null };

type OrderAmounts = { subtotalInPaise: number; discountInPaise: number; shippingInPaise: number; items: { priceInPaiseSnapshot: number; quantity: number; discountInPaise: number; gstRatePercentSnapshot: number | null; taxInPaise: number | null }[] };

/** What the order would cost with cash on delivery. Null when the rules do not allow it. */
export async function codOffer(store: QuoteStore, order: OrderAmounts): Promise<CodOffer | null> {
  const row = await prisma.merchantIntegration.findUnique({ where: { storeId_provider: { storeId: store.id, provider: "COD" } } });
  const net = order.subtotalInPaise - order.discountInPaise;
  const rules = row?.isEnabled ? evaluateCodEligibility(net, row.settings) : null;
  if (!rules?.eligible || !shippingFor(net, await loadShipping(store)).codAllowed) return null;
  const feeInPaise = rules.feeInPaise;
  // The goods keep their saved rates; only the charges change.
  const charges = chargesByRate(order.shippingInPaise + feeInPaise, order.items.map((i) => ({ netInPaise: i.priceInPaiseSnapshot * i.quantity - i.discountInPaise, ratePercent: i.gstRatePercentSnapshot })));
  const taxInPaise = order.items.some((i) => i.taxInPaise === null) ? null : [...order.items.map((i) => i.taxInPaise!), ...charges.map((c) => c.taxInPaise)].reduce((a, b) => a + b, 0);
  return { feeInPaise, totalInPaise: net + order.shippingInPaise + feeInPaise, taxInPaise };
}

/** The shopper changes from online payment to cash while the order is open (§5.11). */
export async function switchToCod(store: QuoteStore, orderId: string): Promise<{ error: string | null }> {
  const storeId = store.id;
  const EXPIRED = "This order has expired. Please add the items to your bag again.";
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, include: { items: true } });
  const offer = order && (await codOffer(store, order));
  if (!order || !offer) return { error: "Cash on delivery isn't available for this order." };
  try {
    return await prisma.$transaction(async (tx) => {
      const [now] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      if (now.status !== "PENDING_PAYMENT") return { error: now.status === "FAILED" || now.status === "CANCELLED" ? EXPIRED : null };
      const held = await tx.stockReservation.findMany({ where: { orderId, storeId } });
      if (held.length === 0 || held.some((h) => h.status !== "ACTIVE" || h.expiresAt <= new Date())) return { error: EXPIRED };
      if ((await convertReservationsAndDeductStockTx(tx, orderId)).length > 0) throw new OutOfStockError();
      await tx.order.update({ where: { id: orderId }, data: { status: "CONFIRMED", paymentMethod: "COD", codFeeInPaise: offer.feeInPaise, totalInPaise: offer.totalInPaise, taxInPaise: offer.taxInPaise } });
      await tx.payment.create({ data: { storeId, orderId, purpose: "STOREFRONT_ORDER", provider: "COD", status: "PENDING", amountInPaise: offer.totalInPaise, merchantTransactionId: newAttemptId() } });
      await tx.orderEvent.create({ data: { orderId, storeId, type: "STATUS_CHANGED", fromStatus: "PENDING_PAYMENT", toStatus: "CONFIRMED", message: "The shopper changed to cash on delivery." } });
      await refreshPaymentStatusTx(tx, orderId);
      return { error: null };
    });
  } catch (err) {
    if (err instanceof OutOfStockError) return { error: EXPIRED };
    throw err;
  }
}
