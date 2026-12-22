import { expect, test } from "@playwright/test";

test.describe("Phase 1 Security Controls (E2E)", () => {
  test("unverified custom domain & non-existent store return 404 and security headers are set", async ({ request }) => {
    const res = await request.get("/storefront/__customdomain__nonexistent-domain.example.com");
    expect(res.status()).toBe(404);
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers()["x-powered-by"]).toBeUndefined();
  });

  test("tampered cart cookie cannot leak foreign store products", async ({ page, context }) => {
    await page.goto("/storefront/demo");
    await context.addCookies([
      {
        name: "shopit_cart_nonexistent",
        value: JSON.stringify([{ productId: "nonexistent", quantity: 1 }]),
        domain: "localhost",
        path: "/",
      },
    ]);
    await page.goto("/storefront/demo/cart");
    await expect(page.getByText(/Your cart is empty/i)).toBeVisible();
  });
});
