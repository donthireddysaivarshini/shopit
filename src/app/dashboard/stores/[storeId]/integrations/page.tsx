import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { getWebhookOrigin } from "@/lib/request-origin";
import { IntegrationsHub, type IntegrationCardData } from "@/components/dashboard/integrations-hub";
import {
  ShippingIntegrationsPanel,
  type ShippingIntegrationItem,
} from "@/components/dashboard/shipping-integrations-panel";

export default async function IntegrationsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "INTEGRATIONS_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view integrations" />;
  }

  const canEdit = hasStorePermission(ctx.role, "INTEGRATIONS_WRITE");
  const rows = await prisma.merchantIntegration.findMany({ where: { storeId } });
  const byProvider = new Map(rows.map((r) => [r.provider, r]));
  const webhookOrigin = getWebhookOrigin();

  const phase9Enabled = process.env.PHASE_9_PAYMENTS_ENABLED === "true";

  const defs: Array<{
    provider: IntegrationCardData["provider"];
    title: string;
    description: string;
  }> = [
    ...(phase9Enabled
      ? [
          {
            provider: "RAZORPAY" as const,
            title: "Razorpay",
            description: "Accept UPI, cards, net banking & wallets directly into your Razorpay account (0% Shopit fee).",
          },
        ]
      : []),
    {
      provider: "PHONEPE",
      title: "PhonePe v2 OAuth",
      description: "Standard Checkout v2 using OAuth 2.0 client credentials and authenticated webhooks.",
    },
    ...(phase9Enabled
      ? [
          {
            provider: "CASHFREE" as const,
            title: "Cashfree PG v3",
            description: "Accept UPI, cards & net banking with your Cashfree merchant account.",
          },
        ]
      : []),
    {
      provider: "COD",
      title: "Cash on Delivery (COD)",
      description: "Allow cash payment on delivery with optional fee and min/max order rules.",
    },
    ...(process.env.NODE_ENV !== "production"
      ? [
          {
            provider: "MOCK" as const,
            title: "Mock Gateway (Dev)",
            description: "Local test gateway for exercising checkout webhooks without real credentials.",
          },
        ]
      : []),
  ];

  const items: IntegrationCardData[] = defs.map((d) => {
    const row = byProvider.get(d.provider);
    return {
      provider: d.provider,
      title: d.title,
      description: d.description,
      isEnabled: row?.isEnabled ?? false,
      isTestMode: row?.isTestMode ?? true,
      credentialMask: row?.credentialMask ?? "",
      lastTestStatus: row?.lastTestStatus ?? null,
      lastTestError: row?.lastTestError ?? null,
      settings: (row?.settings && typeof row.settings === "object" ? row.settings : {}) as IntegrationCardData["settings"],
      webhookUrl: `${webhookOrigin}/api/webhooks/payments/${d.provider.toLowerCase()}/${storeId}`,
    };
  });

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Integrations</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Connect your own payment gateways. API keys are encrypted at rest with AES-256-GCM and never shown again after saving.
        </p>
      </div>
      <IntegrationsHub storeId={storeId} items={items} canEdit={canEdit} />
      <ShippingIntegrationsPanel
        storeId={storeId}
        canEdit={canEdit}
        items={[
          {
            provider: "DELHIVERY",
            title: "Delhivery B2C",
            description: "Automated AWB generation, packing slips, pincode serviceability & tracking.",
            isEnabled: byProvider.get("DELHIVERY")?.isEnabled ?? false,
            isTestMode: byProvider.get("DELHIVERY")?.isTestMode ?? true,
            credentialMask: byProvider.get("DELHIVERY")?.credentialMask ?? "",
          },
          {
            provider: "SHIPROCKET",
            title: "Shiprocket",
            description: "Multi-courier aggregator with automated pickup and tracking.",
            isEnabled: byProvider.get("SHIPROCKET")?.isEnabled ?? false,
            isTestMode: byProvider.get("SHIPROCKET")?.isTestMode ?? true,
            credentialMask: byProvider.get("SHIPROCKET")?.credentialMask ?? "",
          },
          {
            provider: "SELF_SHIP",
            title: "Self-ship",
            description: "Print labels and ship using your own local courier.",
            isEnabled: byProvider.get("SELF_SHIP")?.isEnabled ?? false,
            isTestMode: false,
            credentialMask: "Self-ship",
          },
          ...(process.env.NODE_ENV !== "production"
            ? [
                {
                  provider: "MOCK" as const,
                  title: "Mock Shipping (Dev)",
                  description: "Simulated courier AWB & EDD for local testing.",
                  isEnabled: byProvider.get("MOCK")?.isEnabled ?? false,
                  isTestMode: true,
                  credentialMask: "Mock Shipping",
                },
              ]
            : []),
        ] satisfies ShippingIntegrationItem[]}
      />
    </div>
  );
}
