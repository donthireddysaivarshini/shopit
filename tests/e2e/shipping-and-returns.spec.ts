import { expect, test } from "@playwright/test";

test.describe("Phase 13 Shipping, 1-Click Ship & Returns Queue", () => {
  test("merchant 1-click ships manual order -> views label -> visits Returns & COD page", async ({ page }) => {
    test.setTimeout(120_000);

    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 });

    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Orders" }).click();
    await page.getByRole("link", { name: /\+ New manual order/i }).click();

    await page.getByLabel("Customer name").fill("Ship Test Buyer");
    await page.getByLabel("Phone").fill("9876543288");
    await page.getByLabel("Email").fill("shiptest@example.com");
    await page.getByLabel("Address line").fill("55 Residency Road");
    await page.getByLabel("City").fill("Bengaluru");
    await page.getByLabel("Pincode").fill("560001");
    await page.getByLabel("State", { exact: true }).selectOption("Karnataka");
    await page.getByRole("button", { name: /Create manual order/i }).click();
    await expect(page).toHaveURL(/\/orders\/ord_/, { timeout: 25000 });

    await page.getByRole("button", { name: /Ship order \(1-click\)/i }).click();
    await expect(page.getByText(/Shipment created! AWB:/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole("link", { name: /Print label/i })).toBeVisible();

    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Returns & COD" }).click();
    await expect(page.getByRole("heading", { name: /Returns & COD/i })).toBeVisible({ timeout: 15000 });
  });
});
