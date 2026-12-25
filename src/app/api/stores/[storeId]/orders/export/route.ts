import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireStorePermission } from "@/lib/dal";
import { serializeOrdersCsv } from "@/lib/orders";
import type { OrderStatus } from "@/generated/prisma/client";

export async function GET(
  request: Request,
  context: { params: Promise<{ storeId: string }> }
) {
  const { storeId } = await context.params;
  await requireStorePermission(storeId, "ORDERS_READ");

  const url = new URL(request.url);
  const status = url.searchParams.get("status")?.toUpperCase();
  const q = url.searchParams.get("q")?.trim();

  const orders = await prisma.order.findMany({
    where: {
      storeId,
      ...(status && status !== "ALL" ? { status: status as OrderStatus } : {}),
      ...(q
        ? {
            OR: [
              { orderNumber: { contains: q, mode: "insensitive" } },
              { customerName: { contains: q, mode: "insensitive" } },
              { customerPhone: { contains: q, mode: "insensitive" } },
              { trackingNumber: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 5000,
    select: {
      orderNumber: true,
      createdAt: true,
      status: true,
      paymentMethod: true,
      paymentStatus: true,
      source: true,
      customerName: true,
      customerEmail: true,
      customerPhone: true,
      subtotalInPaise: true,
      discountInPaise: true,
      shippingInPaise: true,
      codFeeInPaise: true,
      totalInPaise: true,
      courierName: true,
      trackingNumber: true,
    },
  });

  const csv = serializeOrdersCsv(orders);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="orders-${storeId}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
