import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { detectRegistrarFromNs, normalizeCustomHostname } from "@/lib/domains";
import { getStoreByParam } from "@/lib/store-resolution";
import { GET as domainAllowedGet } from "@/app/api/internal/domain-allowed/route";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "P9 Owner",
  sessionVersion: 1,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (mockedSessionUser.id ? { user: mockedSessionUser } : null)),
}));

import {
  removeDomainByIdAction,
  setCustomDomainAction,
  setPrimaryDomainAction,
} from "@/lib/actions/domain-actions";

describe("Phase 9 Custom Domains, Caddy On-Demand TLS Ask & Host Resolution (Integration)", () => {
  const suffix = `dom-${Date.now()}`;
  let userId: string;
  let storeId: string;

  beforeAll(async () => {
    const [template, growth] = await Promise.all([
      prisma.template.findUniqueOrThrow({ where: { key: "minimal" } }),
      prisma.plan.findUniqueOrThrow({ where: { key: "growth" } }),
    ]);

    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P9 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `Domain Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    await prisma.storeMember.create({ data: { storeId, userId, role: "OWNER", isActive: true } });
    await prisma.subscription.create({ data: { storeId, planId: growth.id, status: "ACTIVE", provider: "MOCK" } });
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.domain.deleteMany({ where: { storeId } });
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.storeMember.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("normalizes hostnames, rejects IP literals/reserved platform subdomains, and detects registrars", () => {
    expect(normalizeCustomHostname("HTTPS://Shop.Brand.IN/path").hostname).toBe("shop.brand.in");
    expect(normalizeCustomHostname("192.168.1.10").error).toMatch(/IP/i);
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "shopit.in");
    vi.stubEnv("STORE_ROOT_DOMAIN", "shopitstores.in");
    expect(normalizeCustomHostname("app.shopit.in").error).toMatch(/shopit\.in/i);
    expect(normalizeCustomHostname("demo.shopitstores.in").error).toMatch(/shopitstores\.in/i);
    vi.unstubAllEnvs();

    expect(detectRegistrarFromNs(["erin.ns.cloudflare.com"])).toBe("Cloudflare");
    expect(detectRegistrarFromNs(["ns11.domaincontrol.com"])).toBe("GoDaddy");
    expect(detectRegistrarFromNs(["dns1.registrar-servers.com"])).toBe("Namecheap");
  });

  it("allows multiple Domain records, switches primary verified domain, and gates Caddy TLS ask", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;

    const apex = `${suffix}.example.com`;
    const www = `www.${suffix}.example.com`;

    const fd1 = new FormData();
    fd1.set("domain", apex);
    expect((await setCustomDomainAction(storeId, { error: null }, fd1)).error).toBeNull();

    const fd2 = new FormData();
    fd2.set("domain", www);
    expect((await setCustomDomainAction(storeId, { error: null }, fd2)).error).toBeNull();

    // Unverified domain MUST fail both getStoreByParam and Caddy TLS ask (404)
    expect(await getStoreByParam(`__customdomain__${apex}`)).toBeNull();
    const askUnverified = await domainAllowedGet(
      new NextRequest(`http://localhost:3000/api/internal/domain-allowed?domain=${apex}`)
    );
    expect(askUnverified.status).toBe(404);

    // Mark www VERIFIED -> switch primary -> allowed by Caddy ask and resolved by getStoreByParam
    const wwwRow = await prisma.domain.findUniqueOrThrow({ where: { hostname: www } });
    await prisma.domain.update({ where: { id: wwwRow.id }, data: { status: "VERIFIED", sslStatus: "ACTIVE" } });

    await setPrimaryDomainAction(storeId, wwwRow.id);
    const updatedStore = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect(updatedStore.customDomain).toBe(www);

    const resolved = await getStoreByParam(`__customdomain__${www}`);
    expect(resolved?.id).toBe(storeId);

    const askVerified = await domainAllowedGet(
      new NextRequest(`http://localhost:3000/api/internal/domain-allowed?domain=${www}`)
    );
    expect(askVerified.status).toBe(200);

    await removeDomainByIdAction(storeId, wwwRow.id);
  }, 45_000);
});
