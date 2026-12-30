/** npx tsx tests/e2e/fixtures/open-store.ts <storeId>: makes a store of the test database live. */
import { existsSync } from "node:fs";
import dotenv from "dotenv";
import { assertIsolatedTestDatabase } from "../../lib/db-guard";

if (existsSync(".env.test")) dotenv.config({ path: ".env.test", override: true, quiet: true });
assertIsolatedTestDatabase(process.env.DATABASE_URL);

void import("@/lib/db").then(async ({ prisma }) => {
  await prisma.store.update({ where: { id: process.argv[2] }, data: { status: "ACTIVE", publishedAt: new Date() } });
  process.exit(0);
}, () => process.exit(1));
