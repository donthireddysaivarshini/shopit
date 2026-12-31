import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { starterKitFor } from "@/lib/starter/kits";
import { prisma } from "@/lib/db";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "Phase4 Merchant",
  sessionVersion: 1,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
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
  confirmPoliciesAction,
  generateOnboardingPoliciesAction,
  loadSampleProductsAction,
  publishStoreAction,
  unpublishStoreAction,
  removeSampleProductsAction,
} from "@/lib/actions/onboarding-actions";
import { updateStorePreferencesAction, updateStoreProfileAction, updateStoreShippingSettingsAction } from "@/lib/actions/store-actions";
import { loadSellerTax } from "@/lib/checkout/quote";
import { loadReadiness } from "@/lib/launch";
import { storeMetadata } from "@/lib/storefront-seo";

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

  it("nobody goes live without a verified address and something to sell", async () => {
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

    const details = (over: Record<string, string> = {}) => {
      const fd = new FormData();
      const values = {
        storeName: `Brand ${suffix}`, businessCategory: "Food & Beverage", businessLegalName: "Brand Pvt Ltd", addressLine: "4 Hill Road", city: "Pune", pincode: "411001", stateCode: "27", gstRegistered: "yes", gstin,
        supportEmail: `help_${suffix}@test.local`, supportPhone: "9876543210", grievanceOfficerName: "Asha Rao", grievanceOfficerContact: "asha@brand.example", ...over,
      };
      for (const [k, v] of Object.entries(values)) fd.set(k, v);
      return updateStoreProfileAction(storeId, { error: null }, fd);
    };
    expect((await details({ stateCode: "29" })).error).toMatch(/belongs to Maharashtra/);
    expect((await details({ gstin: "" })).error).toMatch(/Enter your GST number/);
    expect((await details({ pincode: "4110" })).error).toMatch(/pincode/);
    expect((await details()).error).toBeNull();
    // Invoices, checkout and the shop read the same number, also after it is taken away.
    const seller = () => Promise.all([prisma.storeProfile.findUniqueOrThrow({ where: { storeId } }), prisma.taxSettings.findUniqueOrThrow({ where: { storeId } }), loadSellerTax(storeId)]);
    expect(await seller()).toMatchObject([{ gstin, businessLegalName: "Brand Pvt Ltd", stateCode: "27" }, { gstin, legalName: "Brand Pvt Ltd", stateCode: "27" }, { chargesGst: true }]);
    await details({ gstRegistered: "no" });
    expect(await seller()).toMatchObject([{ gstin: null }, { gstin: null }, { chargesGst: false }]);

    const publish = () => publishStoreAction(storeId, { error: null, success: null });
    const open = async () => (await loadReadiness(storeId)).checks.filter((x) => x.requiredForLaunch && !x.passed).map((x) => x.id);

    // Samples are for looking at, not for selling.
    expect((await loadSampleProductsAction(storeId)).error).toBeNull();
    expect(await prisma.product.count({ where: { storeId, isSample: true } })).toBe(starterKitFor("food").products.length);
    expect(await open()).toEqual(["active_product", "no_samples", "payment_method", "policies", "shipping_setup"]);
    expect((await publish()).error).toMatch(new RegExp(`Remove the ${starterKitFor("food").products.length} sample`));
    await removeSampleProductsAction(storeId);
    expect(await prisma.product.count({ where: { storeId, isSample: true } })).toBe(0);
    const product = await prisma.product.create({ data: { storeId, name: "Coffee", slug: "coffee", description: "d", priceInPaise: 40000, inventory: 0 } });
    const photo = await prisma.mediaAsset.create({ data: { storeId, url: "/coffee.webp" } });
    await prisma.productMedia.create({ data: { storeId, productId: product.id, mediaId: photo.id, position: 0 } });
    expect(await open()).toContain("active_product");
    await prisma.product.update({ where: { id: product.id }, data: { inventory: 5 } });
    expect(await open()).toEqual(["payment_method", "policies", "shipping_setup"]);

    const cod = await prisma.merchantIntegration.create({ data: { storeId, provider: "COD", category: "PAYMENT", isEnabled: true } });
    expect((await confirmPoliciesAction(storeId)).error).toMatch(/all five/);
    expect((await generateOnboardingPoliciesAction(storeId)).error).toBeNull();
    expect(await prisma.policyPage.count({ where: { storeId, isPublished: true } })).toBe(5);
    expect(await open()).toEqual(["policies", "shipping_setup"]);
    expect((await confirmPoliciesAction(storeId)).error).toBeNull();
    const charge = new FormData();
    charge.set("flatShippingRupees", "49");
    charge.set("freeShippingThresholdRupees", "999");
    expect((await updateStoreShippingSettingsAction(storeId, { error: null }, charge)).error).toBeNull();
    // The charge the checkout uses, and the standard text that names it.
    expect(await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).toMatchObject({ flatShippingInPaise: 4900, freeShippingThresholdInPaise: 99900, status: "DRAFT" });
    const policy = async (slug: string) => (await prisma.policyPage.findUniqueOrThrow({ where: { storeId_slug: { storeId, slug } } })).contentMd;
    expect(await policy("shipping-policy")).toMatch(/49.*free from.*999/);
    expect(await policy("privacy-policy")).toContain("Grievance Contact: Asha Rao, asha@brand.example");

    expect(await open()).toEqual([]);
    await prisma.merchantIntegration.update({ where: { id: cod.id }, data: { isEnabled: false } });
    expect((await publish()).error).toMatch(/cash on delivery/);
    await prisma.merchantIntegration.update({ where: { id: cod.id }, data: { isEnabled: true } });
    expect((await publish()).error).toBeNull();
    const live = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect(live).toMatchObject({ status: "ACTIVE", publishedAt: expect.any(Date) });

    expect((await unpublishStoreAction(storeId)).error).toBeNull();
    expect((await unpublishStoreAction(storeId)).error).toMatch(/not live/);
    expect((await publish()).error).toBeNull();
    expect((await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).publishedAt).toEqual(live.publishedAt);

    // The search texts change nothing else, and are used by the shop.
    const seo = new FormData();
    seo.set("seoTitle", "Fresh coffee from Pune");
    seo.set("seoDescription", "Roasted each morning.");
    expect((await updateStorePreferencesAction(storeId, { error: null }, seo)).error).toBeNull();
    expect(await storeMetadata(live.subdomain)).toMatchObject({ title: { default: "Fresh coffee from Pune" }, description: "Roasted each morning." });
    expect(await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).toMatchObject({ maintenanceMode: false, status: "ACTIVE" });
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
