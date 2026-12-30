import { notFound } from "next/navigation";
import { AdminButton, AdminForm } from "@/components/admin/admin-form";
import { Card, dayOf, Facts, field, Table, when } from "@/components/admin/parts";
import { addMerchantSupportNoteAction, extendStoreTrialAction, giveStorePlanAction, sendOwnerResetAction, startSupportViewAction, toggleStoreSuspensionAction } from "@/lib/actions/admin-actions";
import { adminMay, requireAdmin } from "@/lib/admin-auth";
import { loadPlanState } from "@/lib/billing/subscriptions";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { getStorefrontUrl } from "@/lib/storefront-url";

export default async function AdminStorePage({ params }: { params: Promise<{ storeId: string }> }) {
  const admin = await requireAdmin();
  const { storeId } = await params;
  const store = await prisma.store.findUnique({ where: { id: storeId }, include: { owner: { select: { name: true, email: true, phone: true, emailVerified: true, createdAt: true, stores: { select: { id: true, name: true } } } }, template: { select: { name: true } }, domains: { orderBy: { createdAt: "asc" } }, _count: { select: { products: true, orders: true, customers: true, members: true } } } });
  if (!store) notFound();
  const [state, invoices, connections, activity, notes, plans, team] = await Promise.all([
    loadPlanState(storeId),
    prisma.billingInvoice.findMany({ where: { storeId }, orderBy: { issuedAt: "desc" }, take: 12 }),
    // Never the keys, also not masked.
    prisma.merchantIntegration.findMany({ where: { storeId }, orderBy: { provider: "asc" }, select: { provider: true, isEnabled: true, isTestMode: true, lastTestStatus: true, lastTestedAt: true, consecutiveFailures: true } }),
    prisma.activityLog.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, action: true, createdAt: true, actor: { select: { email: true } } } }),
    prisma.merchantSupportNote.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.plan.findMany({ orderBy: { priceInPaise: "asc" }, select: { id: true, name: true } }),
    prisma.adminUser.findMany({ select: { id: true, name: true } }),
  ]);
  const sub = state?.sub;
  const suspended = store.status === "SUSPENDED";
  const reason = (id: string) => <label className="block text-xs text-neutral-700">Reason<input id={id} name="reason" required minLength={3} maxLength={300} className={field} /></label>;
  return (
    <>
      <div>
        <h1 className="text-3xl font-extrabold">{store.name}</h1>
        <p className="text-sm"><a href={getStorefrontUrl(store.subdomain)} target="_blank" rel="noreferrer" className="underline">{getStorefrontUrl(store.subdomain)}</a></p>
      </div>
      <Card title="Store">
        <Facts facts={[["Status", `${store.status.toLowerCase()}${store.deletionRequestedAt ? ", closed by the owner" : ""}`], ["Template", store.template.name], ["Made on", dayOf(store.createdAt)], ["First opened", dayOf(store.publishedAt)], ["Products", store._count.products], ["Orders", store._count.orders], ["Customers", store._count.customers], ["Team", store._count.members], ["Owner", `${store.owner.name ?? ""} ${store.owner.email}`], ["Phone", store.owner.phone], ["Email confirmed", store.owner.emailVerified ? "yes" : "no"], ["Stores of this owner", store.owner.stores.map((s) => s.name).join(", ")]]} />
      </Card>
      <Card title="Plan">
        <Facts facts={[["Plan", sub ? `${sub.plan.name}, ${sub.billingCycle.toLowerCase()}` : "none"], ["Status", sub?.status.toLowerCase().replace("_", " ")], ["Paid through", sub?.provider.toLowerCase()], ["Trial ends", dayOf(sub?.trialEndsAt)], ["Paid until", dayOf(sub?.currentPeriodEnd)], ["Open without payment until", dayOf(sub?.graceEndsAt)], ["Next", state?.next ? `${state.next.planName}, ${formatPaise(state.next.totalInPaise)}` : sub?.cancelAtPeriodEnd ? "cancelled" : "-"]]} />
        <Table label="Invoices" head={["Invoice", "Date", "Total"]} empty="No invoices." rows={invoices.map((i) => [i.invoiceNumber, dayOf(i.issuedAt), formatPaise(i.totalInPaise)])} />
        {adminMay(admin.role, "MONEY") && (
          <div className="grid gap-6 border-t border-neutral-100 pt-4 sm:grid-cols-2">
            <AdminForm action={extendStoreTrialAction.bind(null, storeId)} label="Make the trial longer"><label className="block text-xs text-neutral-700">Days<input name="days" type="number" min={1} max={90} defaultValue={14} required className={field} /></label></AdminForm>
            <AdminForm action={giveStorePlanAction.bind(null, storeId)} label="Give a plan without payment" confirm={`Give ${store.name} a plan for free?`}>
              <label className="block text-xs text-neutral-700">Plan<select name="planId" className={field}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label className="block text-xs text-neutral-700">Months<input name="months" type="number" min={1} max={24} defaultValue={1} required className={field} /></label>
              {reason("give-reason")}
            </AdminForm>
          </div>
        )}
      </Card>
      {adminMay(admin.role, "STORES") && (
        <div className="grid gap-6 md:grid-cols-2">
          <Card title="Look at the dashboard">
            <p className="text-sm text-neutral-700">For 30 minutes, without changing anything. The owner sees your reason in the activity of the store.</p>
            <AdminForm action={startSupportViewAction.bind(null, storeId)} label="Open the support view">{reason("view-reason")}</AdminForm>
          </Card>
          <Card title={suspended ? "End the suspension" : "Suspend"}>
            {store.deletionRequestedAt ? <p className="text-sm">The owner has closed this store. Only the owner can reopen it.</p> : (
              <>
                <p className="text-sm text-neutral-700">{suspended ? "The store goes back to what it was before." : "Shoppers cannot open the store, no orders come in, and the team of the store can only look."}</p>
                <AdminForm action={toggleStoreSuspensionAction.bind(null, storeId, !suspended)} label={suspended ? "End the suspension" : "Suspend this store"} confirm={suspended ? undefined : `Suspend ${store.name}? Shoppers cannot open it any more.`}>{reason("suspend-reason")}</AdminForm>
              </>
            )}
            <div className="border-t border-neutral-100 pt-3"><AdminButton action={sendOwnerResetAction.bind(null, storeId)} label="Send the owner a link for a new password" confirm={`Send ${store.owner.email} a link for a new password?`} /></div>
          </Card>
        </div>
      )}
      <Card title="Domains and connections">
        <Table label="Domains" head={["Domain", "DNS", "Certificate", "Last checked"]} empty="No domains." rows={store.domains.map((d) => [d.hostname, d.status.toLowerCase(), d.type === "CUSTOM" ? d.sslStatus.toLowerCase() : "-", when(d.lastCheckedAt)])} />
        <Table label="Connections" head={["Provider", "On", "Mode", "Last test", "Failures in a row"]} empty="No connections." rows={connections.map((c) => [c.provider, c.isEnabled ? "yes" : "no", c.isTestMode ? "test" : "live", c.lastTestStatus ? `${c.lastTestStatus.toLowerCase()}, ${when(c.lastTestedAt)}` : "-", c.consecutiveFailures])} />
      </Card>
      <Card title="Notes of the team">
        {adminMay(admin.role, "STORES") && <AdminForm action={addMerchantSupportNoteAction.bind(null, storeId)} label="Save the note"><label className="block text-xs text-neutral-700">Note<textarea name="note" rows={2} maxLength={2000} required className={field} /></label></AdminForm>}
        <ul className="space-y-2 text-sm">{notes.map((n) => <li key={n.id} className="rounded-lg bg-neutral-50 p-3"><span className="whitespace-pre-line">{n.note}</span><span className="mt-1 block text-xs text-neutral-600">{team.find((t) => t.id === n.adminUserId)?.name}, {when(n.createdAt)}</span></li>)}</ul>
      </Card>
      <Card title="Activity of the store"><Table label="Activity" head={["When", "What", "Who"]} empty="Nothing yet." rows={activity.map((a) => [when(a.createdAt), a.action.toLowerCase().replaceAll("_", " "), a.actor?.email ?? "system"])} /></Card>
    </>
  );
}
