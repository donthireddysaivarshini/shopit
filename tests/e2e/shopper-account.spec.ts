import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

test.describe("Phase 10 Shopper OTP Accounts, Persistent Cart & Saved Addresses", () => {
  test("guest cart + free-shipping bar + coupon preview -> OTP login merges cart -> save address -> checkout prefills", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const uniquePhone = `98${String(Date.now()).slice(-8)}`;

    // 1. Add product as guest
    await page.goto(storeUrl("demo"));
    await page.getByRole("link", { name: /Ethiopia Yirgacheffe/i }).first().click();
    await page.getByRole("button", { name: /Add to cart/i }).click();
    await expect(page.getByRole("button", { name: /Added/i })).toBeVisible({ timeout: 15000 });

    // 2. Cart page shows free-shipping bar & coupon preview
    await page.goto(storeUrl("demo", "/cart"));
    await expect(page.getByText(/free shipping/i)).toBeVisible({ timeout: 15000 });
    await page.getByLabel("Coupon code").fill("WELCOME10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(/Coupon WELCOME10 applied/i)).toBeVisible({ timeout: 15000 });

    // 3. Sign in via OTP on /account
    await page.goto(storeUrl("demo", "/account"));
    await page.getByLabel("Mobile number").fill(uniquePhone);
    await page.getByRole("button", { name: "Send OTP" }).click();

    const devOtpBox = page.getByText(/Dev OTP code:/i);
    await expect(devOtpBox).toBeVisible({ timeout: 15000 });
    const otpText = await devOtpBox.textContent();
    const otpCode = otpText?.match(/(\d{6})/)?.[1] ?? "";
    expect(otpCode).toHaveLength(6);

    await page.getByLabel("6-digit OTP").fill(otpCode);
    await page.getByRole("button", { name: /Verify & Sign in/i }).click();
    await expect(page.getByRole("heading", { name: /Your account|Hi,/i })).toBeVisible({ timeout: 15000 });

    // 4. Add saved address
    await page.getByRole("button", { name: "Add address" }).click();
    await page.getByLabel("Recipient name").fill("Asha Shopper");
    await page.getByLabel("Address line").fill("10 Church Street");
    await page.getByLabel("City").fill("Bengaluru");
    await page.getByLabel("Pincode").fill("560001");
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(page.getByText("10 Church Street")).toBeVisible({ timeout: 15000 });

    // 5. Merged cart persists on /cart
    await page.goto(storeUrl("demo", "/cart"));
    await expect(page.getByText("Ethiopia Yirgacheffe")).toBeVisible({ timeout: 15000 });

    // 6. Checkout prefills saved address
    await page.getByRole("link", { name: /Checkout/i }).click();
    await expect(page.getByLabel("Address")).toHaveValue("10 Church Street", { timeout: 15000 });
    await expect(page.getByLabel("Pincode")).toHaveValue("560001");

    expect(consoleErrors).toEqual([]);
  });
});
