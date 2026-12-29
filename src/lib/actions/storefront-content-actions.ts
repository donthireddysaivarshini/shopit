"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { themeSchema } from "@/lib/theme";
import { syncLegacyLook, themeTag } from "@/lib/themes/store-themes";
import { slugify } from "@/lib/store-resolution";
import { isSafeHttpUrl } from "@/lib/validation";
import { checkRateLimit } from "@/lib/rate-limit";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import type { ProductCardStyle } from "@/generated/prisma/client";

export type ContentActionState = { error: string | null; success: string | null };

const CARD_STYLES: ProductCardStyle[] = ["MINIMAL", "IMAGE_FOCUSED", "QUICK_ADD", "DETAILED"];

export async function saveCustomiserDraftAction(
  storeId: string,
  _prevState: ContentActionState,
  formData: FormData
): Promise<ContentActionState> {
  void _prevState;
  let actorId: string;
  let templateKey: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
    templateKey = ctx.store.template.key;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const parsed = themeSchema.safeParse({
    primaryColor: formData.get("primaryColor"),
    secondaryColor: formData.get("secondaryColor"),
    logoUrl: formData.get("logoUrl") ?? "",
    heroHeadline: formData.get("heroHeadline"),
    heroSubtext: formData.get("heroSubtext"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid theme inputs.", success: null };
  }

  const draftTemplateId = String(formData.get("templateId") ?? "").trim() || null;
  const rawCardStyle = String(formData.get("productCardStyle") ?? "MINIMAL") as ProductCardStyle;
  const productCardStyle = CARD_STYLES.includes(rawCardStyle) ? rawCardStyle : "MINIMAL";
  const announcementEnabled = formData.get("announcementEnabled") === "on";
  const announcementText = String(formData.get("announcementText") ?? "").trim().slice(0, 140) || null;
  const rawAnnLink = String(formData.get("announcementLink") ?? "").trim();
  const announcementLink =
    rawAnnLink && (rawAnnLink.startsWith("/") || isSafeHttpUrl(rawAnnLink)) ? rawAnnLink : null;

  const maintenanceMode = formData.get("maintenanceMode") === "on";
  const maintenanceMessage = String(formData.get("maintenanceMessage") ?? "").trim().slice(0, 250) || null;

  const publishNow = formData.get("publishNow") === "true";

  if (draftTemplateId) {
    const tpl = await prisma.template.findUnique({ where: { id: draftTemplateId }, select: { id: true, key: true } });
    if (tpl) templateKey = tpl.key;
    if (!tpl) return { error: "Selected template does not exist.", success: null };
  }

  await prisma.store.update({
    where: { id: storeId },
    data: {
      draftTheme: parsed.data,
      draftTemplateId,
      ...(publishNow ? { theme: parsed.data, ...(draftTemplateId ? { templateId: draftTemplateId } : {}) } : {}),
      productCardStyle,
      announcementEnabled,
      announcementText,
      announcementLink,
      maintenanceMode,
      maintenanceMessage,
    },
  });

  const look = { theme: parsed.data, announcementEnabled, announcementText, announcementLink };
  if (await syncLegacyLook({ storeId, templateKey, userId: actorId }, look, publishNow)) updateTag(themeTag(storeId));

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: publishNow ? "THEME_PUBLISHED" : "THEME_DRAFT_SAVED",
    entityType: "Store",
    entityId: storeId,
  });

  revalidatePath(`/dashboard/stores/${storeId}/customize`);
  return {
    error: null,
    success: publishNow ? "Theme & storefront settings published live!" : "Draft saved (preview updated).",
  };
}

export async function addThemeSectionAction(
  storeId: string,
  formData: FormData
): Promise<void> {
  const { user } = await requireStorePermission(storeId, "THEME_WRITE");
  const type = String(formData.get("type") ?? "BANNER");
  const title = String(formData.get("title") ?? "").trim().slice(0, 80) || "Store Section";
  const count = await prisma.themeSection.count({ where: { storeId } });

  await prisma.themeSection.create({
    data: { storeId, type, title, sortOrder: count, isEnabled: true },
  });

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "THEME_SECTION_ADDED",
    entityType: "ThemeSection",
    metadata: { type, title },
  });
  revalidatePath(`/dashboard/stores/${storeId}/customize`);
}

export async function toggleThemeSectionAction(storeId: string, sectionId: string, isEnabled: boolean): Promise<void> {
  await requireStorePermission(storeId, "THEME_WRITE");
  await prisma.themeSection.updateMany({ where: { id: sectionId, storeId }, data: { isEnabled } });
  revalidatePath(`/dashboard/stores/${storeId}/customize`);
}

export async function deleteThemeSectionAction(storeId: string, sectionId: string): Promise<void> {
  await requireStorePermission(storeId, "THEME_WRITE");
  await prisma.themeSection.deleteMany({ where: { id: sectionId, storeId } });
  revalidatePath(`/dashboard/stores/${storeId}/customize`);
}

export async function upsertPageAction(
  storeId: string,
  _prevState: ContentActionState,
  formData: FormData
): Promise<ContentActionState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const title = String(formData.get("title") ?? "").trim();
  const slugInput = String(formData.get("slug") ?? title);
  const slug = slugify(slugInput);
  const contentMd = String(formData.get("contentMd") ?? "").trim();

  if (!title || !slug || !contentMd) {
    return { error: "Page title, URL slug, and content are required.", success: null };
  }

  const saved = await prisma.page.upsert({
    where: { storeId_slug: { storeId, slug } },
    create: { storeId, slug, title, contentMd, isPublished: true },
    update: { title, contentMd, isPublished: true },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "CMS_PAGE_SAVED",
    entityType: "Page",
    entityId: saved.id,
    metadata: { slug },
  });

  revalidatePath(`/dashboard/stores/${storeId}/pages`);
  return { error: null, success: `Saved page "/pages/${slug}".` };
}

export async function deletePageAction(storeId: string, pageId: string): Promise<void> {
  await requireStorePermission(storeId, "THEME_WRITE");
  await prisma.page.deleteMany({ where: { id: pageId, storeId } });
  revalidatePath(`/dashboard/stores/${storeId}/pages`);
}

export async function addMenuItemAction(
  storeId: string,
  _prevState: ContentActionState,
  formData: FormData
): Promise<ContentActionState> {
  void _prevState;
  try {
    await requireStorePermission(storeId, "THEME_WRITE");
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const label = String(formData.get("label") ?? "").trim().slice(0, 40);
  const url = String(formData.get("url") ?? "").trim();
  const location = String(formData.get("location") ?? "HEADER") === "FOOTER" ? "FOOTER" : "HEADER";

  if (!label || (!url.startsWith("/") && !isSafeHttpUrl(url))) {
    return { error: "Enter a label and a relative path (/pages/about) or http(s) URL.", success: null };
  }

  const count = await prisma.menuItem.count({ where: { storeId, location } });
  await prisma.menuItem.create({ data: { storeId, location, label, url, sortOrder: count } });

  revalidatePath(`/dashboard/stores/${storeId}/pages`);
  return { error: null, success: `Added "${label}" to ${location.toLowerCase()} menu.` };
}

export async function deleteMenuItemAction(storeId: string, menuItemId: string): Promise<void> {
  await requireStorePermission(storeId, "THEME_WRITE");
  await prisma.menuItem.deleteMany({ where: { id: menuItemId, storeId } });
  revalidatePath(`/dashboard/stores/${storeId}/pages`);
}

export async function toggleReviewApprovalAction(storeId: string, reviewId: string, isApproved: boolean): Promise<void> {
  const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
  await prisma.review.updateMany({
    where: { id: reviewId, product: { storeId } },
    data: { isApproved },
  });
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: isApproved ? "REVIEW_APPROVED" : "REVIEW_HIDDEN",
    entityType: "Review",
    entityId: reviewId,
  });
  revalidatePath(`/dashboard/stores/${storeId}/pages`);
}

const contactSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(100),
  email: z.string().trim().email("Enter a valid email.").max(200),
  phone: z.string().trim().max(20).optional().default(""),
  message: z.string().trim().min(5, "Message must be at least 5 characters.").max(2000),
});

export async function submitContactMessageAction(
  subdomainParam: string,
  _prevState: ContentActionState,
  formData: FormData
): Promise<ContentActionState> {
  void _prevState;
  const target = await getActionStore(subdomainParam);
  if (!target || target.isPreview) {
    return { error: STORE_UNAVAILABLE, success: null };
  }
  const { store } = target;

  const parsed = contactSchema.safeParse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
    phone: formData.get("phone") ?? "",
    message: formData.get("message") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details.", success: null };
  }

  const rl = await checkRateLimit({
    key: `contact:${store.id}:${parsed.data.email.toLowerCase()}`,
    limit: 5,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return { error: "Too many messages sent recently. Please try again later.", success: null };
  }

  await prisma.contactSubmission.create({
    data: {
      storeId: store.id,
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
      message: parsed.data.message,
    },
  });

  return { error: null, success: "Message sent! The merchant will reply to your email shortly." };
}
