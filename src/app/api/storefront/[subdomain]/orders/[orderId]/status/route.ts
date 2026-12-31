import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { canAccessOrder } from "@/lib/order-access";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ subdomain: string; orderId: string }> }
) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store) {
    return NextResponse.json({ error: "Store not found" }, { status: 404 });
  }

  const order = await prisma.order.findFirst({
    where: { id: orderId, storeId: store.id },
    select: {
      id: true,
      storeId: true,
      customerId: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      updatedAt: true,
      payments: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true, provider: true },
      },
    },
  });

  if (!order || !(await canAccessOrder(order))) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    provider: order.payments[0]?.provider ?? null,
    updatedAt: order.updatedAt.toISOString(),
  });
}
