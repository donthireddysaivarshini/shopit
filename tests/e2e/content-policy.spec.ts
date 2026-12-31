import { expect, test, type Page } from "@playwright/test";
import { openDemoStoreDashboard, storeUrl } from "./helpers";

/** AC-SEC-04: whatever text finds its way into a page, it cannot run as a script. */
async function tryToRun(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const ran: string[] = [];
    (window as unknown as { ran: (how: string) => void }).ran = (how) => ran.push(how);
    const inline = document.createElement("script");
    inline.textContent = "window.ran('inline')";
    document.body.append(inline);
    const box = document.createElement("div");
    box.innerHTML = `<img src="data:," onerror="window.ran('handler')"><a id="js-link" href="javascript:window.ran('link')">x</a>`;
    document.body.append(box);
    document.getElementById("js-link")!.click();
    await new Promise((done) => setTimeout(done, 500));
    return ran;
  });
}

test("no page class runs a script that was put into it, and all pages still work", async ({ page }) => {
  test.setTimeout(240_000);
  const blocked: string[] = [];
  page.on("console", (m) => m.type() === "error" && /Content Security Policy|Refused to/.test(m.text()) && blocked.push(m.text()));
  const visit = async (url: string) => {
    blocked.length = 0;
    await page.goto(url, { timeout: 60_000 });
    // Time for the scripts of the page to run. Not "networkidle": the live shop previews on the home page never fall silent.
    await page.waitForTimeout(2_000);
    expect(blocked, `${url}: a script of our own was blocked`).toEqual([]);
    expect(await tryToRun(page), url).toEqual([]);
  };
  for (const url of ["/", "/pricing", "/terms", "/login", "/admin/login", storeUrl("demo"), storeUrl("demo-fashion"), storeUrl("demo-fashion", "/products/embroidered-festive-kurta"), storeUrl("demo-fashion", "/cart"), storeUrl("demo-fashion", "/account/login"), storeUrl("demo-fashion", "/track")]) await visit(url);
  const storeId = await openDemoStoreDashboard(page);
  for (const path of [`/dashboard/stores/${storeId}`, `/dashboard/stores/${storeId}/customize`, `/preview/${storeId}`]) await visit(path);
});
