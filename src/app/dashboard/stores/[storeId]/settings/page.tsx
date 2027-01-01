import Link from "next/link";
import { taxChoiceValue } from "@/lib/gst/tax-rules";
import { checkPagePermission } from "@/lib/dal";
import { storefrontHostLabel } from "@/lib/storefront-url";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { dnsRecords } from "@/lib/domains";
import type { DnsFacts } from "@/lib/domains/check";
import { MaintenanceForm } from "@/components/dashboard/maintenance-form";
import { SellerDetailsForm } from "@/components/dashboard/seller-details-form";
import { SearchTextsForm } from "@/components/dashboard/search-texts-form";
import { UnpublishButton } from "@/components/dashboard/publish-controls";
import { loadSellerDetails } from "@/lib/seller-form";
import { DomainForm, type DomainRow } from "@/components/dashboard/domain-form";
import { StoreCustomFieldsForm } from "@/components/dashboard/store-custom-fields-form";
import { StoreShippingForm } from "@/components/dashboard/store-shipping-form";
import { CloseStoreForm } from "@/components/dashboard/close-store-form";
import { AfterSaleSettingsForm, CheckoutSettingsForm, ShippingRules } from "@/components/dashboard/checkout-settings";
import { readCancelSettings, readCheckoutSettings, readReturnSettings } from "@/lib/store-settings";
import { TaxSettingsForm } from "@/components/dashboard/tax-settings-form";

export default async function StoreSettingsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "SETTINGS_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view store settings" />;
  }
  const { store, role } = ctx;
  const canEditDomains = hasStorePermission(role, "DOMAINS_WRITE");

  const [seller, storeFieldDefinitions, domains, taxSettings, shippingRules] = await Promise.all([
    loadSellerDetails(store),
    prisma.customFieldDefinition.findMany({
      where: { storeId, scope: "STORE" },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.domain.findMany({
      where: { storeId, type: "CUSTOM" },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    }),
    prisma.taxSettings.findUnique({ where: { storeId } }),
    prisma.shippingRule.findMany({ where: { storeId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true, minOrderInPaise: true, maxOrderInPaise: true, chargeInPaise: true, codAllowed: true } }),
  ]);

  const domainRows = domains.map((d): DomainRow => {
    const facts = d.dnsDetails as unknown as DnsFacts | null;
    const ok = [facts?.routed ?? null, d.status === "VERIFIED" || (facts?.owned ?? null)];
    return {
      id: d.id, hostname: d.hostname, isPrimary: d.isPrimary, registrar: d.registrarHint === "Your Domain Registrar" ? null : d.registrarHint, checked: d.lastCheckedAt?.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) ?? null,
      state: d.status === "FAILED" ? (d.brokenSince ? "broken" : "given-up") : d.status !== "VERIFIED" ? "waiting" : d.sslStatus === "ACTIVE" ? "live" : d.sslStatus === "ERROR" ? "broken" : "securing",
      records: dnsRecords(d.hostname, d.verificationToken).map((r, n) => ({ ...r, ok: ok[n] })), found: facts?.found ?? [], hints: facts?.hints ?? [],
    };
  });

  return (
    <div className="max-w-2xl space-y-8">
      <h1 className="text-3xl font-extrabold text-neutral-900">Settings</h1>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Store details</h2>
        <SellerDetailsForm storeId={storeId} values={seller} />
        <p className="mt-4 text-sm text-neutral-500">
          Subdomain: <span className="font-mono">{storefrontHostLabel(store.subdomain)}</span>
        </p>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Search engines</h2>
        <SearchTextsForm storeId={storeId} title={store.seoTitle ?? ""} description={store.seoDescription ?? ""} storeName={store.name} />
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Opening</h2>
        <MaintenanceForm storeId={storeId} on={store.maintenanceMode} message={store.maintenanceMessage ?? ""} />
        {store.status === "ACTIVE" && hasStorePermission(role, "BILLING_MANAGE") && <div className="mt-6 border-t border-neutral-200 pt-6"><UnpublishButton storeId={storeId} /></div>}
        {store.status === "DRAFT" && <p className="mt-6 border-t border-neutral-200 pt-6 text-sm">The store is not live. Shoppers cannot open it. <Link href={`/dashboard/stores/${storeId}/onboarding?step=8`} className="underline">Go live</Link></p>}
      </section>

      <section id="domains" className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Custom domains &amp; SSL</h2>
        {canEditDomains ? (
          <DomainForm storeId={storeId} domains={domainRows} />
        ) : (
          <p className="text-sm text-neutral-600">
            {domainRows.length > 0
              ? `Linked domains: ${domainRows.map((d) => `${d.hostname} (${d.state})`).join(", ")}`
              : "No custom domains configured."}{" "}
            <span className="text-neutral-400">Only store owners can modify custom domains.</span>
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Shipping rates</h2>
        <StoreShippingForm
          storeId={storeId}
          freeShippingThresholdInPaise={store.freeShippingThresholdInPaise}
          flatShippingInPaise={store.flatShippingInPaise}
        />
        <div className="mt-8 border-t border-neutral-200 pt-6"><ShippingRules storeId={storeId} rules={shippingRules} /></div>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Checkout</h2>
        <CheckoutSettingsForm storeId={storeId} values={readCheckoutSettings(store.settings)} />
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Returns, exchanges and cancelling</h2>
        <AfterSaleSettingsForm storeId={storeId} values={{ ...readReturnSettings(store.settings), shopperCanCancel: readCancelSettings(store.settings).customerCanCancelUntil === "BEFORE_SHIPMENT" }} />
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">GST &amp; invoicing</h2>
        <TaxSettingsForm
          storeId={storeId}
          initial={{
            gstin: taxSettings?.gstin ?? "",
            isCompositionScheme: taxSettings?.isCompositionScheme ?? false,
            pricesIncludeTax: taxSettings?.pricesIncludeTax ?? true,
            defaultTax: taxSettings ? taxChoiceValue({ taxClassKey: taxSettings.defaultTaxClassKey, gstRatePercent: taxSettings.defaultGstRatePercent }) : "",
            invoicePrefix: taxSettings?.invoicePrefix ?? "INV",
            creditNotePrefix: taxSettings?.creditNotePrefix ?? "CN",
          }}
        />
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Your own fields</h2>
        <StoreCustomFieldsForm storeId={storeId} definitions={storeFieldDefinitions} values={store.customFields} />
      </section>

      {hasStorePermission(role, "STORE_DELETE") && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Close this store</h2>
          <CloseStoreForm
            storeId={storeId}
            storeName={store.name}
            closedAt={store.deletionRequestedAt?.toISOString() ?? null}
          />
        </section>
      )}
    </div>
  );
}
