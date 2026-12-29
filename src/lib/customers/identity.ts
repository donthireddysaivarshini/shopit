import type { Customer, Prisma } from "@/generated/prisma/client";

/** Customers belong to one store and are known by their email there (ADR-004, ADR-006). */
type Tx = Prisma.TransactionClient;

export function normalizeCustomerEmail(raw: string): string | null {
  const email = raw.normalize("NFKC").trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) ? email : null;
}

export function splitName(name: string): { firstName: string | null; lastName: string | null } {
  const [firstName, ...rest] = name.trim().split(/\s+/);
  return { firstName: firstName || null, lastName: rest.join(" ") || null };
}
export const fullName = (firstName: string | null, lastName: string | null) => [firstName, lastName].filter(Boolean).join(" ") || null;

/**
 * The customer of a guest order: found or created by email, never signed in by it. A phone number that
 * another customer of the store already has stays only on the order, because families share phones.
 */
export async function findOrCreateCustomerTx(tx: Tx, input: { storeId: string; email: string; phone: string | null; name: string }): Promise<Customer> {
  const { storeId, phone, name } = input;
  const emailNormalized = normalizeCustomerEmail(input.email);
  if (!emailNormalized) throw new Error("A customer needs a valid email address.");
  // Two orders of the same new customer at the same moment: the second waits and finds the first.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer:${storeId}:${emailNormalized}`}, 0))`;

  const phoneFree = async (ownId?: string) => phone !== null && (await tx.customer.count({ where: { storeId, phone, ...(ownId ? { id: { not: ownId } } : {}) } })) === 0;
  const existing = await tx.customer.findUnique({ where: { storeId_emailNormalized: { storeId, emailNormalized } } });
  if (existing) {
    // An account keeps what its owner wrote; a guest record fills its empty places.
    const data = { ...(!existing.name && name ? { name, ...splitName(name) } : {}), ...(!existing.phone && (await phoneFree(existing.id)) ? { phone } : {}) };
    return Object.keys(data).length > 0 && !existing.hasAccount ? tx.customer.update({ where: { id: existing.id }, data }) : existing;
  }
  return tx.customer.create({
    data: { storeId, email: emailNormalized, emailNormalized, name: name.trim() || null, ...splitName(name), phone: (await phoneFree()) ? phone : null },
  });
}

/** After the email was confirmed: orders placed with it before the customer record existed. */
export async function claimOrdersTx(tx: Tx, customer: { id: string; storeId: string; emailNormalized: string }): Promise<number> {
  return tx.$executeRaw`UPDATE "Order" SET "customerId" = ${customer.id}
    WHERE "storeId" = ${customer.storeId} AND "customerId" IS NULL AND lower(btrim("customerEmail")) = ${customer.emailNormalized}`;
}
