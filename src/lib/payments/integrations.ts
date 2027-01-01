import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/crypto";
import { RazorpayPaymentProvider } from "@/lib/payments/razorpay";
import { PhonePeV2PaymentProvider } from "@/lib/payments/phonepe-v2";
import { CashfreePaymentProvider } from "@/lib/payments/cashfree";
import { MockPaymentProvider } from "@/lib/payments/mock";
import { evaluateCodEligibility } from "@/lib/payments/cod";
import type {
  CashfreeCredentials,
  CodSettings,
  PaymentProvider,
  PaymentProviderKey,
  PhonePeV2Credentials,
  RazorpayCredentials,
} from "@/lib/payments/types";

export const SUPPORTED_PAYMENT_PROVIDERS: PaymentProviderKey[] = [
  "RAZORPAY",
  "PHONEPE",
  "CASHFREE",
  "COD",
  "MOCK",
];

function integrationAad(storeId: string, provider: string): string {
  return `${storeId}:${provider.toUpperCase()}`;
}

export function encryptIntegrationCredentials(
  storeId: string,
  provider: PaymentProviderKey,
  credentials: Record<string, unknown>
): string {
  return encryptSecret(JSON.stringify(credentials), integrationAad(storeId, provider));
}

export function decryptIntegrationCredentials<T = Record<string, unknown>>(
  storeId: string,
  provider: PaymentProviderKey,
  ciphertext: string
): T {
  if (!ciphertext) return {} as T;
  const json = decryptSecret(ciphertext, integrationAad(storeId, provider));
  return JSON.parse(json) as T;
}

export function computeCredentialMask(provider: PaymentProviderKey, creds: Record<string, unknown>): string {
  if (provider === "RAZORPAY") {
    return maskSecret(String(creds.keySecret || creds.keyId || ""));
  }
  if (provider === "PHONEPE") {
    return maskSecret(String(creds.clientSecret || creds.clientId || ""));
  }
  if (provider === "CASHFREE") {
    return maskSecret(String(creds.secretKey || creds.appId || ""));
  }
  if (provider === "COD") {
    return "Cash on Delivery";
  }
  return "Dev Mock";
}

export function buildPaymentAdapter(
  provider: PaymentProviderKey,
  creds: Record<string, unknown>,
  isTestMode: boolean
): PaymentProvider {
  switch (provider) {
    case "RAZORPAY":
      return new RazorpayPaymentProvider({
        keyId: String(creds.keyId ?? ""),
        keySecret: String(creds.keySecret ?? ""),
        webhookSecret: creds.webhookSecret ? String(creds.webhookSecret) : undefined,
      } satisfies RazorpayCredentials);
    case "PHONEPE":
      return new PhonePeV2PaymentProvider({
        clientId: String(creds.clientId ?? ""),
        clientSecret: String(creds.clientSecret ?? ""),
        clientVersion: String(creds.clientVersion ?? "1"),
        webhookUsername: creds.webhookUsername ? String(creds.webhookUsername) : undefined,
        webhookPassword: creds.webhookPassword ? String(creds.webhookPassword) : undefined,
        environment: isTestMode ? "SANDBOX" : "PRODUCTION",
      } satisfies PhonePeV2Credentials);
    case "CASHFREE":
      return new CashfreePaymentProvider({
        appId: String(creds.appId ?? ""),
        secretKey: String(creds.secretKey ?? ""),
        webhookSecret: creds.webhookSecret ? String(creds.webhookSecret) : undefined,
        environment: isTestMode ? "SANDBOX" : "PRODUCTION",
      } satisfies CashfreeCredentials);
    case "MOCK":
      return new MockPaymentProvider();
    default:
      throw new Error(`Provider ${provider} does not use an online payment adapter.`);
  }
}

export async function getDecryptedPaymentIntegration(storeId: string, provider: PaymentProviderKey) {
  const row = await prisma.merchantIntegration.findUnique({
    where: { storeId_provider: { storeId, provider } },
  });
  if (!row) return null;

  const credentials = row.credentialsEnc
    ? decryptIntegrationCredentials<Record<string, unknown>>(storeId, provider, row.credentialsEnc)
    : {};
  const webhookSecret = row.webhookSecretEnc
    ? decryptSecret(row.webhookSecretEnc, `${integrationAad(storeId, provider)}:webhook`)
    : null;

  return { row, credentials, webhookSecret };
}

export function encryptWebhookSecret(storeId: string, provider: PaymentProviderKey, secret: string): string {
  return encryptSecret(secret, `${integrationAad(storeId, provider)}:webhook`);
}

export type CheckoutPaymentOption = {
  provider: PaymentProviderKey;
  label: string;
  description: string;
  codSettings?: CodSettings;
  codEligible?: boolean;
  codFeeInPaise?: number;
  codIneligibleReason?: string;
};

/** The ways to pay that work now. A provider that refused the keys is left out until the owner has fixed them (AC-PAY-08). */
export async function getStoreCheckoutPaymentOptions(storeId: string, subtotalInPaise: number): Promise<CheckoutPaymentOption[]> {
  const rows = await prisma.merchantIntegration.findMany({
    where: { storeId, category: "PAYMENT", isEnabled: true, provider: { in: ["RAZORPAY", "PHONEPE", "COD", "MOCK"] } }, orderBy: [{ isDefault: "desc" }, { provider: "asc" }],
  });
  const online: CheckoutPaymentOption[] = [];
  const cash: CheckoutPaymentOption[] = [];
  for (const row of rows) {
    if (row.provider === "COD") {
      const rules = evaluateCodEligibility(subtotalInPaise, row.settings);
      cash.push({
        provider: "COD", label: "Cash on Delivery (COD)", codSettings: (row.settings ?? {}) as CodSettings, codEligible: rules.eligible, codFeeInPaise: rules.eligible ? rules.feeInPaise : 0, codIneligibleReason: rules.eligible ? undefined : rules.reason,
        description: !rules.eligible ? rules.reason : rules.feeInPaise > 0 ? `Pay cash at delivery (fee ${formatPaise(rules.feeInPaise)})` : "Pay cash when your order arrives",
      });
      continue;
    }
    // Switched on without keys is not a way to pay.
    if (row.lastTestStatus === "ERROR" || (row.provider !== "MOCK" && !row.credentialsEnc) || (row.provider === "MOCK" && process.env.NODE_ENV === "production")) continue;
    const test = row.isTestMode && row.provider !== "MOCK" ? "Test mode, no real payment. " : "";
    online.push({
      provider: row.provider as PaymentProviderKey, label: row.provider === "MOCK" ? "Mock Gateway (Dev)" : online.some((o) => o.provider !== "MOCK") ? `Pay with ${row.provider === "PHONEPE" ? "PhonePe" : "Razorpay"}` : "Pay online",
      description: test + (row.provider === "MOCK" ? "Simulated instant payment for local testing" : "UPI, cards, net banking and wallets"),
    });
  }
  return [...online, ...cash];
}
