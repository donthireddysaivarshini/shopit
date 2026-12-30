/** Moves a store to the moment after its trial, as the hourly job would leave it: npx tsx tests/e2e/fixtures/end-trial.ts <storeId> */
import { existsSync } from "node:fs";
import dotenv from "dotenv";
import { assertIsolatedTestDatabase } from "../../lib/db-guard";

if (existsSync(".env.test")) dotenv.config({ path: ".env.test", override: true, quiet: true });
assertIsolatedTestDatabase(process.env.DATABASE_URL);

async function main() {
  const { prisma } = await import("@/lib/db");
  const storeId = process.argv[2];
  await prisma.payment.deleteMany({ where: { subscription: { storeId } } });
  await prisma.subscription.update({ where: { storeId }, data: { status: "EXPIRED", trialEndsAt: new Date(Date.now() - 60_000), currentPeriodEnd: null } });
  await prisma.store.update({ where: { id: storeId }, data: { status: "ACTIVE" } });
}
main().then(() => process.exit(0), (err) => {
  console.error(err);
  process.exit(1);
});
