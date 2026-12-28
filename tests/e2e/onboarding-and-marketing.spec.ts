import { expect, test } from "@playwright/test";
import { storeUrl } from "./helpers";

test.describe("Phase 4 Marketing Site, Pricing, Legal Pages & Onboarding Wizard", () => {
  test("marketing landing page, /pricing annual toggle, and legal pages render cleanly (E2E-01)", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Your Own Online Store/i })).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#templates img[src="/templates/minimal.svg"]')).toBeVisible();

    await page.goto("/pricing");
    await expect(page.getByRole("heading", { name: /Simple, clear pricing/i })).toBeVisible({ timeout: 15000 });
    await page.getByRole("switch", { name: "Toggle annual billing" }).click();
    await expect(page.getByText(/once a year/i).first()).toBeVisible();

    await page.goto("/terms");
    await expect(page.getByRole("heading", { name: "Terms of Service" })).toBeVisible();
  });

  test("merchant signup -> live subdomain check -> 8-step onboarding wizard -> verified Go Live (E2E-02, E2E-03)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const ts = Date.now();
    const email = `e2e_onb_${ts}@test.local`;
    const subdomain = `e2e-onb-${ts}`;

    await page.goto("/signup");
    await page.fill("#name", "Onboarding Merchant");
    await page.fill("#email", email);
    await page.fill("#password", "StrongPass123!");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/dashboard**", { timeout: 25_000 });

    await page.goto("/dashboard/stores/new");
    await page.fill("#name", "Onboard Coffee Craft");
    await page.fill("#subdomain", subdomain);
    await expect(page.getByText(`${subdomain}.localhost:3000 is available`)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Create store" }).click();
    await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });

    const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

    await page.goto(`/dashboard/stores/${storeId}/onboarding`);
    await expect(page.getByRole("heading", { name: "Store setup wizard" })).toBeVisible({ timeout: 20_000 });

    // Verify email using dev OTP banner
    await page.getByRole("button", { name: "Send email OTP" }).click();
    const devOtpText = await page.getByText(/Dev OTP:/).innerText({ timeout: 15_000 });
    const otpCode = devOtpText.replace("Dev OTP:", "").trim();
    await page.locator('input[name="code"]').fill(otpCode);
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page.getByText("Verified", { exact: true })).toBeVisible({ timeout: 15_000 });

    // Step 3: Load sample products
    await page.getByRole("button", { name: "3. Products" }).click();
    await page.getByRole("button", { name: "Load 3 sample products" }).click();
    await expect(page.getByText("Loaded 3 sample products.")).toBeVisible({ timeout: 15_000 });

    // Step 5: Generate storefront policies
    await page.getByRole("button", { name: "5. Policies" }).click();
    await page.getByRole("button", { name: /Save & generate 4 storefront policies/i }).click();
    await expect(page.getByText(/4 storefront policies published/i)).toBeVisible({ timeout: 15_000 });

    // Step 8: Go Live!
    await page.getByRole("button", { name: "8. Launch" }).click();
    await page.getByRole("button", { name: /Go Live now/i }).click();
    await expect(page.getByText("Your store is LIVE!")).toBeVisible({ timeout: 20_000 });

    // Customer can now visit generated storefront policy page
    await page.goto(storeUrl(subdomain, "/policies/refund-policy"));
    await expect(page.getByRole("heading", { name: "Returns & Refund Policy" })).toBeVisible({ timeout: 15_000 });
  });
});
