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
  },
  webServer: {
    command: "npm run dev",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
