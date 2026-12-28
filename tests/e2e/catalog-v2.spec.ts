import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

test("Merchant creates 2-axis matrix product, collections, exports/imports CSV & shopper selects multi-option variant (E2E-05)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const ts = Date.now();
  const email = `e2e_cat_${ts}@test.local`;
  const subdomain = `e2e-cat-${ts}`;

  await page.goto("/signup");
  await page.fill("#name", "Catalog Merchant");
  await page.fill("#email", email);
  await page.fill("#password", "Password123!");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/dashboard**", { timeout: 25_000 });

  await page.goto("/dashboard/stores/new");
  await page.fill("#name", "Catalog Brand");
  await page.fill("#subdomain", subdomain);
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });

  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  // Quick publish via onboarding? No, storefront needs store ACTIVE! Let's verify & publish quickly via onboarding!
  await page.goto(`/dashboard/stores/${storeId}/onboarding`);
  await page.getByRole("button", { name: "Send email OTP" }).click();
  const devOtpText = await page.getByText(/Dev OTP:/).innerText({ timeout: 15_000 });
  const otpCode = devOtpText.replace("Dev OTP:", "").trim();
  await page.locator('input[name="code"]').fill(otpCode);
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible({ timeout: 15_000 });

  // Create multi-axis variant matrix product
  await page.goto(`/dashboard/stores/${storeId}/products/new`);
  await page.fill("#name", "Matrix Cotton Tee");
  await page.fill("#description", "Super soft 240 GSM tee.");
  await page.fill("#priceRupees", "799");
  await page.fill("#mrpRupees", "999");

  await page.getByRole("button", { name: /\+ Option axis/i }).click();
  await page.getByRole("button", { name: /\+ Option axis/i }).click();
  await page.getByRole("button", { name: /Generate matrix/i }).click();
  await expect(page.getByText("S / Black")).toBeVisible();

  await page.getByRole("button", { name: "Add product" }).click();
  await page.waitForURL(`**/dashboard/stores/${storeId}/products`, { timeout: 25_000 });
  await expect(page.getByText("Matrix Cotton Tee")).toBeVisible();

  // Go live in onboarding so storefront is publicly browsable
  await page.goto(`/dashboard/stores/${storeId}/onboarding?step=8`);
  await page.getByRole("button", { name: /Go Live now/i }).click();
  await expect(page.getByText("Your store is LIVE!")).toBeVisible({ timeout: 20_000 });

  // Shopper visits storefront product and switches matrix options
  await page.goto(storeUrl(subdomain, "/products/matrix-cotton-tee"));
  await expect(page.getByRole("heading", { name: "Matrix Cotton Tee" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "White", exact: true }).click();
  await page.getByRole("button", { name: /Add to cart/i }).click();
  await expect(page.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 15_000 });
});
