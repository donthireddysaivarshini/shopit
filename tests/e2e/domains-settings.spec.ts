import { expect, test } from "@playwright/test";

test("Merchant links custom domain, sees DNS TXT & CNAME instructions, unverified host fails TLS check, then removes domain", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const hostname = `shop-${Date.now()}.example.com`;

  await page.goto("/login");
  await page.getByLabel("Email").fill("demo@shopit.app");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 25_000 });

  await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
  await expect(page).toHaveURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 25_000 });
  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  await page.goto(`/dashboard/stores/${storeId}/settings`);
  await expect(page.getByRole("heading", { name: "Custom Domain" })).toBeVisible({ timeout: 25_000 });

  await page.fill("#domain", hostname);
  await page.getByRole("button", { name: "Add domain" }).click();

  await expect(page.getByText(hostname, { exact: true })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/^_shopit-verify\./).first()).toBeVisible();
  await expect(page.getByText(/shops\.localhost/i).first()).toBeVisible();

  // Caddy On-Demand TLS endpoint rejects unverified domains with 404
  const tlsRes = await request.get(`/api/internal/domain-allowed?domain=${hostname}`);
  expect(tlsRes.status()).toBe(404);

  // Clean up domain
  const card = page.getByRole("region", { name: hostname });
  await card.getByRole("button", { name: "Remove" }).click();
  await card.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page.getByText(hostname, { exact: true })).toHaveCount(0, { timeout: 25_000 });
});
