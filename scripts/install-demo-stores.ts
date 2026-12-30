/**
 * Makes the official demo shop of every template, or completes the ones that exist:
 *   npm run demos:install
 * A demo shop is an ordinary store made from the starter content, so it shows what a new merchant gets.
 * It belongs to an account nobody can sign in to, and the checkout refuses orders there.
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { createSystemCollectionsTx } from "@/lib/catalog/collections";
import { DEMO_STORES } from "@/lib/demo-stores";
import { subdomainDomainRow } from "@/lib/domains";
import { createSystemMenusTx } from "@/lib/navigation";
import { installStarterKit } from "@/lib/starter/install";
import { ensureStoreThemeTx } from "@/lib/themes/store-themes";

const NAMES: Record<string, string> = { fashion: "Tana & Bana", classic: "Classic Wardrobe", minimal: "Plain & Fine", bold: "Loud Label", food: "Morning Table", electronics: "Small Circuits" };

export async function installDemoStores(log: (line: string) => void = () => undefined): Promise<void> {
  const owner = await prisma.user.upsert({ where: { email: "demo-stores@shopit.invalid" }, update: {}, create: { email: "demo-stores@shopit.invalid", name: "Demo shops" } });
  const plan = await prisma.plan.findFirst({ where: { key: "pro" } });

  for (const [templateKey, subdomain] of Object.entries(DEMO_STORES)) {
    const template = await prisma.template.findUnique({ where: { key: templateKey } });
    if (!template) {
      log(`${templateKey}: this template is not in the database, skipped`);
      continue;
    }
    const existing = await prisma.store.findUnique({ where: { subdomain }, select: { id: true, ownerId: true } });
    if (existing && existing.ownerId !== owner.id) {
      log(`${subdomain}: the name belongs to a merchant, skipped`);
      continue;
    }
    const store =
      existing ??
      (await prisma.$transaction(async (tx) => {
        const created = await tx.store.create({
          data: {
            ownerId: owner.id, name: NAMES[templateKey] ?? template.name, subdomain, templateId: template.id, theme: template.defaultTheme as object, status: "ACTIVE", publishedAt: new Date(),
            productCardStyle: templateKey === "electronics" ? "DETAILED" : "IMAGE_FOCUSED", flatShippingInPaise: 7900, freeShippingThresholdInPaise: 149900,
            seoTitle: `${template.name} template, demo shop`,
            profile: { create: { supportEmail: "demo-stores@shopit.invalid" } },
            members: { create: { userId: owner.id, role: "OWNER" } },
            integrations: { create: { provider: "COD", category: "PAYMENT", isEnabled: true } },
            policies: { create: [
              { slug: "shipping-policy", title: "Shipping policy", contentMd: "This is a demo shop. Your own delivery terms appear here." },
              { slug: "refund-policy", title: "Returns and refunds", contentMd: "This is a demo shop. Your own return terms appear here." },
            ] },
            customFieldDefinitions: { create: templateKey === "food" || templateKey === "electronics" ? [] : [{ scope: "PRODUCT", key: "fabric", label: "Fabric", fieldType: "TEXT", sortOrder: 0 }, { scope: "PRODUCT", key: "care_instructions", label: "Care instructions", fieldType: "TEXTAREA", sortOrder: 1 }] },
            ...(plan ? { subscription: { create: { planId: plan.id, status: "ACTIVE", provider: "MANUAL", billingCycle: "YEARLY", currentPeriodEnd: new Date("2099-12-31") } } } : {}),
          },
        });
        await tx.domain.create({ data: subdomainDomainRow(created) });
        await createSystemCollectionsTx(tx, created.id);
        await createSystemMenusTx(tx, created.id);
        await ensureStoreThemeTx(tx, created.id, templateKey);
        return created;
      }));
    await installStarterKit({ storeId: store.id, userId: owner.id, templateKey, demo: true });
    log(`${subdomain}: ready, ${await prisma.product.count({ where: { storeId: store.id, deletedAt: null } })} products`);
  }
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/install-demo-stores.ts")) {
  installDemoStores(console.log).then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    }
  );
}
