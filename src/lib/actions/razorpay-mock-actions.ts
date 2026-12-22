"use server";

import { redirect } from "next/navigation";
import { computeRazorpaySignature, getRazorpayWebhookSecret } from "@/lib/billing/provider";

export async function simulateRazorpayBillingAction(formData: FormData) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Mock Razorpay billing is disabled in production.");
  }

  const event = String(formData.get("event") ?? "subscription.activated") as
    | "subscription.activated"
    | "invoice.payment_failed"
    | "subscription.halted";
  const subscriptionId = String(formData.get("subscriptionId") ?? "");
  const providerSubscriptionId = String(formData.get("providerSubscriptionId") ?? "");
  const amount = Number(formData.get("amount") ?? 0);
  const redirectUrl = String(formData.get("redirectUrl") ?? "/dashboard");
  const callbackUrl = String(formData.get("callbackUrl") ?? "");

  const payload = {
    event,
    payload: {
      subscription: {
        entity: {
          id: providerSubscriptionId,
          notes: { subscriptionId },
        },
      },
      payment: {
        entity: {
          id: `pay_mock_${Date.now()}`,
          amount,
        },
      },
    },
  };

  const rawBody = JSON.stringify(payload);
  const signature = computeRazorpaySignature(rawBody, getRazorpayWebhookSecret());

  const res = await fetch(callbackUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": signature,
      "x-razorpay-event-id": `evt_mock_${subscriptionId}_${event}_${Date.now()}`,
    },
    body: rawBody,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Mock billing webhook failed (${res.status}): ${errText}`);
  }

  redirect(redirectUrl);
}
