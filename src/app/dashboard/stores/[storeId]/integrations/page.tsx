import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { getWebhookOrigin } from "@/lib/request-origin";
import { readPrivacySettings } from "@/lib/store-settings";
import { GoogleSignInPanel } from "@/components/dashboard/google-signin-panel";
import { callbackUrl, GOOGLE_SIGNIN, isGoogleConfigured } from "@/lib/customers/google";
import { FeedPanel } from "@/components/dashboard/feed-panel";
import { FEED_PROVIDER, feedHealth, feedSettingsSchema } from "@/lib/feed/google";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { TrackingPanel } from "@/components/dashboard/tracking-panel";
import Link from "next/link";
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

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Integrations</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Couriers, analytics, Google sign-in and the product feed. Keys are stored encrypted and never shown again.
        </p>
      </div>
      <p className="rounded-xl border border-neutral-200 bg-white p-5 text-sm">Razorpay, PhonePe and cash on delivery are under <Link href={`/dashboard/stores/${storeId}/payments`} className="font-semibold underline">Payments</Link>.</p>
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
      <GoogleSignInPanel storeId={storeId} canEdit={canEdit} isShared={isGoogleConfigured()} isEnabled={byProvider.get(GOOGLE_SIGNIN)?.isEnabled ?? false} ownClient={byProvider.get(GOOGLE_SIGNIN)?.credentialMask || null} callbackUrl={callbackUrl()} />
      <FeedPanel storeId={storeId} canEdit={canEdit} url={`${shopOrigin}/feeds/google.xml`} isEnabled={feed?.isEnabled ?? false} settings={feedSettings} health={health} />
    </div>
  );
}
