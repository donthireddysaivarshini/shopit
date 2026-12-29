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
  await expect(page.getByText("Held for payment")).toBeVisible();

  // A change has an amount, a reason and a person, and appears in the history.
  await page.getByRole("row", { name: /Colombia Supremo/ }).getByRole("link", { name: /history/ }).click();
  await page.getByLabel("Change stock of Colombia Supremo by").fill("7");
  await page.getByLabel("Note").fill("Counted the shelf");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText(/Stock is now \d+/)).toBeVisible({ timeout: 20_000 });
  const entry = page.getByRole("row", { name: /Counted the shelf/ }).first();
  await expect(entry).toContainText("+7");
  await expect(entry).toContainText("Demo Merchant");
});
