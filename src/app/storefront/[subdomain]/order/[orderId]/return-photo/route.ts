import { NextResponse } from "next/server";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { canAccessOrder } from "@/lib/order-access";
import { takeShopperPhoto } from "@/lib/shopper-photo";
import { getStoreByParam } from "@/lib/store-resolution";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** One photo for a return, from the shopper who may open this order (SF-RET-07). */
export async function POST(request: Request, context: { params: Promise<{ subdomain: string; orderId: string }> }) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  const order = store && (await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, select: { id: true, storeId: true, customerId: true, orderNumber: true } }));
  if (!store || !order || !(await canAccessOrder(order))) return fail("Not found", 404);
  if (!(await allowAttempt("return-photo", { limit: 20, windowSeconds: 3600 }, { key: order.id, limit: 20, windowSeconds: 86_400 }))) return fail(TOO_MANY, 429);
  return takeShopperPhoto(request, { storeId: store.id, folder: "returns", alt: `Photo for the return of order ${order.orderNumber}` });
}
