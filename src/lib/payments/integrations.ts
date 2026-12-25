import { prisma } from "@/lib/db";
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

/**
 * Returns the enabled checkout payment options for a store.
 * Falls back to PhonePe (legacy platform MVP mode) if no MerchantIntegration is enabled
 * so existing stores and E2E tests continue working seamlessly.
 */
export async function getStoreCheckoutPaymentOptions(
  storeId: string,
  subtotalInPaise: number
): Promise<CheckoutPaymentOption[]> {
  const integrations = await prisma.merchantIntegration.findMany({
    where: { storeId, category: "PAYMENT", isEnabled: true },
    orderBy: { provider: "asc" },
  });

  if (integrations.length === 0) {
    return [
      {
        provider: "PHONEPE",
        label: "Pay with PhonePe",
        description: "UPI, cards, wallets & net banking",
      },
    ];
  }

  const options: CheckoutPaymentOption[] = [];
  for (const integ of integrations) {
    const provider = integ.provider as PaymentProviderKey;
    if (provider === "MOCK" && process.env.NODE_ENV === "production") continue;

    if (provider === "COD") {
      const eligibility = evaluateCodEligibility(subtotalInPaise, integ.settings);
      options.push({
        provider: "COD",
        label: "Cash on Delivery (COD)",
        description: eligibility.eligible
          ? eligibility.feeInPaise > 0
            ? `Pay cash at delivery (+₹${(eligibility.feeInPaise / 100).toFixed(0)} COD fee)`
            : "Pay cash when your order arrives"
          : eligibility.reason,
        codSettings: (integ.settings ?? {}) as CodSettings,
        codEligible: eligibility.eligible,
        codFeeInPaise: eligibility.eligible ? eligibility.feeInPaise : 0,
        codIneligibleReason: eligibility.eligible ? undefined : eligibility.reason,
      });
    } else if (provider === "RAZORPAY") {
      options.push({
        provider: "RAZORPAY",
        label: "Pay with Razorpay",
        description: "UPI, credit/debit cards, net banking & wallets",
      });
    } else if (provider === "PHONEPE") {
      options.push({
        provider: "PHONEPE",
        label: "Pay with PhonePe",
        description: "UPI, cards & PhonePe wallet",
      });
    } else if (provider === "CASHFREE") {
      options.push({
        provider: "CASHFREE",
        label: "Pay with Cashfree",
        description: "UPI, cards & net banking",
      });
    } else if (provider === "MOCK") {
      options.push({
        provider: "MOCK",
        label: "Mock Gateway (Dev)",
        description: "Simulated instant payment for local testing",
      });
    }
  }

  if (options.length === 0) {
    options.push({
      provider: "PHONEPE",
      label: "Pay with PhonePe",
      description: "UPI, cards, wallets & net banking",
    });
  }

  // Keep online gateway ahead of COD unless only COD exists
  return options.sort((a, b) => (a.provider === "COD" ? 1 : b.provider === "COD" ? -1 : 0));
}
