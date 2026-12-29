import type { Metadata } from "next";
import Link from "next/link";
import { requireSectionedStore } from "@/components/storefront/fashion-listing";
import { toResolvedImage } from "@/lib/catalog/product-cards";
import { prisma } from "@/lib/db";
import { pageMetadata } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";
import { Breadcrumb } from "@/templates/fashion/listing";
import { Container, Heading, Photo, PhotoPlaceholder } from "@/templates/fashion/ui";

export const metadata: Metadata = pageMetadata({ title: "Collections", path: "/collections" });

/** Published collections that have something to show (SF-PLP-04). */
export default async function CollectionsPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await requireSectionedStore(subdomain);
  const visible = { status: "ACTIVE" as const, isActive: true, deletedAt: null };
  const collections = await prisma.collection.findMany({
    where: { storeId: store.id, isActive: true, products: { some: { product: visible } } },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    include: { products: { where: { product: { ...visible, media: { some: {} } } }, orderBy: { position: "asc" }, take: 1, select: { product: { select: { media: { orderBy: { position: "asc" }, take: 1, include: { media: true } } } } } } },
  });
  const own = await prisma.mediaAsset.findMany({ where: { storeId: store.id, id: { in: collections.flatMap((c) => c.imageMediaId ?? []) } } });
  return (
    <div data-full-width>
      <Container className="pb-16">
        <Breadcrumb items={[{ name: "Home", href: storefrontPath(subdomain) }, { name: "Collections", href: storefrontPath(subdomain, "/collections") }]} />
        <Heading level={1} size="lg" className="py-6">Collections</Heading>
        {collections.length === 0 && <p className="py-20 text-center">No collections here yet.</p>}
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-6">
          {collections.map((c) => {
            const photo = own.find((m) => m.id === c.imageMediaId) ?? c.products[0]?.product.media[0]?.media;
            return (
              <li key={c.id}>
                <Link href={storefrontPath(subdomain, `/collections/${c.slug}`)} className="group block">
                  <span className="block aspect-3/4 overflow-hidden rounded-(--r-corner)">
                    {photo ? <Photo image={toResolvedImage(photo)} alt="" sizes="(min-width: 768px) 33vw, 50vw" className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" /> : <PhotoPlaceholder className="h-full w-full" />}
                  </span>
                  <span className="mt-3 block">{c.name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Container>
    </div>
  );
}
