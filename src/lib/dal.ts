import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getRedisProducer } from "@/lib/redis";
import { hasStorePermission, possibleWhileSuspended, type StorePermission, type StoreRoleType } from "@/lib/rbac";
import { getSupportView } from "@/lib/support-view";

export class ForbiddenError extends Error {
  readonly statusCode = 403;
  constructor(message = "You do not have permission to perform this action.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

const SESSION_VERSION_TTL_MS = 30_000;
const localSessionVersionCache = new Map<string, { version: number; expiresAt: number }>();

export async function bumpUserSessionVersionCache(userId: string, nextVersion: number): Promise<void> {
  localSessionVersionCache.set(userId, {
    version: nextVersion,
    expiresAt: Date.now() + SESSION_VERSION_TTL_MS,
  });
  const redis = getRedisProducer();
  if (!redis) return;
  try {
    await redis.set(`shopit:user_sv:${userId}`, String(nextVersion), "EX", 60);
  } catch {
    // Non-fatal if Redis is unavailable
  }
}

async function getEffectiveSessionVersion(userId: string): Promise<number | null> {
  const redis = getRedisProducer();
  if (redis) {
    try {
      const cached = await redis.get(`shopit:user_sv:${userId}`);
      if (cached !== null) {
        const parsed = Number(cached);
        if (Number.isInteger(parsed)) return parsed;
      }
    } catch {
      // Fallback to local/DB
    }
  } else {
    const local = localSessionVersionCache.get(userId);
    if (local && local.expiresAt > Date.now()) {
      return local.version;
    }
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { sessionVersion: true },
  });
  if (!dbUser) return null;

  await bumpUserSessionVersionCache(userId, dbUser.sessionVersion);
  return dbUser.sessionVersion;
}

/** Data Access Layer: authoritative auth & sessionVersion check, deduped per request via React cache(). */
export const requireUser = cache(async () => {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const effectiveVersion = await getEffectiveSessionVersion(session.user.id);
  const tokenVersion = session.user.sessionVersion ?? 1;
  if (effectiveVersion === null || effectiveVersion !== tokenVersion) {
    redirect("/login");
  }

  return session.user;
});

export async function getUserStoreMemberships() {
  const user = await requireUser();
  const memberships = await prisma.storeMember.findMany({
    where: { userId: user.id, isActive: true },
    include: { store: true },
    orderBy: { createdAt: "desc" },
  });
  return { user, memberships };
}

/** For changes and downloads. The support view never gets here, whatever else is open in this browser. */
export async function requireStorePermission(storeId: string, permission: StorePermission) {
  if ((await getSupportView())?.storeId === storeId) throw new ForbiddenError("You are looking at this store as Shopit support. Nothing can be changed or downloaded.");
  const user = await requireUser();

  const [store, member] = await Promise.all([
    prisma.store.findUnique({
      where: { id: storeId },
      include: { template: true, subscription: { include: { plan: true } } },
    }),
    prisma.storeMember.findUnique({
      where: { storeId_userId: { storeId, userId: user.id } },
    }),
  ]);

  if (!store || !member || !member.isActive) {
    notFound();
  }

  const role = member.role as StoreRoleType;
  if (!hasStorePermission(role, permission)) {
    throw new ForbiddenError();
  }
  // Suspended by the platform. A store closed by its owner has a date of deletion and can be reopened.
  if (store.status === "SUSPENDED" && !store.deletionRequestedAt && !possibleWhileSuspended(permission)) {
    throw new ForbiddenError("This store is suspended, so nothing can be changed. Please contact support.");
  }

  return { user, store, member, role };
}

/**
 * Helper for Server Component pages: hides store existence (404) for non-members,
 * and returns `{ allowed: false }` for active members lacking the page permission so
 * the UI can render an explicit 403 Access Denied screen.
 */
export async function checkPagePermission(storeId: string, permission: StorePermission) {
  if ((await getSupportView())?.storeId === storeId) {
    const store = await prisma.store.findUnique({ where: { id: storeId }, include: { template: true, subscription: { include: { plan: true } } } });
    if (!store) notFound();
    return { allowed: hasStorePermission("SUPPORT", permission), user: { id: "", email: "", name: "Shopit support" }, store, member: null, role: "SUPPORT" as StoreRoleType };
  }
  const user = await requireUser();

  const [store, member] = await Promise.all([
    prisma.store.findUnique({
      where: { id: storeId },
      include: { template: true, subscription: { include: { plan: true } } },
    }),
    prisma.storeMember.findUnique({
      where: { storeId_userId: { storeId, userId: user.id } },
    }),
  ]);

  if (!store || !member || !member.isActive) {
    notFound();
  }

  const role = member.role as StoreRoleType;
  return {
    allowed: hasStorePermission(role, permission),
    user,
    store,
    member,
    role,
  };
}

/** Backward-compatible Owner-only alias. */
export async function requireStoreOwnership(storeId: string) {
  return requireStorePermission(storeId, "BILLING_MANAGE");
}
