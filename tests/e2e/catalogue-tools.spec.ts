import { expect, test } from "@playwright/test";
import { openDemoStoreDashboard, storeUrl } from "./helpers";

/** Phase 3 in a real browser: spreadsheet import with preview, automatic collection, nested categories. */
test("a merchant imports a spreadsheet, groups the products and files them under categories", async ({ page }) => {
  test.setTimeout(150_000);
  const tag = `t${Date.now()}`;
  const storeId = await openDemoStoreDashboard(page);
  const base = `/dashboard/stores/${storeId}`;

  await page.goto(`${base}/products/import`);
  const csv = [
    "name,slug,option1Name,option1Value,priceRupees,inventory,tags",
    `Imported Tee ${tag},tee-${tag},Size,M,450,4,${tag}`,
    `,tee-${tag},Size,L,450,2,`,
    `Broken ${tag},broken-${tag},,,free,1,`,
  ].join("\n");
  await page.getByLabel("CSV file").setInputFiles({ name: "products.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByText("1 new products, 0 products to change, 1 rows with a problem")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/Line 4:/)).toBeVisible();
  await page.getByRole("button", { name: "Import 1 products" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 40_000 });

  await page.goto(`${base}/collections/new`);
  await page.getByLabel("Collection name").fill(`Auto ${tag}`);
  await page.getByLabel("Products are").selectOption("SMART");
  await page.getByLabel("Value of rule 1").fill(tag);
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page.getByRole("heading", { name: "In this collection now (1)" })).toBeVisible({ timeout: 25_000 });

  await page.goto(`${base}/categories`);
  for (const [name, parent] of [[`Top ${tag}`, "Top level"], [`Sub ${tag}`, `Top ${tag}`]]) {
    await page.getByLabel("Category name").fill(name);
    await page.getByLabel("Below").selectOption({ label: parent });
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByRole("button", { name: `Edit ${name}` })).toBeVisible({ timeout: 25_000 });
  }
  await page.getByRole("button", { name: `Delete Top ${tag}` }).click();
  await page.getByRole("button", { name: "Delete category" }).click();
  await expect(page.getByText(/has categories below it/)).toBeVisible({ timeout: 15_000 });

  await page.goto(storeUrl("demo", `/products/tee-${tag}`));
  await expect(page.getByRole("heading", { name: `Imported Tee ${tag}` })).toBeVisible({ timeout: 20_000 });
});
