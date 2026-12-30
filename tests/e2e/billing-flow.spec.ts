import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signUp, storeUrl } from "./helpers";

/** AC-BIL-01, 02: choose during the trial, then an ended trial, payment, invoice, and cancelling. */
test("a merchant chooses a plan, pays after the trial has ended, and cancels", async ({ page }) => {
  test.setTimeout(150_000);
  const run = Date.now();
  await signUp(page, { name: "Billing Merchant", email: `e2e_bill_${run}@test.local`, password: "Password123!" });
  await page.goto("/dashboard/stores/new");
  await page.fill("#name", "Billing Craft");
  await page.fill("#subdomain", `e2e-bill-${run}`);
  await page.getByLabel(/Start with sample products/).uncheck();
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });
  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];
  const billing = `/dashboard/stores/${storeId}/billing`;

  await page.goto(billing);
  const now = page.getByRole("region", { name: "Your plan" }).getByRole("status");
  await expect(now).toContainText("Free trial until", { timeout: 20_000 });
  await page.getByRole("button", { name: "Yearly, costs less" }).click();
  await page.getByRole("button", { name: "Choose Starter" }).click();
  await page.getByRole("button", { name: "Allow the payments" }).click({ timeout: 25_000 });
  await expect(now).toContainText("Starter (yearly", { timeout: 25_000 });
  await expect(now).toContainText("Free trial until");

  // The trial is over and nothing was paid.
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "tests/e2e/fixtures/end-trial.ts", storeId]);
  await page.goto(billing);
  await expect(now).toContainText("Your free trial has ended", { timeout: 20_000 });
  expect((await page.request.get(storeUrl(`e2e-bill-${run}`)).catch(() => null))?.status() ?? 503).toBe(503);
  await page.fill("#billing-coupon", "LAUNCH20");
  await page.getByRole("button", { name: "Monthly", exact: true }).click();
  await page.getByRole("button", { name: "Choose Pro" }).click();
  await page.getByRole("button", { name: "Pay now" }).click({ timeout: 25_000 });
  await expect(now).toContainText(/Paid until .* The next payment is/, { timeout: 25_000 });
  await expect(page.getByRole("region", { name: "Invoices" }).getByText(/SHP\/\d{4}\/\d{6}/)).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /^Download invoice/ }).click()]);
  expect(file.suggestedFilename()).toMatch(/^SHP-\d{4}-\d{6}\.pdf$/);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);

  await page.getByRole("button", { name: "Cancel my plan" }).click();
  await page.getByRole("button", { name: "Yes, cancel my plan" }).click();
  await expect(now).toContainText("Cancelled. Your shop stays open until", { timeout: 20_000 });
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
