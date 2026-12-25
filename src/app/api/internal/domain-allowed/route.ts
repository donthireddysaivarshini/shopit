import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getPlatformRootDomain, getStoreRootDomain, normalizeHost } from "@/lib/hosts";

/**
 * Caddy On-Demand TLS `ask` endpoint: GET /api/internal/domain-allowed?domain=shop.brand.com
 * Returns 200 only for verified merchant domains (or existing store subdomains) so Let's Encrypt
 * certificates cannot be provisioned for arbitrary unverified domains.
 */
export async function GET(request: NextRequest) {
  const configuredSecret = process.env.CADDY_ASK_SECRET;
  if (configuredSecret && request.headers.get("x-caddy-secret") !== configuredSecret) {
    return NextResponse.json({ allowed: false }, { status: 403 });
  }

  const domain = normalizeHost(request.nextUrl.searchParams.get("domain"));
  if (!domain) {
    return NextResponse.json({ allowed: false }, { status: 400 });
  }

  const rootDomain = getPlatformRootDomain();
  const storeRootDomain = getStoreRootDomain();

  if (domain === rootDomain || domain === `www.${rootDomain}`) {
    return NextResponse.json({ allowed: true });
  }

  if (domain.endsWith(`.${storeRootDomain}`)) {
    const subdomain = domain.slice(0, -(storeRootDomain.length + 1));
    const store = await prisma.store.findUnique({
      where: { subdomain },
      select: { id: true, status: true },
    });
    if (store && store.status !== "SUSPENDED") {
      return NextResponse.json({ allowed: true });
    }
    return NextResponse.json({ allowed: false }, { status: 404 });
  }

  const verifiedDomain = await prisma.domain.findFirst({
    where: { hostname: domain, status: "VERIFIED" },
    select: { store: { select: { status: true } } },
  });
  if (verifiedDomain && verifiedDomain.store.status !== "SUSPENDED") {
    return NextResponse.json({ allowed: true });
  }

  const legacyVerified = await prisma.store.findFirst({
    where: { customDomain: domain, domainStatus: "VERIFIED", status: { not: "SUSPENDED" } },
    select: { id: true },
  });
  if (legacyVerified) {
    return NextResponse.json({ allowed: true });
  }

  return NextResponse.json({ allowed: false }, { status: 404 });
}
