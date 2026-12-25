import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { ReturnsAndCodManager } from "@/components/dashboard/returns-and-cod-manager";

export default async function ReturnsAndCodPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "ORDERS_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view returns and COD remittance" />;
  }

  const [returns, codShipments] = await Promise.all([
    prisma.returnRequest.findMany({
      where: { storeId },
      include: { order: { select: { orderNumber: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.shipment.findMany({
      where: { storeId, codAmountInPaise: { gt: 0 } },
      include: { order: { select: { orderNumber: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Returns &amp; COD</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Manage customer return requests, reverse pickups, refunds, and COD settlement tracking.
        </p>
      </div>
      <ReturnsAndCodManager
        storeId={storeId}
        canFulfill={hasStorePermission(ctx.role, "ORDERS_FULFILL")}
        canCancelRefund={hasStorePermission(ctx.role, "ORDERS_CANCEL_REFUND")}
        returns={returns.map((r) => ({
          id: r.id,
          orderId: r.orderId,
          orderNumber: r.order.orderNumber,
          customerPhone: r.customerPhone,
          reason: r.reason,
          status: r.status,
          refundAmountInPaise: r.refundAmountInPaise,
          reverseAwb: r.reverseAwb,
          createdAt: r.createdAt.toISOString(),
        }))}
        codShipments={codShipments.map((s) => ({
          id: s.id,
          orderId: s.orderId,
          orderNumber: s.order.orderNumber,
          awbNumber: s.awbNumber,
          courierName: s.courierName,
          codAmountInPaise: s.codAmountInPaise,
          codRemitted: s.codRemitted,
          codUtr: s.codUtr,
          status: s.status,
        }))}
      />
    </div>
  );
}
