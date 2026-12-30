"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { computeRazorpaySignature, getRazorpayWebhookSecret } from "@/lib/billing/provider";
import { addCycle, type BillingCycle } from "@/lib/billing/pricing";
import { prisma } from "@/lib/db";
import { getWebhookOrigin } from "@/lib/request-origin";

const OUTCOMES = ["pay", "allow", "fail"] as const;

/** Stands in for Razorpay on a developer's computer: sends the same signed messages to the real address. */
export async function simulateRazorpayBillingAction(formData: FormData): Promise<void> {
  if (process.env.NODE_ENV === "production") throw new Error("The payment simulator does not exist in production.");
  const id = z.string().min(1).parse(formData.get("id"));
  const outcome = z.enum(OUTCOMES).parse(formData.get("outcome"));
  const attempt = await prisma.payment.findFirstOrThrow({ where: { providerOrderId: id, provider: "MOCK", purpose: "SUBSCRIPTION_MANDATE" }, include: { subscription: { select: { storeId: true } } } });
  const cycle = (attempt.rawResponse as { cycle: BillingCycle }).cycle;
  const now = new Date();
  const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
  const subscription = { entity: { id, current_start: seconds(now), current_end: seconds(addCycle(now, cycle)) } };
  const send = async (event: string, more: object = {}) => {
    const body = JSON.stringify({ event, created_at: seconds(now), payload: { subscription, ...more } });
    // The target is fixed here, never taken from the page.
    const res = await fetch(`${getWebhookOrigin()}/api/webhooks/razorpay/billing`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-razorpay-signature": computeRazorpaySignature(body, getRazorpayWebhookSecret()), "x-razorpay-event-id": `mock_${id}_${event}_${now.getTime()}` }, body,
    });
    if (!res.ok) throw new Error(`The message was refused (HTTP ${res.status}).`);
  };
  if (outcome !== "fail") await send("subscription.authenticated");
  if (outcome === "pay") await send("subscription.charged", { payment: { entity: { id: `pay_mock_${now.getTime()}`, amount: attempt.amountInPaise, currency: "INR", status: "captured" } } });
  if (outcome === "fail") await send("subscription.pending");
  redirect(`/dashboard/stores/${attempt.subscription!.storeId}/billing`);
}
