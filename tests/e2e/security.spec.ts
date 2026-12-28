import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

test.describe("Phase 1 Security Controls (E2E)", () => {
  test("internal addresses and unknown stores answer 404 with security headers", async ({ page, request }) => {
    for (const path of ["/storefront/demo", "/storefront/__customdomain__nonexistent-domain.example.com"]) {
      const res = await request.get(path);
      expect(res.status()).toBe(404);
      expect(res.headers()["x-content-type-options"]).toBe("nosniff");
      expect(res.headers()["x-powered-by"]).toBeUndefined();
    }
    const unknown = await page.goto(storeUrl("no-such-store-here"));
    expect(unknown?.status()).toBe(404);
  });

  test("tampered cart cookie cannot leak foreign store products", async ({ page, context }) => {
    await page.goto(storeUrl("demo"));
    await context.addCookies([
      {
        name: "shopit_cart_nonexistent",
        value: JSON.stringify([{ productId: "nonexistent", quantity: 1 }]),
        domain: "demo.localhost",
        path: "/",
      },
    ]);
    await page.goto(storeUrl("demo", "/cart"));
    await expect(page.getByText(/Your cart is empty/i)).toBeVisible();
  });
});
