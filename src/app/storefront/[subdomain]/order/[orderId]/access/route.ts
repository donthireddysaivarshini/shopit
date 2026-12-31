import { prisma } from "@/lib/db";
import { grantOrderAccess, verifyOrderAccessToken } from "@/lib/order-access";
import { getStoreByParam } from "@/lib/store-resolution";
import { storeNotFoundResponse } from "@/lib/storefront-status";

export const dynamic = "force-dynamic";

/** Private order link: checks the token, remembers it in a cookie, and drops it from the address. */
export async function GET(
  request: Request,
  context: { params: Promise<{ subdomain: string; orderId: string }> }
) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  const order = store
    ? await prisma.order.findFirst({
        where: { id: orderId, storeId: store.id },
        select: { id: true, storeId: true, accessVersion: true },
      })
    : null;

  if (!order || !verifyOrderAccessToken(order, new URL(request.url).searchParams.get("t"))) {
    return storeNotFoundResponse();
  }

  await grantOrderAccess(order.storeId, order.id);
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/order/${order.id}/confirmation`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
