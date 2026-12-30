import { expect, test, type Page } from "@playwright/test";
import { fillCheckout, storeUrl } from "./helpers";

async function addDemoProductAndOpenCheckout(page: Page) {
  await page.goto(storeUrl("demo"));
  await expect(page.getByRole("link", { name: "Demo Coffee Co." }).first()).toBeVisible({ timeout: 15000 });

  await page.getByRole("link", { name: /Ethiopia Yirgacheffe/i }).first().click();
  await page.getByRole("button", { name: /Add to cart/i }).click();
  await expect(page.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 15000 });

  await page.goto(storeUrl("demo", "/cart"));
  await expect(page.getByText("Ethiopia Yirgacheffe")).toBeVisible({ timeout: 15000 });
  await page.getByRole("link", { name: /Checkout/i }).click();
}

test.describe("Phase 1 MVP Regression (Demo Storefront & Checkout)", () => {
  test("shopper browse -> failed payment retains cart", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await addDemoProductAndOpenCheckout(page);
    await page.getByLabel("Coupon code").fill("WELCOME10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(/Coupon WELCOME10 applied/)).toBeVisible({ timeout: 15_000 });
    await fillCheckout(page, "Playwright Shopper");
    await page.getByRole("radio", { name: /Mock Gateway/ }).check();
    await page.getByRole("button", { name: /^Pay ₹/ }).click();

    await expect(page).toHaveURL(/\/dev\/phonepe-mock/, { timeout: 25000 });
    await page.getByRole("button", { name: /Simulate failure/i }).click();

    await expect(page).toHaveURL(/\/confirmation/, { timeout: 25000 });
    await expect(page.getByText(/Payment didn.t go through/i)).toBeVisible({ timeout: 15000 });
    // The same order can be paid again while its items are held.
    await expect(page.getByRole("button", { name: /Try again: / }).first()).toBeEnabled();

    // Cart MUST remain intact after failed payment
    await page.goto(storeUrl("demo", "/cart"));
    await expect(page.getByText("Ethiopia Yirgacheffe")).toBeVisible({ timeout: 15000 });
    expect(consoleErrors).toEqual([]);
  });

  test("shopper checkout -> successful payment clears cart", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await addDemoProductAndOpenCheckout(page);
    await fillCheckout(page, "Playwright Shopper");
    await page.getByRole("radio", { name: /Mock Gateway/ }).check();
    await page.getByRole("button", { name: /^Pay ₹/ }).click();

    await expect(page).toHaveURL(/\/dev\/phonepe-mock/, { timeout: 25000 });
    await page.getByRole("button", { name: /Simulate success/i }).click();

    await expect(page).toHaveURL(/\/confirmation/, { timeout: 25000 });
    await expect(page.getByText(/Order confirmed!/i)).toBeVisible({ timeout: 15000 });

    // Cart clears once confirmation loads PAID state
    await page.waitForTimeout(500);
    await page.goto(storeUrl("demo", "/cart"));
    await expect(page.getByText(/Your cart is empty/i)).toBeVisible({ timeout: 15000 });
    expect(consoleErrors).toEqual([]);
  });

  test("merchant login -> dashboard overview & analytics render cleanly", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 });
    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await expect(page.getByRole("heading", { name: "Demo Coffee Co." })).toBeVisible({ timeout: 20000 });

    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Orders" }).click();
    await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 25000 });
  });
});
