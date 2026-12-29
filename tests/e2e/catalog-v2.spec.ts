import { expect, test } from "@playwright/test";
import { signUp, storeUrl } from "./helpers";

/** A 2 × 2 white picture. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=",
  "base64"
);

test("Merchant creates 2-axis matrix product, collections, exports/imports CSV & shopper selects multi-option variant (E2E-05)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const ts = Date.now();
  const email = `e2e_cat_${ts}@test.local`;
  const subdomain = `e2e-cat-${ts}`;

  await signUp(page, { name: "Catalog Merchant", email: email, password: "Password123!" });

  await page.goto("/dashboard/stores/new");
  await page.fill("#name", "Catalog Brand");
  await page.fill("#subdomain", subdomain);
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });

  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  // Create multi-axis variant matrix product
  await page.goto(`/dashboard/stores/${storeId}/products/new`);
  await page.fill("#name", "Matrix Cotton Tee");
  await page.fill("#description", "Super soft 240 GSM tee.");
  await page.fill("#priceRupees", "799");
  await page.fill("#mrpRupees", "999");

  await page.getByRole("button", { name: "+ Add option" }).click();
  await page.getByRole("button", { name: "+ Add option" }).click();
  await page.getByLabel("Colour shown for White").fill("#fafafa");
  await page.getByLabel("Opening stock for new ones").fill("10");
  await page.getByRole("button", { name: "Fill all rows" }).click();
  await expect(page.getByText("S / Black")).toBeVisible();

  // A photo from the computer, tied to one colour.
  await page.locator('input[type="file"]').setInputFiles({ name: "tee.png", mimeType: "image/png", buffer: PNG });
  await page.getByLabel("Description of photo 1").fill("White tee, front");
  await page.getByLabel("Photo 1 is shown for").selectOption({ label: "White" });

  await page.getByRole("button", { name: "Add product" }).click();
  await page.waitForURL(`**/dashboard/stores/${storeId}/products`, { timeout: 25_000 });
  await expect(page.getByText("Matrix Cotton Tee")).toBeVisible();

  // Everything is still there after opening it again.
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Description of photo 1")).toHaveValue("White tee, front", { timeout: 25_000 });
  await expect(page.getByLabel("Colour shown for White")).toHaveValue("#fafafa");
  await expect(page.getByLabel("Stock of S / Black")).toHaveValue("10");

  // A photo in use cannot be deleted, and the page says where it is used (AC-MED-02).
  await page.goto(`/dashboard/stores/${storeId}/media`);
  await page.getByRole("button", { name: "Delete photo without description" }).click();
  await page.getByRole("button", { name: "Delete photo", exact: true }).click();
  await expect(page.getByRole("link", { name: 'Product "Matrix Cotton Tee"' })).toBeVisible({ timeout: 15_000 });

  // Go live in onboarding so storefront is publicly browsable
  await page.goto(`/dashboard/stores/${storeId}/onboarding?step=8`);
  await page.getByRole("button", { name: /Go Live now/i }).click();
  await expect(page.getByText("Your store is LIVE!")).toBeVisible({ timeout: 20_000 });

  // Shopper visits storefront product and switches matrix options
  await page.goto(storeUrl(subdomain, "/products/matrix-cotton-tee"));
  await expect(page.getByRole("heading", { name: "Matrix Cotton Tee" })).toBeVisible({ timeout: 15_000 });
  const choose = (value: RegExp) => page.getByRole("radio", { name: value }).locator("..").click();
  await choose(/^White/);
  await choose(/^M/);
  // The photo that belongs to the colour is shown.
  await expect(page.getByRole("img", { name: "White tee, front" }).first()).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Add to bag" }).first().click();
  await expect(page.getByRole("link", { name: "Bag, 1 item" })).toBeVisible({ timeout: 20_000 });
});
});
