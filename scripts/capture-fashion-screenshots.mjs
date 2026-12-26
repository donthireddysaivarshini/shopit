import { chromium } from "playwright";
import path from "node:path";

const OUT_DIR = "C:\\Users\\Lokes\\.gemini\\antigravity\\brain\\e1e76089-c046-4b38-922f-873307d2790c";
const BASE_URL = "http://localhost:3000";

const TARGETS = [
  { name: "verve-home", url: `${BASE_URL}/storefront/atelier-verve` },
  { name: "verve-listing", url: `${BASE_URL}/storefront/atelier-verve?category=handloom-kurtas` },
  { name: "verve-product", url: `${BASE_URL}/storefront/atelier-verve/products/handwoven-linen-kurta` },
  { name: "monolith-home", url: `${BASE_URL}/storefront/monolith-studio` },
  { name: "monolith-listing", url: `${BASE_URL}/storefront/monolith-studio?category=overshirts` },
  { name: "monolith-product", url: `${BASE_URL}/storefront/monolith-studio/products/structured-overshirt-01` },
];

async function waitForServer(url, maxRetries = 40) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404) return;
    } catch {
      // keep waiting
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Dev server did not become ready at ${url}`);
}

async function main() {
  console.log("Waiting for Next.js dev server...");
  await waitForServer(`${BASE_URL}/api/health`);

  const browser = await chromium.launch();
  try {
    for (const vp of [
      { label: "desktop", width: 1440, height: 900 },
      { label: "mobile", width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await context.newPage();

      for (const target of TARGETS) {
        const outPath = path.join(OUT_DIR, `fashion-${target.name}-${vp.label}.png`);
        console.log(`Capturing ${vp.label} ${target.name} -> ${target.url}`);
        await page.goto(target.url, { waitUntil: "networkidle", timeout: 60000 });
        await page.waitForTimeout(600);
        await page.screenshot({ path: outPath, fullPage: true });
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log("All 12 screenshots captured successfully!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
