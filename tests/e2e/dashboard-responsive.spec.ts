import { expect, test } from "@playwright/test";

test.describe("Phase 2 Responsive Store Dashboard Shell", () => {
  test("renders desktop sidebar and 360px mobile bottom nav + drawer without horizontal overflow", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await expect(page).toHaveURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 15000 });

    // Desktop sidebar visible
    await expect(page.getByRole("navigation", { name: "Store navigation" })).toBeVisible({ timeout: 15000 });

    // On a laptop the whole menu can be reached: it scrolls by itself and stays when the page scrolls.
    await page.setViewportSize({ width: 1366, height: 768 });
    const menu = page.getByRole("navigation", { name: "Store navigation" });
    const settings = menu.getByRole("link", { name: "Settings" });
    await settings.scrollIntoViewIfNeeded();
    await expect(settings).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await settings.click();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible({ timeout: 25_000 });
    await expect(settings).toHaveAttribute("aria-current", "page");
    await page.mouse.move(900, 400);
    await page.mouse.wheel(0, 1500);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
    await expect(settings).toBeInViewport();

    // Mobile 360px viewport check
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(page.getByRole("navigation", { name: "Mobile store navigation" })).toBeVisible();

    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasOverflow).toBe(false);

    await page.getByRole("button", { name: /More store sections/i }).click();
    await expect(page.getByRole("navigation", { name: "Full store navigation" })).toBeVisible();
  });
});
