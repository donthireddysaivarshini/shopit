import { getCategoryChoices } from "@/lib/catalog/form-data";
import { prisma } from "@/lib/db";

export type Choice = { id: string; name: string };
export type LinkChoices = { collections: Choice[]; categories: Choice[]; products: Choice[]; pages: Choice[]; policies: Choice[] };

/** Everything a link of this store can point to, for menus and for the design editor. */
export async function getLinkChoices(storeId: string): Promise<LinkChoices> {
  const [collections, categories, products, pages, policies] = await Promise.all([
    prisma.collection.findMany({ where: { storeId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getCategoryChoices(storeId),
    prisma.product.findMany({ where: { storeId, status: "ACTIVE", deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.page.findMany({ where: { storeId, isPublished: true }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
    prisma.policyPage.findMany({ where: { storeId, isPublished: true }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
  ]);
  const titled = (rows: { id: string; title: string }[]) => rows.map((r) => ({ id: r.id, name: r.title }));
  return { collections, categories, products, pages: titled(pages), policies: titled(policies) };
}
