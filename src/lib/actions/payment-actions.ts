"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { canAccessOrder } from "@/lib/order-access";
import { checkPayment, createRetry, isOnline, loadGateway, startPaymentAttempt } from "@/lib/payments/attempts";
import { switchToCod } from "@/lib/payments/switch-to-cod";
import { RazorpayPaymentProvider } from "@/lib/payments/razorpay";
import { getOrigin } from "@/lib/request-origin";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import { storefrontPath } from "@/lib/storefront-url";

export type PaymentActionResult = { error: string | null };
const NOT_FOUND = "We couldn't find this order.";

/** The order must belong to the store of the host and to this browser (API-26). */
async function ownOrder(param: string, orderId: unknown) {
  const target = await getActionStore(param);
  if (!target || target.isPreview) return { error: STORE_UNAVAILABLE } as const;
  const order = await prisma.order.findFirst({ where: { id: String(orderId), storeId: target.storeId } });
  if (!order || !(await canAccessOrder(order))) return { error: NOT_FOUND } as const;
  return { error: null, target, order } as const;
}

const razorpaySchema = z.object({ razorpayOrderId: z.string().min(1).max(60), razorpayPaymentId: z.string().min(1).max(60), razorpaySignature: z.string().regex(/^[0-9a-f]{64}$/) });

/** After the Razorpay window. The signature only shows that the message is real; Razorpay is asked whether it is paid (SF-PAY-04). */
export async function confirmRazorpayPaymentAction(param: string, orderId: string, input: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }): Promise<PaymentActionResult & { status?: "PAID" | "PENDING" }> {
  const own = await ownOrder(param, orderId);
  if (own.error !== null) return { error: own.error };
  const parsed = razorpaySchema.safeParse(input);
  if (!parsed.success) return { error: "This payment could not be checked." };
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = parsed.data;
  const { storeId } = own.target;
  const payment = await prisma.payment.findFirst({ where: { storeId, orderId: own.order.id, provider: "RAZORPAY", providerOrderId: razorpayOrderId } });
  const gateway = payment && (await loadGateway(storeId, "RAZORPAY"));
  if (!payment || !(gateway?.adapter instanceof RazorpayPaymentProvider)) return { error: "This payment could not be checked." };
  if (!gateway.adapter.verifyBrowserReturn({ ourProviderOrderId: payment.providerOrderId!, paymentId: razorpayPaymentId, signature: razorpaySignature })) return { error: "This payment could not be checked." };
  const outcome = await checkPayment(payment.id, "BROWSER");
  revalidatePath(`${own.target.path}/order/${own.order.id}/confirmation`);
  // No answer is not a failure: the webhook or the scheduled check decides.
  return { error: null, status: outcome === "CONFIRMED" || outcome === "UNCHANGED" ? "PAID" : "PENDING" };
}

/** Try again, also with another provider, on the same order while its items are held (AC-PAY-06). */
export async function retryOrderPaymentAction(param: string, orderId: string, provider: string): Promise<PaymentActionResult> {
  const own = await ownOrder(param, orderId);
  if (own.error !== null) return { error: own.error };
  const { storeId } = own.target;
  if (!(await allowAttempt("pay-again", null, { key: own.order.id, limit: 10, windowSeconds: 1800 }))) return { error: TOO_MANY };
  const page = storefrontPath(param, `/order/${own.order.id}/confirmation`);
  // The last try may have worked without us knowing: ask before taking money a second time.
  const last = await prisma.payment.findFirst({ where: { orderId: own.order.id, storeId, providerOrderId: { not: null }, status: { in: ["PENDING", "FAILED"] } }, orderBy: { createdAt: "desc" } });
  if (last && (await checkPayment(last.id, "BROWSER")) === "CONFIRMED") redirect(page);

  if (provider === "COD") {
    const changed = await switchToCod(own.target.store, own.order.id);
    if (changed.error) return changed;
    redirect(page);
  }
  if (!isOnline(provider) || !(await loadGateway(storeId, provider))?.row.isEnabled) return { error: "This way to pay is not available." };
  const retry = await createRetry(storeId, own.order.id, provider);
  if ("error" in retry) {
    if (retry.error === "PAID") redirect(page);
    return { error: "This order has expired. Please add the items to your bag again." };
  }
  const origin = await getOrigin();
  const started = await startPaymentAttempt({ storeId, orderId: own.order.id, paymentId: retry.paymentId, orderPageUrl: `${origin}${page}`, returnUrl: `${origin}${storefrontPath(param, `/order/${own.order.id}/payment-return`)}` });
  if (started.kind === "REDIRECT") redirect(started.url);
  if (started.kind === "WINDOW") redirect(`${page}?payment=open`);
  return { error: "We couldn't reach the payment service. Please try again, or choose another way to pay." };
}
