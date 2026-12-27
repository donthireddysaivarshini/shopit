"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { bumpUserSessionVersionCache, ForbiddenError, requireStorePermission, requireUser } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { getOrigin } from "@/lib/request-origin";
import { sendStaffInviteEmail } from "@/lib/email/provider";

export type InviteFormState = {
  error: string | null;
  inviteUrl: string | null;
  emailDelivered?: boolean;
  emailProvider?: string;
};

const STAFF_ROLES = ["MANAGER", "ORDER_STAFF", "CATALOG_STAFF"] as const;
const inviteSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").transform((v) => v.toLowerCase()),
  role: z.enum(STAFF_ROLES),
});

function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export async function inviteStaffAction(
  storeId: string,
  _prevState: InviteFormState,
  formData: FormData
): Promise<InviteFormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "STAFF_MANAGE");
    actorId = ctx.user.id;
    await assertEntitlement(storeId, "invite_staff");
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) {
      return { error: err.message, inviteUrl: null };
    }
    throw err;
  }

  const parsed = inviteSchema.safeParse({
    email: formData.get("email") ?? "",
    role: formData.get("role") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid invite details.", inviteUrl: null };
  }

  const { email, role } = parsed.data;

  const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existingUser) {
    const existingMember = await prisma.storeMember.findUnique({
      where: { storeId_userId: { storeId, userId: existingUser.id } },
    });
    if (existingMember?.isActive) {
      return { error: "This user is already an active member of this store.", inviteUrl: null };
    }
  }

  const rawToken = randomBytes(24).toString("hex");
  const tokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.storeInvite.create({
    data: {
      storeId,
      email,
      role,
      tokenHash,
      invitedByUserId: actorId,
      expiresAt,
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "STAFF_INVITED",
    entityType: "StoreInvite",
    metadata: { email, role },
  });

  const origin = await getOrigin();
  const inviteUrl = `${origin}/dashboard/invites/${rawToken}`;

  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { name: true } });
  const emailResult = await sendStaffInviteEmail({
    to: email,
    storeName: store?.name ?? "a Shopit store",
    role,
    inviteUrl,
  });

  await prisma.notificationLog
    .create({
      data: {
        storeId,
        eventType: "STAFF_INVITE",
        channel: "EMAIL",
        recipient: email,
        status: emailResult.ok ? "SENT" : "FAILED",
        provider: emailResult.provider,
        errorMessage: emailResult.ok ? null : emailResult.error,
        sentAt: emailResult.ok ? new Date() : null,
      },
    })
    .catch(() => {});

  revalidatePath(`/dashboard/stores/${storeId}/staff`);
  return {
    error: null,
    inviteUrl,
    emailDelivered: emailResult.ok,
    emailProvider: emailResult.provider,
  };
}

export async function revokeInviteAction(storeId: string, inviteId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "STAFF_MANAGE");

  await prisma.storeInvite.updateMany({
    where: { id: inviteId, storeId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "STAFF_INVITE_REVOKED",
    entityType: "StoreInvite",
    entityId: inviteId,
  });

  revalidatePath(`/dashboard/stores/${storeId}/staff`);
}

export async function updateStaffRoleAction(
  storeId: string,
  memberId: string,
  formData: FormData
): Promise<void> {
  const { user } = await requireStorePermission(storeId, "STAFF_MANAGE");
  const rawRole = String(formData.get("role") ?? "");
  if (!STAFF_ROLES.includes(rawRole as (typeof STAFF_ROLES)[number])) return;

  const target = await prisma.storeMember.findUnique({ where: { id: memberId, storeId } });
  if (!target || target.role === "OWNER" || target.userId === user.id) return;

  await prisma.storeMember.update({
    where: { id: memberId },
    data: { role: rawRole as (typeof STAFF_ROLES)[number] },
  });

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "STAFF_ROLE_UPDATED",
    entityType: "StoreMember",
    entityId: memberId,
    metadata: { oldRole: target.role, newRole: rawRole },
  });

  revalidatePath(`/dashboard/stores/${storeId}/staff`);
}

export async function revokeStaffAction(storeId: string, memberId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "STAFF_MANAGE");

  const target = await prisma.storeMember.findUnique({ where: { id: memberId, storeId } });
  if (!target || target.role === "OWNER" || target.userId === user.id || !target.isActive) return;

  const updatedUser = await prisma.$transaction(async (tx) => {
    await tx.storeMember.update({
      where: { id: memberId },
      data: { isActive: false },
    });
    return tx.user.update({
      where: { id: target.userId },
      data: { sessionVersion: { increment: 1 } },
      select: { id: true, sessionVersion: true },
    });
  });

  await bumpUserSessionVersionCache(updatedUser.id, updatedUser.sessionVersion);

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "STAFF_REVOKED",
    entityType: "StoreMember",
    entityId: memberId,
    metadata: { revokedUserId: target.userId, role: target.role },
  });

  revalidatePath(`/dashboard/stores/${storeId}/staff`);
}

export type AcceptInviteState = { error: string | null };

export async function acceptInviteAction(
  rawToken: string,
  _prevState: AcceptInviteState
): Promise<AcceptInviteState> {
  void _prevState;
  const user = await requireUser();
  const tokenHash = hashInviteToken(rawToken);

  const invite = await prisma.storeInvite.findUnique({ where: { tokenHash } });
  if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
    return { error: "This invitation is invalid, expired, or has already been used." };
  }

  if (!user.email || user.email.toLowerCase() !== invite.email.toLowerCase()) {
    return {
      error: `This invitation was sent to ${invite.email}. Please sign in with that email address to accept.`,
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.storeMember.upsert({
      where: { storeId_userId: { storeId: invite.storeId, userId: user.id } },
      create: { storeId: invite.storeId, userId: user.id, role: invite.role, isActive: true },
      update: { role: invite.role, isActive: true },
    });
    await tx.storeInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });
  });

  await logActivity({
    storeId: invite.storeId,
    actorUserId: user.id,
    action: "STAFF_JOINED",
    entityType: "StoreInvite",
    entityId: invite.id,
    metadata: { email: user.email, role: invite.role },
  });

  redirect(`/dashboard/stores/${invite.storeId}`);
}

