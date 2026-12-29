import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "Phase4 Merchant",
  sessionVersion: 1,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-auth", () => ({
  AuthError: class AuthError extends Error {},
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (mockedSessionUser.id ? { user: mockedSessionUser } : null)),
  signIn: vi.fn(async () => undefined),
  signOut: vi.fn(async () => undefined),
}));
vi.mock("@/lib/request-origin", () => ({
  getOrigin: vi.fn(async () => "http://localhost:3000"),
}));

import { computeGstinCheckDigit } from "@/lib/gstin";
import { issueOtpChallenge, verifyOtpChallenge } from "@/lib/otp";
import {
  confirmVerificationOtpAction,
  requestPasswordResetAction,
  resetPasswordAction,
  sendVerificationOtpAction,
} from "@/lib/actions/auth-actions";
import {
  generateOnboardingPoliciesAction,
  loadSampleProductsAction,
  publishStoreAction,
  removeSampleProductsAction,
  saveOnboardingBusinessAction,
  saveOnboardingShippingAction,
} from "@/lib/actions/onboarding-actions";

describe("Phase 4 Auth v2 & Onboarding Wizard (Integration)", () => {
  const suffix = `p4_${Date.now()}`;
  let userId: string;
  let storeId: string;
  const userEmail = `p4_${suffix}@test.local`;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const passwordHash = await bcrypt.hash("OldPassword1!", 10);
    const user = await prisma.user.create({
      data: { email: userEmail, name: "Phase4 Merchant", passwordHash },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P4 Store ${suffix}`,
        subdomain: `p4-${suffix}`,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "DRAFT",
      },
    });
    storeId = store.id;

    await prisma.storeMember.create({
      data: { storeId, userId, role: "OWNER", isActive: true },
    });
    await prisma.storeProfile.create({
      data: { storeId, onboardingStep: 1 },
    });
    const growthPlan = await prisma.plan.findFirstOrThrow({ where: { key: "growth" } });
    await prisma.subscription.create({
      data: { storeId, planId: growthPlan.id, status: "ACTIVE", provider: "MOCK" },
    });
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.policyPage.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.storeProfile.deleteMany({ where: { storeId } });
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.storeMember.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.otpChallenge.deleteMany({ where: { target: userEmail } });
      await prisma.passwordResetToken.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("rate-limits OTP issuance after 3 sends in 10 minutes (NEG-02)", async () => {
    const target = `rl_${suffix}@test.local`;
    const r1 = await issueOtpChallenge({ target, purpose: "MERCHANT_VERIFY" });
    const r2 = await issueOtpChallenge({ target, purpose: "MERCHANT_VERIFY" });
    const r3 = await issueOtpChallenge({ target, purpose: "MERCHANT_VERIFY" });
    const r4 = await issueOtpChallenge({ target, purpose: "MERCHANT_VERIFY" });

    expect(r1.ok && r2.ok && r3.ok).toBe(true);
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.error).toMatch(/too many/i);

    await prisma.otpChallenge.deleteMany({ where: { target } });
  });

  it("blocks store Go-Live until owner verifies email/phone and has >= 1 active product", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = userEmail;
    mockedSessionUser.sessionVersion = 1;

    // 1. Attempt publish before verify & before products
    const earlyPublish = await publishStoreAction(storeId, { error: null, success: null });
    expect(earlyPublish.error).toMatch(/Verify your email|Add at least 1 active product/i);

    // 2. Verify email via OTP challenge
    const sendFd = new FormData();
    sendFd.set("channel", "email");
    const sent = await sendVerificationOtpAction({ error: null, sentTo: null, devCode: null }, sendFd);
    expect(sent.error).toBeNull();
    expect(sent.devCode).toMatch(/^\d{6}$/);

    // Wrong OTP attempt first
    const badCheck = await verifyOtpChallenge({
      target: userEmail,
      purpose: "MERCHANT_VERIFY",
      code: sent.devCode === "000000" ? "111111" : "000000",
    });
    expect(badCheck.ok).toBe(false);

    // Correct OTP verifies user
    const confirmFd = new FormData();
    confirmFd.set("channel", "email");
    confirmFd.set("code", sent.devCode!);
    const confirmed = await confirmVerificationOtpAction({ error: null }, confirmFd);
    expect(confirmed.error).toBeNull();

    const verifiedUser = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(verifiedUser.emailVerified).not.toBeNull();

    // Still blocked because 0 products exist
    const noProdPublish = await publishStoreAction(storeId, { error: null, success: null });
    expect(noProdPublish.error).toMatch(/1 active product/i);
  });

  it(
    "completes onboarding business GSTIN, sample products, policies, shipping, and Go-Live",
    async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = userEmail;
    mockedSessionUser.sessionVersion = 1;

    const gstinPrefix = "27AAACP1234A1Z";
    const gstin = `${gstinPrefix}${computeGstinCheckDigit(gstinPrefix)}`;

    const bizFd = new FormData();
    bizFd.set("storeName", `Brand ${suffix}`);
    bizFd.set("businessLegalName", "Brand Pvt Ltd");
    bizFd.set("businessCategory", "Food & Beverage");
    bizFd.set("gstin", gstin);
    bizFd.set("city", "Pune");
    bizFd.set("pincode", "411001");
    const bizRes = await saveOnboardingBusinessAction(storeId, { error: null, success: null }, bizFd);
    expect(bizRes.error).toBeNull();

    // Load 3 sample products, verify count, then remove and reload
    const loadRes = await loadSampleProductsAction(storeId);
    expect(loadRes.error).toBeNull();
    expect(await prisma.product.count({ where: { storeId, isSample: true } })).toBe(3);

    await removeSampleProductsAction(storeId);
    expect(await prisma.product.count({ where: { storeId, isSample: true } })).toBe(0);

    await loadSampleProductsAction(storeId);

    // Policies & shipping
    const polFd = new FormData();
    polFd.set("supportEmail", `help_${suffix}@test.local`);
    polFd.set("supportPhone", "9876543210");
    polFd.set("whatsappNumber", "9876543210");
    const polRes = await generateOnboardingPoliciesAction(storeId, { error: null, success: null }, polFd);
    expect(polRes.error).toBeNull();
    expect(await prisma.policyPage.count({ where: { storeId, isPublished: true } })).toBe(5);

    const shipFd = new FormData();
    shipFd.set("originPincode", "411001");
    shipFd.set("flatRateRupees", "49");
    shipFd.set("freeAboveRupees", "999");
    const shipRes = await saveOnboardingShippingAction(storeId, { error: null, success: null }, shipFd);
    expect(shipRes.error).toBeNull();

    // Publish store -> becomes ACTIVE
    const pubRes = await publishStoreAction(storeId, { error: null, success: null });
    expect(pubRes.error).toBeNull();
    const publishedStore = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect(publishedStore.status).toBe("ACTIVE");
  },
  30_000
  );

  it("resets password once, increments sessionVersion, and rejects replay of consumed token", async () => {
    const reqFd = new FormData();
    reqFd.set("email", userEmail);
    const reqRes = await requestPasswordResetAction({ error: null, submitted: false, devResetUrl: null }, reqFd);
    expect(reqRes.submitted).toBe(true);
    expect(reqRes.devResetUrl).toContain("/reset-password?token=");
    const rawToken = reqRes.devResetUrl!.split("token=")[1];

    const resetFd = new FormData();
    resetFd.set("token", rawToken);
    resetFd.set("password", "NewStrongPass99!");
    resetFd.set("confirmPassword", "NewStrongPass99!");

    await expect(resetPasswordAction({ error: null }, resetFd)).rejects.toThrow("NEXT_REDIRECT:/login?reset=1");

    const updatedUser = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(updatedUser.sessionVersion).toBe(2);
    expect(await bcrypt.compare("NewStrongPass99!", updatedUser.passwordHash!)).toBe(true);

    // Reusing the same token must fail
    const replayRes = await resetPasswordAction({ error: null }, resetFd);
    expect(replayRes.error).toMatch(/invalid|expired|used/i);
  });
});
