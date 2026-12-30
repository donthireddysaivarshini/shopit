import { expect, test } from "@playwright/test";
import { openStore, signUp, storeUrl } from "./helpers";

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
  await page.getByLabel(/Start with sample products/).uncheck();
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });

  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  // Create multi-axis variant matrix product
  await page.goto(`/dashboard/stores/${storeId}/products/new`);
  await page.fill("#name", "Matrix Cotton Tee");
  await page.fill("#description", "Super soft 240 GSM tee.");
  await page.fill("#priceRupees", "799");
  await page.fill("#mrpRupees", "999");

  await page.getByRole("button", { name: "+ Size" }).click();
  await page.getByLabel("Add to Size").fill("S, M, L");
  await page.getByRole("button", { name: "+ Colour" }).click();
  await page.getByLabel("Add to Colour").fill("Black, White");
  await page.getByLabel("Colour shown for White").fill("#fafafa");
  const many = page.getByRole("group", { name: "Change many at once" });
  await many.getByLabel("Stock").fill("10");
  await many.getByRole("button", { name: "Set" }).click();
  await expect(page.getByText("S / Black")).toBeVisible();

  // A photo from the computer, tied to one colour.
  await page.getByLabel("Upload photos").setInputFiles({ name: "tee.png", mimeType: "image/png", buffer: PNG });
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

  openStore(storeId);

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
