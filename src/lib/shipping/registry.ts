import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/crypto";
import { DelhiveryShippingProvider, type DelhiveryCredentials } from "@/lib/shipping/delhivery";
import { ShiprocketShippingProvider, type ShiprocketCredentials } from "@/lib/shipping/shiprocket";
import { SelfShipProvider } from "@/lib/shipping/self-ship";
import { MockShippingProvider } from "@/lib/shipping/mock";
import type { ShippingProvider, ShippingProviderKey } from "@/lib/shipping/types";

export const SUPPORTED_SHIPPING_PROVIDERS: ShippingProviderKey[] = [
  "DELHIVERY",
  "SHIPROCKET",
  "SELF_SHIP",
  "MOCK",
];

function shippingAad(storeId: string, provider: string): string {
  return `${storeId}:${provider.toUpperCase()}`;
}

/** Ties the key of the courier's messages to this store. */
export const courierSecretContext = (storeId: string, provider: string) => `${shippingAad(storeId, provider)}:webhook`;

export function encryptShippingCredentials(
  storeId: string,
  provider: ShippingProviderKey,
  creds: Record<string, unknown>
): string {
  return encryptSecret(JSON.stringify(creds), shippingAad(storeId, provider));
}

export function decryptShippingCredentials(
  storeId: string,
  provider: ShippingProviderKey,
  ciphertext: string
): Record<string, unknown> {
  if (!ciphertext) return {};
  return JSON.parse(decryptSecret(ciphertext, shippingAad(storeId, provider))) as Record<string, unknown>;
}

export function maskShippingCredentials(provider: ShippingProviderKey, creds: Record<string, unknown>): string {
  if (provider === "DELHIVERY") return maskSecret(String(creds.apiToken ?? ""));
  if (provider === "SHIPROCKET") return maskSecret(String(creds.password || creds.email || ""));
  if (provider === "SELF_SHIP") return "Self-ship";
  return "Mock Shipping";
}

export function buildShippingAdapter(
  provider: ShippingProviderKey,
  creds: Record<string, unknown>,
  isTestMode = true
): ShippingProvider {
  switch (provider) {
    case "DELHIVERY":
      return new DelhiveryShippingProvider({
        apiToken: String(creds.apiToken ?? ""),
        warehouseName: String(creds.warehouseName ?? ""),
        pickupPincode: creds.pickupPincode ? String(creds.pickupPincode) : undefined,
        environment: isTestMode ? "STAGING" : "PRODUCTION",
      } satisfies DelhiveryCredentials);
    case "SHIPROCKET":
      return new ShiprocketShippingProvider({
        email: String(creds.email ?? ""),
        password: String(creds.password ?? ""),
        pickupLocation: creds.pickupLocation ? String(creds.pickupLocation) : undefined,
      } satisfies ShiprocketCredentials);
    case "SELF_SHIP":
      return new SelfShipProvider();
    case "MOCK":
      if (process.env.NODE_ENV === "production") {
        throw new Error("The mock courier is disabled in production.");
      }
      return new MockShippingProvider();
  }
}

export async function getStoreShippingAdapter(
  storeId: string,
  preferredProvider?: ShippingProviderKey
): Promise<ShippingProvider> {
  if (preferredProvider && !(preferredProvider === "MOCK" && process.env.NODE_ENV === "production")) {
    const integ = await prisma.merchantIntegration.findUnique({
      where: { storeId_provider: { storeId, provider: preferredProvider } },
    });
    if (integ?.isEnabled) {
      const creds = integ.credentialsEnc
        ? decryptShippingCredentials(storeId, preferredProvider, integ.credentialsEnc)
        : {};
      return buildShippingAdapter(preferredProvider, creds, integ.isTestMode);
    }
  }

  const isProduction = process.env.NODE_ENV === "production";
  const enabled = await prisma.merchantIntegration.findFirst({
    where: { storeId, category: "SHIPPING", isEnabled: true, ...(isProduction ? { provider: { not: "MOCK" } } : {}) },
    orderBy: { updatedAt: "desc" },
  });
  if (enabled) {
    const provider = enabled.provider as ShippingProviderKey;
    const creds = enabled.credentialsEnc
      ? decryptShippingCredentials(storeId, provider, enabled.credentialsEnc)
      : {};
    return buildShippingAdapter(provider, creds, enabled.isTestMode);
  }

  return isProduction ? new SelfShipProvider() : new MockShippingProvider();
}
