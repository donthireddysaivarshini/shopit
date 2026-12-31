import Link from "next/link";
import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { CHOICE_GROUPS, toChoiceGroups } from "@/lib/catalog/choices";
import { SELLABLE_VARIANTS } from "@/lib/catalog/sellable";
import { ManualOrderForm, type ManualOrderProductOption } from "@/components/dashboard/manual-order-form";

export default async function NewManualOrderPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "ORDERS_FULFILL");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="create manual orders" />;
  }

  const products = await prisma.product.findMany({
    where: { storeId, deletedAt: null },
    include: { variants: SELLABLE_VARIANTS, modifierGroups: CHOICE_GROUPS },
    orderBy: { name: "asc" },
    take: 200,
  });

  const options: ManualOrderProductOption[] = products.map((p) => ({
    id: p.id,
    name: p.name,
    priceInPaise: p.priceInPaise,
    groups: toChoiceGroups(p.modifierGroups),
    variants: p.variants.map((v) => ({
      id: v.id,
      label: v.title || `${v.optionName}: ${v.optionValue}`,
      priceInPaise: v.priceInPaise ?? p.priceInPaise + v.priceAdjustmentInPaise,
    })),
  }));

  return (
    <div className="space-y-5">
      <div>
        <Link href={`/dashboard/stores/${storeId}/orders`} prefetch={false} className="text-xs font-semibold text-neutral-500 hover:underline">
          ← Back to orders
        </Link>
        <h1 className="mt-1 text-3xl font-extrabold text-neutral-900">New manual order</h1>
        <p className="mt-1 text-sm text-neutral-500">Record a phone or WhatsApp order and deduct stock atomically.</p>
      </div>
      <ManualOrderForm storeId={storeId} products={options} />
    </div>
  );
}
