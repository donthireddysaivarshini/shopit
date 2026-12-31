import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStoreByParam } from "@/lib/store-resolution";

export const dynamic = "force-dynamic";

/** Everything the store keeps about the signed-in customer, as a file (DPDP Act, right of access). */
export async function GET(_request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const store = await getStoreByParam((await context.params).subdomain);
  const shopper = store && (await getAuthenticatedShopper(store.id));
  if (!store || !shopper) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const own = { storeId: store.id, customerId: shopper.id };
  const [addresses, orders, wishlist, newsletter, reviews] = await Promise.all([
    prisma.customerAddress.findMany({ where: own, omit: { id: true, storeId: true, customerId: true } }),
    prisma.order.findMany({
      where: own, orderBy: { createdAt: "asc" },
      select: {
        orderNumber: true, createdAt: true, status: true, paymentMethod: true, paymentStatus: true, customerName: true, customerEmail: true, customerPhone: true, shippingAddress: true, totalInPaise: true,
        items: { select: { productNameSnapshot: true, variantLabelSnapshot: true, quantity: true, priceInPaiseSnapshot: true } },
      },
    }),
    prisma.wishlistItem.findMany({ where: own, select: { createdAt: true, product: { select: { name: true } } } }),
    prisma.newsletterSubscriber.findFirst({ where: { storeId: store.id, email: shopper.emailNormalized ?? "" }, select: { createdAt: true, unsubscribedAt: true } }),
    prisma.review.findMany({ where: own, select: { createdAt: true, rating: true, title: true, comment: true, authorName: true, authorLocation: true, product: { select: { name: true } } } }),
  ]);
  const { email, firstName, lastName, phone, acceptsMarketing, marketingConsentAt, createdAt, lastLoginAt } = shopper;
  const body = { store: store.name, exportedAt: new Date(), account: { email, firstName, lastName, phone, acceptsMarketing, marketingConsentAt, createdAt, lastLoginAt }, addresses, orders, wishlist, newsletter, reviews };
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="my-data.json"', "Cache-Control": "no-store" },
  });
}
