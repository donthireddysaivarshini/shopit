import { expect, test } from "@playwright/test";
import { fillCheckout, openDemoStoreDashboard, storeUrl } from "./helpers";

/** C0 acceptance in a real browser: AC-VAR-01, AC-HOST-02/03/04, AC-AUTH-03, AC-CUS-02, N-6. */

test("a variant the merchant removes disappears from the shop and from an open bag", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const shopper = await (await browser.newContext()).newPage();

  // The shopper puts the 6-pack in the bag first.
  await shopper.goto(storeUrl("demo", "/products/cold-brew-bundle-pack-of-3"));
  await shopper.getByRole("button", { name: /6-pack/ }).click();
  await shopper.getByRole("button", { name: /Add to cart/i }).click();
  await expect(shopper.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 20_000 });

  const storeId = await openDemoStoreDashboard(page);
  await page.goto(`/dashboard/stores/${storeId}/products`);
  await page.getByRole("row", { name: /Cold Brew Bundle/ }).getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: /Edit Cold Brew Bundle/ })).toBeVisible({ timeout: 25_000 });
  await page.getByRole("button", { name: /Remove option .*6-pack/ }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/products$/, { timeout: 25_000 });

  await shopper.goto(storeUrl("demo", "/products/cold-brew-bundle-pack-of-3"));
  await expect(shopper.getByRole("heading", { name: /Cold Brew Bundle/ })).toBeVisible({ timeout: 20_000 });
  await expect(shopper.getByRole("button", { name: /6-pack/ })).toHaveCount(0);

  await shopper.goto(storeUrl("demo", "/cart"));
  await expect(shopper.getByRole("region", { name: "Not available" })).toContainText("Cold Brew Bundle", { timeout: 20_000 });
  await shopper.goto(storeUrl("demo", "/checkout"));
  await expect(shopper).toHaveURL(/\/cart$/);
});

test("one store host never shows another store, the dashboard or an internal address", async ({ page }) => {
  for (const path of ["/storefront/demo", "/storefront/other", "/api/storefront/demo/feeds/google.xml", "/dashboard", "/admin", "/login"]) {
    const res = await page.goto(storeUrl("demo", path));
    expect(res?.status(), path).toBe(404);
  }
  await page.goto(storeUrl("demo"));
  await expect(page.getByRole("link", { name: "Demo Coffee Co." }).first()).toBeVisible({ timeout: 20_000 });
  const links = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  expect(links.length).toBeGreaterThan(3);
  expect(links.filter((href) => href.includes("/storefront/"))).toEqual([]);
});

test("a guest opens their own order; nobody else can with the order id", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto(storeUrl("demo", "/products/colombia-supremo"));
  await page.getByRole("button", { name: /Add to cart/i }).click();
  await expect(page.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 20_000 });
  await page.goto(storeUrl("demo", "/checkout"));
  await fillCheckout(page, "Guest Buyer");
  await page.getByRole("radio", { name: /Mock Gateway/ }).check();
  await page.getByRole("button", { name: /^Pay ₹/ }).click();
  await expect(page).toHaveURL(/\/dev\/phonepe-mock/, { timeout: 25_000 });
  await page.getByRole("button", { name: /Simulate success/i }).click();
  await expect(page.getByText(/Order confirmed!/i)).toBeVisible({ timeout: 25_000 });

  const orderUrl = page.url();
  expect(orderUrl).toMatch(/^http:\/\/demo\.localhost:3000\/order\/ord_[^/]+\/confirmation$/);
  const invoiceHref = await page.getByRole("link", { name: /Invoice/i }).getAttribute("href");
  const status = (url: string) => fetch(url).then((r) => r.status);
  expect(await page.evaluate(status, invoiceHref!)).toBe(200);

  const stranger = await (await browser.newContext()).newPage();
  expect((await stranger.goto(orderUrl))?.status()).toBe(404);
  await stranger.goto(storeUrl("demo"));
  expect(await stranger.evaluate(status, invoiceHref!)).toBe(404);
});

test("the customiser shows a working preview that only the team can open", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const storeId = await openDemoStoreDashboard(page);
  await page.goto(`/dashboard/stores/${storeId}/customize`);
  const preview = page.frameLocator('iframe[title="Live storefront preview"]');
  await expect(preview.getByRole("status")).toContainText(/Preview/, { timeout: 30_000 });
  await expect(preview.getByRole("link", { name: "Demo Coffee Co." }).first()).toBeVisible();

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(`/preview/${storeId}`);
  await expect(stranger).toHaveURL(/\/login\?callbackUrl=/);
});

test("after login the merchant returns to the page they asked for", async ({ page }) => {
  await page.goto("/dashboard/account");
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fdashboard%2Faccount/);
  await page.getByLabel("Email").fill("demo@shopit.app");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard\/account$/, { timeout: 25_000 });
});
