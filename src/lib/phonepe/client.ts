import { getPhonePeConfig } from "@/lib/phonepe/config";
import { buildChecksum, verifyChecksum } from "@/lib/phonepe/checksum";
import type {
  CreateSubscriptionSetupInput,
  ExecuteSubscriptionTransactionInput,
  PhonePeInitiateResult,
} from "@/lib/phonepe/types";

// VERIFY AGAINST CURRENT PHONEPE DOCS BEFORE GOING LIVE.
// Endpoint paths and payload field names below reflect PhonePe's PG Standard
// Checkout (salt-key) API at the time this was written. PhonePe's newer
// Subscription/Autopay product may require OAuth bearer auth instead — this
// file is the single place to update if so; nothing outside lib/phonepe/
// depends on these specifics.
const SUBSCRIPTION_SETUP_PATH = "/subscriptions/v2/setup";
const SUBSCRIPTION_EXECUTE_PATH = "/subscriptions/v2/execute";

function toBase64(json: unknown): string {
  return Buffer.from(JSON.stringify(json)).toString("base64");
}

function fromBase64(base64: string): unknown {
  return JSON.parse(Buffer.from(base64, "base64").toString("utf-8"));
}

async function postToPhonePe(path: string, payload: unknown): Promise<unknown> {
  const { merchantId, saltKey, saltIndex, baseUrl } = getPhonePeConfig();
  const base64Payload = toBase64(payload);
  const checksum = buildChecksum(base64Payload + path, saltKey, saltIndex);

  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-VERIFY": checksum,
      "X-MERCHANT-ID": merchantId,
    },
    body: JSON.stringify({ request: base64Payload }),
  });

  if (!response.ok) {
    throw new Error(`PhonePe request to ${path} failed with status ${response.status}`);
  }
  return response.json();
}

/** Builds a mock PhonePe S2S webhook payload + matching X-VERIFY, exactly as real PhonePe would send it. */
export function buildMockWebhookCall(data: Record<string, unknown>): { body: { response: string }; headers: Record<string, string> } {
  const { saltKey, saltIndex } = getPhonePeConfig();
  const responsePayload = {
    success: true,
    code: "PAYMENT_SUCCESS",
    message: "Your payment is successful.",
    data,
  };
  const base64Response = toBase64(responsePayload);
  const checksum = buildChecksum(base64Response, saltKey, saltIndex);
  return { body: { response: base64Response }, headers: { "X-VERIFY": checksum } };
}

export async function createSubscriptionSetup(input: CreateSubscriptionSetupInput): Promise<PhonePeInitiateResult> {
  const { merchantId, isMock } = getPhonePeConfig();

  if (isMock) {
    const mockUrl = new URL("/dev/phonepe-mock", input.redirectUrl);
    mockUrl.searchParams.set("purpose", "subscription-mandate");
    mockUrl.searchParams.set("merchantSubscriptionId", input.merchantSubscriptionId);
    mockUrl.searchParams.set("amount", String(input.maxAmountInPaise));
    mockUrl.searchParams.set("redirectUrl", input.redirectUrl);
    mockUrl.searchParams.set("callbackUrl", input.callbackUrl);
    return { success: true, redirectUrl: mockUrl.toString(), raw: { mock: true } };
  }

  const payload = {
    merchantId,
    merchantSubscriptionId: input.merchantSubscriptionId,
    authWorkflowType: "TRANSACTION",
    amountType: "MAX",
    amount: input.maxAmountInPaise,
    frequency: input.frequency,
    redirectUrl: input.redirectUrl,
    callbackUrl: input.callbackUrl,
  };

  const raw = await postToPhonePe(SUBSCRIPTION_SETUP_PATH, payload);
  const redirectUrl = (raw as { data?: { redirectInfo?: { url?: string } } })?.data?.redirectInfo?.url;
  if (!redirectUrl) throw new Error("PhonePe response did not include a redirect URL");
  return { success: true, redirectUrl, raw };
}

export async function executeSubscriptionTransaction(
  input: ExecuteSubscriptionTransactionInput
): Promise<PhonePeInitiateResult> {
  const { merchantId, isMock } = getPhonePeConfig();

  if (isMock) {
    return { success: true, redirectUrl: "", raw: { mock: true, merchantTransactionId: input.merchantTransactionId } };
  }

  const payload = {
    merchantId,
    merchantSubscriptionId: input.merchantSubscriptionId,
    merchantTransactionId: input.merchantTransactionId,
    amount: input.amountInPaise,
  };

  const raw = await postToPhonePe(SUBSCRIPTION_EXECUTE_PATH, payload);
  return { success: true, redirectUrl: "", raw };
}

export function verifyWebhookSignature(rawBodyResponseField: string, xVerifyHeader: string | null): boolean {
  if (!xVerifyHeader) return false;
  const { saltKey, saltIndex } = getPhonePeConfig();
  return verifyChecksum(rawBodyResponseField, saltKey, xVerifyHeader, saltIndex);
}

export function decodeWebhookPayload<T = unknown>(rawBodyResponseField: string): T {
  return fromBase64(rawBodyResponseField) as T;
}
