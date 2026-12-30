"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { logActivity } from "@/lib/audit";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { invalidateDomainCache, isRootDomain, normalizeCustomHostname } from "@/lib/domains";
import { checkDomain, settlePrimaryTx } from "@/lib/domains/lifecycle";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";

export type FormState = { error: string | null };
const MAX_DOMAINS = 10;

/** "brand.com" brings "www.brand.com" with it. Typing a name in claims nothing: only DNS proves who owns it. */
export async function setCustomDomainAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  let userId: string;
  try {
    userId = (await requireStorePermission(storeId, "DOMAINS_WRITE")).user.id;
    await assertEntitlement(storeId, "custom_domain");
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) return { error: err.message };
    throw err;
  }
  const { hostname, error } = normalizeCustomHostname(String(formData.get("domain") ?? ""));
  if (!hostname || error) return { error: error ?? "Enter a domain, for example brand.com" };
  const names = isRootDomain(hostname) ? [hostname, `www.${hostname}`] : [hostname];
  const known = await prisma.domain.findMany({ where: { storeId, type: "CUSTOM" }, select: { hostname: true } });
  if (known.some((d) => d.hostname === hostname)) return { error: "This domain is in your list already." };
  if (known.length + names.length > MAX_DOMAINS) return { error: `A store can have ${MAX_DOMAINS} domains. Remove one first.` };
  const verificationToken = `shopit-verify-${randomBytes(16).toString("hex")}`;
  await prisma.domain.createMany({ data: names.map((name) => ({ storeId, hostname: name, verificationToken })), skipDuplicates: true });
  await logActivity({ storeId, actorUserId: userId, action: "DOMAIN_LINKED", entityType: "Domain", metadata: { domain: hostname } });
  revalidatePath(`/dashboard/stores/${storeId}/settings`);
  return { error: null };
}

/** "Check again" also gives a domain that was given up a new week. */
export async function verifyDomainByIdAction(storeId: string, domainId: string): Promise<FormState> {
  try {
    await requireStorePermission(storeId, "DOMAINS_WRITE");
    if (!(await allowAttempt("domain-check", null, { key: storeId, limit: 30, windowSeconds: 600 }))) return { error: TOO_MANY };
    await prisma.domain.updateMany({ where: { id: domainId, storeId, type: "CUSTOM", status: "FAILED" }, data: { status: "PENDING", sslStatus: "PENDING", brokenSince: null, createdAt: new Date() } });
    const own = await prisma.domain.findFirst({ where: { id: domainId, storeId, type: "CUSTOM" }, select: { id: true } });
    if (!own) return { error: "Domain not found." };
    await checkDomain(own.id);
    revalidatePath(`/dashboard/stores/${storeId}/settings`);
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

/** Only an address that really works over HTTPS can be the main one (§6.6). */
export async function setPrimaryDomainAction(storeId: string, domainId: string): Promise<FormState> {
  try {
    const { user } = await requireStorePermission(storeId, "DOMAINS_WRITE");
    const target = await prisma.domain.findFirst({ where: { id: domainId, storeId, status: "VERIFIED", sslStatus: "ACTIVE" } });
    if (!target) return { error: "This address does not work yet." };
    await prisma.$transaction(async (tx) => {
      await tx.domain.updateMany({ where: { storeId }, data: { isPrimary: false } });
      await tx.domain.update({ where: { id: target.id }, data: { isPrimary: true } });
    });
    await logActivity({ storeId, actorUserId: user.id, action: "DOMAIN_PRIMARY_CHANGED", entityType: "Domain", entityId: domainId, metadata: { hostname: target.hostname } });
    revalidatePath(`/dashboard/stores/${storeId}/settings`);
    revalidatePath("/storefront", "layout");
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

export async function removeDomainByIdAction(storeId: string, domainId: string): Promise<FormState> {
  try {
    const { user } = await requireStorePermission(storeId, "DOMAINS_WRITE");
    const target = await prisma.domain.findFirst({ where: { id: domainId, storeId, type: "CUSTOM" } });
    if (!target) return { error: "Domain not found." };
    await prisma.$transaction(async (tx) => {
      await tx.domain.delete({ where: { id: target.id } });
      await settlePrimaryTx(tx, storeId);
    });
    await invalidateDomainCache(target.hostname);
    await logActivity({ storeId, actorUserId: user.id, action: "DOMAIN_REMOVED", entityType: "Domain", entityId: domainId, metadata: { domain: target.hostname } });
    revalidatePath(`/dashboard/stores/${storeId}/settings`);
    revalidatePath("/storefront", "layout");
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}
