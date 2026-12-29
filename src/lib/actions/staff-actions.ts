"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission, requireUser } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError, getStoreEntitlements } from "@/lib/entitlements";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import { getRoleLabel } from "@/lib/rbac";
import { getAppOrigin } from "@/lib/storefront-url";

export type InviteFormState = {
  error: string | null;
  inviteUrl: string | null;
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
  let storeName: string;
  try {
    const ctx = await requireStorePermission(storeId, "STAFF_MANAGE");
    actorId = ctx.user.id!;
    storeName = ctx.store.name;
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

  const actor = await prisma.user.findUniqueOrThrow({ where: { id: actorId }, select: { emailVerified: true } });
  if (!actor.emailVerified) {
    return { error: "Please verify your own email address first. You find it in the store setup.", inviteUrl: null };
  }
  if (!(await allowAttempt("staff-invite", null, { key: storeId, limit: 20, windowSeconds: 24 * 60 * 60 }))) {
    return { error: TOO_MANY, inviteUrl: null };
  }

  const rawToken = randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const inviteUrl = `${getAppOrigin()}/dashboard/invites/${rawToken}`;

  const logId = await prisma.$transaction(async (tx) => {
    // A new invite replaces an open one for the same person, so only one link works.
    await tx.storeInvite.updateMany({
      where: { storeId, email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const invite = await tx.storeInvite.create({
      data: { storeId, email, role, tokenHash: hashInviteToken(rawToken), invitedByUserId: actorId, expiresAt },
    });
    return queueEmail(tx, {
      type: "STAFF_INVITE",
      vars: { storeName, role: getRoleLabel(role) },
      secrets: { inviteUrl },
      to: email,
      storeId,
      dedupeKey: `invite:${invite.id}`,
      notAfter: expiresAt,
    });
  });
  await deliverSoon(logId);

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "STAFF_INVITED",
    entityType: "StoreInvite",
    metadata: { email, role },
  });

  revalidatePath(`/dashboard/stores/${storeId}/staff`);
  return {
    error: null,
    inviteUrl,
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

  // Permissions are read from the database on every request, so access ends at the next click.
  // The person's session stays valid for their other stores (A:R9).
  await prisma.storeMember.update({ where: { id: memberId }, data: { isActive: false } });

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

  const { entitlements } = await getStoreEntitlements(invite.storeId);
  const joined = await prisma.$transaction(async (tx) => {
    // Claimed first and only once: two clicks or two browsers cannot both use the link.
    const claimed = await tx.storeInvite.updateMany({
      where: { id: invite.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date() },
    });
    if (claimed.count === 0) return "USED" as const;

    const existing = await tx.storeMember.findUnique({
      where: { storeId_userId: { storeId: invite.storeId, userId: user.id! } },
    });
    if (existing?.isActive) return "MEMBER" as const;
    const seats = await tx.storeMember.count({ where: { storeId: invite.storeId, isActive: true } });
    if (seats >= entitlements.maxStaff) throw new EntitlementError("STAFF_LIMIT", "This store has no free team seat. Please ask the owner.");

    await tx.storeMember.upsert({
      where: { storeId_userId: { storeId: invite.storeId, userId: user.id! } },
      create: { storeId: invite.storeId, userId: user.id!, role: invite.role, isActive: true },
      update: { role: invite.role, isActive: true },
    });
    return "JOINED" as const;
  }).catch((err: unknown) => {
    if (err instanceof EntitlementError) return err;
    throw err;
  });
  if (joined instanceof EntitlementError) return { error: joined.message };
  if (joined === "USED") return { error: "This invitation is invalid, expired, or has already been used." };
  if (joined === "MEMBER") redirect(`/dashboard/stores/${invite.storeId}`);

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

