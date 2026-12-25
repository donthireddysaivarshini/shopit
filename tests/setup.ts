import { existsSync } from "node:fs";
import dotenv from "dotenv";
import { afterEach, vi } from "vitest";
import { assertIsolatedTestDatabase } from "./lib/db-guard";

if (existsSync(".env.test")) {
  dotenv.config({ path: ".env.test", override: true });
} else {
  dotenv.config();
}

assertIsolatedTestDatabase(process.env.DATABASE_URL);

afterEach(() => {
  vi.unstubAllEnvs();
});
