import "dotenv/config";
import { prisma } from "../src/lib/db";

async function upsertDemoStore(input: {
  ownerId: string;
  templateId: string;
  subdomain: string;
  name: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  heroHeadline: string;
  heroSubtext: string;
  announcementText: string;
  headerMenus: Array<{ label: string; url: string }>;
  footerMenus: Array<{ label: string; url: string }>;
  enableTrustBadges: boolean;
  categories: Array<{ name: string; slug: string }>;
  collectionName: string;
  collectionSlug: string;
  products: Array<{
    name: string;
    slug: string;
    categorySlug: string;
    description: string;
    priceInPaise: number;
    mrpInPaise: number;
    imageUrl: string;
    sizes: string[];
  }>;
}) {
  const theme = {
    primaryColor: input.primaryColor,
    secondaryColor: input.secondaryColor,
    logoUrl: input.logoUrl,
    heroHeadline: input.heroHeadline,
    heroSubtext: input.heroSubtext,
  };

  const store = await prisma.store.upsert({
    where: { subdomain: input.subdomain },
    create: {
      ownerId: input.ownerId,
      name: input.name,
      subdomain: input.subdomain,
      templateId: input.templateId,
      theme,
      status: "ACTIVE",
      announcementEnabled: true,
      announcementText: input.announcementText,
      announcementLink: "#catalogue",
      freeShippingThresholdInPaise: 149900,
      flatShippingInPaise: 7900,
      productCardStyle: "IMAGE_FOCUSED",
    },
    update: {
      name: input.name,
      templateId: input.templateId,
      theme,
      status: "ACTIVE",
      announcementEnabled: true,
      announcementText: input.announcementText,
      announcementLink: "#catalogue",
      maintenanceMode: false,
    },
  });

  await prisma.storeMember.upsert({
    where: { storeId_userId: { storeId: store.id, userId: input.ownerId } },
    create: { storeId: store.id, userId: input.ownerId, role: "OWNER", isActive: true },
    update: { role: "OWNER", isActive: true },
  });

  await prisma.storeProfile.upsert({
    where: { storeId: store.id },
    create: { storeId: store.id, onboardingStep: 5, onboardingCompletedAt: new Date() },
    update: { onboardingStep: 5, onboardingCompletedAt: new Date() },
  });

  await prisma.menuItem.deleteMany({ where: { storeId: store.id } });
  await prisma.menu.createMany({
    data: [{ storeId: store.id, handle: "main-menu", name: "Main menu", isSystem: true }, { storeId: store.id, handle: "footer-menu", name: "Footer menu", isSystem: true }],
    skipDuplicates: true,
  });
  const menuIds = Object.fromEntries((await prisma.menu.findMany({ where: { storeId: store.id } })).map((m) => [m.handle, m.id]));
  await prisma.menuItem.createMany({
    data: [
      ...input.headerMenus.map((m, idx) => ({
        storeId: store.id,
        menuId: menuIds["main-menu"],
        label: m.label,
        url: m.url,
        sortOrder: idx,
      })),
      ...input.footerMenus.map((m, idx) => ({
        storeId: store.id,
        menuId: menuIds["footer-menu"],
        label: m.label,
        url: m.url,
        sortOrder: idx,
      })),
    ],
  });

  await prisma.themeSection.deleteMany({ where: { storeId: store.id } });
  const sectionsData = [
    { storeId: store.id, type: "COLLECTIONS", title: "Featured Collections", isEnabled: true, sortOrder: 0 },
    ...(input.enableTrustBadges
      ? [{ storeId: store.id, type: "TRUST_BADGES", title: "Store Promises", isEnabled: true, sortOrder: 1 }]
      : []),
  ];
  await prisma.themeSection.createMany({ data: sectionsData });

  const categoryMap = new Map<string, string>();
  for (const cat of input.categories) {
    const record = await prisma.category.upsert({
      where: { storeId_slug: { storeId: store.id, slug: cat.slug } },
      create: { storeId: store.id, name: cat.name, slug: cat.slug },
      update: { name: cat.name },
    });
    categoryMap.set(cat.slug, record.id);
  }

  const collection = await prisma.collection.upsert({
    where: { storeId_slug: { storeId: store.id, slug: input.collectionSlug } },
    create: {
      storeId: store.id,
      name: input.collectionName,
      slug: input.collectionSlug,
      type: "MANUAL",
      isActive: true,
    },
    update: { name: input.collectionName, isActive: true },
  });

  for (const prod of input.products) {
    const product = await prisma.product.upsert({
      where: { storeId_slug: { storeId: store.id, slug: prod.slug } },
      create: {
        storeId: store.id,
        name: prod.name,
        slug: prod.slug,
        description: prod.description,
        priceInPaise: prod.priceInPaise,
        mrpInPaise: prod.mrpInPaise,
        inventory: 30,
        images: [prod.imageUrl],
        categoryId: categoryMap.get(prod.categorySlug) ?? null,
        status: "ACTIVE",
        isActive: true,
      },
      update: {
        name: prod.name,
        description: prod.description,
        priceInPaise: prod.priceInPaise,
        mrpInPaise: prod.mrpInPaise,
        inventory: 30,
        images: [prod.imageUrl],
        categoryId: categoryMap.get(prod.categorySlug) ?? null,
        status: "ACTIVE",
        isActive: true,
        deletedAt: null,
      },
    });

    await prisma.productCollection.upsert({
      where: { productId_collectionId: { productId: product.id, collectionId: collection.id } },
      create: { productId: product.id, collectionId: collection.id, position: 0 },
      update: {},
    });

    for (let i = 0; i < prod.sizes.length; i++) {
      const size = prod.sizes[i];
      const title = `Size: ${size}`;
      await prisma.productVariant.upsert({
        where: { productId_title: { productId: product.id, title } },
        create: {
          productId: product.id,
          title,
          optionValues: { Size: size },
          optionName: "Size",
          optionValue: size,
          priceInPaise: prod.priceInPaise,
          mrpInPaise: prod.mrpInPaise,
          inventory: 10,
          isActive: true,
          sortOrder: i,
        },
        update: {
          inventory: 10,
          priceInPaise: prod.priceInPaise,
          mrpInPaise: prod.mrpInPaise,
          isActive: true,
          sortOrder: i,
        },
      });
    }
  }

  console.log(`Seeded fashion store: ${store.subdomain} (${store.id})`);
}

async function main() {
  const owner = await prisma.user.findFirst({ orderBy: { createdAt: "asc" } });
  if (!owner) {
    throw new Error("No user found in DB. Create a user or run base seed first.");
  }

  const fashionTemplate = await prisma.template.findUnique({ where: { key: "fashion" } });
  if (!fashionTemplate) {
    throw new Error("Template with key 'fashion' not found in DB.");
  }

  await upsertDemoStore({
    ownerId: owner.id,
    templateId: fashionTemplate.id,
    subdomain: "atelier-verve",
    name: "Atelier Verve",
    logoUrl: "/uploads/demo/atelier-verve-logo.svg",
    primaryColor: "#1B3B2B",
    secondaryColor: "#2F4F3E",
    heroHeadline: "Handloom silhouettes shaped for quiet summers.",
    heroSubtext: "Breathable natural linen and small-batch tailoring crafted in understated earth tones.",
    announcementText: "Complimentary garment bag on prepaid orders above ₹1,499",
    headerMenus: [
      { label: "New Arrivals", url: "/#catalogue" },
      { label: "Kurtas", url: "/?category=handloom-kurtas" },
      { label: "Trousers", url: "/?category=relaxed-trousers" },
      { label: "Track Order", url: "/track" },
    ],
    footerMenus: [
      { label: "Fabric Care", url: "/contact" },
      { label: "Sizing Help", url: "/contact" },
    ],
    enableTrustBadges: true,
    categories: [
      { name: "Handloom Kurtas", slug: "handloom-kurtas" },
      { name: "Relaxed Trousers", slug: "relaxed-trousers" },
    ],
    collectionName: "Summer Linen Edit",
    collectionSlug: "summer-linen-edit",
    products: [
      {
        name: "Handwoven Linen Kurta",
        slug: "handwoven-linen-kurta",
        categorySlug: "handloom-kurtas",
        description: "Relaxed straight-cut kurta woven from breathable mid-weight linen with mother-of-pearl buttons.",
        priceInPaise: 289000,
        mrpInPaise: 349000,
        imageUrl: "/uploads/demo/verve-kurta.svg",
        sizes: ["S", "M", "L"],
      },
      {
        name: "Pleated Cotton Trouser",
        slug: "pleated-cotton-trouser",
        categorySlug: "relaxed-trousers",
        description: "High-waisted single-pleat trouser cut in soft brushed cotton twill for effortless drape.",
        priceInPaise: 219000,
        mrpInPaise: 269000,
        imageUrl: "/uploads/demo/verve-trouser.svg",
        sizes: ["30", "32", "34"],
      },
    ],
  });

  await upsertDemoStore({
    ownerId: owner.id,
    templateId: fashionTemplate.id,
    subdomain: "monolith-studio",
    name: "Monolith Studio",
    logoUrl: "/uploads/demo/monolith-studio-logo.svg",
    primaryColor: "#E11D48",
    secondaryColor: "#111111",
    heroHeadline: "Drop 04 — Sharp cuts built for city transit.",
    heroSubtext: "Heavyweight jersey, matte poplin overshirts, and clean architectural proportions.",
    announcementText: "Drop 04 live now — Express dispatch on all studio orders",
    headerMenus: [
      { label: "Drop 04", url: "/#catalogue" },
      { label: "Overshirts", url: "/?category=overshirts" },
      { label: "Heavy Tees", url: "/?category=heavyweight-tees" },
      { label: "Contact", url: "/contact" },
    ],
    footerMenus: [
      { label: "Exchange Policy", url: "/contact" },
      { label: "Studio Dispatch", url: "/track" },
    ],
    enableTrustBadges: false,
    categories: [
      { name: "Overshirts", slug: "overshirts" },
      { name: "Heavyweight Tees", slug: "heavyweight-tees" },
    ],
    collectionName: "Drop 04 Essentials",
    collectionSlug: "drop-04-essentials",
    products: [
      {
        name: "Structured Overshirt 01",
        slug: "structured-overshirt-01",
        categorySlug: "overshirts",
        description: "Boxy utility overshirt tailored in dense matte poplin with concealed front placket.",
        priceInPaise: 349000,
        mrpInPaise: 429000,
        imageUrl: "/uploads/demo/monolith-overshirt.svg",
        sizes: ["M", "L", "XL"],
      },
      {
        name: "280 GSM Heavy Tee",
        slug: "280-gsm-heavy-tee",
        categorySlug: "heavyweight-tees",
        description: "Combed heavyweight cotton jersey tee featuring dropped shoulders and thick ribbed collar.",
        priceInPaise: 129000,
        mrpInPaise: 159000,
        imageUrl: "/uploads/demo/monolith-tee.svg",
        sizes: ["S", "M", "L"],
      },
    ],
  });
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
