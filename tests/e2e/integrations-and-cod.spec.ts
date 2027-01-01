import { expect, test } from "@playwright/test";
import { addDemoProduct, fillCheckout, storeUrl } from "./helpers";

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
    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Payments" }).click();
    await expect(page.getByRole("heading", { name: "Payments", exact: true })).toBeVisible({ timeout: 20000 });

    // The switch and the fee are two things. Both off: nobody can order, and the page says so.
    const way = (name: string) => page.getByRole("switch", { name: new RegExp(`^${name}`) });
    const set = async (name: string, on: boolean) => {
      if ((await way(name).getAttribute("aria-checked")) !== String(on)) await way(name).click();
      await expect(way(name)).toHaveAttribute("aria-checked", String(on), { timeout: 20_000 });
    };
    await set("Cash on delivery", false);
    await set("Practice payments", false);
    await expect(page.getByText("Nobody can order now.")).toBeVisible();
    await expect(way("Razorpay")).toBeDisabled(); // no keys yet
    await expect(page.getByRole("region", { name: "Razorpay" })).toContainText("Not set up.");
    await set("Cash on delivery", true);
    await page.getByLabel(/COD Fee/i).fill("40");
    await page.getByRole("button", { name: /Save Cash on Delivery/i }).click();
    await expect(page.getByText(/COD settings saved/i)).toBeVisible({ timeout: 15000 });

    // Enable Mock gateway too so both online and COD options appear
    await set("Practice payments", true);
    await expect(page.getByText("Customers can pay with:")).toBeVisible();

    // 2. Shopper adds item & checks out with COD
    await addDemoProduct(page, "ethiopia-yirgacheffe");

    await page.goto(storeUrl("demo", "/checkout"));
    await fillCheckout(page, "COD Shopper", "cod@example.com");

    await page.getByLabel(/Cash on Delivery \(COD\)/i).check();
    await expect(page.getByText("Cash on delivery fee", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Place COD order/i }).click();

    await expect(page).toHaveURL(/\/confirmation/, { timeout: 25000 });
    await expect(page.getByText(/Order placed \(Cash on Delivery\)/i)).toBeVisible({ timeout: 15000 });
  });
});
