import { expect, test } from "@playwright/test";

test.describe("Phase 11 Integrations Hub & COD Checkout", () => {
  test("merchant enables COD with fee -> shopper places COD order -> confirmation renders COD copy", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    // 1. Merchant signs in & enables COD on Integrations hub
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@shopit.app");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20000 });

    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Integrations" }).click();
    await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible({ timeout: 20000 });

    const codCheckbox = page.getByLabel(/Enable Cash on Delivery/i);
    if (!(await codCheckbox.isChecked())) {
      await codCheckbox.check();
    }
    await page.getByLabel(/COD Fee/i).fill("40");
    await page.getByRole("button", { name: /Save Cash on Delivery/i }).click();
    await expect(page.getByText(/COD settings saved/i)).toBeVisible({ timeout: 15000 });

    // Enable Mock gateway too so both online and COD options appear
    const mockCheckbox = page.getByLabel(/Enable Mock Gateway/i);
    if (!(await mockCheckbox.isChecked())) {
      await mockCheckbox.check();
      await page.getByRole("button", { name: /Save Mock Gateway/i }).click();
      await expect(page.getByText(/MOCK integration saved/i)).toBeVisible({ timeout: 15000 });
    }

    // 2. Shopper adds item & checks out with COD
    await page.goto("/storefront/demo");
    await page.getByRole("link", { name: /Ethiopia Yirgacheffe/i }).first().click();
    await page.getByRole("button", { name: /Add to cart/i }).click();
    await expect(page.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 15000 });

    await page.goto("/storefront/demo/checkout");
    await page.getByLabel("Full name").fill("COD Shopper");
    await page.getByLabel("Email").fill("cod@example.com");
    await page.getByLabel("Phone").fill("9876543211");
    await page.getByLabel("Address").fill("100 Indiranagar");
    await page.getByLabel("City").fill("Bengaluru");
    await page.getByLabel("Pincode").fill("560038");

    await page.getByLabel(/Cash on Delivery \(COD\)/i).check();
    await expect(page.getByText("COD fee", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Place COD order/i }).click();

    await expect(page).toHaveURL(/\/confirmation/, { timeout: 25000 });
    await expect(page.getByText(/Order placed \(Cash on Delivery\)/i)).toBeVisible({ timeout: 15000 });

    // Clean up: disable COD and Mock on demo store so default PhonePe MVP flow stays unchanged
    await page.goto("/dashboard");
    await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Integrations" }).click();
    await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible({ timeout: 20000 });
    const codBoxEnd = page.getByLabel(/Enable Cash on Delivery/i);
    if (await codBoxEnd.isChecked()) {
      await codBoxEnd.uncheck();
      await page.getByRole("button", { name: /Save Cash on Delivery/i }).click();
      await expect(page.getByText(/COD settings saved/i)).toBeVisible({ timeout: 15000 });
    }
    const mockBoxEnd = page.getByLabel(/Enable Mock Gateway/i);
    if (await mockBoxEnd.isChecked()) {
      await mockBoxEnd.uncheck();
      await page.getByRole("button", { name: /Save Mock Gateway/i }).click();
      await expect(page.getByText(/MOCK integration saved/i)).toBeVisible({ timeout: 15000 });
    }
  });
});
