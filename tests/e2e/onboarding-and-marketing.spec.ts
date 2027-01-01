import { expect, test } from "@playwright/test";
import { createAndConfirmPolicies, fillStoreDetails, signUp, storeUrl } from "./helpers";

test.describe("Phase 4 Marketing Site, Pricing, Legal Pages & Onboarding Wizard", () => {
  test("marketing landing page, /pricing annual toggle, and legal pages render cleanly (E2E-01)", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Your Own Online Store/i })).toBeVisible({ timeout: 15000 });
    await expect(page.locator("#templates").getByRole("heading", { level: 3 }).first()).toHaveText("Fashion");
    await expect(page.locator("#templates").getByRole("link", { name: /^View demo store of/ })).toHaveCount(6);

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
    test.setTimeout(240_000);
    const ts = Date.now();
    const email = `e2e_onb_${ts}@test.local`;
    const subdomain = `e2e-onb-${ts}`;

    await signUp(page, { name: "Onboarding Merchant", email: email, password: "StrongPass123!" });

    await page.goto("/dashboard/stores/new");
    await page.fill("#name", "Onboard Coffee Craft");
    await page.fill("#subdomain", subdomain);
    await expect(page.getByText(`${subdomain}.localhost:3000 is available`)).toBeVisible({ timeout: 15_000 });
    await page.getByLabel(/Start with sample products/).uncheck();
    await page.getByRole("button", { name: "Create store" }).click();
    await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });

    const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

    await page.goto(`/dashboard/stores/${storeId}/onboarding`);
    await expect(page.getByRole("heading", { name: "Store setup wizard" })).toBeVisible({ timeout: 20_000 });

    // The address was verified during sign-up.
    await expect(page.getByText("Verified", { exact: true })).toBeVisible({ timeout: 15_000 });

    await fillStoreDetails(page, storeId, { storeName: "Onboard Coffee Craft", legalName: "Asha Rao", email });

    // Samples are for looking at; the checklist asks for a real product.
    await page.getByRole("button", { name: "3. Products" }).click();
    await page.getByRole("button", { name: "Load sample products" }).click();
    await expect(page.getByText(/Loaded \d+ sample products\./)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "8. Launch" }).click();
    await expect(page.getByText(/Remove the \d+ sample product/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Go Live now/i })).toBeDisabled();
    await page.getByRole("button", { name: "3. Products" }).click();
    await page.getByRole("button", { name: "Remove sample products" }).click();
    await expect(page.getByText("Sample products removed.")).toBeVisible({ timeout: 15_000 });
    await page.goto(`/dashboard/stores/${storeId}/products/new`);
    await page.fill("#name", "House Blend");
    await page.fill("#description", "Medium roast.");
    await page.fill("#priceRupees", "450");
    await page.fill("#inventory", "5");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=", "base64");
    await page.getByLabel("Upload photos").setInputFiles({ name: "blend.png", mimeType: "image/png", buffer: png });
    await page.getByLabel("Description of photo 1").fill("A bag of coffee", { timeout: 25_000 });
    await page.getByRole("button", { name: "Add product" }).click();
    await page.waitForURL(`**/dashboard/stores/${storeId}/products`, { timeout: 25_000 });

    // Step 4 leads to the real payment settings.
    await page.goto(`/dashboard/stores/${storeId}/onboarding?step=4`);
    await expect(page.getByText(/Nobody can pay yet/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("link", { name: "Set up payments" }).click();
    const cash = page.getByRole("switch", { name: /^Cash on delivery/ });
    await cash.click({ timeout: 25_000 });
    await expect(cash).toHaveAttribute("aria-checked", "true", { timeout: 25_000 });
    await page.getByRole("button", { name: /Save Cash on Delivery/i }).click();
    await expect(page.getByText(/COD settings saved/i)).toBeVisible({ timeout: 25_000 });

    await createAndConfirmPolicies(page, storeId);
    await page.goto(`/dashboard/stores/${storeId}/onboarding?step=6`);
    await page.getByLabel(/Flat shipping charge/).fill("40", { timeout: 25_000 });
    await page.getByRole("button", { name: "Save shipping" }).click();
    await expect(page.getByText("Delivery charge saved.")).toBeVisible({ timeout: 20_000 });

    // The overview shows the same list, with nothing left that is needed.
    await page.goto(`/dashboard/stores/${storeId}`);
    await expect(page.getByRole("heading", { name: "Recommended" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Needed to go live" })).toHaveCount(0);
    await page.getByRole("link", { name: "Everything is ready: go live" }).click();
    await page.getByRole("button", { name: /Go Live now/i }).click({ timeout: 25_000 });
    await expect(page.getByText("Your store is LIVE!")).toBeVisible({ timeout: 20_000 });

    // Customer can now visit generated storefront policy page
    await page.goto(storeUrl(subdomain, "/policies/refund-policy"));
    await expect(page.getByRole("heading", { name: "Returns & Refund Policy" })).toBeVisible({ timeout: 15_000 });
    await page.goto(storeUrl(subdomain, "/contact"));
    await expect(page.getByText("Asha Rao, 12, 100 Feet Road")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(`Asha Rao, ${email}`)).toBeVisible();

    // Offline again: shoppers find nothing.
    await page.goto(`/dashboard/stores/${storeId}/settings`);
    await page.getByRole("button", { name: "Take the store offline" }).click({ timeout: 25_000 });
    await page.getByRole("button", { name: "Yes, take it offline" }).click();
    await expect(page.getByText("The store is not live.")).toBeVisible({ timeout: 25_000 });
    expect((await page.goto(storeUrl(subdomain)))?.status()).toBe(404);
  });
});
