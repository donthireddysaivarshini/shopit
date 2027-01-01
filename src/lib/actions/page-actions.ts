"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { redirectSlugTx } from "@/lib/catalog/slugs";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { POLICY_TYPES } from "@/lib/policy-templates";
import { slugify } from "@/lib/store-resolution";

export type PageFormState = { error: string | null; success?: string };

class PageError extends Error {}
const optional = (max: number, label: string) => z.string().trim().max(max, `${label} can have at most ${max} characters.`).default("").transform((v) => v || null);
const text = z.string().trim().max(100_000, "The text is too long.").default("");

const pageSchema = z.object({
  title: z.string().trim().min(1, "Give the page a title.").max(120, "The title can have at most 120 characters."),
  slug: z.string().trim().default(""),
  contentMd: text,
  status: z.enum(["DRAFT", "PUBLISHED"]).default("DRAFT"),
  seoTitle: optional(120, "The search title"),
  seoDescription: optional(320, "The search description"),
  imageMediaId: z.string().max(40).default("").transform((v) => v || null),
  imagePlace: z.enum(["TOP", "SIDE"]).catch("TOP"),
  addToMenuId: z.string().default("").transform((v) => v || null),
  expectedUpdatedAt: z.string().default(""),
});

function toState(err: unknown): PageFormState {
  if (err instanceof ForbiddenError || err instanceof PageError) return { error: err.message };
  throw err;
}

/** `pageId` is null for a new page. */
export async function upsertPageAction(storeId: string, pageId: string | null, _prev: PageFormState, formData: FormData): Promise<PageFormState> {
  void _prev;
  let id: string;
  try {
    const { user } = await requireStorePermission(storeId, "THEME_WRITE");
    const parsed = pageSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) throw new PageError(parsed.error.issues[0].message);
    const { addToMenuId, expectedUpdatedAt, status, slug: typed, ...fields } = parsed.data;
    if (status === "PUBLISHED" && !fields.contentMd) throw new PageError("Write some text before you publish the page.");
    const slug = slugify(typed || fields.title);
    if (!slug) throw new PageError("The web address must contain letters or numbers. Type one in English letters.");

    id = await prisma.$transaction(async (tx) => {
      const existing = pageId ? await tx.page.findFirst({ where: { id: pageId, storeId } }) : null;
      if (pageId && !existing) throw new PageError("This page no longer exists.");
      if (existing && expectedUpdatedAt && existing.updatedAt.toISOString() !== expectedUpdatedAt) {
        throw new PageError("Someone else changed this page after you opened it. Copy your text, reload the page and save again.");
      }
      if (fields.imageMediaId && !(await tx.mediaAsset.findFirst({ where: { id: fields.imageMediaId, storeId, kind: "IMAGE" }, select: { id: true } }))) throw new PageError("This photo is no longer in your library. Choose another one.");
      const same = await tx.page.findUnique({ where: { storeId_slug: { storeId, slug } }, select: { id: true } });
      if (same && same.id !== pageId) throw new PageError(`Another page already uses the address "${slug}".`);
      const published = status === "PUBLISHED";
      const data = { ...fields, slug, status, isPublished: published, publishedAt: existing?.publishedAt ?? (published ? new Date() : null) };
      const saved = existing ? await tx.page.update({ where: { id: existing.id }, data }) : await tx.page.create({ data: { ...data, storeId } });
      if (existing) await redirectSlugTx(tx, storeId, "PAGE", existing.slug, slug);
      if (addToMenuId) {
        const menu = await tx.menu.findFirst({ where: { id: addToMenuId, storeId }, include: { items: true } });
        if (!menu) throw new PageError("This menu no longer exists.");
        if (!menu.items.some((i) => i.linkKind === "PAGE" && i.linkRefId === saved.id)) {
          await tx.menuItem.create({ data: { storeId, menuId: menu.id, label: saved.title.slice(0, 60), linkKind: "PAGE", linkRefId: saved.id, sortOrder: menu.items.length } });
        }
      }
      return saved.id;
    });
    await logActivity({ storeId, actorUserId: user.id, action: "CMS_PAGE_SAVED", entityType: "Page", entityId: id, metadata: { slug, status } });
  } catch (err) {
    return toState(err);
  }
  revalidatePath(`/dashboard/stores/${storeId}/pages`, "layout");
  if (!pageId) redirect(`/dashboard/stores/${storeId}/pages/${id}`);
  return { error: null, success: "Saved." };
}

/** Menus that link to it simply stop showing the link. */
export async function deletePageAction(storeId: string, pageId: string): Promise<PageFormState> {
  try {
    const { user } = await requireStorePermission(storeId, "THEME_WRITE");
    const page = await prisma.page.findFirst({ where: { id: pageId, storeId } });
    if (page?.isSystem) throw new PageError("This page belongs to every store and cannot be deleted. You can turn it into a draft.");
    if (page) {
      await prisma.$transaction([
        prisma.page.delete({ where: { id: page.id } }),
        prisma.slugRedirect.deleteMany({ where: { storeId, entityType: "PAGE", newSlug: page.slug } }),
      ]);
      await logActivity({ storeId, actorUserId: user.id, action: "CMS_PAGE_DELETED", entityType: "Page", entityId: pageId, metadata: { title: page.title } });
    }
  } catch (err) {
    return toState(err);
  }
  revalidatePath(`/dashboard/stores/${storeId}/pages`);
  return { error: null };
}

const policySchema = z.object({
  title: z.string().trim().min(1, "Give the policy a title.").max(120, "The title can have at most 120 characters."),
  contentMd: text,
  isPublished: z.enum(["on", "off"]).default("on").transform((v) => v === "on"),
  seoTitle: optional(120, "The search title"),
  seoDescription: optional(320, "The search description"),
  expectedUpdatedAt: z.string().default(""),
});

export async function updatePolicyPageAction(storeId: string, policyType: string, _prev: PageFormState, formData: FormData): Promise<PageFormState> {
  void _prev;
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const type = POLICY_TYPES.find((t) => t.type === policyType);
    if (!type) throw new PageError("Unknown policy.");
    const parsed = policySchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) throw new PageError(parsed.error.issues[0].message);
    const { expectedUpdatedAt, ...data } = parsed.data;
    if (data.isPublished && !data.contentMd) throw new PageError("Write the text before you publish the policy.");
    const existing = await prisma.policyPage.findUnique({ where: { storeId_slug: { storeId, slug: type.slug } } });
    if (existing && expectedUpdatedAt && existing.updatedAt.toISOString() !== expectedUpdatedAt) {
      throw new PageError("Someone else changed this policy after you opened it. Copy your text, reload the page and save again.");
    }
    const saved = await prisma.policyPage.upsert({
      where: { storeId_slug: { storeId, slug: type.slug } },
      create: { ...data, storeId, slug: type.slug, policyType: type.type, isCustomised: true },
      update: { ...data, policyType: type.type, isCustomised: true },
    });
    await logActivity({ storeId, actorUserId: user.id, action: "POLICY_SAVED", entityType: "PolicyPage", entityId: saved.id, metadata: { policyType } });
  } catch (err) {
    return toState(err);
  }
  revalidatePath(`/dashboard/stores/${storeId}/policies`, "layout");
  return { error: null, success: "Saved." };
}
