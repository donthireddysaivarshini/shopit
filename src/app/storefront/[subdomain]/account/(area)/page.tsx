import Link from "next/link";
import { accountLink } from "@/components/storefront/account-styles";
import { OrderList } from "@/components/storefront/account-orders";
import { requireShopper } from "@/lib/customers/guard";
import { prisma } from "@/lib/db";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "My account" };

export default async function AccountPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const { store, shopper } = await requireShopper(subdomain, "/account");
  const address = await prisma.customerAddress.findFirst({ where: { storeId: store.id, customerId: shopper.id, isDefault: true } });
  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-semibold">My account</h1>
      <section aria-labelledby="latest" className="space-y-3">
        <h2 id="latest" className="text-lg font-medium">Latest orders</h2>
        <OrderList storeId={store.id} customerId={shopper.id} param={subdomain} limit={3} />
        <Link href={storefrontPath(subdomain, "/account/orders")} className={accountLink}>All orders</Link>
      </section>
      <section aria-labelledby="address" className="space-y-2 text-sm">
        <h2 id="address" className="text-lg font-medium">Delivery address</h2>
        <p>{address ? `${address.recipientName}, ${address.addressLine}, ${address.city} ${address.pincode}` : "No address saved yet."}</p>
        <Link href={storefrontPath(subdomain, "/account/addresses")} className={accountLink}>{address ? "Change addresses" : "Add an address"}</Link>
      </section>
    </div>
  );
}
