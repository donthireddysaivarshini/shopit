import { AdminForm } from "@/components/admin/admin-form";
import { Card, dayOf, field, Table } from "@/components/admin/parts";
import { savePlanAction, savePlanCouponAction } from "@/lib/actions/admin-actions";
import { adminMay, requireAdmin } from "@/lib/admin-auth";
import { platformSeller, taxNote } from "@/lib/billing/pricing";
import { prisma } from "@/lib/db";
import { parseEntitlements } from "@/lib/entitlements";

export default async function AdminPlansPage() {
  const admin = await requireAdmin();
  const [plans, coupons] = await Promise.all([prisma.plan.findMany({ orderBy: { priceInPaise: "asc" }, include: { _count: { select: { subscriptions: true } } } }), prisma.planCoupon.findMany({ orderBy: { createdAt: "desc" }, take: 100 })]);
  const seller = platformSeller();
  const text = (label: string, name: string, value: string | number, type = "text") => <label className="block text-xs text-neutral-700">{label}<input name={name} type={type} step={type === "number" ? "any" : undefined} defaultValue={value} required className={field} /></label>;
  return (
    <>
      <h1 className="text-3xl font-extrabold">Plans</h1>
      <p className="text-sm text-neutral-700">Invoices come from {seller.legalName}{seller.gstin ? `, GSTIN ${seller.gstin}` : ", which has no GST number"}. {taxNote()}.</p>
      <div className="grid gap-6 lg:grid-cols-3">
        {plans.map((p) => {
          const e = parseEntitlements(p.entitlements);
          return (
            <Card key={p.id} title={p.name}>
              <p className="text-xs text-neutral-600">{p._count.subscriptions} store(s)</p>
              {adminMay(admin.role, "PLATFORM") ? (
                <AdminForm action={savePlanAction.bind(null, p.id)} label={`Save ${p.name}`} confirm="Save? The public price page changes at once.">
                  {text("Name", "name", p.name)}{text("Price a month (₹)", "price", p.priceInPaise / 100, "number")}{text("Price a year (₹), 0: not offered", "yearly", p.yearlyPriceInPaise / 100, "number")}
                  <label className="block text-xs text-neutral-700">What it offers, one line each<textarea name="features" rows={5} defaultValue={(Array.isArray(p.features) ? (p.features as string[]) : []).join("\n")} className={field} /></label>
                  {text("Products", "maxProducts", e.maxProducts, "number")}{text("People, with the owner", "maxStaff", e.maxStaff, "number")}{text("Days of reports", "analyticsHistoryDays", e.analyticsHistoryDays, "number")}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="customDomain" defaultChecked={e.customDomain} /> Own domain</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="removePoweredBy" defaultChecked={e.removePoweredBy} /> Can hide &quot;Powered by Shopit&quot;</label>
                </AdminForm>
              ) : <p className="text-sm">₹{p.priceInPaise / 100} a month, ₹{p.yearlyPriceInPaise / 100} a year</p>}
            </Card>
          );
        })}
      </div>
      <Card title="Discount codes">
        <p className="text-sm text-neutral-700">The discount counts for every payment of a subscription that was started with the code.</p>
        <Table label="Discount codes" head={["Code", "Discount", "Used", "Until", "On"]} empty="No codes yet." rows={coupons.map((c) => [c.code, `${c.discountPercent}%`, `${c.redeemedCount}${c.maxRedemptions ? ` of ${c.maxRedemptions}` : ""}`, dayOf(c.expiresAt), c.isActive ? "yes" : "no"])} />
        {adminMay(admin.role, "MONEY") && (
          <AdminForm action={savePlanCouponAction} label="Save the code" className="grid items-end gap-3 border-t border-neutral-100 pt-4 sm:grid-cols-5">
            {text("Code (an existing one is changed)", "code", "")}{text("Discount in %", "percent", "", "number")}
            <label className="block text-xs text-neutral-700">How often (empty: no limit)<input name="limit" type="number" min={1} className={field} /></label>
            <label className="block text-xs text-neutral-700">Last day (empty: no end)<input name="until" type="date" className={field} /></label>
            <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked /> On</label>
          </AdminForm>
        )}
      </Card>
    </>
  );
}
