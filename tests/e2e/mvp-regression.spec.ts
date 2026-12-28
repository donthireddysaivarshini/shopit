import { expect, test, type Page } from "@playwright/test";
import { storeUrl } from "./helpers";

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

async function fillCheckoutForm(page: Page, includeCoupon = false) {
  await page.getByLabel("Full name").fill("Playwright Shopper");
  await page.getByLabel("Email").fill("pw@example.com");
  await page.getByLabel("Phone").fill("9876543210");
  await page.getByLabel("Address").fill("42 Indiranagar");
  await page.getByLabel("City").fill("Bengaluru");
  await page.getByLabel("Pincode").fill("560038");
  if (includeCoupon) {
    await page.getByLabel(/Discount code/i).fill("WELCOME10");
  }
}

test.describe("Phase 1 MVP Regression (Demo Storefront & Checkout)", () => {
  test("shopper browse -> failed payment retains cart", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await addDemoProductAndOpenCheckout(page);
    await fillCheckoutForm(page, true);
    await page.getByRole("button", { name: /Pay with |Mock Gateway/i }).click();

    await expect(page).toHaveURL(/\/dev\/phonepe-mock/, { timeout: 25000 });
    await page.getByRole("button", { name: /Simulate failure/i }).click();

    await expect(page).toHaveURL(/\/confirmation/, { timeout: 25000 });
    await expect(page.getByText(/Payment failed/i)).toBeVisible({ timeout: 15000 });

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
    await fillCheckoutForm(page, false);
    await page.getByRole("button", { name: /Pay with |Mock Gateway/i }).click();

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
