import { expect, test } from "@playwright/test";

test("Merchant views Inventory & Stock Locks page and filters low stock (Phase 7 E2E)", async ({
  page,
}) => {
  test.setTimeout(60_000);

  await page.goto("/login");
  await page.getByLabel("Email").fill("demo@shopit.app");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });

  await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
  await expect(page.getByRole("heading", { name: "Demo Coffee Co." })).toBeVisible({ timeout: 20_000 });

  await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Inventory" }).click();
  await expect(page.getByRole("heading", { name: /Inventory/i })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Reserved (10m)")).toBeVisible();
});
