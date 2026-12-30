import { existsSync } from "node:fs";
import dotenv from "dotenv";
import { afterEach, vi } from "vitest";
import { assertIsolatedTestDatabase } from "./lib/db-guard";

// Parts of the suite can run at the same time, each on its own copy; the guard below checks it too.
const part = process.env.TEST_DATABASE_URL;
if (existsSync(".env.test")) {
  dotenv.config({ path: ".env.test", override: true });
} else {
  dotenv.config();
}

if (part) process.env.DATABASE_URL = part;

assertIsolatedTestDatabase(process.env.DATABASE_URL);

afterEach(() => {
  vi.unstubAllEnvs();
});
