import { prisma } from "@/lib/db";

/** Newest photos for the "choose from library" window, plus those a form already uses. */
export async function getPhotoLibrary(storeId: string, inUse: (string | null)[] = []) {
  const select = { id: true, url: true, alt: true } as const;
  const [newest, used] = await Promise.all([
    prisma.mediaAsset.findMany({ where: { storeId, kind: "IMAGE" }, orderBy: { createdAt: "desc" }, take: 200, select }),
    prisma.mediaAsset.findMany({ where: { storeId, id: { in: inUse.filter((id): id is string => Boolean(id)) } }, select }),
  ]);
  return [...new Map([...newest, ...used].map(({ id, url, alt }) => [id, { mediaId: id, url, alt }])).values()];
}

export async function getOptionPresets(storeId: string) {
  const presets = await prisma.storeOptionPreset.findMany({ where: { storeId }, orderBy: { name: "asc" } });
  return presets.map((p) => ({ id: p.id, name: p.name, values: p.values as { value: string; swatchHex?: string }[] }));
}

/** Choices a dish or product can offer. */
export const getChoiceGroupNames = (storeId: string) => prisma.modifierGroup.findMany({ where: { storeId }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } });

/** Categories as a flat list for a select box: each parent followed by its children. */
export async function getCategoryChoices(storeId: string) {
  const all = await prisma.category.findMany({
    where: { storeId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, parentId: true },
  });
  return all
    .filter((c) => !c.parentId)
    .flatMap((parent) => [
      { id: parent.id, name: parent.name, parentId: null as string | null },
      ...all.filter((c) => c.parentId === parent.id).map((c) => ({ id: c.id, name: `${parent.name} › ${c.name}`, parentId: c.parentId })),
    ]);
}
