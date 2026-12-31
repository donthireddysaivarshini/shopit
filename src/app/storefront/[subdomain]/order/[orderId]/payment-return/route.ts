import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canAccessOrder } from "@/lib/order-access";
import { checkPayment } from "@/lib/payments/attempts";
import { getStoreByParam } from "@/lib/store-resolution";
import { originFromHost, storefrontPath } from "@/lib/storefront-url";

export const dynamic = "force-dynamic";

/** Back from a provider with its own page (PhonePe). The visit proves nothing: the provider is asked (SF-PAY-04). */
export async function GET(request: Request, context: { params: Promise<{ subdomain: string; orderId: string }> }) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  const order = store && (await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, select: { id: true, storeId: true, customerId: true } }));
  if (!store || !order || !(await canAccessOrder(order))) return new NextResponse("Not Found", { status: 404 });
  const payment = await prisma.payment.findFirst({ where: { orderId, storeId: store.id, providerOrderId: { not: null } }, orderBy: { createdAt: "desc" }, select: { id: true } });
  if (payment) await checkPayment(payment.id, "BROWSER");
  return NextResponse.redirect(new URL(storefrontPath(subdomain, `/order/${orderId}/confirmation`), originFromHost(request.headers.get("host") ?? "")), 303);
}
