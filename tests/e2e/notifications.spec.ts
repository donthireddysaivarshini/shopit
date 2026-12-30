import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openDemoStoreDashboard } from "./helpers";

test("a merchant changes an email text, sees it before saving, and gets a test", async ({ page }) => {
  test.setTimeout(120_000);
  const storeId = await openDemoStoreDashboard(page);
  await page.goto(`/dashboard/stores/${storeId}/notifications`);
  const row = page.getByRole("listitem").filter({ hasText: "Parcel on its way" });
  await row.getByText("Text and preview").click();
  await row.getByLabel("Subject").fill("{{order_number}} has left our shop");
  await row.getByRole("button", { name: "Preview" }).click();
  await expect(row.getByText("SC-10001 has left our shop")).toBeVisible({ timeout: 20_000 });
  await expect(row.frameLocator("iframe").getByText("Hi Asha,")).toBeVisible();
  await row.getByLabel("Subject").fill("{{wrong}} name");
  await row.getByRole("button", { name: "Save text" }).click();
  await expect(page.getByText(/Unknown placeholder: \{\{wrong\}\}/)).toBeVisible({ timeout: 20_000 });
  // Sent by the worker, as in production.
  await row.getByRole("button", { name: "Send me a test" }).click();
  await expect(page.getByText(/Test email to demo@shopit\.app/)).toBeVisible({ timeout: 20_000 });
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: "to demo@shopit.app" }).first()).toContainText("Sent", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
});
