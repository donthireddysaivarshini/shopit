import { randomBytes } from "node:crypto";
import type { Customer, Prisma } from "@/generated/prisma/client";
import type { Bag } from "@/lib/checkout/bag";
import type { Buyer, Quote } from "@/lib/checkout/quote";
import { checkDiscountTx, recordDiscountUseTx } from "@/lib/discounts/redemptions";
import { findOrCreateCustomerTx } from "@/lib/customers/identity";
import { tryIssueInvoiceTx } from "@/lib/gst/invoices";
import { reserveOrDeductStockTx } from "@/lib/inventory";
import { queueOrderEmailsTx } from "@/lib/notifications/queue";
import { nextOrderNumberTx } from "@/lib/orders/numbers";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { newAttemptId } from "@/lib/payments/attempts";
import { termsFor } from "@/lib/orders/return-terms";
import { readCheckoutSettings, readReturnSettings } from "@/lib/store-settings";

export type OrderAddress = {
  recipientName: string; phone: string; addressLine: string; addressLine2: string | null; landmark: string | null; city: string; state: string; stateCode: string; pincode: string;
};

/**
 * Writes an order with its lines, stock, discount use, payment row and first event, all or nothing.
 * Used by the checkout and by manual orders. Everything the invoice needs is copied here (PO-TAX-03).
 */
export async function placeOrderTx(
  tx: Prisma.TransactionClient,
  input: {
    store: { id: string; settings: unknown };
    bag: Bag;
    quote: Quote;
    buyer: Buyer & { email: string; name: string };
    customer: Customer | null;
    shippingAddress: OrderAddress;
    billingAddress: OrderAddress | null;
    paymentMethod: string;
    source: "STOREFRONT" | "MANUAL" | "WHATSAPP";
    status: "PENDING_PAYMENT" | "CONFIRMED";
    paid: boolean;
    /** Bank or UPI reference of money staff received. */
    paymentReference?: string;
    takeStockNow: boolean;
    idempotencyKey?: string;
    customerNote?: string | null;
    /** Default: delivery, as soon as possible. */
    receiving?: { type: "DELIVERY" | "PICKUP"; at: Date | null };
    notes?: string | null;
    actorUserId?: string;
    message: string;
  }
): Promise<{ id: string; orderNumber: string; customerId: string; paymentId: string }> {
  const { store, bag, quote, buyer } = input;
  const storeId = store.id;
  const id = `ord_${randomBytes(10).toString("hex")}`;
  const { totals, discount } = quote;
  const returnRules = readReturnSettings(store.settings);

  // Always in this order (stock, discount, customer, number), so two orders never wait for each other.
  await reserveOrDeductStockTx(tx, { storeId, orderId: id, lines: bag.lines.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })), immediateDeduct: input.takeStockNow });
  // Before the order exists, or a first order would already count as an earlier one.
  if (discount) await checkDiscountTx(tx, { storeId, discount, buyer, bag });
  const customer = input.customer ?? (await findOrCreateCustomerTx(tx, { storeId, email: buyer.email, phone: buyer.phone, name: buyer.name }));
  const orderNumber = await nextOrderNumberTx(tx, storeId, readCheckoutSettings(store.settings).orderPrefix);

  await tx.order.create({
      data: {
        id, storeId, customerId: customer.id, orderNumber, status: input.status, paymentMethod: input.paymentMethod, paidAt: input.paid ? new Date() : null, source: input.source,
        customerName: buyer.name, customerEmail: buyer.email, customerPhone: buyer.phone ?? "",
        shippingAddress: input.shippingAddress, billingAddress: input.billingAddress ?? undefined, customerNote: input.customerNote ?? null, notes: input.notes ?? null, returnConditions: returnRules.conditions || null, idempotencyKey: input.idempotencyKey ?? null,
        fulfilmentType: input.receiving?.type ?? "DELIVERY", scheduledFor: input.receiving?.at ?? null,
        subtotalInPaise: totals.itemsInPaise, discountCode: discount?.code ?? null, discountInPaise: totals.discountInPaise, shippingInPaise: totals.shippingInPaise, codFeeInPaise: totals.codFeeInPaise,
        taxInPaise: totals.taxInPaise, totalInPaise: totals.totalInPaise,
        items: {
          create: bag.lines.map((line, i) => ({
            productId: line.productId, variantId: line.variantId, variantLabelSnapshot: line.label, productNameSnapshot: line.name, slugSnapshot: line.slug, skuSnapshot: line.sku,
            imageUrlSnapshot: line.imageUrl, optionValuesSnapshot: line.options, modifiersSnapshot: line.chosen, note: line.note, priceInPaiseSnapshot: line.unitPriceInPaise, mrpInPaiseSnapshot: line.mrpInPaise, quantity: line.quantity,
            returnTerms: termsFor(returnRules, line.isReturnable),
            hsnCodeSnapshot: line.hsnCode, gstRatePercentSnapshot: totals.lines[i].ratePercent, discountInPaise: totals.lines[i].discountInPaise, taxInPaise: totals.lines[i].taxInPaise,
          })),
        },
        events: { create: { storeId, type: "CREATED", toStatus: input.status, message: input.message, actorUserId: input.actorUserId ?? null, actorType: input.actorUserId ? "STAFF" : "CUSTOMER", isCustomerVisible: !input.actorUserId } },
        payments: {
          create: {
            storeId, purpose: "STOREFRONT_ORDER", provider: input.paymentMethod, status: input.paid ? "SUCCESS" : input.paymentMethod === "COD" || input.paymentMethod === "MANUAL" ? "PENDING" : "INITIATED",
            amountInPaise: totals.totalInPaise, providerPaymentId: input.paymentReference ?? null, merchantTransactionId: newAttemptId(), verifiedAt: input.paid ? new Date() : null, capturedAt: input.paid ? new Date() : null,
          },
        },
      },
    });
  if (discount) await recordDiscountUseTx(tx, { storeId, discount, orderId: id, customerId: customer.id, email: buyer.email });
  await refreshPaymentStatusTx(tx, id);
  await queueOrderEmailsTx(tx, { id, storeId }, { type: "CREATED", toStatus: input.status });
  if (input.paid) await tryIssueInvoiceTx(tx, storeId, id, input.actorUserId ? { type: "STAFF", userId: input.actorUserId } : undefined);
  const { id: paymentId } = await tx.payment.findFirstOrThrow({ where: { orderId: id }, select: { id: true } });
  return { id, orderNumber, customerId: customer.id, paymentId };
}
