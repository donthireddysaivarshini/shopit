import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { visitStore } from "../lib/request-context";
import { buildProductWhere } from "@/lib/product-discovery";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "P8 Owner",
  sessionVersion: 1,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (mockedSessionUser.id ? { user: mockedSessionUser } : null)),
}));

import {
  saveCustomiserDraftAction,
  submitContactMessageAction,
} from "@/lib/actions/storefront-content-actions";
import { moderateReviewAction } from "@/lib/actions/review-actions";

describe("Phase 8 Customiser Draft/Publish, CMS Pages, Filter & Review Moderation (Integration)", () => {
  const suffix = `p8-${Date.now()}`;
  let userId: string;
  let storeId: string;
  let productId: string;
  let reviewId: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P8 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `Theme Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;
    await prisma.storeMember.create({ data: { storeId, userId, role: "OWNER", isActive: true } });

    const prod = await prisma.product.create({
      data: {
        storeId,
        name: "Ceramic Mug",
        slug: `mug-${suffix}`,
        description: "Stoneware mug",
        priceInPaise: 49900,
        inventory: 0,
        trackInventory: true,
      },
    });
    productId = prod.id;

    const rev = await prisma.review.create({
      data: { storeId, productId, authorName: "Spammer", rating: 1, comment: "Spam review", isApproved: true, status: "APPROVED" },
    });
    reviewId = rev.id;
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.contactSubmission.deleteMany({ where: { storeId } });
      await prisma.menuItem.deleteMany({ where: { storeId } });
      await prisma.page.deleteMany({ where: { storeId } });
      await prisma.review.deleteMany({ where: { product: { storeId } } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.storeMember.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("saves draft theme without overwriting live theme until published", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;

    const draftFd = new FormData();
    draftFd.set("primaryColor", "#ef4444");
    draftFd.set("secondaryColor", "#111827");
    draftFd.set("heroHeadline", "Draft Headline");
    draftFd.set("heroSubtext", "Draft Subtext");
    draftFd.set("announcementEnabled", "on");
    draftFd.set("announcementText", "Monsoon Sale");
    draftFd.set("publishNow", "false");

    const draftRes = await saveCustomiserDraftAction(storeId, { error: null, success: null }, draftFd);
    expect(draftRes.error).toBeNull();

    const afterDraft = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect((afterDraft.draftTheme as { heroHeadline: string }).heroHeadline).toBe("Draft Headline");
    expect((afterDraft.theme as { heroHeadline: string }).heroHeadline).not.toBe("Draft Headline");

    // Publish live
    draftFd.set("publishNow", "true");
    const pubRes = await saveCustomiserDraftAction(storeId, { error: null, success: null }, draftFd);
    expect(pubRes.error).toBeNull();

    const afterPub = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect((afterPub.theme as { heroHeadline: string }).heroHeadline).toBe("Draft Headline");
    expect(afterPub.announcementEnabled).toBe(true);
  });

  it("moderates reviews, and saves shopper contact messages", async () => {
    mockedSessionUser.id = userId;

    await moderateReviewAction(storeId, reviewId, "REJECTED");
    const rev = await prisma.review.findUniqueOrThrow({ where: { id: reviewId } });
    expect(rev).toMatchObject({ isApproved: false, status: "REJECTED" });

    visitStore(suffix);
    const contactFd = new FormData();
    contactFd.set("name", "Ananya");
    contactFd.set("email", "ananya@example.com");
    contactFd.set("message", "Do you ship gift wrapped?");
    expect((await submitContactMessageAction(suffix, { error: null, success: null }, contactFd)).error).toBeNull();
    expect(await prisma.contactSubmission.count({ where: { storeId } })).toBe(1);
  });

  it("pushes price range and in-stock filters cleanly into Prisma query", async () => {
    const whereInStock = buildProductWhere(storeId, { minPrice: "200", maxPrice: "600", inStock: "1" });
    const count = await prisma.product.count({ where: whereInStock });
    expect(count).toBe(0); // Ceramic Mug has inventory: 0
  });
});
