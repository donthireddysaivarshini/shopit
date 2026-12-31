"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { merchantAddressTx, queueStoreEmailTx } from "@/lib/notifications/queue";
import { prisma } from "@/lib/db";
import { requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { isDemoStore } from "@/lib/demo-stores";
import { checkRateLimit } from "@/lib/rate-limit";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";

export type ContentActionState = { error: string | null; success: string | null };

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
  if (isDemoStore(store.subdomain)) return { error: "This is a demo shop, so nobody reads messages here.", success: null };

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

  const { name, email, phone, message } = parsed.data;
  await prisma.$transaction(async (tx) => {
    const { id } = await tx.contactSubmission.create({ data: { storeId: store.id, name, email, phone: phone || null, message } });
    const to = await merchantAddressTx(tx, store.id);
    if (to) await queueStoreEmailTx(tx, { storeId: store.id, type: "MERCHANT_CONTACT", key: id, to, payload: { reason: `${name} (${[email, phone].filter(Boolean).join(", ")}) wrote:\n\n${message}` } });
  });

  return { error: null, success: "Message sent! The merchant will reply to your email shortly." };
}

export async function markMessageReadAction(storeId: string, messageId: string, isRead: boolean): Promise<void> {
  await requireStorePermission(storeId, "THEME_WRITE");
  await prisma.contactSubmission.updateMany({ where: { id: messageId, storeId }, data: { isRead: isRead === true } });
  revalidatePath(`/dashboard/stores/${storeId}/inbox`);
}
