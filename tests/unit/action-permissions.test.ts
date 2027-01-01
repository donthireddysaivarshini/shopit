import { readdirSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AC-STAFF-03 and API-05, 06: every action, called directly, asks for its permission before it touches
 * anything. The permission check is replaced by one that writes down the question and says no;
 * any use of the database before that is written down too. Which role holds which permission is
 * tested in rbac.test.ts.
 */
const seen = vi.hoisted(() => ({ permission: null as string | null, user: false, touched: [] as string[] }));
vi.mock("next-auth", () => ({ default: () => ({}), AuthError: class extends Error {}, CredentialsSignin: class extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => null, signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/dal", () => {
  class ForbiddenError extends Error {}
  const refuse = () => {
    seen.user = true;
    throw new Error("SIGN_IN");
  };
  return {
    ForbiddenError, requireUser: refuse,
    requireStorePermission: async (_storeId: string, permission: string) => {
      seen.permission ??= permission;
      throw new ForbiddenError("no");
    },
  };
});
vi.mock("@/lib/admin-auth", async (real) => ({
  ...(await real<object>()), clearAdminSessionCookie: vi.fn(), setAdminSessionCookie: vi.fn(), readEnrolment: async () => null,
  requireAdmin: () => {
    seen.user = true;
    throw new Error("SIGN_IN");
  },
}));
vi.mock("@/lib/db", () => ({ prisma: new Proxy({}, { get: (_, table) => {
  if (seen.permission === null && !seen.user) seen.touched.push(String(table));
  const nothing = () => Promise.reject(new Error("no database here"));
  return new Proxy(nothing, { get: () => nothing });
} }) }));

/** Merchant actions: the first argument is the store. */
const MERCHANT: Record<string, string> = {
  BILLING_MANAGE: "subscribeToPlan cancelSubscription publishStore unpublishStore",
  CATALOG_WRITE:
    "importProductsCsv startProductImport createCategory updateCategory reorderCategories deleteCategory createCollection updateCollection setCollectionProducts deleteCollection createCustomFieldDefinition deleteCustomFieldDefinition addSpecSet toggleHighlight saveChoiceGroup deleteChoiceGroup setOptionAvailable setDishSoldOut adjustStock updateMediaAsset deleteMediaAsset loadSampleProducts removeSampleProducts saveStoreOptionPreset deleteStoreOptionPreset createProduct updateProduct deleteProduct duplicateProduct restoreProduct bulkUpdateProducts moderateReview replyToReview setReviewFeatured removeReviewPhoto createSizeChart updateSizeChart deleteSizeChart",
  CUSTOMERS_WRITE: "updateCustomer",
  DASHBOARD_VIEW: "searchDashboard",
  DISCOUNTS_WRITE: "saveDiscount toggleDiscountActive deleteDiscount",
  DOMAINS_WRITE: "setCustomDomain verifyDomainById setPrimaryDomain removeDomainById",
  INTEGRATIONS_WRITE: "savePaymentIntegration setPaymentMethodEnabled testPaymentIntegration setDefaultIntegration disconnectIntegration saveShippingIntegration testShippingIntegration saveAnalyticsIntegration saveProductFeed saveGoogleSignIn saveGoogleKeys removeGoogleKeys",
  ORDERS_CANCEL_REFUND: "answerProblemReport processOrderRefund cancelOrder refundReturn updateReturnRequest collectReturn resolveExchange",
  ORDERS_READ: "refreshShipmentTracking",
  ORDERS_FULFILL:
    "changeOrderStatus pauseOrders kitchenStep recordPayment resendNotification confirmOrder bulkConfirmOrders issueInvoice addOrderNote editOrderContact createManualOrder createOrderShipment updateShipmentStatus editParcelTracking markCodRemitted",
  SETTINGS_WRITE:
    "saveOrdering updateCheckoutSettings updateAfterSaleSettings addShippingRule deleteShippingRule updateNotificationSetting updateSender saveNotificationTemplate resetNotificationTemplate previewNotification sendTestNotification generateOnboardingPolicies confirmPolicies updatePolicyPage updateReviewSettings updateStoreProfile updateStoreCustomFields updateStoreShippingSettings updateStorePreferences updateTaxSettings updatePrivacySettings",
  STAFF_MANAGE: "inviteStaff revokeInvite updateStaffRole revokeStaff",
  STORE_DELETE: "anonymiseCustomer requestStoreDeletion cancelStoreDeletion",
  THEME_WRITE:
    "createMenu deleteMenu addMenuItem updateMenuItem deleteMenuItem reorderMenuItems upsertPage deletePage createPreviewLink revokePreviewLinks addThemeSection toggleThemeSection deleteThemeSection markMessageRead saveThemeDraft publishTheme discardThemeDraft saveThemeVersion restoreThemeVersion deleteThemeVersion changeStoreTemplate",
};
/** For any signed-in user, or for the Shopit team. */
const SIGNED_IN = "toggleStoreSuspension extendStoreTrial giveStorePlan sendOwnerReset addMerchantSupportNote startSupportView createPlatformAnnouncement setPlatformAnnouncementActive savePlan savePlanCoupon setTemplateEnabled retryWebhookEvent retryJob createAdminUser setAdminUserActive resetAdminTotp sendVerificationOtp confirmVerificationOtp changePassword requestEmailChange confirmEmailChange signOutEverywhere acceptInvite createStore".split(" ");
/** Open to visitors: signing in, and shopping. The store comes from the address, and each has its own checks and tests. */
const PUBLIC =
  "adminLogin confirmAdminTotp adminLogout endSupportView googleLogin login sendMobileLoginOtp loginWithOtp signup verifySignup resendSignupCode linkGoogle requestPasswordReset resetPassword logout addToCart setCartItemQuantity removeFromCart acknowledgeBag clearCart applyCoupon removeCoupon checkout quoteCheckout confirmRazorpayPayment retryOrderPayment simulatePhonePe simulateRazorpayBilling submitReview getRecentlyViewed subscribeNewsletter notifyMe getBag updateShopperProfile saveShopperAddress setDefaultShopperAddress deleteShopperAddress registerShopper requestShopperEmailCode requestShopperPasswordReset getShopperFlow resendShopperCode confirmShopperCode loginShopper resetShopperPassword changeShopperPassword logoutShopper logoutShopperEverywhere requestAccountDeletion deleteShopperAccount cancelMyOrder reportProblem requestOrderReturn buyAgain lookupOrder submitContactMessage toggleWishlist takePurchaseEvent".split(" ");

const files = readdirSync("src/lib/actions").filter((f) => f.endsWith(".ts"));
const actions = new Map<string, (...args: unknown[]) => unknown>();
for (const file of files) for (const [name, fn] of Object.entries((await import(`../../src/lib/actions/${file.replace(/\.ts$/, "")}.ts`)) as Record<string, unknown>)) if (typeof fn === "function") actions.set(name.replace(/Action$/, ""), fn as never);
const expected = Object.entries(MERCHANT).flatMap(([permission, names]) => names.split(" ").map((name) => [name, permission] as const));

describe("permissions of all actions", () => {
  beforeEach(() => Object.assign(seen, { permission: null, user: false, touched: [] }));

  it("knows every action; a new one has to be added here on purpose", () => {
    expect([...actions.keys()].sort()).toEqual([...expected.map(([n]) => n), ...SIGNED_IN, ...PUBLIC].sort());
  });

  it.each(expected)("%s asks for %s first", async (name, permission) => {
    const answer = await Promise.resolve(actions.get(name)!("store-1", "x", new FormData(), new FormData(), new FormData())).catch((e: Error) => e);
    expect(seen.touched).toEqual([]);
    expect(seen.permission).toBe(permission);
    if (!(answer instanceof Error) && !Array.isArray(answer)) expect(answer).not.toMatchObject({ ok: true });
  });

  it.each(SIGNED_IN)("%s needs somebody signed in", async (name) => {
    await Promise.resolve(actions.get(name)!("x", "x", new FormData())).catch(() => undefined);
    expect(seen).toMatchObject({ user: true, touched: [] });
  });
});
