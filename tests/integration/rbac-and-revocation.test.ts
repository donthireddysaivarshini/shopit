import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "Test User",
  sessionVersion: 1,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (mockedSessionUser.id ? { user: mockedSessionUser } : null)),
}));
vi.mock("@/lib/request-origin", () => ({
  getOrigin: vi.fn(async () => "http://localhost:3000"),
}));

import { ForbiddenError } from "@/lib/dal";
import {
  acceptInviteAction,
  inviteStaffAction,
  revokeStaffAction,
  updateStaffRoleAction,
} from "@/lib/actions/staff-actions";
import { createProductAction } from "@/lib/actions/product-actions";
import { createDiscountAction } from "@/lib/actions/discount-actions";
import { updateOrderStatusAction } from "@/lib/actions/order-actions";

describe("RBAC, staff invitations, and session revocation (IT-08, SEC-01)", () => {
  const suffix = `rbac_${Date.now()}`;
  let ownerId: string;
  let staffId: string;
  let storeId: string;
  let orderId: string;
  let inviteRawToken: string;

  beforeAll(async () => {
    const template = await prisma.template.findFirstOrThrow();

    const owner = await prisma.user.create({
      data: { email: `owner_${suffix}@test.local`, name: "Store Owner", passwordHash: "x" },
    });
    const staff = await prisma.user.create({
      data: { email: `staff_${suffix}@test.local`, name: "Staff Member", passwordHash: "x" },
    });
    ownerId = owner.id;
    staffId = staff.id;

    const store = await prisma.store.create({
      data: {
        ownerId,
        name: `RBAC Store ${suffix}`,
        subdomain: `rbac-${suffix}`,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    await prisma.storeMember.create({
      data: { storeId, userId: ownerId, role: "OWNER", isActive: true },
    });
    const growthPlan = await prisma.plan.findFirstOrThrow({ where: { key: "growth" } });
    await prisma.subscription.create({
      data: { storeId, planId: growthPlan.id, status: "ACTIVE", provider: "MOCK" },
    });

    const order = await prisma.order.create({
      data: {
        storeId,
        orderNumber: `ORD-${suffix}`,
        customerName: "Customer One",
        customerEmail: "cust@example.com",
        customerPhone: "9876543210",
        shippingAddress: { line: "123 St", city: "Mumbai", pincode: "400001" },
        subtotalInPaise: 50000,
        discountInPaise: 0,
        totalInPaise: 50000,
        status: "PAID",
      },
    });
    orderId = order.id;
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.storeInvite.deleteMany({ where: { storeId } });
      await prisma.storeMember.deleteMany({ where: { storeId } });
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.discount.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    const userIds = [ownerId, staffId].filter(Boolean);
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
  });

  it("allows owner to invite staff as ORDER_STAFF and hashes invite token in DB", async () => {
    mockedSessionUser.id = ownerId;
    mockedSessionUser.email = `owner_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    const fd = new FormData();
    fd.set("email", `staff_${suffix}@test.local`);
    fd.set("role", "ORDER_STAFF");

    const res = await inviteStaffAction(storeId, { error: null, inviteUrl: null }, fd);
    expect(res.error).toBeNull();
    expect(res.inviteUrl).toContain("/dashboard/invites/");
    inviteRawToken = res.inviteUrl!.split("/dashboard/invites/")[1];

    const dbInvite = await prisma.storeInvite.findFirstOrThrow({
      where: { storeId, email: `staff_${suffix}@test.local` },
    });
    // Raw token must never be stored in plaintext
    expect(dbInvite.tokenHash).not.toBe(inviteRawToken);
    expect(dbInvite.tokenHash.length).toBe(64);
  });

  it("rejects invite acceptance when signed-in email does not match invite email", async () => {
    mockedSessionUser.id = ownerId;
    mockedSessionUser.email = `owner_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    const res = await acceptInviteAction(inviteRawToken, { error: null });
    expect(res.error).toMatch(/sent to/i);
  });

  it("allows matching staff email to accept invite and joins StoreMember", async () => {
    mockedSessionUser.id = staffId;
    mockedSessionUser.email = `staff_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    await expect(acceptInviteAction(inviteRawToken, { error: null })).rejects.toThrow(
      `NEXT_REDIRECT:/dashboard/stores/${storeId}`
    );

    const member = await prisma.storeMember.findUnique({
      where: { storeId_userId: { storeId, userId: staffId } },
    });
    expect(member?.role).toBe("ORDER_STAFF");
    expect(member?.isActive).toBe(true);
  });

  it("enforces ORDER_STAFF permissions (can fulfill order, cannot cancel, cannot write catalog/discounts/staff)", async () => {
    mockedSessionUser.id = staffId;
    mockedSessionUser.email = `staff_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    // Forbidden: cancel order
    await expect(updateOrderStatusAction(storeId, orderId, "CANCELLED")).rejects.toThrow(ForbiddenError);

    // Forbidden: create discount
    const discFd = new FormData();
    discFd.set("code", "NOPE");
    discFd.set("type", "PERCENT");
    discFd.set("value", "10");
    const discRes = await createDiscountAction(storeId, { error: null }, discFd);
    expect(discRes.error).toMatch(/permission/i);

    // Forbidden: create product
    const prodFd = new FormData();
    prodFd.set("name", "Blocked");
    prodFd.set("description", "Blocked");
    prodFd.set("priceRupees", "100");
    prodFd.set("inventory", "5");
    const prodRes = await createProductAction(storeId, { error: null }, prodFd);
    expect(prodRes.error).toMatch(/permission/i);

    // Allowed: fulfill order
    await expect(updateOrderStatusAction(storeId, orderId, "FULFILLED")).resolves.toBeUndefined();
    const updatedOrder = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(updatedOrder.status).toBe("FULFILLED");
  });

  it("promotes staff to CATALOG_STAFF and enforces catalog write without order fulfill", async () => {
    const member = await prisma.storeMember.findUniqueOrThrow({
      where: { storeId_userId: { storeId, userId: staffId } },
    });

    mockedSessionUser.id = ownerId;
    mockedSessionUser.email = `owner_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    const roleFd = new FormData();
    roleFd.set("role", "CATALOG_STAFF");
    await updateStaffRoleAction(storeId, member.id, roleFd);

    mockedSessionUser.id = staffId;
    mockedSessionUser.email = `staff_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    // Allowed: create product
    const prodFd = new FormData();
    prodFd.set("name", "Catalog Item");
    prodFd.set("description", "Allowed for catalog staff");
    prodFd.set("priceRupees", "299");
    prodFd.set("inventory", "15");
    await expect(createProductAction(storeId, { error: null }, prodFd)).rejects.toThrow(
      `NEXT_REDIRECT:/dashboard/stores/${storeId}/products`
    );

    // Forbidden: fulfill order
    await expect(updateOrderStatusAction(storeId, orderId, "FULFILLED")).rejects.toThrow(ForbiddenError);
  });

  it("immediately invalidates existing JWT sessionVersion when owner revokes staff", async () => {
    const member = await prisma.storeMember.findUniqueOrThrow({
      where: { storeId_userId: { storeId, userId: staffId } },
    });

    mockedSessionUser.id = ownerId;
    mockedSessionUser.email = `owner_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    await revokeStaffAction(storeId, member.id);

    const updatedStaff = await prisma.user.findUniqueOrThrow({ where: { id: staffId } });
    expect(updatedStaff.sessionVersion).toBe(2);

    // Old JWT still carries sessionVersion: 1 -> must immediately redirect to /login
    mockedSessionUser.id = staffId;
    mockedSessionUser.email = `staff_${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    await expect(updateOrderStatusAction(storeId, orderId, "FULFILLED")).rejects.toThrow(
      "NEXT_REDIRECT:/login"
    );

    const logs = await prisma.activityLog.findMany({
      where: { storeId },
      orderBy: { createdAt: "desc" },
    });
    expect(logs.some((l) => l.action === "STAFF_REVOKED")).toBe(true);
    expect(logs.some((l) => l.action === "STAFF_JOINED")).toBe(true);
  });
});
