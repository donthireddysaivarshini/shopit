"use server";

import { redirect } from "next/navigation";
import { buildMockWebhookCall } from "@/lib/phonepe/client";
import { signMockPaymentWebhook } from "@/lib/payments/mock";
import { getPhonePeConfig } from "@/lib/phonepe/config";
import { getOrigin, getWebhookOrigin } from "@/lib/request-origin";

function assertAllowedLocalUrl(rawUrl: string, allowedOrigins: string[], allowedPathPrefixes: string[]): URL {
  const parsed = new URL(rawUrl);
  const matchesOrigin = allowedOrigins.some((origin) => parsed.origin === origin);
  const matchesPath = allowedPathPrefixes.some((prefix) => parsed.pathname.startsWith(prefix));
  if (!matchesOrigin || !matchesPath) {
    throw new Error("Disallowed mock callback or redirect URL.");
  }
  return parsed;
}

/**
 * Dev-only: simulates PhonePe completing a checkout/mandate by calling our
 * own webhook route with a correctly checksummed payload, then bouncing the
 * browser back to the redirectUrl — exercising the exact same code path a
 * real PhonePe callback would, without ever touching PhonePe's servers.
 */
export async function simulatePhonePeAction(formData: FormData): Promise<void> {
  if (process.env.NODE_ENV === "production" || !getPhonePeConfig().isMock) {
    throw new Error("PhonePe mock simulator is disabled outside local mock mode.");
  }

  const purpose = String(formData.get("purpose"));
  const outcome = String(formData.get("outcome")) as "success" | "failure";
  const amount = Number(formData.get("amount"));
  const rawRedirectUrl = String(formData.get("redirectUrl"));
  const rawCallbackUrl = String(formData.get("callbackUrl"));

  const requestOrigin = await getOrigin();
  const webhookOrigin = getWebhookOrigin();
  const allowedOrigins = [requestOrigin, webhookOrigin];

  const callbackUrl = assertAllowedLocalUrl(rawCallbackUrl, allowedOrigins, ["/api/webhooks/phonepe/", "/api/webhooks/payments/mock/"]);
  const redirectUrl = assertAllowedLocalUrl(rawRedirectUrl, allowedOrigins, ["/dashboard/", "/order/"]);

  const state = outcome === "success" ? "COMPLETED" : "FAILED";
  const transactionId = `MOCKTXN_${Date.now()}`;
  const send = (body: string, headers: Record<string, string>) => fetch(callbackUrl.toString(), { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body });

  if (purpose === "subscription-mandate") {
    const id = String(formData.get("merchantSubscriptionId"));
    const { body, headers } = buildMockWebhookCall({ merchantSubscriptionId: id, merchantTransactionId: `${id}_mandate`, transactionId, amount, state });
    await send(JSON.stringify(body), headers);
  } else {
    const body = JSON.stringify({ eventId: transactionId, merchantTransactionId: String(formData.get("merchantTransactionId")), providerPaymentId: transactionId, amountInPaise: amount, status: state });
    await send(body, { "x-mock-signature": signMockPaymentWebhook(body) });
  }

  redirect(redirectUrl.toString());
}
