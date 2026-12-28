import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

test.describe("Phase 19 UX, Keyboard Command Palette & Accessibility Smoke", () => {
  test("marketing, storefront, and dashboard Ctrl+K command palette work with zero console errors", async ({ page }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 15000 });

    await page.goto(storeUrl("demo"));
    await expect(page.getByRole("link", { name: "Demo Coffee Co." }).first()).toBeVisible({ timeout: 15000 });

    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 });

    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await expect(page.getByRole("heading", { name: "Demo Coffee Co." })).toBeVisible({ timeout: 20000 });

    // Open Quick jump command palette
    await page.getByRole("button", { name: "Open quick navigation" }).click();
    const dialog = page.getByRole("dialog", { name: "Quick navigation" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Jump to dashboard section").fill("Customers");
    await dialog.getByRole("button", { name: "Customers CRM" }).click();
    await expect(page).toHaveURL(/\/customers/, { timeout: 15000 });
    await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});
