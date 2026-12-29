import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { ShopperAccountPanel, type ShopperAccountViewData } from "@/components/storefront/shopper-account-panel";

export const metadata = { ...PRIVATE_PAGE, title: "Account" };

export default async function ShopperAccountPage({
  params,
}: {
  params: Promise<{ subdomain: string }>;
}) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const shopper = await getAuthenticatedShopper(store.id);
  let viewData: ShopperAccountViewData | null = null;

  if (shopper) {
    const [addresses, orders] = await Promise.all([
      prisma.customerAddress.findMany({
        where: { storeId: store.id, customerId: shopper.id },
        orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      }),
      prisma.order.findMany({
        where: { storeId: store.id, customerId: shopper.id },
        orderBy: { createdAt: "desc" },
        include: { items: { select: { quantity: true } } },
        take: 50,
      }),
    ]);

    viewData = {
      id: shopper.id,
      phone: shopper.phone,
      name: shopper.name,
      email: shopper.email,
      addresses: addresses.map((a) => ({
        id: a.id,
        label: a.label,
        recipientName: a.recipientName,
        phone: a.phone,
        addressLine: a.addressLine,
        city: a.city,
        state: a.state,
        pincode: a.pincode,
        isDefault: a.isDefault,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        totalInPaise: o.totalInPaise,
        createdAt: o.createdAt.toISOString(),
        itemCount: o.items.reduce((sum, i) => sum + i.quantity, 0),
      })),
    };
  }

  return <ShopperAccountPanel subdomainParam={subdomain} shopper={viewData} />;
}
