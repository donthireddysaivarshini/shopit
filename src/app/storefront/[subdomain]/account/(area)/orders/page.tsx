import Link from "next/link";
import { OrderList, orderPages } from "@/components/storefront/account-orders";
import { requireShopper } from "@/lib/customers/guard";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "My orders" };

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ subdomain: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ subdomain }, sp] = await Promise.all([params, searchParams]);
  const { store, shopper } = await requireShopper(subdomain, "/account/orders");
  const pages = await orderPages(store.id, shopper.id);
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const to = (n: number) => storefrontPath(subdomain, `/account/orders?page=${n}`);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">My orders</h1>
      <OrderList storeId={store.id} customerId={shopper.id} param={subdomain} page={page} />
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-5 text-sm">
          {page > 1 && <Link href={to(page - 1)} className="underline">Newer</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={to(page + 1)} className="underline">Older</Link>}
        </nav>
      )}
    </div>
  );
}
