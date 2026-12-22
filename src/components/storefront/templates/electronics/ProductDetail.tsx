import { ProductGallery } from "@/components/storefront/product-gallery";
import { AddToCartForm } from "@/components/storefront/add-to-cart-form";
import { VariantSelector } from "@/components/storefront/variant-selector";
import { ProductSpecs } from "@/components/storefront/product-specs";
import { RelatedProducts } from "@/components/storefront/related-products";
import { WishlistButton } from "@/components/storefront/wishlist-button";
import { RatingStars } from "@/components/storefront/rating-stars";
import { ReviewList } from "@/components/storefront/review-list";
import { ReviewForm } from "@/components/storefront/review-form";
import { formatPaise } from "@/lib/money";
import { renderRichText } from "@/lib/rich-text";
import { computeRatingStats } from "@/lib/reviews";
import type { TemplateProductDetailProps } from "@/lib/storefront-types";
import { fadeUpIn } from "@/lib/design-tokens";

export function ElectronicsProductDetail({
  store,
  subdomainParam,
  product,
  productFieldDefinitions,
  relatedProducts,
  isWishlisted,
}: TemplateProductDetailProps) {
  const hasVariants = product.variants.length > 0;
  const { avg, count } = computeRatingStats(product.reviews);

  return (
    <div>
      <div className={`grid gap-10 sm:grid-cols-2 ${fadeUpIn}`}>
        <ProductGallery
          images={product.images}
          alt={product.name}
          className="aspect-square w-full rounded-lg border border-slate-800 shadow-(--store-glow)"
        />
        <div>
          <div className="flex items-start justify-between gap-4">
            <h1 className="text-3xl font-bold">{product.name}</h1>
            <WishlistButton
              storeId={store.id}
              subdomainParam={subdomainParam}
              productId={product.id}
              isWishlisted={isWishlisted}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-400 ring-1 ring-inset ring-emerald-500/30">
              ● In stock
            </span>
            <span className="rounded-full bg-slate-500/10 px-2.5 py-1 text-[11px] font-semibold text-slate-300 ring-1 ring-inset ring-slate-500/30">
              Free shipping
            </span>
          </div>
          {count > 0 && (
            <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-400">
              <RatingStars rating={avg} /> {avg.toFixed(1)} ({count})
            </p>
          )}
          {hasVariants ? (
            <div className="mt-4">
              <VariantSelector
                storeId={store.id}
                subdomainParam={subdomainParam}
                productId={product.id}
                basePriceInPaise={product.priceInPaise}
                variants={product.variants}
              />
            </div>
          ) : (
            <>
              <p className="mt-3 text-2xl font-bold" style={{ color: "var(--store-primary)" }}>
                {formatPaise(product.priceInPaise)}
              </p>
              <div className="mt-6">
                <AddToCartForm
                  storeId={store.id}
                  subdomainParam={subdomainParam}
                  productId={product.id}
                  maxQuantity={product.inventory}
                />
              </div>
            </>
          )}
          <p className="mt-6 text-sm text-slate-400">{renderRichText(product.description)}</p>

          {productFieldDefinitions.length > 0 && (
            <div className="mt-6 rounded-lg border border-slate-800 p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">Specs</p>
              <ProductSpecs
                definitions={productFieldDefinitions}
                values={product.customFields}
                className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-slate-300"
              />
            </div>
          )}
        </div>
      </div>

      <section className="mt-16 max-w-lg">
        <h2 className="mb-4 text-lg font-bold">Reviews</h2>
        <ReviewList reviews={product.reviews} />
        <ReviewForm productId={product.id} subdomainParam={subdomainParam} productSlug={product.slug} />
      </section>

      <RelatedProducts store={store} products={relatedProducts} subdomainParam={subdomainParam} heading="Also compatible with" />
    </div>
  );
}
