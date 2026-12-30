import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openDemoStoreDashboard } from "./helpers";

/** What an authenticator app does (RFC 6238). */
function code(secret: string, at = Date.now()): string {
  const bits = [...secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const serious = async (page: Page) => (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`);

test("a merchant never gets into the admin area (SEC-07)", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login/, { timeout: 25_000 });
  await openDemoStoreDashboard(page);
  for (const path of ["/admin", "/admin/stores", "/admin/plans", "/admin/system", "/admin/team"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/login/, { timeout: 25_000 });
  }
});

test("connect the app, find a store, look at it read-only, suspend it and bring it back (AC-ADM-01, 02)", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const email = `e2e_admin_${Date.now()}@test.local`;
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/create-admin.ts", "--email", email], { env: { ...process.env, ADMIN_BOOTSTRAP_PASSWORD: "e2e-admin-password-1" } });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("e2e-admin-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/enrol/, { timeout: 25_000 });
  const secret = (await page.locator("code").innerText()).replace(/\s/g, "");
  await page.getByLabel("6 digits").fill(code(secret));
  await page.getByRole("button", { name: "Connect the app" }).click();
  await expect(page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem")).toHaveCount(10, { timeout: 25_000 });
  await page.getByRole("link", { name: /open the admin area/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible({ timeout: 40_000 });
  expect(await serious(page)).toEqual([]);

  const nav = page.getByRole("navigation", { name: "Admin" });
  for (const [link, heading] of [["Plans", "Plans"], ["System", "System"], ["Team and record", "Team and record"], ["Stores", "Stores"]]) {
    await nav.getByRole("link", { name: link }).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 40_000 });
    expect(await serious(page), heading).toEqual([]);
  }
  await page.getByRole("searchbox").fill("Demo Coffee");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: "Demo Coffee Co." }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Demo Coffee Co." })).toBeVisible({ timeout: 40_000 });
  const storePage = page.url();
  expect(await serious(page)).toEqual([]);

  await page.locator("#suspend-reason").fill("Browser test");
  await page.getByRole("button", { name: "Suspend this store" }).click();
  await expect(page.getByText(/Shoppers cannot open the store and its team can only look/)).toBeVisible({ timeout: 25_000 });
  await page.locator("#suspend-reason").fill("Browser test over");
  await page.getByRole("button", { name: "End the suspension" }).click();
  await expect(page.getByText("The store is open again.")).toBeVisible({ timeout: 25_000 });

  await page.locator("#view-reason").fill("Ticket 7");
  await page.getByRole("button", { name: "Open the support view" }).click();
  const banner = page.getByRole("status", { name: "Support view" });
  await expect(banner).toContainText("nothing can be changed", { timeout: 40_000 });
  const store = page.url();
  await expect(page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Billing" })).toHaveCount(0);
  await page.goto(`${store}/integrations`);
  await expect(page.getByText("Access denied (403)")).toBeVisible({ timeout: 40_000 });
  await page.goto(`${store}/orders`);
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 40_000 });
  await banner.getByRole("button", { name: "End now" }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 25_000 });
  await page.goto(store);
  await expect(page).toHaveURL(/\/login/, { timeout: 25_000 });

  // The owner can read who looked and why.
  const owner = await (await browser.newContext()).newPage();
  const storeId = await openDemoStoreDashboard(owner);
  await owner.goto(`/dashboard/stores/${storeId}/activity`);
  await expect(owner.getByText(/support view started/i).first()).toBeVisible({ timeout: 40_000 });
  await expect(owner.getByText(/Ticket 7/).first()).toBeVisible();

  await page.goto(storePage);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/admin\/login/, { timeout: 25_000 });
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login/, { timeout: 25_000 });
});
