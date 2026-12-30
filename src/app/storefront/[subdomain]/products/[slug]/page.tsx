import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { pageMetadata, plainExcerpt } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";
import { FashionProductPage, fashionProductMetadata } from "@/components/storefront/fashion-product";
import { isSectioned } from "@/lib/themes/page";
import { getTemplateComponents } from "@/lib/template-registry";
import { getRelatedProducts } from "@/lib/related-products";
import { getWishlist } from "@/lib/wishlist";
import { ProductImage } from "@/components/storefront/product-image";
import { safeJsonLd } from "@/lib/seo";
import { isProductInStock, SELLABLE_PRODUCT_WHERE, SELLABLE_VARIANTS } from "@/lib/catalog/sellable";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ subdomain: string; slug: string }>;
}): Promise<Metadata> {
  const { subdomain, slug } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) return {};
  if (isSectioned(store)) return fashionProductMetadata(store, slug);
  const product = await prisma.product.findFirst({
    where: { storeId: store.id, slug, ...SELLABLE_PRODUCT_WHERE },
    select: { name: true, slug: true, seoTitle: true, seoDescription: true, description: true, images: true },
  });
  if (!product) return {};
  return pageMetadata({
    title: product.seoTitle || product.name,
    description: product.seoDescription || plainExcerpt(product.description),
    path: `/products/${product.slug}`,
    image: product.images[0],
  });
}

export default async function StorefrontProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ subdomain: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { subdomain, slug } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();
  if (isSectioned(store)) return <FashionProductPage store={store} param={subdomain} slug={slug} searchParams={await searchParams} />;

  const product = await prisma.product.findUnique({
    where: { storeId_slug: { storeId: store.id, slug } },
    include: {
      variants: SELLABLE_VARIANTS,
      reviews: { where: { status: "APPROVED", store: { NOT: { settings: { path: ["reviews", "enabled"], equals: false } } } }, orderBy: { createdAt: "desc" } },
      faqs: { orderBy: { sortOrder: "asc" } },
      sizeChart: true,
    },
  });

  if (!product) {
    const redirectRow = await prisma.slugRedirect.findUnique({
      where: {
        storeId_entityType_oldSlug: { storeId: store.id, entityType: "PRODUCT", oldSlug: slug },
      },
    });
    if (redirectRow) {
      permanentRedirect(storefrontPath(subdomain, `/products/${redirectRow.newSlug}`));
    }
    notFound();
  }

  if (!product.isActive || product.deletedAt !== null) notFound();

  const [productFieldDefinitions, relatedProducts, wishlist] = await Promise.all([
    prisma.customFieldDefinition.findMany({ where: { storeId: store.id, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
    getRelatedProducts(store.id, product.id),
    getWishlist(store.id),
  ]);

  const { ProductDetail } = getTemplateComponents(store.template.key);
  const chartHeaders = Array.isArray(product.sizeChart?.headers) ? (product.sizeChart.headers as string[]) : [];
  const chartImage = product.sizeChart?.imageMediaId
    ? await prisma.mediaAsset.findFirst({ where: { id: product.sizeChart.imageMediaId, storeId: store.id }, select: { url: true, alt: true } })
    : null;
  const chartRows = Array.isArray(product.sizeChart?.rows) ? (product.sizeChart.rows as string[][]) : [];

  return (
    <div className="space-y-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd({
            "@context": "https://schema.org",
            "@type": "Product",
            name: product.name,
            description: product.description.slice(0, 300),
            image: product.images[0],
            offers: {
              "@type": "Offer",
              priceCurrency: "INR",
              price: (product.priceInPaise / 100).toFixed(2),
              availability: isProductInStock(product)
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
            },
          }),
        }}
      />
      <ProductDetail
        store={store}
        subdomainParam={subdomain}
        product={product}
        productFieldDefinitions={productFieldDefinitions}
        relatedProducts={relatedProducts}
        isWishlisted={wishlist.includes(product.id)}
      />

      {product.sizeChart && (chartHeaders.length > 0 || chartImage) && (
        <section className="mx-auto max-w-4xl rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="mb-4 text-lg font-bold text-neutral-900">Size guide — {product.sizeChart.name}</h2>
          {chartImage && (
            <ProductImage src={chartImage.url} alt={chartImage.alt || `Size guide ${product.sizeChart.name}`} className="mb-4 w-full rounded-lg" />
          )}
          {product.sizeChart.notes && <p className="mb-4 whitespace-pre-line text-sm text-neutral-600">{product.sizeChart.notes}</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-neutral-200 text-xs uppercase text-neutral-500">
                <tr>
                  {chartHeaders.map((h) => (
                    <th key={h} className="px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {chartRows.map((row, idx) => (
                  <tr key={idx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {product.faqs.length > 0 && (
        <section className="mx-auto max-w-4xl space-y-3">
          <h2 className="text-lg font-bold text-neutral-900">Frequently asked questions</h2>
          <div className="space-y-2">
            {product.faqs.map((faq) => (
              <details key={faq.id} className="rounded-xl border border-neutral-200 bg-white p-4">
                <summary className="cursor-pointer font-semibold text-neutral-900">{faq.question}</summary>
                <p className="mt-2 text-sm text-neutral-600">{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
