import type { Domain, Prisma } from "@/generated/prisma/client";
import { logActivity } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { invalidateDomainCache } from "@/lib/domains";
import { checkDns, readCertificate, type DnsFacts } from "@/lib/domains/check";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import { getAppOrigin, getStorefrontUrl } from "@/lib/storefront-url";

/**
 * The life of a merchant's domain (DOMAIN_AND_DEPLOYMENT §6). status says whether it is theirs and leads
 * here, sslStatus whether HTTPS really works; "live" is both. When a live domain breaks, sslStatus becomes
 * ERROR, so every link falls back to the store's own Shopit address until it works again (DD-06).
 */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const GIVE_UP_AFTER = 7 * DAY;
const BROKEN_FOR = 3 * DAY;
export type Tools = { dns: typeof checkDns; certificate: typeof readCertificate };
const REAL: Tools = { dns: checkDns, certificate: readCertificate };

/** How long to wait before the next look. */
function pauseFor(d: Domain, now: Date): number {
  if (d.status === "VERIFIED" && d.sslStatus === "ACTIVE") return d.brokenSince ? 30 * MINUTE : DAY;
  if (d.status === "VERIFIED") return d.brokenSince ? 60 * MINUTE : 5 * MINUTE;
  if (d.status === "FAILED") return Infinity;
  return now.getTime() - d.createdAt.getTime() < 60 * MINUTE ? 5 * MINUTE : 60 * MINUTE;
}

const tell = async (tx: Prisma.TransactionClient, d: Domain, type: "DOMAIN_LIVE" | "DOMAIN_BROKEN" | "DOMAIN_MOVED", now: Date) => {
  const store = await tx.store.findUniqueOrThrow({ where: { id: d.storeId }, select: { name: true, subdomain: true, owner: { select: { email: true } } } });
  return queueEmail(tx, { type, vars: { storeName: store.name, domain: d.hostname, address: getStorefrontUrl(store.subdomain), url: `${getAppOrigin()}/dashboard/stores/${d.storeId}/settings#domains` }, to: store.owner.email, storeId: d.storeId, dedupeKey: `${type}:${d.id}:${now.getTime()}` });
};

/** Without a working domain of their own, the store's Shopit address is the main one. */
export async function settlePrimaryTx(tx: Prisma.TransactionClient, storeId: string): Promise<void> {
  if ((await tx.domain.count({ where: { storeId, isPrimary: true } })) > 0) return;
  const next = (await tx.domain.findFirst({ where: { storeId, type: "CUSTOM", status: "VERIFIED", sslStatus: "ACTIVE" }, orderBy: { createdAt: "asc" } })) ?? (await tx.domain.findFirst({ where: { storeId, type: "SUBDOMAIN" } }));
  if (next) await tx.domain.update({ where: { id: next.id }, data: { isPrimary: true } });
}

/** Looks once and moves the domain on. Returns the new row, or null when it is gone. */
export async function checkDomain(domainId: string, now = new Date(), tools: Tools = REAL): Promise<Domain | null> {
  const d = await prisma.domain.findFirst({ where: { id: domainId, type: "CUSTOM" } });
  if (!d) return null;
  const facts: DnsFacts = await tools.dns(d.hostname, d.verificationToken);
  const base = { lastCheckedAt: now, dnsDetails: facts as unknown as Prisma.InputJsonObject, registrarHint: facts.registrar };
  const proven = d.status === "VERIFIED";
  // Proof is needed once. After that the domain has to lead here; the record may be deleted.
  const good = facts.routed === true && (proven || facts.owned === true);
  const unknown = facts.routed === null || (!proven && facts.owned === null);
  const mail: (string | null)[] = [];
  const save = (tx: Prisma.TransactionClient, data: Prisma.DomainUpdateInput) => tx.domain.update({ where: { id: d.id }, data: { ...base, ...data } });

  if (unknown) return save(prisma, {});
  if (!good) {
    if (!proven) return save(prisma, d.status === "PENDING" && now.getTime() - d.createdAt.getTime() > GIVE_UP_AFTER ? { status: "FAILED" } : {});
    if (!d.brokenSince) return save(prisma, { brokenSince: now }); // one bad answer is not enough
    const over = now.getTime() - d.brokenSince.getTime() > BROKEN_FOR;
    const row = await prisma.$transaction(async (tx) => {
      if (d.sslStatus === "ACTIVE") mail.push(await tell(tx, d, "DOMAIN_BROKEN", now));
      return save(tx, { sslStatus: "ERROR", ...(over ? { status: "FAILED" as const } : {}) });
    });
    await finish(d.hostname, mail);
    return row;
  }

  if (!proven) {
    const won = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`domain:${d.hostname}`}, 0))`;
      // Whoever controls the DNS owns the name. The store that had it before is told (§6.7).
      const before = await tx.domain.findFirst({ where: { hostname: d.hostname, status: "VERIFIED", id: { not: d.id } } });
      if (before) {
        mail.push(await tell(tx, before, "DOMAIN_MOVED", now));
        await tx.domain.delete({ where: { id: before.id } });
        await settlePrimaryTx(tx, before.storeId);
        await tx.activityLog.create({ data: { storeId: before.storeId, action: "DOMAIN_MOVED_AWAY", entityType: "Domain", metadata: { domain: d.hostname } } });
      }
      return save(tx, { status: "VERIFIED", sslStatus: "PENDING", brokenSince: null });
    });
    await finish(d.hostname, mail.splice(0));
    await logActivity({ storeId: d.storeId, action: "DOMAIN_VERIFIED", entityType: "Domain", entityId: d.id, metadata: { domain: d.hostname } });
    if (won.sslStatus === "ACTIVE") return won;
  }

  const until = await tools.certificate(d.hostname);
  if (!until) {
    const worked = d.sslStatus === "ACTIVE";
    // The same patience as with DNS: the second miss counts.
    return save(prisma, { ...(worked && d.brokenSince ? { sslStatus: "ERROR" } : {}), brokenSince: worked ? d.brokenSince ?? now : d.brokenSince });
  }
  const row = await prisma.$transaction(async (tx) => {
    const first = d.sslStatus === "PENDING" || !proven;
    const updated = await save(tx, { sslStatus: "ACTIVE", tlsExpiresAt: until, brokenSince: null });
    if (first) {
      mail.push(await tell(tx, d, "DOMAIN_LIVE", now));
      // The first domain that works becomes the main address; "www" only when the root does not come too.
      const custom = await tx.domain.count({ where: { storeId: d.storeId, type: "CUSTOM", isPrimary: true } });
      const root = d.hostname.startsWith("www.") ? await tx.domain.count({ where: { storeId: d.storeId, hostname: d.hostname.slice(4), status: "VERIFIED" } }) : 0;
      if (custom === 0 && root === 0) {
        await tx.domain.updateMany({ where: { storeId: d.storeId }, data: { isPrimary: false } });
        await tx.domain.update({ where: { id: d.id }, data: { isPrimary: true } });
      }
    }
    return updated;
  });
  await finish(d.hostname, mail);
  if (until.getTime() - now.getTime() < 14 * DAY) console.error(`[domains] the certificate of ${d.hostname} ends on ${until.toISOString()} and was not renewed`);
  return row;
}

async function finish(hostname: string, mail: (string | null)[]): Promise<void> {
  await invalidateDomainCache(hostname);
  for (const id of mail) await deliverSoon(id);
}

/** Every five minutes: new domains often, working ones once a day (DD-05). */
export async function checkDueDomains(now = new Date(), tools: Tools = REAL): Promise<number> {
  const rows = await prisma.domain.findMany({ where: { type: "CUSTOM", status: { in: ["PENDING", "VERIFIED"] }, store: { status: { not: "SUSPENDED" } } }, orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }] });
  const due = rows.filter((d) => !d.lastCheckedAt || now.getTime() - d.lastCheckedAt.getTime() >= pauseFor(d, now) - MINUTE).slice(0, 100);
  for (let i = 0; i < due.length; i += 10) {
    await Promise.all(due.slice(i, i + 10).map((d) => checkDomain(d.id, now, tools).catch((err: unknown) => console.error(`[domains] ${d.hostname}:`, err instanceof Error ? err.message : "unknown error"))));
  }
  return due.length;
}
