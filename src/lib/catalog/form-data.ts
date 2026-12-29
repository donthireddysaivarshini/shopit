import { prisma } from "@/lib/db";

/** Newest photos for the "choose from library" window; the photo page lists all of them. */
export async function getPhotoLibrary(storeId: string) {
  const assets = await prisma.mediaAsset.findMany({
    where: { storeId, kind: "IMAGE" },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, url: true, alt: true },
  });
  return assets.map(({ id, url, alt }) => ({ mediaId: id, url, alt }));
}

export async function getOptionPresets(storeId: string) {
  const presets = await prisma.storeOptionPreset.findMany({ where: { storeId }, orderBy: { name: "asc" } });
  return presets.map((p) => ({ id: p.id, name: p.name, values: p.values as { value: string; swatchHex?: string }[] }));
}
