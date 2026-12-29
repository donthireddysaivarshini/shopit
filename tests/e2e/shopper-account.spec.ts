import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

/** Phase 7: AU-CUS-01, AU-CUS-09, AC-CUS-03. The whole way of a shopper with an account, on a phone. */
test.use({ viewport: { width: 390, height: 844 } });

test("bag as a guest, account by email, address, checkout with the saved address, password sign-in", async ({ page }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on("console", (msg) => void (msg.type() === "error" && problems.push(msg.text())));
  const email = `e2e_shopper_${Date.now()}@test.local`;
  const shop = (path: string) => storeUrl("demo", path);

  await page.goto(shop("/"));
  await page.getByRole("link", { name: /Ethiopia Yirgacheffe/i }).first().click();
  await page.getByRole("button", { name: /Add to cart/i }).click();
  await expect(page.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 25_000 });
  await page.goto(shop("/cart"));
  await expect(page.getByText(/free shipping/i)).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Coupon code").fill("WELCOME10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText(/Coupon WELCOME10 applied/i)).toBeVisible({ timeout: 15_000 });

  // A page of the account asks to sign in and is opened afterwards.
  await page.goto(shop("/account/addresses"));
  await expect(page).toHaveURL(/\/account\/login\?returnTo=%2Faccount%2Faddresses/, { timeout: 25_000 });
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/account\/register/, { timeout: 25_000 });
  await page.getByLabel("First name").fill("Asha");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill("Indigo-Vat-7");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/account\/verify/, { timeout: 25_000 });
  const code = (await page.getByText(/Test code:/).innerText()).match(/\d{6}/)![0];
  await page.getByLabel("6-digit code").fill(code === "111111" ? "222222" : "111111");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /not correct/ })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("6-digit code").fill(code);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "My addresses" })).toBeVisible({ timeout: 25_000 });

  await page.getByRole("button", { name: "Add an address" }).click();
  await page.getByLabel("Name of the receiver").fill("Asha Shopper");
  await page.getByLabel("Mobile number").fill("9876543210");
  await page.getByLabel("House number and street").fill("10 Church Street");
  await page.getByLabel("Pincode").fill("560001");
  await page.getByLabel("City").fill("Bengaluru");
  await page.getByLabel("State").selectOption("Karnataka");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByText("10 Church Street")).toBeVisible({ timeout: 20_000 });

  for (const [path, title] of [["/account", "My account"], ["/account/orders", "My orders"], ["/account/addresses", "My addresses"], ["/account/profile", "My details"]] as const) {
    await page.goto(shop(path));
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 25_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${path} ${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  }

  // The bag of the guest is still there, and the checkout knows the address.
  await page.goto(shop("/cart"));
  await expect(page.getByText("Ethiopia Yirgacheffe")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: /Checkout/i }).click();
  await expect(page.getByLabel("Address", { exact: true })).toHaveValue("10 Church Street", { timeout: 25_000 });
  await expect(page.getByLabel("Pincode", { exact: true })).toHaveValue("560001");
  await expect(page.getByLabel("State", { exact: true })).toHaveValue("Karnataka");

  await page.goto(shop("/account"));
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(shop("/"), { timeout: 25_000 });
  await page.goto(shop("/account"));
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill("Indigo-Vat-7");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My account" })).toBeVisible({ timeout: 25_000 });
  expect(problems).toEqual([]);
});
