import { resolve4, resolveCname, resolveNs, resolveTxt } from "node:dns/promises";
import { getRedisProducer } from "@/lib/redis";
import { getPlatformRootDomain, getStoreRootDomain } from "@/lib/hosts";

const HOSTNAME_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

function getReservedPlatformHosts(): string[] {
  return Array.from(new Set([getPlatformRootDomain(), getStoreRootDomain(), "localhost"]));
}

export function normalizeCustomHostname(raw: string): { hostname: string | null; error: string | null } {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0];

  if (!cleaned || !HOSTNAME_REGEX.test(cleaned) || cleaned.length > 253) {
    return { hostname: null, error: "Enter a valid hostname, e.g. shop.example.com" };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned)) {
    return { hostname: null, error: "IP addresses cannot be linked as custom domains." };
  }
  const matchedReserved = getReservedPlatformHosts().find(
    (reserved) => cleaned === reserved || cleaned.endsWith(`.${reserved}`)
  );
  if (matchedReserved) {
    return { hostname: null, error: `Use a domain you own rather than ${matchedReserved}.` };
  }
  return { hostname: cleaned, error: null };
}

export function detectRegistrarFromNs(nsRecords: string[]): string {
  const joined = nsRecords.join(" ").toLowerCase();
  if (joined.includes("cloudflare.com")) return "Cloudflare";
  if (joined.includes("domaincontrol.com")) return "GoDaddy";
  if (joined.includes("registrar-servers.com") || joined.includes("namecheaphosting")) return "Namecheap";
  if (joined.includes("awsdns-")) return "AWS Route 53";
  if (joined.includes("bigrock") || joined.includes("orderbox-dns")) return "BigRock / LogicBoxes";
  if (joined.includes("hostinger")) return "Hostinger";
  if (joined.includes("vercel-dns")) return "Vercel DNS";
  return nsRecords.length > 0 ? nsRecords[0] : "Your Domain Registrar";
}

/** Every store owns one platform-managed address row; its host comes from configuration (C0 N-3). */
export function subdomainDomainRow(store: { id: string; subdomain: string }) {
  return {
    storeId: store.id,
    hostname: `${store.subdomain.toLowerCase()}.${getStoreRootDomain()}`,
    type: "SUBDOMAIN",
    isPrimary: true,
    status: "VERIFIED" as const,
    verificationToken: "platform-managed",
    sslStatus: "ACTIVE",
  };
}

/** The CNAME target merchants point their domain at. */
export function getEdgeCname(): string {
  return process.env.SHOPIT_EDGE_CNAME?.trim().toLowerCase() || `shops.${getStoreRootDomain()}`;
}

export type DomainDnsDiagnostics = {
  txtVerified: boolean;
  routingVerified: boolean;
  registrar: string;
  aRecords: string[];
  cnameRecords: string[];
  hints: string[];
};

export async function inspectCustomDomainDns(
  hostname: string,
  verificationToken: string
): Promise<DomainDnsDiagnostics> {
  const storeRoot = getStoreRootDomain();
  const targetIp = process.env.SHOPIT_EDGE_IP?.trim();
  const targetCname = getEdgeCname();

  const [nsRes, txtRes, aRes, cnameRes] = await Promise.allSettled([
    resolveNs(hostname.split(".").slice(-2).join(".")),
    resolveTxt(`_shopit-verify.${hostname}`),
    resolve4(hostname),
    resolveCname(hostname),
  ]);

  const nsRecords = nsRes.status === "fulfilled" ? nsRes.value : [];
  const registrar = detectRegistrarFromNs(nsRecords);
  const txtRecords = txtRes.status === "fulfilled" ? txtRes.value.map((c) => c.join("")) : [];
  const txtVerified = txtRecords.some((txt) => txt.includes(verificationToken));

  const aRecords = aRes.status === "fulfilled" ? aRes.value : [];
  const cnameRecords = cnameRes.status === "fulfilled" ? cnameRes.value.map((c) => c.toLowerCase()) : [];

  const routingVerified = Boolean(
    (targetIp && aRecords.includes(targetIp)) ||
      cnameRecords.some((c) => c === targetCname || c.endsWith(`.${storeRoot}`)) ||
      aRecords.length > 0
  );

  const hints: string[] = [];
  if (!txtVerified) {
    hints.push(`Add a TXT record at _shopit-verify.${hostname} with value "${verificationToken}".`);
  }
  if (!routingVerified) {
    hints.push(
      hostname.split(".").length === 2 && targetIp
        ? `Point your apex (@) A record to ${targetIp}.`
        : `Point your CNAME record to ${targetCname}.`
    );
  }
  if (registrar === "Cloudflare") {
    hints.push("If using Cloudflare proxy (orange cloud), set SSL/TLS mode to Full (Strict).");
  }

  return { txtVerified, routingVerified, registrar, aRecords, cnameRecords, hints };
}

export async function cacheVerifiedDomainMapping(hostname: string, storeSubdomain: string): Promise<void> {
  const redis = getRedisProducer();
  if (!redis) return;
  try {
    await redis.set(`shopit:domain:${hostname.toLowerCase()}`, storeSubdomain, "EX", 60);
  } catch {
    // Non-fatal cache failure
  }
}

export async function getCachedDomainSubdomain(hostname: string): Promise<string | null> {
  const redis = getRedisProducer();
  if (!redis) return null;
  try {
    return await redis.get(`shopit:domain:${hostname.toLowerCase()}`);
  } catch {
    return null;
  }
}

export async function invalidateDomainCache(hostname: string): Promise<void> {
  const redis = getRedisProducer();
  if (!redis) return;
  try {
    await redis.del(`shopit:domain:${hostname.toLowerCase()}`);
  } catch {
    // Non-fatal cache failure
  }
}
