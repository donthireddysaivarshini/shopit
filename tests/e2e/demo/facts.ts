/**
 * What the database says, for the "expected data" of the 24 steps, and the two things a test cannot
 * wait for: time passing, and an email arriving. Run by the demo in a process of its own:
 *   npx tsx tests/e2e/demo/facts.ts <store|expire|link> <id>
 */
import { existsSync } from "node:fs";
import dotenv from "dotenv";
import { assertIsolatedTestDatabase } from "../../lib/db-guard";

if (existsSync(".env.test")) dotenv.config({ path: ".env.test", override: true, quiet: true });
assertIsolatedTestDatabase(process.env.DATABASE_URL);

async function main(): Promise<unknown> {
  const [what, id] = process.argv.slice(2);
  const { prisma } = await import("@/lib/db");
  if (what === "link") {
    const { createOrderAccessToken } = await import("@/lib/order-access");
    return `/order/${id}/access?t=${createOrderAccessToken(await prisma.order.findUniqueOrThrow({ where: { id } }))}`;
  }
  if (what === "expire") {
    const past = new Date(Date.now() - 45 * 60_000);
    await prisma.order.update({ where: { id }, data: { placedAt: past } });
    await prisma.stockReservation.updateMany({ where: { orderId: id }, data: { expiresAt: past } });
    const { settlePendingOrders } = await import("@/lib/payments/reconcile");
    return settlePendingOrders();
  }
  const { findStockDrift } = await import("@/lib/inventory");
  const store = await prisma.store.findUniqueOrThrow({
    where: { id },
    include: {
      owner: { select: { emailVerified: true } }, template: { select: { key: true } }, members: { select: { role: true, isActive: true } }, subscription: { include: { plan: { select: { key: true } } } }, menus: { include: { items: true } },
      storeThemes: { select: { role: true, revision: true, document: true, publishedAt: true } }, themeVersions: { select: { source: true } }, categories: { select: { id: true, name: true, parentId: true } }, collections: { select: { slug: true } },
      products: { orderBy: { name: "asc" }, include: { variants: { orderBy: { sortOrder: "asc" } }, media: { select: { position: true } } } }, pages: { select: { slug: true, status: true, seoTitle: true } }, policies: { select: { policyType: true, isPublished: true } },
      integrations: { select: { provider: true, category: true, isEnabled: true } }, discounts: { select: { code: true, usageCount: true } }, reviews: { select: { rating: true, status: true, isVerifiedBuyer: true, media: { select: { position: true } } } }, domains: { select: { hostname: true, status: true, isPrimary: true } }, customers: { select: { email: true, hasAccount: true, acceptsMarketing: true } },
      orders: { orderBy: { createdAt: "asc" }, include: { items: { orderBy: { id: "asc" } }, payments: true, refunds: true, invoice: true, creditNotes: true, shipments: { include: { items: true } }, returnRequests: true, events: { orderBy: { createdAt: "asc" } } } },
    },
  });
  const emails = await prisma.notificationLog.findMany({ where: { storeId: id }, select: { eventType: true, orderId: true, status: true, recipient: true } });
  const activity = (await prisma.activityLog.findMany({ where: { storeId: id }, select: { action: true } })).map((a) => a.action);
  const movements = await prisma.stockMovement.findMany({ where: { storeId: id }, select: { productId: true, delta: true, reason: true } });
  return { ...store, emails, activity, movements, drift: await findStockDrift(id) };
}

main().then(
  (result) => {
    process.stdout.write(`\n${JSON.stringify(result)}\n`);
    process.exit(0);
  },
  (err: unknown) => {
    console.error(err);
    process.exit(1);
  }
);
