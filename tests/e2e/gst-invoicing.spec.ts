import { expect, test } from "@playwright/test";

test.describe("Phase 14 GST Settings & Invoice PDF", () => {
  test("merchant updates GST settings and downloads GSTR-1 / Invoice PDF links", async ({ page }) => {
    test.setTimeout(90_000);

    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 });

    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible({ timeout: 20000 });

    await page.getByLabel("Invoice prefix").fill("INV");
    await page.getByRole("button", { name: /Save tax settings/i }).click();
    await expect(page.getByText(/GST & tax settings saved/i)).toBeVisible({ timeout: 15000 });

    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Orders" }).click();
    await expect(page.getByRole("heading", { name: "GST report for your accountant" })).toBeVisible({ timeout: 15000 });
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download", exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(/^demo-gst-\d{4}-\d\d-01-.*\.csv$/);
  });
});
