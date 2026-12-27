import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyHost, isPlatformHost, isStoreHost } from "@/lib/hosts";

describe("Phase 1: Host-header matrix across all host classes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("classifies every platform, subdomain, localhost-sub, and custom domain accurately", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "shopit.in");
    vi.stubEnv("STORE_ROOT_DOMAIN", "shopitstores.in");

    const cases: Array<{ host: string; expectedKind: string; isStore: boolean }> = [
      { host: "shopit.in", expectedKind: "marketing", isStore: false },
      { host: "www.shopit.in", expectedKind: "marketing", isStore: false },
      { host: "app.shopit.in", expectedKind: "app", isStore: false },
      { host: "admin.shopit.in", expectedKind: "admin", isStore: false },
      { host: "auth.shopit.in", expectedKind: "auth", isStore: false },
      { host: "api.shopit.in", expectedKind: "api", isStore: false },
      { host: "localhost:3000", expectedKind: "marketing", isStore: false },
      { host: "demo.localhost:3000", expectedKind: "store_subdomain", isStore: true },
      { host: "atelier.shopitstores.in", expectedKind: "store_subdomain", isStore: true },
      { host: "ATELIER.SHOPITSTORES.IN:443", expectedKind: "store_subdomain", isStore: true },
      { host: "shop.mybrand.com", expectedKind: "custom_domain", isStore: true },
      { host: "www.mybrand.in", expectedKind: "custom_domain", isStore: true },
    ];

    for (const c of cases) {
      const result = classifyHost(c.host);
      expect(result.kind, `host=${c.host}`).toBe(c.expectedKind);
      expect(isStoreHost(result), `isStore host=${c.host}`).toBe(c.isStore);
      expect(isPlatformHost(result), `isPlatform host=${c.host}`).toBe(!c.isStore);
    }
  });
});
