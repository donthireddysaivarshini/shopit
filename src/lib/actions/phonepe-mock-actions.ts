"use server";

import { redirect } from "next/navigation";
import { buildMockWebhookCall } from "@/lib/phonepe/client";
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

  const callbackUrl = assertAllowedLocalUrl(rawCallbackUrl, allowedOrigins, ["/api/webhooks/phonepe/"]);
  const redirectUrl = assertAllowedLocalUrl(rawRedirectUrl, allowedOrigins, ["/dashboard/", "/storefront/"]);

  const state = outcome === "success" ? "COMPLETED" : "FAILED";
  const transactionId = `MOCKTXN_${Date.now()}`;

  const data =
    purpose === "subscription-mandate"
      ? {
          merchantSubscriptionId: String(formData.get("merchantSubscriptionId")),
          merchantTransactionId: `${String(formData.get("merchantSubscriptionId"))}_mandate`,
          transactionId,
          amount,
          state,
        }
      : {
          merchantTransactionId: String(formData.get("merchantTransactionId")),
          transactionId,
          amount,
          state,
        };

  const { body, headers } = buildMockWebhookCall(data);

  await fetch(callbackUrl.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

  redirect(redirectUrl.toString());
}
