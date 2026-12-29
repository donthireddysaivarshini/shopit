import { expect, test } from "@playwright/test";
import { signUp, storeUrl } from "./helpers";

/** Phase 4: a change of the draft reaches shoppers only after publishing, without a deploy (TC-04). */
test("a fashion store changes its design through draft and publish", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const ts = Date.now();
  const subdomain = `e2e-theme-${ts}`;
  await signUp(page, { name: "Theme Merchant", email: `e2e_theme_${ts}@test.local`, password: "Password123!" });
  await page.goto("/dashboard/stores/new");
  await page.fill("#name", "Indigo House");
  await page.fill("#subdomain", subdomain);
  await page.getByText("Fashion", { exact: true }).first().click();
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });
  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];
  // A store can go live only when it has something to sell.
  await page.goto(`/dashboard/stores/${storeId}/products/new`);
  await page.fill("#name", "Indigo Stole");
  await page.fill("#description", "Hand dyed cotton.");
  await page.fill("#priceRupees", "899");
  await page.fill("#inventory", "5");
  await page.getByRole("button", { name: "Add product" }).click();
  await page.waitForURL(`**/dashboard/stores/${storeId}/products`, { timeout: 25_000 });
  await page.goto(`/dashboard/stores/${storeId}/onboarding?step=8`);
  await page.getByRole("button", { name: /Go Live now/i }).click();
  await expect(page.getByText("Your store is LIVE!")).toBeVisible({ timeout: 20_000 });

  const shopper = await (await browser.newContext()).newPage();
  await shopper.goto(storeUrl(subdomain));
  await expect(shopper.getByRole("link", { name: "Indigo House, home" }).first()).toBeVisible({ timeout: 25_000 });
  await expect(shopper.getByRole("contentinfo")).toContainText("Sold by Indigo House");

  await page.goto(`/dashboard/stores/${storeId}/customize/document`);
  const box = page.getByLabel("Theme document");
  const document = JSON.parse(await box.inputValue({ timeout: 25_000 }));
  document.templates.home.sections["quote-1"].settings.quote = "Dyed by hand in Bagru";
  document.settings.colors.primary = "#1f3d7a";
  await page.waitForLoadState("networkidle"); // typing before the page is ready would be mixed with its first text
  await box.fill(JSON.stringify(document));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status")).toContainText("Saved as revision", { timeout: 20_000 });

  await shopper.reload();
  await expect(shopper.getByText("Dyed by hand in Bagru")).toHaveCount(0);
  await page.goto(`/preview/${storeId}`);
  await expect(page.getByText("Dyed by hand in Bagru")).toBeVisible({ timeout: 25_000 });

  await page.goto(`/dashboard/stores/${storeId}/customize/document`);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("status")).toContainText("Published", { timeout: 20_000 });
  await shopper.reload();
  await expect(shopper.getByText("Dyed by hand in Bagru")).toBeVisible({ timeout: 10_000 });
  await expect(shopper.locator('[data-template="fashion"]')).toHaveCSS("--c-primary", "#1f3d7a");
});
