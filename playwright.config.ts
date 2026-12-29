import { existsSync } from "node:fs";
import dotenv from "dotenv";
import { defineConfig, devices } from "@playwright/test";
import { assertIsolatedTestDatabase } from "./tests/lib/db-guard";

if (existsSync(".env.test")) {
  dotenv.config({ path: ".env.test", override: true });
} else {
  dotenv.config();
}

assertIsolatedTestDatabase(process.env.DATABASE_URL);

const PORT = 3000;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // "github" writes each failure as an annotation, readable without opening the log.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    // A blocked click fails with its reason, instead of using up the time of the whole test.
    actionTimeout: 30_000,
  },
  webServer: {
    command: "npm run dev",
    // The health endpoint compiles fast and needs no outside downloads, unlike the landing page.
    url: `${baseURL}/api/health`,
    stdout: "pipe",
    reuseExistingServer: !process.env.CI,
    timeout: 240000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
