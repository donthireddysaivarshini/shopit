import "dotenv/config";
import { prisma } from "../src/lib/db";
import { subdomainDomainRow } from "../src/lib/domains";

/**
 * Gives every store its platform address row with the host from STORE_ROOT_DOMAIN (C0 N-3).
 * Migration m17 wrote a fixed host name. Safe to run again; prints what it would do unless
 * --apply is given.
 */
export async function syncStoreHostnames(apply: boolean): Promise<{ created: number; corrected: number }> {
  const stores = await prisma.store.findMany({
    select: { id: true, subdomain: true, domains: { select: { id: true, type: true, hostname: true, isPrimary: true } } },
  });
  let created = 0;
  let corrected = 0;

  for (const store of stores) {
    const wanted = subdomainDomainRow(store);
    const current = store.domains.find((d) => d.type === "SUBDOMAIN");
    const hasPrimaryCustom = store.domains.some((d) => d.type === "CUSTOM" && d.isPrimary);
    const isPrimary = !hasPrimaryCustom;

    if (!current) {
      created++;
      if (apply) await prisma.domain.create({ data: { ...wanted, isPrimary } });
    } else if (current.hostname !== wanted.hostname || current.isPrimary !== isPrimary) {
      corrected++;
      if (apply) await prisma.domain.update({ where: { id: current.id }, data: { hostname: wanted.hostname, isPrimary } });
    }
  }
  return { created, corrected };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/sync-store-hostnames.ts")) {
  const apply = process.argv.includes("--apply");
  syncStoreHostnames(apply)
    .then((r) => console.log(`${apply ? "Done" : "Dry run"}: ${r.created} to create, ${r.corrected} to correct.`))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
