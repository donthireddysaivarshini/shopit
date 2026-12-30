import type { Customer } from "@/generated/prisma/client";
import { mergeGuestCartIntoCustomer } from "@/lib/cart";
import { claimOrdersTx, fullName } from "@/lib/customers/identity";
import { prisma } from "@/lib/db";
import { setShopperSessionCookie } from "@/lib/shopper-auth";
import { mergeGuestWishlistIntoCustomer } from "@/lib/wishlist";

/** What somebody gave when they made the account. The hash is missing when they came with Google. */
export type Registration = { firstName: string; lastName: string | null; passwordHash: string | null; acceptsMarketing: boolean };

export async function openSession(store: { id: string }, customer: Customer): Promise<void> {
  await prisma.customer.update({ where: { id: customer.id }, data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null } });
  await setShopperSessionCookie(customer);
  await Promise.all([mergeGuestCartIntoCustomer(store.id, customer.id), mergeGuestWishlistIntoCustomer(store.id, customer.id)]);
}

/** Opens the account of a confirmed email: finds or creates it and gives it the earlier guest orders. */
export async function openConfirmedAccount(store: { id: string }, email: string, register?: Registration, identity?: { provider: string; subject: string }): Promise<Customer | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({ where: { storeId_emailNormalized: { storeId: store.id, emailNormalized: email } } });
    if (existing?.status === "BLOCKED" || existing?.deletedAt) return null;
    const names = register ? { firstName: register.firstName, lastName: register.lastName, name: fullName(register.firstName, register.lastName) } : {};
    const consent = register?.acceptsMarketing ? { acceptsMarketing: true, marketingConsentAt: new Date() } : {};
    const opened = { hasAccount: true, emailVerifiedAt: existing?.emailVerifiedAt ?? new Date() };
    const customer = existing
      ? await tx.customer.update({
          where: { id: existing.id },
          // An account that is open already keeps its password; a registration cannot replace it.
          data: { ...opened, ...(existing.hasAccount ? {} : { ...names, ...consent, passwordHash: register?.passwordHash ?? null }) },
        })
      : await tx.customer.create({ data: { ...opened, ...names, ...consent, storeId: store.id, email, emailNormalized: email, passwordHash: register?.passwordHash ?? null } });
    if (identity) {
      const key = { storeId: store.id, provider: identity.provider, providerSubject: identity.subject };
      await tx.customerIdentity.upsert({ where: { storeId_provider_providerSubject: key }, create: { ...key, customerId: customer.id }, update: {} });
    }
    await claimOrdersTx(tx, { id: customer.id, storeId: store.id, emailNormalized: email });
    return customer;
  });
}
