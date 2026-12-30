import { domainToASCII } from "node:url";
import { getRedisProducer } from "@/lib/redis";
import { getPlatformRootDomain, getStoreRootDomain } from "@/lib/hosts";

const HOSTNAME_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

function getReservedPlatformHosts(): string[] {
  return Array.from(new Set([getPlatformRootDomain(), getStoreRootDomain(), "localhost"]));
}

export function normalizeCustomHostname(raw: string): { hostname: string | null; error: string | null } {
  const typed = raw.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0].split(":")[0].replace(/\.+$/, "");
  // Names in Indian scripts become their technical form (xn--...).
  const cleaned = domainToASCII(typed);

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

const SECOND_LEVEL = /^(co|com|net|org|firm|gen|ind|ac)\.[a-z]{2}$/;
/** "brand.com" and "brand.co.in" are roots; "shop.brand.com" is not. */
export function isRootDomain(hostname: string): boolean {
  const parts = hostname.split(".");
  return parts.length === 2 || (parts.length === 3 && SECOND_LEVEL.test(parts.slice(1).join(".")));
}
export const getEdgeIp = (): string | null => process.env.SHOPIT_EDGE_IP?.trim() || null;

/** What the merchant copies to the registrar, in the short form registrars ask for. */
export function dnsRecords(hostname: string, token: string): { type: "A" | "CNAME" | "TXT"; name: string; value: string }[] {
  const root = isRootDomain(hostname) ? hostname : hostname.split(".").slice(isRootDomain(hostname.split(".").slice(-3).join(".")) ? -3 : -2).join(".");
  const short = hostname === root ? "" : hostname.slice(0, -(root.length + 1));
  const ip = getEdgeIp();
  return [
    isRootDomain(hostname) && ip ? { type: "A", name: "@", value: ip } : { type: "CNAME", name: short || "@", value: getEdgeCname() },
    { type: "TXT", name: `_shopit-verify${short && !hostname.startsWith("www.") ? `.${short}` : ""}`, value: token },
  ];
}
