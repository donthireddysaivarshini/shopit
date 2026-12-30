import { notFound } from "next/navigation";
import { TrackOrder } from "@/components/storefront/track-order";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";

export const metadata = { ...PRIVATE_PAGE, title: "Track your order" };

export default async function TrackOrderPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  if (!(await getStoreByParam(subdomain))) notFound();
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold">Track your order</h1>
      <TrackOrder param={subdomain} />
    </div>
  );
}
