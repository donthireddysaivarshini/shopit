import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";

/**
 * Short service promises for storefront sections (C0 N-4, AC-TPL-03). Each one is derived from
 * a setting that is really switched on, so no template can promise what the store does not offer.
 */
export function buildStorePromises(input: {
  freeShippingThresholdInPaise: number;
  codEnabled: boolean;
  onlinePaymentEnabled: boolean;
  returnPolicyPublished: boolean;
}): string[] {
  const promises: string[] = [];
  if (input.freeShippingThresholdInPaise > 0) {
    promises.push(`Free delivery on orders above ${formatPaise(input.freeShippingThresholdInPaise)}`);
  }
  if (input.codEnabled) promises.push("Cash on delivery available");
  if (input.onlinePaymentEnabled) promises.push("Secure online payment");
  if (input.returnPolicyPublished) promises.push("Clear returns policy");
  return promises;
}

export async function getStorePromises(store: { id: string; freeShippingThresholdInPaise: number }): Promise<string[]> {
  const [payments, returnPolicies] = await Promise.all([
    prisma.merchantIntegration.findMany({
      where: { storeId: store.id, category: "PAYMENT", isEnabled: true },
      select: { provider: true },
    }),
    prisma.policyPage.count({
      where: { storeId: store.id, isPublished: true, slug: { in: ["refund-policy", "return-policy"] } },
    }),
  ]);
  return buildStorePromises({
    freeShippingThresholdInPaise: store.freeShippingThresholdInPaise,
    codEnabled: payments.some((p) => p.provider === "COD"),
    onlinePaymentEnabled: payments.some((p) => p.provider !== "COD"),
    returnPolicyPublished: returnPolicies > 0,
  });
}
