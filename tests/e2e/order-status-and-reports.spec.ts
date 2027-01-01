import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const serious = async (page: Page) => (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => `${v.id}: ${v.nodes[0].target}`);

test("status from the list, seen by the customer; then a damaged item without returns", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo@shopit.app");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.getByRole("link", { name: /Demo Coffee Co\./i }).click({ timeout: 25_000 });
  await page.waitForURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 25_000 });
  const base = page.url();

  // Returns off: reports stay possible.
  await page.goto(`${base}/settings`);
  const returns = page.getByLabel("Shoppers can ask for a return");
  await returns.uncheck({ timeout: 40_000 });
  await page.getByRole("button", { name: "Save returns and exchanges" }).click();
  await expect(page.locator("form", { has: returns }).getByRole("status")).toHaveText("Saved.", { timeout: 20_000 });

  const phone = `98${Date.now().toString().slice(-8)}`;
  await page.goto(`${base}/orders/new`);
  for (const [label, value] of [["Customer name", "Status Buyer"], ["Phone", phone], ["Email", "status@example.com"], ["Address line", "1 MG Road"], ["City", "Bengaluru"], ["Pincode", "560001"]]) await page.getByLabel(label).fill(value, { timeout: 40_000 });
  await page.getByLabel("State", { exact: true }).selectOption("Karnataka");
  await page.getByLabel("Payment", { exact: true }).selectOption("PAID");
  await page.getByLabel("Bank or UPI reference").fill("UPI 1");
  await page.getByRole("button", { name: /Create manual order/i }).click();
  await page.waitForURL(/\/orders\/ord_/, { timeout: 25_000 });
  const number = (await page.locator("h1").textContent())!.trim();
  const link = await page.getByLabel("Private order link").inputValue();

  await page.goto(`${base}/orders`);
  const status = page.getByLabel(`Change status of ${number}`);
  const change = async (to: string, now: string) => {
    await status.selectOption({ label: to }, { timeout: 25_000 });
    const box = page.getByRole("dialog");
    await expect(box).toBeVisible();
    expect(await serious(page)).toEqual([]);
    await box.getByRole("button", { name: "Save status" }).click();
    await expect(status.locator("option").first()).toHaveText(now, { timeout: 25_000 });
  };
  await expect(status.locator("option")).toHaveText(["Confirmed", "Processing", "Packed", "Shipped", "Cancelled"]);
  // Choosing and closing changes nothing.
  await status.selectOption({ label: "Cancelled" });
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await change("Processing", "Processing");

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await guest.goto(link);
  const path = guest.getByRole("region", { name: "Order progress" });
  await expect(path.locator("[aria-current=step]")).toContainText("Processing", { timeout: 40_000 });
  await change("Shipped", "Shipped");
  await status.selectOption({ label: "Delivered" });
  await page.getByRole("dialog").getByRole("button", { name: "Save status" }).click();
  await expect(page.getByRole("row", { name: new RegExp(number) })).toContainText("Delivered", { timeout: 25_000 });

  await guest.reload();
  await expect(path).toContainText("Delivered");
  await expect(guest.getByRole("button", { name: /^Return/ })).toHaveCount(0);
  await guest.getByRole("button", { name: "Report a damaged or wrong item" }).click();
  await guest.getByLabel(/^How many of/).first().selectOption("1");
  await guest.getByLabel("Problem").selectOption({ label: "It arrived damaged" });
  await guest.locator('input[type="file"]').setInputFiles({ name: "torn.png", mimeType: "image/png", buffer: PNG });
  await expect(guest.getByRole("button", { name: "Send the report" })).toBeEnabled({ timeout: 20_000 });
  expect(await serious(guest)).toEqual([]);
  await guest.getByRole("button", { name: "Send the report" }).click();
  await expect(guest.getByText("Report sent. The store looks at it and answers here.")).toBeVisible({ timeout: 25_000 });
  expect(await guest.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await page.goto(`${base}/returns`);
  const report = page.getByRole("listitem", { name: `Report for ${number}` });
  await report.getByLabel(/Message to the customer/).fill("Sorry. We send a new one.", { timeout: 40_000 });
  await report.getByRole("button", { name: "Accept the report" }).click();
  await expect(report).toContainText("Accepted, not solved yet", { timeout: 25_000 });
  await guest.reload();
  await expect(guest.getByText(/it arrived damaged: accepted, the store is working on it\. Sorry/)).toBeVisible({ timeout: 25_000 });

  await page.goto(`${base}/settings`);
  await returns.check({ timeout: 40_000 });
  await page.getByRole("button", { name: "Save returns and exchanges" }).click();
  await expect(page.locator("form", { has: returns }).getByRole("status")).toHaveText("Saved.", { timeout: 20_000 });
});
