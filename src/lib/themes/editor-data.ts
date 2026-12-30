import { getPhotoLibrary } from "@/lib/catalog/form-data";
import { prisma } from "@/lib/db";
import { getLinkChoices } from "@/lib/link-choices";
import { getThemeForEditing } from "@/lib/themes/store-themes";

/** What the design fields need: the draft, things to link to and the photos of the store. */
export async function loadEditorData(storeId: string, templateKey: string) {
  const [theme, links, menus] = await Promise.all([
    getThemeForEditing(storeId, templateKey),
    getLinkChoices(storeId),
    prisma.menu.findMany({ where: { storeId }, orderBy: { createdAt: "asc" }, select: { handle: true, name: true } }),
  ]);
  const used = [...JSON.stringify(theme.document).matchAll(/"mediaId":"([^"]+)"/g)].map((m) => m[1]);
  return { theme, choices: { ...links, menus }, library: await getPhotoLibrary(storeId, used) };
}
