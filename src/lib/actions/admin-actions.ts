"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import {
  clearAdminSessionCookie,
  requireAdmin,
  setAdminSessionCookie,
  verifyTotpCode,
} from "@/lib/admin-auth";

export type AdminLoginState = { error: string | null };

export async function adminLoginAction(_prev: AdminLoginState, formData: FormData): Promise<AdminLoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const totpCode = String(formData.get("totpCode") ?? "").trim();

  if (!email || !password) {
    return { error: "Email and password are required." };
  }

  const admin = await prisma.adminUser.findUnique({ where: { email } });
  if (!admin || !admin.isActive) {
    return { error: "Invalid super-admin credentials." };
  }

  const validPw = await bcrypt.compare(password, admin.passwordHash);
  if (!validPw) {
    return { error: "Invalid super-admin credentials." };
  }

  if (admin.totpSecretEnc) {
    const secret = decryptSecret(admin.totpSecretEnc, `admin:${admin.id}`);
    if (!verifyTotpCode(secret, totpCode)) {
      return { error: "Invalid 6-digit 2FA TOTP code." };
    }
  }

  await setAdminSessionCookie(admin.id, admin.role);
  await prisma.adminAuditLog.create({
    data: { adminUserId: admin.id, action: "ADMIN_LOGIN", targetType: "AdminUser", targetId: admin.id },
  });

  redirect("/admin");
}

export async function adminLogoutAction(): Promise<void> {
  await clearAdminSessionCookie();
  redirect("/admin/login");
}

export async function toggleStoreSuspensionAction(storeId: string, suspend: boolean): Promise<void> {
  const admin = await requireAdmin();
  const nextStatus = suspend ? "SUSPENDED" : "ACTIVE";
  await prisma.store.update({
    where: { id: storeId },
    data: { status: nextStatus, ...(suspend ? {} : { deletionRequestedAt: null }) },
  });
  await prisma.adminAuditLog.create({
    data: {
      adminUserId: admin.id,
      action: suspend ? "STORE_SUSPENDED" : "STORE_REACTIVATED",
      targetType: "Store",
      targetId: storeId,
    },
  });
  revalidatePath("/admin");
}

export async function extendStoreTrialAction(storeId: string, extraDays = 14): Promise<void> {
  const admin = await requireAdmin();
  const sub = await prisma.subscription.findUnique({ where: { storeId } });
  if (!sub) return;
  const base = sub.trialEndsAt && sub.trialEndsAt > new Date() ? sub.trialEndsAt : new Date();
  const nextEnd = new Date(base.getTime() + extraDays * 24 * 60 * 60 * 1000);
  await prisma.subscription.update({
    where: { id: sub.id },
    data: { status: "TRIALING", trialEndsAt: nextEnd, currentPeriodEnd: nextEnd },
  });
  await prisma.adminAuditLog.create({
    data: {
      adminUserId: admin.id,
      action: "TRIAL_EXTENDED",
      targetType: "Store",
      targetId: storeId,
      metadata: { extraDays },
    },
  });
  revalidatePath("/admin");
}

export async function createPlatformAnnouncementAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!title || !body) return;

  await prisma.platformAnnouncement.create({ data: { title, body, isActive: true } });
  await prisma.adminAuditLog.create({
    data: { adminUserId: admin.id, action: "ANNOUNCEMENT_CREATED", targetType: "PlatformAnnouncement", metadata: { title } },
  });
  revalidatePath("/admin");
}

export async function addMerchantSupportNoteAction(storeId: string, note: string): Promise<void> {
  const admin = await requireAdmin();
  const clean = note.trim();
  if (!clean) return;
  await prisma.merchantSupportNote.create({ data: { storeId, adminUserId: admin.id, note: clean } });
  await prisma.adminAuditLog.create({
    data: { adminUserId: admin.id, action: "SUPPORT_NOTE_ADDED", targetType: "Store", targetId: storeId },
  });
  revalidatePath("/admin");
}
