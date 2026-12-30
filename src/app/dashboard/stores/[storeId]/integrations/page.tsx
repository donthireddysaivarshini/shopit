import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { getWebhookOrigin } from "@/lib/request-origin";
import { readPrivacySettings } from "@/lib/store-settings";
import { GoogleSignInPanel } from "@/components/dashboard/google-signin-panel";
import { GOOGLE_SIGNIN, isGoogleConfigured } from "@/lib/customers/google";
import { FeedPanel } from "@/components/dashboard/feed-panel";
import { FEED_PROVIDER, feedHealth, feedSettingsSchema } from "@/lib/feed/google";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { TrackingPanel } from "@/components/dashboard/tracking-panel";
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
  const feed = byProvider.get(FEED_PROVIDER);
  const feedSettings = feedSettingsSchema.parse(feed?.settings ?? {});
  const shopOrigin = await getCanonicalOrigin(ctx.store);
  const health = feed?.isEnabled ? await feedHealth({ id: storeId, name: ctx.store.name, origin: shopOrigin }, feedSettings) : null;

  const defs: Array<{
    provider: IntegrationCardData["provider"];
    title: string;
    description: string;
  }> = [
    { provider: "RAZORPAY", title: "Razorpay", description: "UPI, cards, net banking and wallets. The money goes straight to your own Razorpay account." },
    {
      provider: "PHONEPE",
      title: "PhonePe",
      description: "UPI, cards and net banking on the PhonePe page. The money goes straight to your own PhonePe account.",
    },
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
webhookUrl: row?.webhookToken ? `${webhookOrigin}/api/webhooks/payments/${d.provider.toLowerCase()}/${row.webhookToken}` : null,
      lastWebhookAt: row?.lastWebhookAt?.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) ?? null,
      isConnected: Boolean(row?.credentialsEnc),
      isDefault: row?.isDefault ?? false,
      hasError: row?.isEnabled === true && row.lastTestStatus === "ERROR",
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
        items={([
          ["SHIPROCKET", "Shiprocket", "Many couriers in one account: booking, labels, pickup and tracking."],
          ["SELF_SHIP", "Self-ship", "Print labels and send parcels yourself or with a local courier."],
          ...(process.env.NODE_ENV !== "production" ? [["MOCK", "Mock Shipping (Dev)", "Pretend courier for local testing."] as const] : []),
        ] as const).map(([provider, title, description]): ShippingIntegrationItem => {
          const row = byProvider.get(provider);
          const config = (row?.publicConfig ?? {}) as { pickups?: string[]; pickupLocation?: string };
          return {
            provider, title, description, isEnabled: row?.isEnabled ?? false, isTestMode: false, credentialMask: row?.credentialMask ?? "", pickups: config.pickups ?? [], pickupLocation: config.pickupLocation ?? "",
            webhookUrl: provider === "SHIPROCKET" && row?.webhookToken ? `${webhookOrigin}/api/webhooks/courier/${row.webhookToken}` : null,
            lastWebhookAt: row?.lastWebhookAt?.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) ?? null,
          };
        })}
      />
      <TrackingPanel
        storeId={storeId} canEdit={canEdit} askFirst={readPrivacySettings(ctx.store.settings).cookieConsent === "REQUIRED"}
        saved={Object.fromEntries(rows.filter((r) => r.category === "ANALYTICS").map((r) => [r.provider, { id: String((r.publicConfig as { id?: string } | null)?.id ?? ""), isEnabled: r.isEnabled, hasSecret: r.credentialsEnc !== "", problem: r.lastTestStatus === "ERROR" ? r.lastTestError : null }]))}
      />
      <GoogleSignInPanel storeId={storeId} canEdit={canEdit} isAvailable={isGoogleConfigured()} isEnabled={byProvider.get(GOOGLE_SIGNIN)?.isEnabled ?? false} />
      <FeedPanel storeId={storeId} canEdit={canEdit} url={`${shopOrigin}/feeds/google.xml`} isEnabled={feed?.isEnabled ?? false} settings={feedSettings} health={health} />
    </div>
  );
}
