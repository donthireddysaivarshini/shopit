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

    // Cash on delivery: the whole order goes out in one parcel, and delivery means the cash is there.
    await page.getByLabel("Book with my connected courier").check();
    await page.getByRole("button", { name: "Pack parcel" }).click();
    await expect(page.getByRole("link", { name: "Print label" })).toBeVisible({ timeout: 20_000 });
    page.on("dialog", (dialog) => void dialog.accept()); // "Has the parcel arrived?"
    await page.getByRole("button", { name: "Handed over" }).click();
    await page.getByRole("button", { name: "Delivered", exact: true }).click({ timeout: 20_000 });
    await expect(page.getByText("Cash collected on delivery.")).toBeVisible({ timeout: 20_000 });

    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Returns & COD" }).click();
    await expect(page.getByRole("heading", { name: /Returns & COD/i })).toBeVisible({ timeout: 15000 });
  });
});
