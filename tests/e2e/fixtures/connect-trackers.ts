/** npx tsx tests/e2e/fixtures/connect-trackers.ts <storeId>: cash on delivery, Analytics, Meta and Clarity for a test store. */
import { existsSync } from "node:fs";
import dotenv from "dotenv";
import { assertIsolatedTestDatabase } from "../../lib/db-guard";

if (existsSync(".env.test")) dotenv.config({ path: ".env.test", override: true, quiet: true });
assertIsolatedTestDatabase(process.env.DATABASE_URL);

void import("@/lib/db").then(async ({ prisma }) => {
  const storeId = process.argv[2];
  const tracker = (provider: string, id: string) => ({ storeId, provider, category: "ANALYTICS", isEnabled: true, isTestMode: false, publicConfig: { id } });
  await prisma.merchantIntegration.deleteMany({ where: { storeId } });
  await prisma.merchantIntegration.createMany({ data: [{ storeId, provider: "COD", category: "PAYMENT", isEnabled: true, isTestMode: false }, tracker("GA4", "G-TEST12345"), tracker("META_PIXEL", "123456789012345"), tracker("CLARITY", "abcdef1234")] });
  process.exit(0);
}, () => process.exit(1));
