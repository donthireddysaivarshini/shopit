import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

test.describe("Phase 12 Orders v2, Manual Order, Audit Timeline & Public Track", () => {
  test("merchant creates manual WhatsApp order -> ships with tracking -> shopper tracks via /track", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    // 1. Merchant logs in & creates manual order
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 });

    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Orders" }).click();
    await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20000 });

    await page.getByRole("link", { name: /\+ New manual order/i }).click();
    await expect(page.getByRole("heading", { name: "New manual order" })).toBeVisible({ timeout: 15000 });

    const phone = "9876543219";
    await page.getByLabel("Customer name").fill("WhatsApp Buyer");
    await page.getByLabel("Phone").fill(phone);
    await page.getByLabel("Email").fill("wa.buyer@example.com");
    await page.getByLabel("Address line").fill("88 MG Road");
    await page.getByLabel("City").fill("Bengaluru");
    await page.getByLabel("Pincode").fill("560001");
    await page.getByLabel("State", { exact: true }).selectOption("Karnataka");
    await page.getByLabel("Payment status").selectOption("PAID");
    await page.getByRole("button", { name: /Create manual order/i }).click();

    await expect(page).toHaveURL(/\/orders\/ord_/, { timeout: 25000 });
    const orderNumber = (await page.locator("h1").textContent())?.trim() ?? "";
    expect(orderNumber).toMatch(/^SO-/);

    // 2. Ship order with courier & tracking number
    await page.getByLabel("Courier name").fill("Delhivery");
    await page.getByLabel("Tracking / AWB number").fill("DLV123456");
    await page.getByRole("button", { name: /Mark SHIPPED/i }).click();
    await expect(page.getByText(/Order moved to SHIPPED/i)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("DLV123456", { exact: true }).first()).toBeVisible();

    // 3. Shopper tracks order on /storefront/demo/track (wrong phone rejected, right phone succeeds)
    await page.goto(storeUrl("demo", "/track"));
    await page.getByLabel("Order number").fill(orderNumber);
    await page.getByLabel("Phone number").fill("9000000000");
    await page.getByRole("button", { name: "Track order" }).click();
    await expect(page.getByText(/No order found matching/i)).toBeVisible({ timeout: 15000 });

    await page.getByLabel("Order number").fill(orderNumber);
    await page.getByLabel("Phone number").fill(phone);
    await page.getByRole("button", { name: "Track order" }).click();
    await expect(page.getByText("DLV123456", { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("SHIPPED").first()).toBeVisible();
  });
});
