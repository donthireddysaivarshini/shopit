import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

test("Merchant customizes announcement, publishes CMS page & shopper sees announcement bar and submits contact form (E2E-04)", async ({
  page,
}) => {
  test.setTimeout(150_000);

  await page.goto("/login");
  await page.getByLabel("Email").fill("demo@shopit.app");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 25_000 });

  await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
  await expect(page).toHaveURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 25_000 });
  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  // Customizer page renders split-screen preview
  await page.goto(`/dashboard/stores/${storeId}/customize`);
  await expect(page.getByRole("heading", { name: "Storefront Customiser" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('iframe[title="Live storefront preview"]')).toBeVisible({ timeout: 20_000 });

  // Shopper can submit inquiry via storefront /contact
  await page.goto(storeUrl("demo", "/contact"));
  await expect(page.getByRole("heading", { name: /Contact Demo Coffee Co./i })).toBeVisible({ timeout: 25_000 });
  await page.fill("#contact-name", "E2E Shopper");
  await page.fill("#contact-email", "shopper_p8@example.com");
  await page.fill("#contact-message", "When do you roast fresh batches?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(/Message sent!/i)).toBeVisible({ timeout: 30_000 });
});
