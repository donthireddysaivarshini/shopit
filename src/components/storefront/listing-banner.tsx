import { toResolvedImage } from "@/lib/catalog/product-cards";
import { prisma } from "@/lib/db";
import { Photo } from "@/templates/fashion/ui";

export async function ListingBanner({ storeId, mediaId }: { storeId: string; mediaId: string | null }) {
  const media = mediaId ? await prisma.mediaAsset.findFirst({ where: { id: mediaId, storeId } }) : null;
  return media ? <Photo image={toResolvedImage(media)} alt="" sizes="100vw" priority className="aspect-video max-h-96 w-full md:aspect-21/9" /> : null;
}
