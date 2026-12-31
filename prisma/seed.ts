import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run prisma/seed.ts in production.");
  }
  const demoPassword = process.env.SEED_DEMO_PASSWORD?.trim() || "dev-only-change-me";

  const templates = await Promise.all([
    prisma.template.upsert({
      where: { key: "minimal" },
      update: { kind: "SECTIONED", description: "Few things, shown well: large photos, plenty of space and words that tell the story of an object." },
      create: {
        key: "minimal",
        kind: "SECTIONED",
        name: "Minimal",
        description: "Few things, shown well: large photos, plenty of space and words that tell the story of an object.",
        previewImageUrl: "/templates/minimal.svg",
        defaultTheme: {
          primaryColor: "#16a34a",
          secondaryColor: "#111827",
          logoUrl: "",
          heroHeadline: "Welcome to our store.",
          heroSubtext: "Have a look around.",
        },
      },
    }),
    prisma.template.upsert({
      where: { key: "classic" },
      update: { kind: "SECTIONED", description: "A shop with many departments: search first, offers, budgets and filters, everything where shoppers expect it." },
      create: {
        key: "classic",
        kind: "SECTIONED",
        name: "Classic",
        description: "A shop with many departments: search first, offers, budgets and filters, everything where shoppers expect it.",
        previewImageUrl: "/templates/classic.svg",
        defaultTheme: {
          primaryColor: "#b45309",
          secondaryColor: "#292524",
          logoUrl: "",
          heroHeadline: "Welcome to our shop.",
          heroSubtext: "Browse our collection.",
        },
      },
    }),
    prisma.template.upsert({
      where: { key: "bold" },
      update: { kind: "SECTIONED", description: "Posters, very large words and launches with a countdown, for streetwear, sport and loud brands." },
      create: {
        key: "bold",
        kind: "SECTIONED",
        name: "Bold",
        description: "Posters, very large words and launches with a countdown, for streetwear, sport and loud brands.",
        previewImageUrl: "/templates/bold.svg",
        defaultTheme: {
          primaryColor: "#f97316",
          secondaryColor: "#000000",
          logoUrl: "",
          heroHeadline: "Own the moment.",
          heroSubtext: "See what is new.",
        },
      },
    }),
    prisma.template.upsert({
      where: { key: "fashion" },
      update: { kind: "SECTIONED" },
      create: {
        key: "fashion",
        kind: "SECTIONED",
        name: "Fashion",
        description: "Editorial lookbook feel — full-bleed imagery and generous whitespace for apparel.",
        previewImageUrl: "/templates/fashion.svg",
        defaultTheme: {
          primaryColor: "#111827",
          secondaryColor: "#f7f5f2",
          logoUrl: "",
          heroHeadline: "The new season.",
          heroSubtext: "Discover our latest styles.",
        },
      },
    }),
    prisma.template.upsert({
      where: { key: "food" },
      update: { kind: "SECTIONED", description: "A menu to order from: extras with prices, veg marks, opening hours, delivery and pickup." },
      create: {
        key: "food",
        kind: "SECTIONED",
        name: "Food & Restaurant",
        description: "A menu to order from: extras with prices, veg marks, opening hours, delivery and pickup.",
        previewImageUrl: "/templates/food.svg",
        defaultTheme: {
          primaryColor: "#ea580c",
          secondaryColor: "#7c2d12",
          logoUrl: "",
          heroHeadline: "Welcome to our kitchen.",
          heroSubtext: "See what is on the menu.",
        },
      },
    }),
    prisma.template.upsert({
      where: { key: "electronics" },
      update: { kind: "SECTIONED", description: "Facts first: specifications, filters by them, a comparison side by side, brands and warranty." },
      create: {
        key: "electronics",
        kind: "SECTIONED",
        name: "Electronics",
        description: "Facts first: specifications, filters by them, a comparison side by side, brands and warranty.",
        previewImageUrl: "/templates/electronics.svg",
        defaultTheme: {
          primaryColor: "#22d3ee",
          secondaryColor: "#0b0e14",
          logoUrl: "",
          heroHeadline: "Find your next device.",
          heroSubtext: "Browse our products.",
        },
      },
    }),
  ]);

  const [starterPlan, growthPlan, proPlan] = await Promise.all([
    prisma.plan.upsert({
      where: { key: "starter" },
      update: {
        name: "Starter",
        priceInPaise: 49900,
        yearlyPriceInPaise: 479000,
        features: [
          "Up to 50 products",
          "1 owner seat",
          "Free store subdomain",
          "30-day analytics",
          "Razorpay & PhonePe checkout",
        ],
        entitlements: {
          maxProducts: 50,
          maxStaff: 1,
          customDomain: false,
          analyticsHistoryDays: 30,
          whatsappNotifications: false,
          removePoweredBy: false,
        },
      },
      create: {
        key: "starter",
        name: "Starter",
        priceInPaise: 49900,
        yearlyPriceInPaise: 479000,
        billingInterval: "MONTHLY",
        features: [
          "Up to 50 products",
          "1 owner seat",
          "Free store subdomain",
          "30-day analytics",
          "Razorpay & PhonePe checkout",
        ],
        entitlements: {
          maxProducts: 50,
          maxStaff: 1,
          customDomain: false,
          analyticsHistoryDays: 30,
          whatsappNotifications: false,
          removePoweredBy: false,
        },
      },
    }),
    prisma.plan.upsert({
      where: { key: "growth" },
      update: {
        name: "Growth",
        priceInPaise: 99900,
        yearlyPriceInPaise: 959000,
        features: [
          "Up to 500 products",
          "Up to 5 team members",
          "Custom domain + SSL",
                    "365-day analytics",
        ],
        entitlements: {
          maxProducts: 500,
          maxStaff: 5,
          customDomain: true,
          analyticsHistoryDays: 365,
          whatsappNotifications: true,
          removePoweredBy: false,
        },
      },
      create: {
        key: "growth",
        name: "Growth",
        priceInPaise: 99900,
        yearlyPriceInPaise: 959000,
        billingInterval: "MONTHLY",
        features: [
          "Up to 500 products",
          "Up to 5 team members",
          "Custom domain + SSL",
                    "365-day analytics",
        ],
        entitlements: {
          maxProducts: 500,
          maxStaff: 5,
          customDomain: true,
          analyticsHistoryDays: 365,
          whatsappNotifications: true,
          removePoweredBy: false,
        },
      },
    }),
    prisma.plan.upsert({
      where: { key: "pro" },
      update: {
        name: "Pro",
        priceInPaise: 199900,
        yearlyPriceInPaise: 1919000,
        features: [
          "Unlimited products",
          "Up to 25 team members",
          "Custom domain + SSL",
          "Remove Powered by Shopit",
          "Priority support & 3-year analytics",
        ],
        entitlements: {
          maxProducts: 100000,
          maxStaff: 25,
          customDomain: true,
          analyticsHistoryDays: 1095,
          whatsappNotifications: true,
          removePoweredBy: true,
        },
      },
      create: {
        key: "pro",
        name: "Pro",
        priceInPaise: 199900,
        yearlyPriceInPaise: 1919000,
        billingInterval: "MONTHLY",
        features: [
          "Unlimited products",
          "Up to 25 team members",
          "Custom domain + SSL",
          "Remove Powered by Shopit",
          "Priority support & 3-year analytics",
        ],
        entitlements: {
          maxProducts: 100000,
          maxStaff: 25,
          customDomain: true,
          analyticsHistoryDays: 1095,
          whatsappNotifications: true,
          removePoweredBy: true,
        },
      },
    }),
  ]);

  await prisma.planCoupon.upsert({
    where: { code: "LAUNCH20" },
    update: {},
    create: { code: "LAUNCH20", discountPercent: 20, maxRedemptions: 1000, isActive: true },
  });

  const demoPasswordHash = await bcrypt.hash(demoPassword, 10);
  const demoUser = await prisma.user.upsert({
    where: { email: "demo@shopit.app" },
    update: { emailVerified: new Date() },
    create: {
      name: "Demo Merchant",
      email: "demo@shopit.app",
      emailVerified: new Date(),
      passwordHash: demoPasswordHash,
    },
  });

  const demoStore = await prisma.store.upsert({
    where: { subdomain: "demo" },
    update: { customFields: { founded_year: 2021 }, productCardStyle: "IMAGE_FOCUSED" },
    create: {
      ownerId: demoUser.id,
      name: "Demo Coffee Co.",
      subdomain: "demo",
      templateId: templates[0].id,
      status: "ACTIVE",
      productCardStyle: "IMAGE_FOCUSED",
      theme: {
        primaryColor: "#16a34a",
        secondaryColor: "#111827",
        logoUrl: "",
        heroHeadline: "Small-batch coffee, roasted weekly.",
        heroSubtext: "Ethically sourced beans, delivered fresh across India.",
      },
      customFields: { founded_year: 2021 },
    },
  });

  const storeRoot = (process.env.STORE_ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost").split(":")[0];
  const demoHostname = `demo.${storeRoot}`;
  await prisma.domain.upsert({
    where: { storeId_hostname: { storeId: demoStore.id, hostname: demoHostname } },
    update: {},
    create: {
      storeId: demoStore.id,
      hostname: demoHostname,
      type: "SUBDOMAIN",
      isPrimary: true,
      status: "VERIFIED",
      verificationToken: "platform-managed",
      sslStatus: "ACTIVE",
    },
  });

  await prisma.storeProfile.upsert({
    where: { storeId: demoStore.id },
    update: { onboardingStep: 8 },
    create: {
      storeId: demoStore.id,
      businessLegalName: "Demo Coffee Roasters Pvt. Ltd.",
      businessCategory: "Food & Beverage",
      supportEmail: "hello@demo.shopit.app",
      supportPhone: "+919876543210",
      onboardingStep: 8,
      onboardingCompletedAt: new Date(),
    },
  });

  await prisma.storeMember.upsert({
    where: { storeId_userId: { storeId: demoStore.id, userId: demoUser.id } },
    update: { role: "OWNER", isActive: true },
    create: { storeId: demoStore.id, userId: demoUser.id, role: "OWNER", isActive: true },
  });

  await prisma.discount.upsert({
    where: { storeId_code: { storeId: demoStore.id, code: "WELCOME10" } },
    update: {},
    create: { storeId: demoStore.id, code: "WELCOME10", type: "PERCENT", value: 10 },
  });

  await prisma.customFieldDefinition.upsert({
    where: { storeId_scope_key: { storeId: demoStore.id, scope: "PRODUCT", key: "size" } },
    update: {},
    create: {
      storeId: demoStore.id,
      scope: "PRODUCT",
      key: "size",
      label: "Size",
      fieldType: "SELECT",
      options: ["250g", "500g", "1kg"],
      sortOrder: 0,
    },
  });
  await prisma.customFieldDefinition.upsert({
    where: { storeId_scope_key: { storeId: demoStore.id, scope: "PRODUCT", key: "roast_level" } },
    update: {},
    create: {
      storeId: demoStore.id,
      scope: "PRODUCT",
      key: "roast_level",
      label: "Roast level",
      fieldType: "SELECT",
      options: ["Light", "Medium", "Dark"],
      sortOrder: 1,
    },
  });
  await prisma.customFieldDefinition.upsert({
    where: { storeId_scope_key: { storeId: demoStore.id, scope: "STORE", key: "founded_year" } },
    update: {},
    create: {
      storeId: demoStore.id,
      scope: "STORE",
      key: "founded_year",
      label: "Founded year",
      fieldType: "NUMBER",
      sortOrder: 0,
    },
  });

  await prisma.subscription.upsert({
    where: { storeId: demoStore.id },
    update: { planId: growthPlan.id },
    create: {
      storeId: demoStore.id,
      planId: growthPlan.id,
      status: "ACTIVE",
      provider: "MOCK",
      billingCycle: "MONTHLY",
      phonepeMandateId: "mock-mandate",
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });

  const lightRoastsCategory = await prisma.category.upsert({
    where: { storeId_slug: { storeId: demoStore.id, slug: "light-roasts" } },
    update: {},
    create: { storeId: demoStore.id, name: "Light Roasts", slug: "light-roasts" },
  });
  const blendsCategory = await prisma.category.upsert({
    where: { storeId_slug: { storeId: demoStore.id, slug: "blends" } },
    update: {},
    create: { storeId: demoStore.id, name: "Blends", slug: "blends" },
  });

  const demoProducts = [
    {
      name: "Ethiopia Yirgacheffe",
      slug: "ethiopia-yirgacheffe",
      description:
        "**Bright, floral, and citrusy.** A washed-process light roast from the Yirgacheffe region.\n\nNotes of *jasmine*, *bergamot*, and *lemon zest*. Grown at 1,900–2,200m and hand-picked from smallholder farms.",
      priceInPaise: 54900,
      inventory: 25,
      images: [],
      customFields: { size: "250g", roast_level: "Light" },
      categoryId: lightRoastsCategory.id,
      variants: [] as { optionName: string; optionValue: string; priceAdjustmentInPaise: number; inventory: number }[],
    },
    {
      name: "Colombia Supremo",
      slug: "colombia-supremo",
      description: "Balanced and nutty with notes of caramel and dark chocolate. Medium roast.",
      priceInPaise: 49900,
      inventory: 40,
      images: ["https://picsum.photos/seed/colombia-supremo-1/800/800", "https://picsum.photos/seed/colombia-supremo-2/800/800"],
      customFields: { size: "500g", roast_level: "Medium" },
      categoryId: null,
      variants: [],
    },
    {
      name: "Cold Brew Bundle (Pack of 3)",
      slug: "cold-brew-bundle-pack-of-3",
      description: "Our three best-selling beans, pre-ground for cold brew, in a gift-ready box.",
      priceInPaise: 129900,
      inventory: 15,
      images: [],
      customFields: { size: "1kg", roast_level: "Dark" },
      categoryId: blendsCategory.id,
      variants: [
        { optionName: "Size", optionValue: "3-pack", priceAdjustmentInPaise: 0, inventory: 15 },
        { optionName: "Size", optionValue: "6-pack", priceAdjustmentInPaise: 99900, inventory: 8 },
      ],
    },
  ];

  for (const product of demoProducts) {
    const { variants, ...productData } = product;
    const savedProduct = await prisma.product.upsert({
      where: { storeId_slug: { storeId: demoStore.id, slug: product.slug } },
      update: {
        customFields: productData.customFields,
        images: productData.images,
        description: productData.description,
        categoryId: productData.categoryId,
      },
      create: { ...productData, storeId: demoStore.id },
    });

    if (variants.length > 0) {
      await prisma.productVariant.deleteMany({ where: { productId: savedProduct.id } });
      await prisma.productVariant.createMany({
        data: variants.map((variant, index) => ({
          ...variant,
          title: `${variant.optionName}: ${variant.optionValue}`,
          productId: savedProduct.id,
          sortOrder: index,
        })),
      });
    }

    if (product.slug === "ethiopia-yirgacheffe") {
      const existingReviews = await prisma.review.count({ where: { productId: savedProduct.id } });
      if (existingReviews === 0) {
        await prisma.review.createMany({
          data: [
            { storeId: demoStore.id, status: "APPROVED", isApproved: true, productId: savedProduct.id, authorName: "Priya S.", rating: 5, comment: "Incredibly floral and smooth — my new morning ritual." },
            { storeId: demoStore.id, status: "APPROVED", isApproved: true, productId: savedProduct.id, authorName: "Arjun K.", rating: 4, comment: "Great beans, arrived fresh. Slightly pricey but worth it." },
            { storeId: demoStore.id, status: "APPROVED", isApproved: true, productId: savedProduct.id, authorName: "Meera R.", rating: 5, comment: "Best light roast I've had delivered in India." },
          ],
        });
      }
    }
  }

  // Opening entries for the stock history. The seed cannot use the inventory service, which needs
  // the application's module aliases.
  await prisma.$executeRaw`INSERT INTO "StockMovement" ("id", "storeId", "productId", "delta", "balanceAfter", "reason")
    SELECT 'init_' || p."id", p."storeId", p."id", p."inventory", p."inventory", 'INITIAL' FROM "Product" p
    WHERE p."inventory" <> 0 AND NOT EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."productId" = p."id" AND m."variantId" IS NULL)`;
  await prisma.$executeRaw`INSERT INTO "StockMovement" ("id", "storeId", "productId", "variantId", "delta", "balanceAfter", "reason")
    SELECT 'init_' || v."id", p."storeId", p."id", v."id", v."inventory", v."inventory", 'INITIAL'
    FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
    WHERE v."inventory" <> 0 AND NOT EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."variantId" = v."id")`;

  await Promise.all([
    prisma.merchantIntegration.upsert({
      where: { storeId_provider: { storeId: demoStore.id, provider: "MOCK" } },
      update: { isEnabled: true },
      create: {
        storeId: demoStore.id,
        provider: "MOCK",
        category: "PAYMENT",
        isEnabled: true,
        isTestMode: true,
        credentialsEnc: "",
        credentialMask: "Mock Gateway (Dev)",
      },
    }),
    prisma.merchantIntegration.upsert({
      where: { storeId_provider: { storeId: demoStore.id, provider: "COD" } },
      update: { isEnabled: true },
      create: {
        storeId: demoStore.id,
        provider: "COD",
        category: "PAYMENT",
        isEnabled: true,
        isTestMode: false,
        credentialsEnc: "",
        credentialMask: "Cash on Delivery",
        settings: { feeInPaise: 0, minOrderInPaise: 0, requireOtp: false },
      },
    }),
  ]);

  console.log("Seed complete.");
  console.log(`  Demo login: demo@shopit.app (password from SEED_DEMO_PASSWORD env or dev default)`);
  console.log(`  Demo store: http://demo.localhost:3000`);
  console.log(`  Plans: ${starterPlan.name}, ${growthPlan.name}, ${proPlan.name}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
