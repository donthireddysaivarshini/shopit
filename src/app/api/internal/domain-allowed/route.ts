import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

const ROOT_DOMAIN = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "shopit.app").split(":")[0].toLowerCase();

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

  const domain = (request.nextUrl.searchParams.get("domain") ?? "").trim().toLowerCase().split(":")[0];
  if (!domain) {
    return NextResponse.json({ allowed: false }, { status: 400 });
  }

  if (domain === ROOT_DOMAIN || domain === `www.${ROOT_DOMAIN}`) {
    return NextResponse.json({ allowed: true });
  }

  if (domain.endsWith(`.${ROOT_DOMAIN}`)) {
    const subdomain = domain.slice(0, -(ROOT_DOMAIN.length + 1));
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
