import { AccessDenied } from "@/components/dashboard/access-denied";
import { IntegrationsHub, type IntegrationCardData } from "@/components/dashboard/integrations-hub";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { hasStorePermission } from "@/lib/rbac";
import { getWebhookOrigin } from "@/lib/request-origin";

/** Which ways to pay a shopper sees. The switch and the keys are two things: switching off keeps the keys. */
export default async function PaymentsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "INTEGRATIONS_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view payment methods" />;
  const canEdit = hasStorePermission(ctx.role, "INTEGRATIONS_WRITE");
  // The same list the checkout uses, so this page cannot promise anything else.
  const [rows, offered] = await Promise.all([prisma.merchantIntegration.findMany({ where: { storeId, category: "PAYMENT" } }), getStoreCheckoutPaymentOptions(storeId, 0)]);
  const byProvider = new Map(rows.map((r) => [r.provider, r]));
  const webhookOrigin = getWebhookOrigin();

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
      title: "Cash on delivery",
      description: "The customer pays in cash at the door. You can add a fee and limits.",
    },
    ...(process.env.NODE_ENV !== "production"
      ? [
          {
            provider: "MOCK" as const,
            title: "Practice payments",
            description: "Only on this test installation: pretends to take a payment. No real money, and never in a live shop.",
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
        <h1 className="text-3xl font-extrabold text-neutral-900">Payments</h1>
        <p className="mt-1 text-sm text-neutral-600">Choose how customers of this store can pay. Every store has its own settings.</p>
      </div>
      {offered.length === 0 ? (
        <p role="alert" className="rounded-xl border-2 border-neutral-900 bg-white p-4 text-sm"><strong>Nobody can order now.</strong> No way to pay is working. Switch on cash on delivery, or connect Razorpay or PhonePe.</p>
      ) : (
        <p className="rounded-xl border border-neutral-200 bg-white p-4 text-sm"><strong>Customers can pay with:</strong> {offered.map((o) => items.find((i) => i.provider === o.provider)?.title ?? o.label).join(", ")}</p>
      )}
      <IntegrationsHub storeId={storeId} items={items} canEdit={canEdit} />
    </div>
  );
}
