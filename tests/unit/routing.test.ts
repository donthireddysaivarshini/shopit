import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decideRoute } from "@/lib/routing";

/** C0 N-5, N-6, N-10 (AC-HOST-02, AC-HOST-03): host × path matrix. */
describe("Host routing", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "shopit.in");
    vi.stubEnv("STORE_ROOT_DOMAIN", "shopitstores.in");
  });
  afterEach(() => vi.unstubAllEnvs());

  const at = (host: string, pathname: string, signedIn = false) => decideRoute({ host, pathname, signedIn });
  const ALL_HOSTS = [
    "shopit.in", "www.shopit.in", "app.shopit.in", "admin.shopit.in", "api.shopit.in", "auth.shopit.in",
    "demo.shopitstores.in", "shop.brand.com", "localhost:3000", "demo.localhost:3000",
  ];

  it.each(ALL_HOSTS)("never serves an internal address on %s", (host) => {
    for (const p of [
      "/storefront", "/storefront/demo", "/storefront/other/cart", "/storefront/__preview__s1",
      "/storefront/__customdomain__x.com", "/api/storefront/other/feed.xml", "/api/storefront/other/orders/o1/invoice",
    ]) {
      expect(at(host, p, true), p).toEqual({ kind: "not_found" });
    }
  });

  it("serves each store host its own pages only", () => {
    expect(at("demo.shopitstores.in", "/")).toEqual({ kind: "rewrite", path: "/storefront/demo", store: "demo" });
    expect(at("DEMO.shopitstores.in:443", "/cart")).toMatchObject({ path: "/storefront/demo/cart", store: "demo" });
    expect(at("shop.brand.com", "/contact")).toMatchObject({
      path: "/storefront/__customdomain__shop.brand.com/contact",
      store: "__customdomain__shop.brand.com",
    });
    expect(at("demo.shopitstores.in", "/sitemap.xml")).toMatchObject({ path: "/api/storefront/demo/sitemap.xml" });
    expect(at("demo.shopitstores.in", "/order/o1/invoice.pdf")).toMatchObject({ path: "/api/storefront/demo/orders/o1/invoice" });
    expect(at("demo.shopitstores.in", "/api/orders/o1/status")).toMatchObject({ path: "/api/storefront/demo/orders/o1/status" });
    expect(at("demo.shopitstores.in", "/order/o1/confirmation")).toMatchObject({ path: "/storefront/demo/order/o1/confirmation" });
  });

  it.each(["/dashboard", "/dashboard/stores/s1", "/admin", "/admin/login", "/login", "/signup", "/reset-password", "/preview/s1"])(
    "hides %s on store hosts, even for a signed-in merchant",
    (p) => {
      expect(at("demo.shopitstores.in", p, true)).toEqual({ kind: "not_found" });
      expect(at("shop.brand.com", p, true)).toEqual({ kind: "not_found" });
    }
  );

  it("keeps the dashboard on the app host and the admin panel on the admin host", () => {
    expect(at("shopit.in", "/dashboard/stores/s1")).toMatchObject({ kind: "redirect", to: "app" });
    expect(at("shopit.in", "/login")).toMatchObject({ kind: "redirect", to: "app" });
    expect(at("shopit.in", "/admin")).toEqual({ kind: "not_found" });
    expect(at("shopit.in", "/pricing")).toEqual({ kind: "next" });

    expect(at("app.shopit.in", "/dashboard", true)).toEqual({ kind: "next" });
    expect(at("app.shopit.in", "/dashboard")).toMatchObject({ kind: "redirect", to: "same", path: "/login" });
    expect(at("app.shopit.in", "/")).toMatchObject({ kind: "redirect", path: "/dashboard" });
    expect(at("app.shopit.in", "/pricing")).toMatchObject({ kind: "redirect", to: "marketing" });
    expect(at("app.shopit.in", "/admin", true)).toEqual({ kind: "not_found" });

    expect(at("admin.shopit.in", "/admin/login")).toEqual({ kind: "next" });
    expect(at("admin.shopit.in", "/")).toMatchObject({ kind: "redirect", path: "/admin" });
    expect(at("admin.shopit.in", "/dashboard", true)).toEqual({ kind: "not_found" });

    expect(at("api.shopit.in", "/")).toEqual({ kind: "not_found" });
    expect(at("auth.shopit.in", "/dashboard", true)).toEqual({ kind: "not_found" });
  });

  it("shows previews to signed-in users on the dashboard host, outside the public store check", () => {
    expect(at("app.shopit.in", "/preview/s1")).toMatchObject({ kind: "redirect", path: "/login" });
    expect(at("app.shopit.in", "/preview/s1", true)).toEqual({ kind: "rewrite", path: "/storefront/__preview__s1" });
    expect(at("app.shopit.in", "/preview/s1/pages/about", true)).toEqual({
      kind: "rewrite",
      path: "/storefront/__preview__s1/pages/about",
    });
    expect(at("shopit.in", "/preview/s1", true)).toMatchObject({ kind: "redirect", to: "app" });
  });

  it("runs marketing, dashboard and admin together on localhost", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "localhost:3000");
    vi.stubEnv("STORE_ROOT_DOMAIN", "");
    for (const p of ["/", "/login", "/admin", "/pricing"]) expect(at("localhost:3000", p)).toEqual({ kind: "next" });
    expect(at("localhost:3000", "/dashboard")).toMatchObject({ kind: "redirect", path: "/login" });
    expect(at("demo.localhost:3000", "/cart")).toMatchObject({ path: "/storefront/demo/cart" });
  });

  it("no page or component links to an internal storefront address", () => {
    const offenders: string[] = [];
    const visit = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) visit(full);
        else if (entry.name.endsWith(".tsx")) {
          readFileSync(full, "utf8").split("\n").forEach((line, i) => {
            if (!line.includes("import ") && /["'`](\/api)?\/storefront\//.test(line)) offenders.push(`${full}:${i + 1}`);
          });
        }
      }
    };
    visit("src/app");
    visit("src/components");
    expect(offenders).toEqual([]);
  });

  it("no screen shows a fixed platform domain", () => {
    const offenders: string[] = [];
    const visit = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (entry.name !== "generated") visit(full); }
        else if (/shopit\.app/.test(readFileSync(full, "latin1"))) offenders.push(full);
      }
    };
    visit("src");
    expect(offenders).toEqual([]);
  });
});

describe("the auth host", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "shopit.in");
    vi.stubEnv("STORE_ROOT_DOMAIN", "shopitstores.in");
  });
  afterEach(() => vi.unstubAllEnvs());
  const at = (host: string, pathname: string) => decideRoute({ host, pathname, signedIn: false });

  it("answers for Google sign-in and nothing else, and no other host does", () => {
    for (const p of ["/google/start", "/google/callback"]) {
      expect(at("auth.shopit.in", p)).toEqual({ kind: "next" });
      for (const host of ["shopit.in", "app.shopit.in", "admin.shopit.in", "api.shopit.in"]) expect(at(host, p), host + p).toEqual({ kind: "not_found" });
      expect(at("demo.shopitstores.in", p)).toMatchObject({ kind: "rewrite", path: `/storefront/demo${p}` });
    }
    for (const p of ["/", "/google", "/google/other", "/dashboard", "/login"]) expect(at("auth.shopit.in", p), p).toEqual({ kind: "not_found" });
  });
});

describe("the proxy sees every address it has a rule for", () => {
  it("names each public /api address of a store in its matcher (Next.js skips /api otherwise)", async () => {
    const { readFileSync } = await import("node:fs");
    const rules = [...readFileSync("src/lib/routing.ts", "utf8").matchAll(/(?:pathname === "|\^\\)\/api\\?\/([a-z-]+)/g)].map((m) => m[1]);
    const matcher = readFileSync("src/proxy.ts", "utf8").split("matcher")[1];
    expect(rules.sort()).toEqual(["events", "orders", "pincode", "review-media", "search"]);
    for (const rule of rules) expect(matcher).toContain(`"/api/${rule}/:path*"`);
  });
});
