import AxeBuilder from "@axe-core/playwright";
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
    await page.getByLabel("Payment", { exact: true }).selectOption("PAID");
    await page.getByLabel("Bank or UPI reference").fill("UPI 4455");
    await page.getByRole("button", { name: /Create manual order/i }).click();

    await expect(page).toHaveURL(/\/orders\/ord_/, { timeout: 25000 });
    const orderNumber = (await page.locator("h1").textContent())?.trim() ?? "";
    expect(orderNumber).toMatch(/^SO-/);

    await expect(page.getByRole("link", { name: /^Invoice / })).toBeVisible();

    // 2. Pack it with a tracking number, then hand it over
    await page.getByLabel("Delivered by").fill("India Post");
    await page.getByLabel("Tracking number (optional)").fill("IP123456");
    await page.getByRole("button", { name: "Pack parcel" }).click();
    await page.getByRole("button", { name: "Handed over" }).click({ timeout: 20_000 });
    await expect(page.getByText("The parcel left the shop.")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("region", { name: "Progress of the order" }).locator("[aria-current=step]")).toContainText("On the way");
    // The same from the list, without opening the order.
    await page.getByRole("navigation", { name: "Store navigation" }).getByRole("link", { name: "Orders" }).click();
    await page.waitForURL(/\/orders$/, { timeout: 25_000 });
    const status = page.getByLabel(`Change status of ${orderNumber}`);
    await expect(status.locator("option")).toHaveText(["Shipped", "Delivered"], { timeout: 20_000 });
    expect(await page.evaluate(() => { const box = document.querySelector("table")!.parentElement!; return box.scrollWidth - box.clientWidth; })).toBeLessThanOrEqual(0);
    await page.goBack();
    await expect(page.getByRole("region", { name: "Next step" })).toContainText("Mark as delivered");
    await expect(page.getByText(/Not sent: no email service is connected|^Sent |Waiting to be sent/).first()).toBeVisible();

    // 3. The shopper: one answer for every miss, nothing personal in the address
    await page.goto(storeUrl("demo", "/track"));
    await page.getByLabel("Order number").fill(orderNumber);
    await page.getByLabel(/Email or phone/).fill("9000000000");
    await page.getByRole("button", { name: "Track order" }).click();
    await expect(page.getByText(/couldn.t find an order/i)).toBeVisible({ timeout: 20_000 });
    await page.getByLabel(/Email or phone/).fill(phone);
    await page.getByRole("button", { name: "Track order" }).click();
    await expect(page.getByRole("heading", { name: `Order ${orderNumber}: Shipped` })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/tracking number IP123456/).first()).toBeVisible();
    await expect(page.getByText("88 MG Road")).toHaveCount(0);
    expect(page.url()).not.toContain(phone);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  });
});
