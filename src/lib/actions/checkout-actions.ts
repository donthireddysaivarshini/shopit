"use server";

import { randomBytes } from "crypto";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCart, clearCart } from "@/lib/cart";
import { OutOfStockError, reserveOrDeductStockTx } from "@/lib/inventory";
import { createOneTimePayment } from "@/lib/phonepe/client";
import { getOrigin, getWebhookOrigin } from "@/lib/request-origin";
import { checkoutInputSchema } from "@/lib/validation";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { normalizeIndianPhone } from "@/lib/gstin";
import { computeCheckoutTotals, evaluateCodEligibility } from "@/lib/payments/cod";
import { buildPaymentAdapter, getDecryptedPaymentIntegration } from "@/lib/payments/integrations";
import { evaluateDiscountRule } from "@/lib/discounts/evaluator";
import type { PaymentProviderKey } from "@/lib/payments/types";
import { resolveSellableLine } from "@/lib/catalog/sellable";
import { grantOrderAccess } from "@/lib/order-access";
import { isPreviewParam } from "@/lib/preview";
import { storeStatusResponse } from "@/lib/storefront-gate";
import { storefrontPath } from "@/lib/storefront-url";

export type CheckoutState = { error: string | null };

function generateOrderNumber(): string {
  return `SO-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

const ALLOWED_METHODS = new Set<PaymentProviderKey>(["PHONEPE", "RAZORPAY", "CASHFREE", "COD", "MOCK"]);

export async function checkoutAction(
  storeId: string,
  subdomainParam: string,
  _prevState: CheckoutState,
  formData: FormData
): Promise<CheckoutState> {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    include: { subscription: true },
  });
  if (isPreviewParam(subdomainParam)) {
    return { error: "This is a preview. Open your live store to place an order." };
  }
  if (!store || storeStatusResponse(store)) {
    return { error: "This store is not currently accepting orders." };
  }

  const parsed = checkoutInputSchema.safeParse({
    customerName: formData.get("customerName") ?? "",
    customerEmail: formData.get("customerEmail") ?? "",
    customerPhone: formData.get("customerPhone") ?? "",
    addressLine: formData.get("addressLine") ?? "",
    city: formData.get("city") ?? "",
    pincode: formData.get("pincode") ?? "",
    discountCode: String(formData.get("discountCode") ?? "").trim().toUpperCase(),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Please check your checkout details." };
  }

  const rawMethod = String(formData.get("paymentMethod") ?? "").toUpperCase() as PaymentProviderKey;
  if (!ALLOWED_METHODS.has(rawMethod)) {
    return { error: "Selected payment method is invalid." };
  }
  const paymentMethod: PaymentProviderKey = rawMethod;
  if (paymentMethod === "MOCK" && process.env.NODE_ENV === "production") {
    return { error: "Invalid payment method." };
  }
  if ((paymentMethod === "RAZORPAY" || paymentMethod === "CASHFREE") && process.env.PHASE_9_PAYMENTS_ENABLED !== "true") {
    return { error: "Selected payment method is not available yet." };
  }

  const enabledIntegration = await prisma.merchantIntegration.findUnique({
    where: { storeId_provider: { storeId, provider: paymentMethod } },
    select: { isEnabled: true },
  });
  if (!enabledIntegration?.isEnabled) {
    return { error: "Payments are not configured for the selected method." };
  }

  const { customerName, customerEmail, customerPhone, addressLine, city, pincode, discountCode: discountCodeInput } =
    parsed.data;

  const cartItems = await getCart(storeId);
  if (cartItems.length === 0) {
    return { error: "Your cart is empty." };
  }

  const products = await prisma.product.findMany({
    where: { id: { in: cartItems.map((item) => item.productId) }, storeId },
    include: { variants: true },
  });

  // Never drop a line silently: the shopper must see the changed bag before paying (SF-CHK-02).
  for (const item of cartItems) {
    const line = resolveSellableLine(products.find((p) => p.id === item.productId), item.variantId);
    if (!line.ok) {
      return {
        error:
          line.issue === "CHOOSE_OPTIONS"
            ? "Please choose an option for every item in your bag before you pay."
            : "An item in your bag is no longer available. Please review your bag.",
      };
    }
  }

  const lines = cartItems
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      const line = resolveSellableLine(product, item.variantId);
      if (!product || !line.ok) return null;
      const { variant, unitPriceInPaise } = line;
      const bypassCap = !product.trackInventory || product.continueSellingOutOfStock;
      const availableInventory = variant ? variant.inventory : product.inventory;
      const quantity = bypassCap ? item.quantity : Math.min(item.quantity, availableInventory);
      if (quantity <= 0) return null;
      return { product, variant, unitPriceInPaise, quantity };
    })
    .filter((line): line is NonNullable<typeof line> => line !== null);

  if (lines.length === 0) {
    return { error: "The items in your cart are no longer available." };
  }

  const subtotalInPaise = lines.reduce((sum, line) => sum + line.unitPriceInPaise * line.quantity, 0);

  let discountCode: string | null = null;
  let discountInPaise = 0;
  let appliedDiscountId: string | null = null;
  if (discountCodeInput) {
    const discount = await prisma.discount.findUnique({
      where: { storeId_code: { storeId, code: discountCodeInput } },
    });
    if (!discount) {
      return { error: "That discount code isn't valid or has expired." };
    }
    const priorOrders = await prisma.order.count({
      where: { storeId, customerPhone, status: { notIn: ["CANCELLED", "FAILED"] } },
    });
    const evalRes = evaluateDiscountRule({
      discount,
      subtotalInPaise,
      customerOrderCount: priorOrders,
    });
    if (!evalRes.valid) {
      return { error: evalRes.error };
    }
    discountInPaise = evalRes.discountInPaise;
    discountCode = evalRes.code;
    appliedDiscountId = discount.id;
  } else {
    const autoDiscounts = await prisma.discount.findMany({
      where: { storeId, isAutomatic: true, isActive: true },
    });
    for (const d of autoDiscounts) {
      const res = evaluateDiscountRule({ discount: d, subtotalInPaise });
      if (res.valid && res.discountInPaise > discountInPaise) {
        discountInPaise = res.discountInPaise;
        discountCode = res.code;
        appliedDiscountId = d.id;
      }
    }
  }

  // Validate COD rules if selected
  let codFeeInPaise = 0;
  if (paymentMethod === "COD") {
    const codInteg = await prisma.merchantIntegration.findUnique({
      where: { storeId_provider: { storeId, provider: "COD" } },
    });
    if (!codInteg || !codInteg.isEnabled) {
      return { error: "Cash on Delivery is not enabled for this store." };
    }
    const eligibility = evaluateCodEligibility(subtotalInPaise, codInteg.settings);
    if (!eligibility.eligible) {
      return { error: eligibility.reason };
    }
    codFeeInPaise = eligibility.feeInPaise;
  }

  const totals = computeCheckoutTotals({
    subtotalInPaise,
    discountInPaise,
    freeShippingThresholdInPaise: store.freeShippingThresholdInPaise,
    flatShippingInPaise: store.flatShippingInPaise,
    paymentMethod,
    codFeeInPaise,
  });

  const isCod = paymentMethod === "COD";
  const isZeroTotal = totals.totalInPaise === 0;
  const shouldDeductNow = isZeroTotal || isCod;

  const authenticatedShopper = await getAuthenticatedShopper(storeId);
  const normalizedPhone = normalizeIndianPhone(customerPhone) ?? customerPhone.trim();

  let orderId: string;
  try {
    orderId = await prisma.$transaction(async (tx) => {
      // Lock parent Product/Variant rows BEFORE inserting OrderItem/StockReservation
      // to prevent Postgres 40P01 lock-upgrade deadlocks under concurrent checkout.
      const preGeneratedOrderId = `ord_${randomBytes(10).toString("hex")}`;

      await reserveOrDeductStockTx(tx, {
        storeId,
        orderId: preGeneratedOrderId,
        lines: lines.map((l) => ({
          productId: l.product.id,
          variantId: l.variant?.id ?? null,
          quantity: l.quantity,
        })),
        immediateDeduct: shouldDeductNow,
      });

      let customerId: string | null = authenticatedShopper?.id ?? null;
      if (!customerId && normalizedPhone) {
        const customer = await tx.customer.upsert({
          where: { storeId_phone: { storeId, phone: normalizedPhone } },
          create: {
            storeId,
            phone: normalizedPhone,
            name: customerName,
            email: customerEmail,
          },
          update: {},
        });
        customerId = customer.id;
      }

      const order = await tx.order.create({
        data: {
          id: preGeneratedOrderId,
          storeId,
          customerId,
          orderNumber: generateOrderNumber(),
          status: isZeroTotal ? "PAID" : "PENDING_PAYMENT",
          paymentMethod,
          paymentStatus: isZeroTotal ? "PAID" : "PENDING",
          source: "STOREFRONT",
          customerName,
          customerEmail,
          customerPhone,
          shippingAddress: { addressLine, city, pincode },
          subtotalInPaise,
          discountCode,
          discountInPaise,
          shippingInPaise: totals.shippingInPaise,
          codFeeInPaise: totals.codFeeInPaise,
          totalInPaise: totals.totalInPaise,
          items: {
            create: lines.map((line) => ({
              productId: line.product.id,
              variantId: line.variant?.id,
              variantLabelSnapshot: line.variant
                ? line.variant.title || `${line.variant.optionName}: ${line.variant.optionValue}`
                : null,
              productNameSnapshot: line.product.name,
              priceInPaiseSnapshot: line.unitPriceInPaise,
              quantity: line.quantity,
            })),
          },
        },
      });

      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          storeId,
          type: "CREATED",
          toStatus: order.status,
          message: isCod
            ? "Order placed via Cash on Delivery."
            : isZeroTotal
              ? "Zero-total order confirmed."
              : `Order initiated via ${paymentMethod}.`,
        },
      });

      await tx.payment.create({
        data: {
          storeId,
          purpose: "STOREFRONT_ORDER",
          provider: paymentMethod,
          status: isZeroTotal ? "SUCCESS" : isCod ? "PENDING" : "INITIATED",
          amountInPaise: order.totalInPaise,
          merchantTransactionId: `ord_${order.id}`,
          orderId: order.id,
          verifiedAt: isZeroTotal ? new Date() : null,
          rawResponse: isZeroTotal
            ? { zeroAmountOrder: true }
            : isCod
              ? { cod: true, codFeeInPaise: totals.codFeeInPaise, shippingInPaise: totals.shippingInPaise }
              : { shippingInPaise: totals.shippingInPaise },
        },
      });

      if (appliedDiscountId) {
        await tx.discount.update({
          where: { id: appliedDiscountId },
          data: { usageCount: { increment: 1 } },
        });
      }

      return order.id;
    }, { maxWait: 15_000, timeout: 30_000 });
  } catch (err) {
    if (err instanceof OutOfStockError || (err instanceof Error && err.message === "OUT_OF_STOCK")) {
      return { error: "Some items in your cart are out of stock or reserved by another shopper." };
    }
    throw err;
  }

  await grantOrderAccess(storeId, orderId);

  const origin = await getOrigin();
  const confirmationUrl = `${origin}${storefrontPath(subdomainParam, `/order/${orderId}/confirmation`)}`;

  if (isZeroTotal || isCod) {
    await clearCart(storeId);
    redirect(confirmationUrl);
  }

  // Check if merchant configured BYO gateway credentials for this provider
  const byoInteg = await getDecryptedPaymentIntegration(storeId, paymentMethod);
  if (byoInteg && byoInteg.row.isEnabled && paymentMethod !== "MOCK") {
    const adapter = buildPaymentAdapter(paymentMethod, byoInteg.credentials, byoInteg.row.isTestMode);
    const created = await adapter.createOrder({
      storeId,
      orderId,
      merchantTransactionId: `ord_${orderId}`,
      amountInPaise: totals.totalInPaise,
      customerName,
      customerEmail,
      customerPhone,
      redirectUrl: confirmationUrl,
      callbackUrl: `${getWebhookOrigin()}/api/webhooks/payments/${paymentMethod.toLowerCase()}/${storeId}`,
    });
    await prisma.payment.update({
      where: { merchantTransactionId: `ord_${orderId}` },
      data: { providerOrderId: created.providerOrderId },
    });
    redirect(created.redirectUrl);
  }

  // Legacy platform PhonePe MVP fallback (keeps all existing PhonePe MVP tests passing)
  const result = await createOneTimePayment({
    merchantTransactionId: `ord_${orderId}`,
    amountInPaise: totals.totalInPaise,
    redirectUrl: confirmationUrl,
    callbackUrl: `${getWebhookOrigin()}/api/webhooks/phonepe/order`,
    mobileNumber: customerPhone,
  });

  redirect(result.redirectUrl);
}
