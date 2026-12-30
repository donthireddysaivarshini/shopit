import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fillCheckout, storeUrl } from "./helpers";

/** Phase 14: AC-INT-01, AC-INT-02 and consent. The outside services are played by the test; nothing leaves the machine. */
const run = (...args: string[]) => execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], { encoding: "utf8" });
const OUTSIDE = /googletagmanager\.com|connect\.facebook\.net|clarity\.ms/;
type Win = Window & { dataLayer?: ArrayLike<unknown>[]; fbq?: { queue: unknown[][] }; __shopTags?: boolean };

test("outside services wait for consent, stay out of checkout and hear of an order once", async ({ browser }) => {
  test.setTimeout(240_000);
  const { one } = JSON.parse(run("tests/e2e/fixtures/shops.ts", String(Date.now())).trim().split("\n").at(-1)!) as { one: { subdomain: string; storeId: string } };
  run("tests/e2e/fixtures/connect-trackers.ts", one.storeId);
  const context = await browser.newContext();
  const asked: string[] = [];
  await context.route(OUTSIDE, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: "text/javascript", body: "" });
  });
  const page = await context.newPage();
  const shop = (path = "/") => storeUrl(one.subdomain, path);
  const events = (p: Page) => p.evaluate(() => [...((window as Win).dataLayer ?? [])].map((x) => Array.from(x)).filter((x) => x[0] === "event").map((x) => x[1]));

  await page.goto(shop());
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toBeVisible({ timeout: 40_000 });
  const { violations } = await new AxeBuilder({ page }).include("section[aria-label=Cookies]").analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  expect(asked).toEqual([]);
  await banner.getByRole("button", { name: "Decline" }).click();
  await page.goto(shop("/products"));
  await expect(page.getByRole("button", { name: "Change cookie choice" })).toBeVisible({ timeout: 25_000 });
  expect(asked).toEqual([]);

  await page.getByRole("button", { name: "Change cookie choice" }).click();
  await banner.getByRole("button", { name: "Accept" }).click();
  await expect.poll(() => asked.length).toBe(3);

  await page.getByRole("main").locator('a[href*="/products/"]').first().click();
  await expect(page.getByRole("button", { name: "Add to bag" }).first()).toBeVisible({ timeout: 25_000 });
  await expect.poll(() => events(page)).toContain("view_item");
  for (const group of await page.locator("fieldset[data-option]").all()) await group.locator("input:not(:disabled)").first().locator("..").click();
  await page.getByRole("button", { name: "Add to bag" }).first().click();
  await expect.poll(() => events(page), { timeout: 25_000 }).toContain("add_to_cart");
  await page.goto(shop("/cart"));
  await expect.poll(() => events(page), { timeout: 25_000 }).toContain("view_cart");

  asked.length = 0;
  await page.getByRole("link", { name: "Checkout", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible({ timeout: 25_000 });
  expect(await page.evaluate(() => (window as Win).__shopTags ?? false)).toBe(false);
  expect(asked).toEqual([]);
  await fillCheckout(page, "Asha Rao", `track_${Date.now()}@test.local`);
  await page.getByRole("radio", { name: /Cash on Delivery/ }).check();
  await page.getByRole("button", { name: "Place COD order" }).click();
  await expect(page.getByRole("heading", { name: /Order placed/ })).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => events(page), { timeout: 25_000 }).toEqual(["purchase"]);
  const meta = await page.evaluate(() => (window as Win).fbq!.queue.map((x) => x[1]));
  expect(meta).toEqual(["123456789012345", "PageView", "Purchase"]);
  expect(asked.some((u) => u.includes("clarity"))).toBe(false);
  expect(await page.evaluate(() => JSON.stringify((window as Win).dataLayer))).not.toMatch(/asha|test\.local|98765/i);

  asked.length = 0;
  await page.reload();
  await expect(page.getByRole("heading", { name: /Order placed/ })).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(2000);
  expect(asked).toEqual([]);
});
