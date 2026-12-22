"use server";

import { randomBytes } from "crypto";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCart, clearCart } from "@/lib/cart";
import { OutOfStockError, reserveOrDeductStockTx } from "@/lib/inventory";
import { createOneTimePayment } from "@/lib/phonepe/client";
import { getOrigin, getWebhookOrigin } from "@/lib/request-origin";
import { checkoutInputSchema } from "@/lib/validation";

export type CheckoutState = { error: string | null };

function generateOrderNumber(): string {
  return `SO-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

export async function checkoutAction(
  storeId: string,
  subdomainParam: string,
  _prevState: CheckoutState,
  formData: FormData
): Promise<CheckoutState> {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { id: true, status: true },
  });
  if (!store || store.status !== "ACTIVE") {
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

  const { customerName, customerEmail, customerPhone, addressLine, city, pincode, discountCode: discountCodeInput } =
    parsed.data;

  const cartItems = await getCart(storeId);
  if (cartItems.length === 0) {
    return { error: "Your cart is empty." };
  }

  const products = await prisma.product.findMany({
    where: { id: { in: cartItems.map((item) => item.productId) }, storeId, isActive: true, deletedAt: null },
    include: { variants: true },
  });

  const lines = cartItems
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return null;
      const variant = item.variantId ? product.variants.find((v) => v.id === item.variantId) : undefined;
      if (item.variantId && !variant) return null;
      const bypassCap = !product.trackInventory || product.continueSellingOutOfStock;
      const availableInventory = variant ? variant.inventory : product.inventory;
      const quantity = bypassCap ? item.quantity : Math.min(item.quantity, availableInventory);
      if (quantity <= 0) return null;
      return { product, variant, quantity };
    })
    .filter((line): line is NonNullable<typeof line> => line !== null);

  if (lines.length === 0) {
    return { error: "The items in your cart are no longer available." };
  }

  const subtotalInPaise = lines.reduce((sum, line) => {
    const unit =
      line.variant?.priceInPaise ?? line.product.priceInPaise + (line.variant?.priceAdjustmentInPaise ?? 0);
    return sum + unit * line.quantity;
  }, 0);

  let discountCode: string | null = null;
  let discountInPaise = 0;
  if (discountCodeInput) {
    const discount = await prisma.discount.findUnique({
      where: { storeId_code: { storeId, code: discountCodeInput } },
    });
    if (!discount || !discount.isActive || (discount.expiresAt && discount.expiresAt < new Date())) {
      return { error: "That discount code isn't valid or has expired." };
    }
    discountInPaise =
      discount.type === "PERCENT"
        ? Math.round((subtotalInPaise * discount.value) / 100)
        : Math.min(discount.value, subtotalInPaise);
    discountCode = discount.code;
  }

  const totalInPaise = Math.max(0, subtotalInPaise - discountInPaise);
  const isZeroTotal = totalInPaise === 0;

  let orderId: string;
  try {
    orderId = await prisma.$transaction(async (tx) => {
      // Acquire Product/Variant FOR UPDATE locks BEFORE creating OrderItem/StockReservation
      // to prevent Postgres FOR KEY SHARE -> FOR UPDATE lock-upgrade deadlocks under concurrent checkout.
      const preGeneratedOrderId = `ord_${randomBytes(10).toString("hex")}`;

      await reserveOrDeductStockTx(tx, {
        storeId,
        orderId: preGeneratedOrderId,
        lines: lines.map((l) => ({
          productId: l.product.id,
          variantId: l.variant?.id ?? null,
          quantity: l.quantity,
        })),
        immediateDeduct: isZeroTotal,
      });

      const order = await tx.order.create({
        data: {
          id: preGeneratedOrderId,
          storeId,
          orderNumber: generateOrderNumber(),
          status: isZeroTotal ? "PAID" : "PENDING_PAYMENT",
          customerName,
          customerEmail,
          customerPhone,
          shippingAddress: { addressLine, city, pincode },
          subtotalInPaise,
          discountCode,
          discountInPaise,
          totalInPaise,
          items: {
            create: lines.map((line) => ({
              productId: line.product.id,
              variantId: line.variant?.id,
              variantLabelSnapshot: line.variant
                ? line.variant.title || `${line.variant.optionName}: ${line.variant.optionValue}`
                : null,
              productNameSnapshot: line.product.name,
              priceInPaiseSnapshot:
                line.variant?.priceInPaise ?? line.product.priceInPaise + (line.variant?.priceAdjustmentInPaise ?? 0),
              quantity: line.quantity,
            })),
          },
        },
      });

      await tx.payment.create({
        data: {
          purpose: "STOREFRONT_ORDER",
          status: isZeroTotal ? "SUCCESS" : "INITIATED",
          amountInPaise: order.totalInPaise,
          merchantTransactionId: `ord_${order.id}`,
          orderId: order.id,
          rawResponse: isZeroTotal ? { zeroAmountOrder: true } : undefined,
        },
      });

      return order.id;
    },
    { maxWait: 15_000, timeout: 30_000 }
    );
  } catch (err) {
    if (err instanceof OutOfStockError || (err instanceof Error && err.message === "OUT_OF_STOCK")) {
      return { error: "Some items in your cart are out of stock or reserved by another shopper." };
    }
    throw err;
  }

  const origin = await getOrigin();
  const confirmationUrl = `${origin}/storefront/${subdomainParam}/order/${orderId}/confirmation`;

  if (isZeroTotal) {
    await clearCart(storeId);
    redirect(confirmationUrl);
  }

  const result = await createOneTimePayment({
    merchantTransactionId: `ord_${orderId}`,
    amountInPaise: totalInPaise,
    redirectUrl: confirmationUrl,
    callbackUrl: `${getWebhookOrigin()}/api/webhooks/phonepe/order`,
    mobileNumber: customerPhone,
  });

  redirect(result.redirectUrl);
}
