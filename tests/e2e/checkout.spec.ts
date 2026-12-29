import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { fillCheckout, openDemoStoreDashboard, storeUrl } from "./helpers";

/** Phase 8: AC-CART-02, AC-CHK-02, 03, 05, AC-DISC-01, on a phone. */
test("merchant makes a discount, shopper uses it in the bag and orders once with two clicks", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const storeId = await openDemoStoreDashboard(page);
  const code = `E2E${Date.now().toString(36).toUpperCase()}`;
  await page.goto(`/dashboard/stores/${storeId}/discounts`);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByLabel("Percent (1-100)").fill("15");
  await page.getByLabel("Uses per customer (optional)").fill("1");
  await page.getByRole("button", { name: "Create discount" }).click();
  await expect(page.getByText("15% off, once per customer")).toBeVisible({ timeout: 25_000 });

  const shopper = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await shopper.goto(storeUrl("demo"));
  await shopper.getByRole("link", { name: /Ethiopia Yirgacheffe/i }).first().click();
  await shopper.getByRole("button", { name: /Add to cart/i }).click();
  await expect(shopper.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 25_000 });
  await shopper.goto(storeUrl("demo", "/cart"));
  await shopper.getByRole("button", { name: /One more of/ }).click();
  await expect(shopper.getByRole("group", { name: /Quantity of/ }).locator("output")).toHaveText("2", { timeout: 20_000 });
  await shopper.getByLabel("Coupon code").fill("NOSUCHCODE");
  await shopper.getByRole("button", { name: "Apply" }).click();
  await expect(shopper.getByText("This code can't be used on this order.")).toBeVisible({ timeout: 20_000 });
  await shopper.getByLabel("Coupon code").fill(code.toLowerCase());
  await shopper.getByLabel("Coupon code").press("Enter");
  await expect(shopper.getByText(`Coupon ${code} applied`)).toBeVisible({ timeout: 20_000 });

  const check = async (name: string) => {
    expect(await shopper.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page: shopper }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${name} ${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  };
  await check("bag");
  await shopper.getByRole("link", { name: "Checkout", exact: true }).click();
  await expect(shopper.getByRole("heading", { name: "Checkout" })).toBeVisible({ timeout: 25_000 });
  await fillCheckout(shopper, "Twice Clicked", `e2e_twice_${Date.now()}@test.local`);
  await expect(shopper.getByRole("checkbox", { name: /news and offers/ })).not.toBeChecked();
  await shopper.getByLabel("State", { exact: true }).selectOption("Kerala");
  await expect(shopper.getByText(/usually in Karnataka/)).toBeVisible();
  await shopper.getByLabel("State", { exact: true }).selectOption("Karnataka");
  await shopper.getByRole("radio", { name: /Mock Gateway/ }).check();
  await check("checkout");
  const pay = shopper.getByRole("button", { name: /^Pay ₹/ });
  await expect(pay).toBeEnabled({ timeout: 20_000 });
  await pay.dblclick();
  await expect(shopper).toHaveURL(/\/dev\/phonepe-mock/, { timeout: 25_000 });
  await shopper.getByRole("button", { name: /Simulate success/i }).click();
  await expect(shopper.getByText(/Order confirmed!/i)).toBeVisible({ timeout: 25_000 });
  await expect(shopper.getByText(`Discount (${code})`)).toBeVisible();

  await page.goto(`/dashboard/stores/${storeId}/discounts`);
  await expect(page.getByRole("listitem").filter({ hasText: code })).toContainText("Used 1 times", { timeout: 25_000 });
});
