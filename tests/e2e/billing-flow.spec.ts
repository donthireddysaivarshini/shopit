import { expect, test } from "@playwright/test";

test("Merchant upgrades plan with promo coupon via Razorpay mock & sees GST invoice (E2E-12)", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const ts = Date.now();
  const email = `e2e_bill_${ts}@test.local`;
  const subdomain = `e2e-bill-${ts}`;

  await page.goto("/signup");
  await page.fill("#name", "Billing Merchant");
  await page.fill("#email", email);
  await page.fill("#password", "Password123!");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/dashboard**", { timeout: 25_000 });

  await page.goto("/dashboard/stores/new");
  await page.fill("#name", "Billing Craft");
  await page.fill("#subdomain", subdomain);
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });

  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  await page.goto(`/dashboard/stores/${storeId}/billing`);
  await expect(page.getByText("TRIALING", { exact: true })).toBeVisible({ timeout: 15_000 });

  await page.fill("#billing-coupon", "LAUNCH20");
  await page.getByRole("button", { name: "Yearly (Save 20%)" }).click();
  await page.getByRole("button", { name: "Select Pro" }).click();

  await expect(page).toHaveURL(/\/dev\/razorpay-mock/, { timeout: 20_000 });
  await page.getByRole("button", { name: /Authorize & activate subscription/i }).click();

  await expect(page).toHaveURL(new RegExp(`/dashboard/stores/${storeId}/billing`), { timeout: 25_000 });
  await expect(page.getByText("ACTIVE", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/SHP-\d{4}-/)).toBeVisible();
});
