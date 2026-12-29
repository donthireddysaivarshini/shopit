import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";

export type TwoStoreFixture = {
  storeA: { id: string; subdomain: string; ownerId: string };
  storeB: { id: string; subdomain: string; ownerId: string };
  cleanup: () => Promise<void>;
};

export async function createTwoStoreFixture(prefix: string): Promise<TwoStoreFixture> {
  const suffix = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const passwordHash = await bcrypt.hash("test-fixture-pass-123", 10);

  const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
  const [ownerA, ownerB] = await Promise.all([
    prisma.user.create({
      data: { email: `${suffix}_a@test.local`, name: "Fixture Owner A", passwordHash },
    }),
    prisma.user.create({
      data: { email: `${suffix}_b@test.local`, name: "Fixture Owner B", passwordHash },
    }),
  ]);

  const defaultTheme = {
    primaryColor: "#0a0a0a",
    secondaryColor: "#52525b",
    logoUrl: "",
    heroHeadline: "Test Store",
    heroSubtext: "Test tagline",
  };

  const [storeA, storeB] = await Promise.all([
    prisma.store.create({
      data: {
        name: `Fixture Store A ${suffix}`,
        subdomain: `fix-a-${suffix}`.slice(0, 48),
        ownerId: ownerA.id,
        templateId: template.id,
        status: "ACTIVE",
        theme: defaultTheme,
      },
    }),
    prisma.store.create({
      data: {
        name: `Fixture Store B ${suffix}`,
        subdomain: `fix-b-${suffix}`.slice(0, 48),
        ownerId: ownerB.id,
        templateId: template.id,
        status: "ACTIVE",
        theme: defaultTheme,
      },
    }),
  ]);

  await prisma.storeMember.createMany({
    data: [
      { storeId: storeA.id, userId: ownerA.id, role: "OWNER" },
      { storeId: storeB.id, userId: ownerB.id, role: "OWNER" },
    ],
  });

  return {
    storeA: { id: storeA.id, subdomain: storeA.subdomain, ownerId: ownerA.id },
    storeB: { id: storeB.id, subdomain: storeB.subdomain, ownerId: ownerB.id },
    cleanup: async () => {
      await prisma.store.deleteMany({ where: { id: { in: [storeA.id, storeB.id] } } });
      await prisma.user.deleteMany({ where: { id: { in: [ownerA.id, ownerB.id] } } });
    },
  };
}
