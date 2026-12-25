import { expect, test } from "@playwright/test";

test.describe("Phase 18 Super-Admin Isolation (SEC-07 E2E)", () => {
  test("unauthenticated and merchant sessions are redirected away from /admin to /admin/login", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login/, { timeout: 15000 });
    await expect(page.getByRole("heading", { name: /Super-Admin Sign In/i })).toBeVisible();

    // Sign in as merchant and try accessing /admin again -> still blocked!
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 });

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login/, { timeout: 15000 });
  });
});
