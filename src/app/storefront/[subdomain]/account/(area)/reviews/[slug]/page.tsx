import Link from "next/link";
import { notFound } from "next/navigation";
import { accountLink } from "@/components/storefront/account-styles";
import { OrderPhoto } from "@/components/storefront/order-photo";
import { ReviewForm } from "@/components/storefront/review-form";
import { requireShopper } from "@/lib/customers/guard";
import { prisma } from "@/lib/db";
import { reviewableItems } from "@/lib/review-service";
import { readReviewSettings } from "@/lib/store-settings";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "Write a review" };

const WRITTEN = {
  PENDING: "Thanks for your review. It will appear once the store has approved it.", APPROVED: "Thanks for your review. It's now live.", REJECTED: "You have reviewed this item already. The store did not publish your review.",
};

/** Every "Write a review" link leads here: sign in first, then the form or the reason why there is none (SF-REV-02). */
export default async function WriteReviewPage({ params, searchParams }: { params: Promise<{ subdomain: string; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { subdomain, slug } = await params;
  const wanted = [(await searchParams).item].flat()[0];
  const { store, shopper } = await requireShopper(subdomain, `/account/reviews/${slug}${wanted ? `?item=${encodeURIComponent(wanted)}` : ""}`);
  const settings = readReviewSettings(store.settings);
  const product = await prisma.product.findFirst({ where: { storeId: store.id, slug, deletedAt: null }, select: { id: true, name: true, slug: true } });
  if (!settings.enabled || !product) notFound();
  const items = await reviewableItems(store.id, shopper.id, { productSlug: slug });
  const item = items.find((i) => i.orderItemId === wanted) ?? items[0];
  // The page is loaded again right after sending, so it has to say what happened with the review.
  const written = item ? null : await prisma.review.findFirst({ where: { storeId: store.id, productId: product.id, customerId: shopper.id }, orderBy: { createdAt: "desc" }, select: { status: true } });
  return (
    <div className="space-y-6 text-sm">
      <h1 className="text-2xl font-semibold">Write a review</h1>
      {item ? (
        <>
          <p className="flex items-center gap-4"><OrderPhoto url={item.imageUrl} /> {item.name}</p>
          <ReviewForm key={item.orderItemId} param={subdomain} orderItemId={item.orderItemId} name={[shopper.firstName, shopper.lastName && `${shopper.lastName[0]}.`].filter(Boolean).join(" ")} allowPhotos={settings.allowPhotos} />
        </>
      ) : (
        <p role="status">{written ? WRITTEN[written.status] : `Only customers who bought ${product.name} can review it, once it has been delivered.`}</p>
      )}
      <Link href={storefrontPath(subdomain, `/products/${product.slug}`)} className={accountLink}>Back to the product</Link>
    </div>
  );
}
