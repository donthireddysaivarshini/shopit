import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 15: AC-DOM-02 to 04 with a made-up DNS and certificate; the real internet is tested by hand (AC-DOM-01). */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { removeDomainByIdAction, setCustomDomainAction, setPrimaryDomainAction } from "@/lib/actions/domain-actions";
import { dnsRecords, isRootDomain, normalizeCustomHostname } from "@/lib/domains";
import { checkDns, type Lookup } from "@/lib/domains/check";
import { checkDomain, checkDueDomains, type Tools } from "@/lib/domains/lifecycle";
import { getCanonicalOrigin } from "@/lib/main-address";
import { mainAddressRedirect } from "@/lib/storefront-gate";
import { getStoreByParam } from "@/lib/store-resolution";
import { getStorefrontUrl } from "@/lib/storefront-url";

const IP = "203.0.113.7";
const HOUR = 3_600_000;

describe("The life of a merchant's domain", () => {
  let fx: TwoStoreFixture;
  let n = 0;
  let root: string;
  const start = Date.now();
  const at = (hours: number) => new Date(start + hours * HOUR);
  const zone = { txt: {} as Record<string, string[]>, a: {} as Record<string, string[]>, cname: {} as Record<string, string[]>, down: false, https: true };
  const ask = (kind: "txt" | "a" | "cname") => async (name: string) => {
    if (zone.down) throw Object.assign(new Error("x"), { code: "ETIMEOUT" });
    const found = zone[kind][name];
    if (!found) throw Object.assign(new Error("x"), { code: "ENOTFOUND" });
    return found;
  };
  const lookup: Lookup = { txt: ask("txt"), a: ask("a"), cname: ask("cname"), ns: async () => ["ns1.domaincontrol.com"] };
  const tools: Tools = { dns: (h, t) => checkDns(h, t, lookup), certificate: async () => (zone.https ? at(24 * 60) : null) };
  const add = (storeId: string, owner: string, domain: string) => {
    session.id = owner;
    const fd = new FormData();
    fd.set("domain", domain);
    return setCustomDomainAction(storeId, { error: null }, fd);
  };
  const row = (hostname: string, storeId = fx.storeA.id) => prisma.domain.findFirstOrThrow({ where: { storeId, hostname } });
  const check = async (hostname: string, hours = 0, storeId = fx.storeA.id) => checkDomain((await row(hostname, storeId)).id, at(hours), tools);
  const mails = async (storeId: string) => (await prisma.notificationLog.findMany({ where: { storeId, eventType: { startsWith: "DOMAIN_" } }, orderBy: { createdAt: "asc" } })).map((m) => m.eventType);
  const connect = (hostname: string, token: string) => {
    zone.txt[`_shopit-verify.${hostname}`] = ["v=spf1 -all", token];
    zone.a[hostname] = [IP];
    zone.cname[`www.${hostname}`] = ["edge.shopit.test"];
    zone.a[`www.${hostname}`] = [IP];
  };

  beforeAll(async () => {
    fx = await createTwoStoreFixture("life");
    const growth = await prisma.plan.findUniqueOrThrow({ where: { key: "growth" } });
    for (const s of [fx.storeA, fx.storeB]) {
      await prisma.subscription.create({ data: { storeId: s.id, planId: growth.id, status: "ACTIVE", provider: "MOCK" } });
      await prisma.domain.create({ data: { storeId: s.id, hostname: `${s.subdomain}.localhost`, type: "SUBDOMAIN", isPrimary: true, status: "VERIFIED", verificationToken: "p", sslStatus: "ACTIVE" } });
    }
  });
  beforeEach(async () => {
    vi.stubEnv("SHOPIT_EDGE_IP", IP);
    vi.stubEnv("SHOPIT_EDGE_CNAME", "edge.shopit.test");
    Object.assign(zone, { txt: {}, a: {}, cname: {}, down: false, https: true });
    await prisma.notificationLog.deleteMany({ where: { storeId: { in: [fx.storeA.id, fx.storeB.id] } } });
    await prisma.domain.deleteMany({ where: { storeId: { in: [fx.storeA.id, fx.storeB.id] }, type: "CUSTOM" } });
    await prisma.domain.updateMany({ where: { storeId: { in: [fx.storeA.id, fx.storeB.id] } }, data: { isPrimary: true } });
    root = `brand${(n += 1)}-${start}.com`;
  });
  afterAll(async () => {
    await prisma.subscription.deleteMany({ where: { storeId: { in: [fx.storeA.id, fx.storeB.id] } } });
    await fx.cleanup();
  });

  it("from typing it in to live: records shown, then proven, secured, main address, email", async () => {
    expect((await add(fx.storeA.id, fx.storeA.ownerId, `HTTPS://${root.toUpperCase()}./shop`)).error).toBeNull();
    expect((await add(fx.storeA.id, fx.storeA.ownerId, root)).error).toMatch(/already/);
    const mine = await row(root);
    expect(dnsRecords(root, mine.verificationToken)).toEqual([{ type: "A", name: "@", value: IP }, { type: "TXT", name: "_shopit-verify", value: mine.verificationToken }]);
    expect(dnsRecords(`www.${root}`, "t")).toEqual([{ type: "CNAME", name: "www", value: "edge.shopit.test" }, { type: "TXT", name: "_shopit-verify", value: "t" }]);
    expect(await check(root)).toMatchObject({ status: "PENDING" });
    connect(root, mine.verificationToken);
    zone.https = false;
    expect(await check(root)).toMatchObject({ status: "VERIFIED", sslStatus: "PENDING", isPrimary: false });
    expect(await getCanonicalOrigin(fx.storeA)).toBe(getStorefrontUrl(fx.storeA.subdomain)); // not before HTTPS works
    zone.https = true;
    await check(root);
    await check(`www.${root}`);
    expect(await row(root)).toMatchObject({ sslStatus: "ACTIVE", isPrimary: true, tlsExpiresAt: at(24 * 60) });
    expect(await row(`www.${root}`)).toMatchObject({ status: "VERIFIED", sslStatus: "ACTIVE", isPrimary: false });
    expect(await getCanonicalOrigin(fx.storeA)).toBe(`https://${root}`);
    expect(await mails(fx.storeA.id)).toEqual(["DOMAIN_LIVE", "DOMAIN_LIVE"]);
  });

  it("all other addresses lead to the main one, with path and query, and never in circles (AC-DOM-02)", async () => {
    await add(fx.storeA.id, fx.storeA.ownerId, root);
    connect(root, (await row(root)).verificationToken);
    await check(root);
    await check(`www.${root}`);
    const go = (host: string, method = "GET", path = "/products/a?x=1") => mainAddressRedirect(fx.storeA.subdomain, host, method, path);
    for (const host of [`${fx.storeA.subdomain}.localhost:3000`, `www.${root}`]) {
      const res = (await go(host))!;
      expect([res.status, res.headers.get("location")]).toEqual([308, `https://${root}/products/a?x=1`]);
    }
    expect(await go(`${root.toUpperCase()}:443`)).toBeNull();
    expect(await go(`www.${root}`, "POST")).toBeNull();
    expect(await go(`www.${root}`, "GET", "/api/orders/x/status")).toBeNull();
    session.id = fx.storeA.ownerId;
    expect((await setPrimaryDomainAction(fx.storeA.id, (await row(`www.${root}`)).id)).error).toBeNull();
    expect((await go(root))!.headers.get("location")).toBe(`https://www.${root}/products/a?x=1`);
  });

  it("nobody takes or blocks a domain by typing it in; who controls the DNS gets it (AC-DOM-03)", async () => {
    await add(fx.storeB.id, fx.storeB.ownerId, root); // a squatter
    expect((await add(fx.storeA.id, fx.storeA.ownerId, root)).error).toBeNull();
    connect(root, (await row(root)).verificationToken);
    expect(await check(root, 0, fx.storeB.id)).toMatchObject({ status: "PENDING" });
    expect(await check(root)).toMatchObject({ status: "VERIFIED" });
    expect((await getStoreByParam(`__customdomain__${root}`))?.id).toBe(fx.storeA.id);
    // Routing without proof, and an address that only looks like ours, are not enough.
    zone.txt = {};
    expect(await check(root, 0, fx.storeB.id)).toMatchObject({ status: "PENDING" });
    // The domain is sold: the new owner changes the record.
    zone.txt[`_shopit-verify.${root}`] = [(await row(root, fx.storeB.id)).verificationToken];
    await check(root, 0, fx.storeB.id);
    expect(await row(root, fx.storeB.id)).toMatchObject({ status: "VERIFIED", sslStatus: "ACTIVE", isPrimary: true });
    expect(await prisma.domain.count({ where: { storeId: fx.storeA.id, hostname: root } })).toBe(0);
    expect(await getCanonicalOrigin(fx.storeA)).toBe(getStorefrontUrl(fx.storeA.subdomain));
    expect(await prisma.domain.count({ where: { storeId: fx.storeA.id, isPrimary: true } })).toBe(1);
    expect(await mails(fx.storeA.id)).toContain("DOMAIN_MOVED");
    await expect(prisma.domain.create({ data: { storeId: fx.storeA.id, hostname: root, status: "VERIFIED", verificationToken: "x" } })).rejects.toMatchObject({ code: "P2002" });
  });

  it("a broken domain is noticed, the shop stays open on its own address, and it comes back by itself (AC-DOM-04)", async () => {
    await add(fx.storeA.id, fx.storeA.ownerId, root);
    connect(root, (await row(root)).verificationToken);
    await check(root);
    zone.txt = {}; // the proof may be deleted afterwards
    expect(await check(root, 24)).toMatchObject({ sslStatus: "ACTIVE", brokenSince: null });
    zone.down = true;
    expect(await check(root, 48)).toMatchObject({ sslStatus: "ACTIVE", brokenSince: null }); // DNS did not answer: nothing is known
    zone.down = false;
    zone.a[root] = [IP, "198.51.100.1"];
    expect(await check(root, 72)).toMatchObject({ sslStatus: "ACTIVE", brokenSince: at(72) });
    expect(await getCanonicalOrigin(fx.storeA)).toBe(`https://${root}`);
    expect(await check(root, 72.5)).toMatchObject({ status: "VERIFIED", sslStatus: "ERROR" });
    expect(await getCanonicalOrigin(fx.storeA)).toBe(getStorefrontUrl(fx.storeA.subdomain));
    await check(root, 73.5);
    expect((await mails(fx.storeA.id)).filter((m) => m === "DOMAIN_BROKEN")).toHaveLength(1);
    zone.a[root] = [IP];
    expect(await check(root, 80)).toMatchObject({ sslStatus: "ACTIVE", brokenSince: null });
    expect(await getCanonicalOrigin(fx.storeA)).toBe(`https://${root}`);
    zone.a = {};
    await check(root, 100);
    expect(await check(root, 173)).toMatchObject({ status: "FAILED" });
    expect(await getStoreByParam(`__customdomain__${root}`)).toBeNull();
  });

  it("looks often at new domains, daily at working ones, and gives up after a week", async () => {
    await add(fx.storeA.id, fx.storeA.ownerId, root);
    await prisma.domain.deleteMany({ where: { hostname: `www.${root}` } });
    const looked = async (hours: number) => {
      const before = (await row(root)).lastCheckedAt?.getTime();
      await checkDueDomains(at(hours), tools);
      return (await row(root)).lastCheckedAt?.getTime() !== before;
    };
    expect([await looked(0), await looked(0.03), await looked(0.1), await looked(2), await looked(2.5), await looked(3.1)]).toEqual([true, false, true, true, false, true]);
    connect(root, (await row(root)).verificationToken);
    expect([await looked(5), await looked(20), await looked(30)]).toEqual([true, false, true]);
    zone.a = {};
    zone.txt = {};
    await prisma.domain.updateMany({ where: { hostname: root }, data: { status: "PENDING", sslStatus: "PENDING" } });
    await looked(24 * 8);
    expect(await row(root)).toMatchObject({ status: "FAILED" });
    expect(await looked(24 * 9)).toBe(false);
  });

  it("only what works can be the main address; removing goes back to the store's own", async () => {
    await add(fx.storeA.id, fx.storeA.ownerId, root);
    expect((await setPrimaryDomainAction(fx.storeA.id, (await row(root)).id)).error).toMatch(/does not work yet/);
    connect(root, (await row(root)).verificationToken);
    await check(root);
    session.id = fx.storeB.ownerId;
    expect((await removeDomainByIdAction(fx.storeB.id, (await row(root)).id)).error).toMatch(/not found/);
    session.id = fx.storeA.ownerId;
    expect((await removeDomainByIdAction(fx.storeA.id, (await row(root)).id)).error).toBeNull();
    expect(await prisma.domain.findMany({ where: { storeId: fx.storeA.id, isPrimary: true } })).toMatchObject([{ type: "SUBDOMAIN" }]);
    expect([isRootDomain("brand.co.in"), isRootDomain("shop.brand.in"), isRootDomain("brand.in")]).toEqual([true, false, true]);
    expect(normalizeCustomHostname("भारत.com").hostname).toMatch(/^xn--.*\.com$/);
  });
});
