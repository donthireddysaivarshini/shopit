"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import {
  cacheVerifiedDomainMapping,
  inspectCustomDomainDns,
  invalidateDomainCache,
  normalizeCustomHostname,
} from "@/lib/domains";

export type FormState = { error: string | null };

export async function setCustomDomainAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "DOMAINS_WRITE");
    actorId = ctx.user.id;
    await assertEntitlement(storeId, "custom_domain");
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) {
      return { error: err.message };
    }
    throw err;
  }

  const { hostname, error } = normalizeCustomHostname(String(formData.get("domain") ?? ""));
  if (!hostname || error) {
    return { error: error ?? "Enter a valid domain, e.g. shop.example.com" };
  }

  const [existingDomain, existingStore] = await Promise.all([
    prisma.domain.findUnique({ where: { hostname }, select: { id: true, storeId: true } }),
    prisma.store.findUnique({ where: { customDomain: hostname }, select: { id: true } }),
  ]);

  if ((existingDomain && existingDomain.storeId !== storeId) || (existingStore && existingStore.id !== storeId)) {
    return { error: "That domain is already linked to another store." };
  }

  const token = `shopit-verify-${randomBytes(12).toString("hex")}`;
  // The store's own subdomain row does not count: the first custom domain becomes the primary one.
  const isPrimary = (await prisma.domain.count({ where: { storeId, type: "CUSTOM" } })) === 0;

  await prisma.$transaction(async (tx) => {
    if (isPrimary) {
      await tx.domain.updateMany({ where: { storeId }, data: { isPrimary: false } });
    }
    await tx.domain.upsert({
      where: { hostname },
      create: {
        storeId,
        hostname,
        isPrimary,
        status: "PENDING",
        verificationToken: token,
        sslStatus: "PENDING",
      },
      update: {
        status: "PENDING",
        verificationToken: token,
        sslStatus: "PENDING",
      },
    });

    if (isPrimary) {
      await tx.store.update({
        where: { id: storeId },
        data: { customDomain: hostname, domainStatus: "PENDING", domainVerificationToken: token },
      });
    }
  });

  await invalidateDomainCache(hostname);

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "DOMAIN_LINKED",
    entityType: "Domain",
    metadata: { domain: hostname, isPrimary },
  });

  revalidatePath(`/dashboard/stores/${storeId}/settings`);
  return { error: null };
}

export async function verifyDomainByIdAction(storeId: string, domainId: string): Promise<void> {
  const { user, store } = await requireStorePermission(storeId, "DOMAINS_WRITE");
  const domainRecord = await prisma.domain.findUnique({ where: { id: domainId, storeId, type: "CUSTOM" } });
  if (!domainRecord) return;

  const diagnostics = await inspectCustomDomainDns(domainRecord.hostname, domainRecord.verificationToken);
  const verified = diagnostics.txtVerified;

  await prisma.$transaction(async (tx) => {
    await tx.domain.update({
      where: { id: domainRecord.id },
      data: {
        status: verified ? "VERIFIED" : "FAILED",
        registrarHint: diagnostics.registrar,
        dnsDetails: diagnostics,
        sslStatus: verified && diagnostics.routingVerified ? "ACTIVE" : "PENDING",
        lastCheckedAt: new Date(),
      },
    });

    if (domainRecord.isPrimary || store.customDomain === domainRecord.hostname) {
      await tx.store.update({
        where: { id: storeId },
        data: { domainStatus: verified ? "VERIFIED" : "FAILED" },
      });
    }
  });

  if (verified) {
    await cacheVerifiedDomainMapping(domainRecord.hostname, store.subdomain);
  } else {
    await invalidateDomainCache(domainRecord.hostname);
  }

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "DOMAIN_VERIFIED",
    entityType: "Domain",
    entityId: domainRecord.id,
    metadata: { domain: domainRecord.hostname, verified, registrar: diagnostics.registrar },
  });

  revalidatePath(`/dashboard/stores/${storeId}/settings`);
}

export async function setPrimaryDomainAction(storeId: string, domainId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "DOMAINS_WRITE");
  const target = await prisma.domain.findUnique({ where: { id: domainId, storeId, type: "CUSTOM" } });
  if (!target || target.status !== "VERIFIED") return;

  await prisma.$transaction(async (tx) => {
    await tx.domain.updateMany({ where: { storeId }, data: { isPrimary: false } });
    await tx.domain.update({ where: { id: domainId }, data: { isPrimary: true } });
    await tx.store.update({
      where: { id: storeId },
      data: {
        customDomain: target.hostname,
        domainStatus: target.status,
        domainVerificationToken: target.verificationToken,
      },
    });
  });

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "DOMAIN_PRIMARY_CHANGED",
    entityType: "Domain",
    entityId: domainId,
    metadata: { hostname: target.hostname },
  });

  revalidatePath(`/dashboard/stores/${storeId}/settings`);
}

export async function removeDomainByIdAction(storeId: string, domainId: string): Promise<void> {
  const { user, store } = await requireStorePermission(storeId, "DOMAINS_WRITE");
  const target = await prisma.domain.findUnique({ where: { id: domainId, storeId, type: "CUSTOM" } });
  if (!target) return;

  await prisma.$transaction(async (tx) => {
    await tx.domain.delete({ where: { id: domainId } });
    if (target.isPrimary || store.customDomain === target.hostname) {
      const fallback = await tx.domain.findFirst({
        where: { storeId, type: "CUSTOM" },
        orderBy: { createdAt: "asc" },
      });
      await tx.store.update({
        where: { id: storeId },
        data: fallback
          ? {
              customDomain: fallback.hostname,
              domainStatus: fallback.status,
              domainVerificationToken: fallback.verificationToken,
            }
          : { customDomain: null, domainStatus: "NONE", domainVerificationToken: null },
      });
      // Without another custom domain, the store's own subdomain is the primary address again.
      await tx.domain.updateMany({
        where: fallback ? { id: fallback.id } : { storeId, type: "SUBDOMAIN" },
        data: { isPrimary: true },
      });
    }
  });

  await invalidateDomainCache(target.hostname);

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "DOMAIN_REMOVED",
    entityType: "Domain",
    entityId: domainId,
    metadata: { domain: target.hostname },
  });

  revalidatePath(`/dashboard/stores/${storeId}/settings`);
}

/** Backward-compatible single-domain actions */
export async function verifyDomainAction(storeId: string): Promise<void> {
  const primary = await prisma.domain.findFirst({
    where: { storeId, type: "CUSTOM" },
    orderBy: { isPrimary: "desc" },
  });
  if (primary) {
    await verifyDomainByIdAction(storeId, primary.id);
  }
}

export async function removeCustomDomainAction(storeId: string): Promise<void> {
  const primary = await prisma.domain.findFirst({
    where: { storeId, type: "CUSTOM" },
    orderBy: { isPrimary: "desc" },
  });
  if (primary) {
    await removeDomainByIdAction(storeId, primary.id);
    return;
  }
  const { user, store } = await requireStorePermission(storeId, "DOMAINS_WRITE");
  await prisma.store.update({
    where: { id: storeId },
    data: { customDomain: null, domainStatus: "NONE", domainVerificationToken: null },
  });
  if (store.customDomain) {
    await invalidateDomainCache(store.customDomain);
  }
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "DOMAIN_REMOVED",
    entityType: "Store",
    entityId: storeId,
  });
  revalidatePath(`/dashboard/stores/${storeId}/settings`);
}
