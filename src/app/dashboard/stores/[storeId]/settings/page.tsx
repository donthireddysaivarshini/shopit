import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { StoreNameForm } from "@/components/dashboard/store-name-form";
import { DomainForm, type DomainRow } from "@/components/dashboard/domain-form";
import { StoreCustomFieldsForm } from "@/components/dashboard/store-custom-fields-form";

export default async function StoreSettingsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "DOMAINS_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view store settings" />;
  }
  const { store, role } = ctx;
  const canEditDomains = hasStorePermission(role, "DOMAINS_WRITE");

  const [storeFieldDefinitions, domains] = await Promise.all([
    prisma.customFieldDefinition.findMany({
      where: { storeId, scope: "STORE" },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.domain.findMany({
      where: { storeId },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    }),
  ]);

  const domainRows: DomainRow[] = domains.map((d) => ({
    id: d.id,
    hostname: d.hostname,
    isPrimary: d.isPrimary,
    status: d.status,
    verificationToken: d.verificationToken,
    registrarHint: d.registrarHint,
    sslStatus: d.sslStatus,
    hints:
      d.dnsDetails && typeof d.dnsDetails === "object" && !Array.isArray(d.dnsDetails) && Array.isArray((d.dnsDetails as { hints?: unknown }).hints)
        ? ((d.dnsDetails as { hints: string[] }).hints ?? [])
        : [],
  }));

  return (
    <div className="max-w-2xl space-y-8">
      <h1 className="text-3xl font-extrabold text-neutral-900">Settings</h1>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">General</h2>
        <StoreNameForm storeId={storeId} name={store.name} />
        <p className="mt-4 text-sm text-neutral-500">
          Subdomain: <span className="font-mono">{store.subdomain}.shopit.app</span>
        </p>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Custom domains &amp; SSL</h2>
        {canEditDomains ? (
          <DomainForm storeId={storeId} domains={domainRows} />
        ) : (
          <p className="text-sm text-neutral-600">
            {domainRows.length > 0
              ? `Linked domains: ${domainRows.map((d) => `${d.hostname} (${d.status})`).join(", ")}`
              : "No custom domains configured."}{" "}
            <span className="text-neutral-400">Only store owners can modify custom domains.</span>
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Store details</h2>
        <StoreCustomFieldsForm storeId={storeId} definitions={storeFieldDefinitions} values={store.customFields} />
      </section>
    </div>
  );
}
