import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { isOnline } from "@/lib/payments/attempts";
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
      include: { items: { include: { orderItem: true } }, refunds: { orderBy: { createdAt: "desc" }, take: 1 }, order: { select: { orderNumber: true, customerName: true, paymentMethod: true, shipments: { where: { status: "DELIVERED", direction: "FORWARD" }, select: { deliveredAt: true } } } } },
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

  const collects = await prisma.merchantIntegration.count({ where: { storeId, provider: "SHIPROCKET", isEnabled: true } });
  const photos = await prisma.mediaAsset.findMany({ where: { storeId, id: { in: returns.flatMap((r) => (Array.isArray(r.photos) ? r.photos.map(String) : [])) } }, select: { id: true, url: true } });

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
        canCollect={collects > 0}
        returns={returns.map((r) => {
          const delivered = r.order.shipments.flatMap((p) => p.deliveredAt?.getTime() ?? []);
          return {
            id: r.id, orderId: r.orderId, orderNumber: r.order.orderNumber, customerName: r.order.customerName, reason: r.reason, note: r.notes, status: r.status, isExchange: r.resolution === "EXCHANGE", resolved: r.resolvedAt !== null,
            daysAfterDelivery: delivered.length > 0 ? Math.max(0, Math.floor((r.requestedAt.getTime() - Math.max(...delivered)) / 86_400_000)) : null,
            refundAmountInPaise: r.refundAmountInPaise, refundState: r.refunds[0]?.status ?? null, refundError: r.refunds[0]?.failureMessage ?? null, paidOnline: isOnline(r.order.paymentMethod), reverseAwb: r.reverseAwb,
            photos: (Array.isArray(r.photos) ? r.photos : []).flatMap((id) => photos.find((p) => p.id === id)?.url ?? []),
            items: r.items.map((i) => ({ orderItemId: i.orderItemId, name: i.orderItem.variantLabelSnapshot ? `${i.orderItem.productNameSnapshot} (${i.orderItem.variantLabelSnapshot})` : i.orderItem.productNameSnapshot, quantity: i.quantity })),
          };
        })}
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
