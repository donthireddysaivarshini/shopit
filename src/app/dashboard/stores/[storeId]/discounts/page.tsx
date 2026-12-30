import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { DiscountForm, type DiscountFormValues } from "@/components/dashboard/discount-form";
import { DeleteDiscountButton } from "@/components/dashboard/delete-discount-button";
import { ToggleDiscountButton } from "@/components/dashboard/toggle-discount-button";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { describeDiscount } from "@/lib/discounts/evaluator";
import { formatPaise } from "@/lib/money";

const EMPTY: DiscountFormValues = {
  code: "", title: "", type: "PERCENT", value: "", isAutomatic: false, minOrderRupees: "", maxDiscountRupees: "", usageLimitTotal: "", usageLimitPerCustomer: "", appliesTo: "ALL", customerEligibility: "EVERYONE",
  startsAt: "", expiresAt: "", targetIds: [], codeLocked: false,
};
const dayInIndia = (date: Date | null) => (date ? new Date(date.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) : "");
const rupees = (paise: number | null) => (paise ? String(paise / 100) : "");

function stateOf(d: { isActive: boolean; startsAt: Date | null; expiresAt: Date | null; usageLimitTotal: number | null; usageCount: number }, now = new Date()): string {
  if (d.expiresAt && d.expiresAt <= now) return "Ended";
  if (d.usageLimitTotal !== null && d.usageCount >= d.usageLimitTotal) return "Used up";
  if (!d.isActive) return "Paused";
  return d.startsAt && d.startsAt > now ? "Scheduled" : "Active";
}

export default async function DiscountsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ storeId }, { edit }] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "DISCOUNTS_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage discount codes" />;

  const [discounts, products, collections, given] = await Promise.all([
    prisma.discount.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, include: { targets: true, _count: { select: { redemptions: true } } } }),
    prisma.product.findMany({ where: { storeId, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.collection.findMany({ where: { storeId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.discountRedemption.groupBy({ by: ["discountId"], where: { storeId }, _sum: { amountInPaise: true } }),
  ]);
  const editing = discounts.find((d) => d.id === edit);
  const uses = editing ? await prisma.discountRedemption.findMany({ where: { storeId, discountId: editing.id }, orderBy: { createdAt: "desc" }, take: 25, include: { order: { select: { id: true, orderNumber: true, customerName: true } } } }) : [];
  const values: DiscountFormValues = editing
    ? {
        code: editing.code, title: editing.title ?? "", type: editing.type === "BUY_X_GET_Y" ? "PERCENT" : editing.type, value: editing.type === "FIXED" ? rupees(editing.value) : editing.type === "PERCENT" ? String(editing.value) : "",
        isAutomatic: editing.isAutomatic, minOrderRupees: rupees(editing.minOrderInPaise), maxDiscountRupees: rupees(editing.maxDiscountInPaise), usageLimitTotal: String(editing.usageLimitTotal ?? ""), usageLimitPerCustomer: String(editing.usageLimitPerCustomer ?? ""),
        appliesTo: editing.appliesTo, customerEligibility: editing.customerEligibility, startsAt: dayInIndia(editing.startsAt), expiresAt: editing.expiresAt ? dayInIndia(new Date(editing.expiresAt.getTime() - 1)) : "",
        targetIds: editing.targets.map((t) => t.targetId), codeLocked: editing.usageCount > 0,
      }
    : EMPTY;

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Discount codes</h1>
        <p className="mt-1 text-sm text-neutral-600">An order that is not paid or is cancelled gives its use back.</p>
      </div>
      {discounts.length > 0 && (
        <ul className="space-y-2">
          {discounts.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="font-mono font-semibold text-neutral-900">{d.code}</span>{d.isAutomatic && " (automatic)"}
                <span className="block text-neutral-600">{describeDiscount(d)}</span>
                <span className="block text-neutral-600">Used {d.usageCount}{d.usageLimitTotal ? ` of ${d.usageLimitTotal}` : ""} times, {formatPaise(given.find((g) => g.discountId === d.id)?._sum.amountInPaise ?? 0)} given</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="rounded-full border border-neutral-300 px-2.5 py-0.5 text-xs">{stateOf(d)}</span>
                <Link href={`/dashboard/stores/${storeId}/discounts?edit=${d.id}#form`} className="underline" aria-label={`Edit ${d.code}`}>Edit</Link>
                <ToggleDiscountButton storeId={storeId} discountId={d.id} isActive={d.isActive} />
                {d.usageCount === 0 && d._count.redemptions === 0 && <DeleteDiscountButton storeId={storeId} discountId={d.id} code={d.code} />}
              </span>
            </li>
          ))}
        </ul>
      )}
      <section id="form" className="space-y-3">
        <h2 className="text-lg font-semibold">{editing ? `Edit ${editing.code}` : "New discount"}</h2>
        <DiscountForm key={editing ? `${editing.id}-${editing.updatedAt.getTime()}` : `new-${discounts.length}`} storeId={storeId} discountId={editing?.id ?? null} values={values} products={products} collections={collections} />
      </section>
      {editing && uses.length > 0 && (
        <section className="space-y-3 text-sm">
          <h2 className="text-lg font-semibold">Orders that used {editing.code}</h2>
          <ul className="space-y-1">{uses.map((u) => <li key={u.id}><Link href={`/dashboard/stores/${storeId}/orders/${u.order.id}`} className="underline">{u.order.orderNumber}</Link>, {u.order.customerName}: {formatPaise(u.amountInPaise)} off</li>)}</ul>
          {editing._count.redemptions > uses.length && <p className="text-neutral-600">The newest {uses.length} of {editing._count.redemptions} are shown.</p>}
        </section>
      )}
    </div>
  );
}
