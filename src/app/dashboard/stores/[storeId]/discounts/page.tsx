import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { DiscountForm } from "@/components/dashboard/discount-form";
import { ToggleDiscountButton } from "@/components/dashboard/toggle-discount-button";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { formatPaise } from "@/lib/money";

export default async function DiscountsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "DISCOUNTS_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage discount codes" />;
  }

  const discounts = await prisma.discount.findMany({ where: { storeId }, orderBy: { createdAt: "desc" } });

  return (
    <div className="max-w-xl space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Discount codes</h1>
        <p className="mt-1 text-sm text-neutral-500">Shoppers can apply these at checkout.</p>
      </div>

      {discounts.length > 0 && (
        <ul className="space-y-2">
          {discounts.map((discount) => (
            <li
              key={discount.id}
              className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm"
            >
              <span>
                <span className="font-mono font-semibold text-neutral-900">{discount.code}</span>{" "}
                <span className="text-neutral-400">
                  ({discount.type === "PERCENT" ? `${discount.value}% off` : `${formatPaise(discount.value)} off`})
                </span>
              </span>
              <span className="flex items-center gap-3">
                <StatusBadge status={discount.isActive ? "ACTIVE" : "SUSPENDED"} />
                <ToggleDiscountButton storeId={storeId} discountId={discount.id} isActive={discount.isActive} />
              </span>
            </li>
          ))}
        </ul>
      )}

      <DiscountForm storeId={storeId} />
    </div>
  );
}
