export const BUSINESS_CATEGORIES = [
  "Apparel & Fashion",
  "Food & Beverage",
  "Electronics & Gadgets",
  "Beauty & Personal Care",
  "Home & Living",
  "Handicrafts & Artisans",
  "Health & Wellness",
  "General Retail",
] as const;

/** Samples that fit what the merchant sells; otherwise those of the template. */
export function sampleKitOf(category?: string | null): "fashion" | "food" | "electronics" | null {
  return category === "Apparel & Fashion" ? "fashion" : category === "Food & Beverage" ? "food" : category === "Electronics & Gadgets" ? "electronics" : null;
}

export type ReadinessCheck = {
  id: string;
  label: string;
  passed: boolean;
  requiredForLaunch: boolean;
  /** Step of the setup wizard where it can be done. */
  step: number;
  note?: string;
};

/** Read from the real records of the store by lib/launch.ts; nothing here is the merchant's own claim except what only they can confirm. */
export type LaunchFacts = {
  ownerVerified: boolean;
  planActive: boolean;
  /** On sale, with a price, a photo and stock, and not a sample. */
  readyProducts: number;
  sampleProducts: number;
  paymentMethods: number;
  onlyTestPayments: boolean;
  shippingConfirmed: boolean;
  publishedPolicies: number;
  policiesConfirmed: boolean;
  /** Names of the details that are still missing. */
  missingDetails: string[];
  gstAnswered: boolean;
  /** Null: the seller has no GST number, so nothing is asked. */
  productsWithoutGst: number | null;
  hasLogo: boolean;
  hasOwnDomain: boolean;
  hasOrder: boolean;
};

export type StoreReadiness = { score: number; canGoLive: boolean; checks: ReadinessCheck[] };

/** The one list: the overview and the wizard show it, and "Go live" enforces it (AC-ONB-02). */
export function computeStoreReadiness(f: LaunchFacts): StoreReadiness {
  const must = (id: string, step: number, passed: boolean, label: string, note?: string): ReadinessCheck => ({ id, label, passed, requiredForLaunch: true, step, note });
  const nice = (id: string, step: number, passed: boolean, label: string): ReadinessCheck => ({ id, label, passed, requiredForLaunch: false, step });
  const checks: ReadinessCheck[] = [
    must("verified_owner", 1, f.ownerVerified, "Verify your email address or mobile number"),
    must("seller_details", 1, f.missingDetails.length === 0, f.missingDetails.length === 0 ? "Seller details" : `Fill in your seller details: ${f.missingDetails.join(", ")}`),
    must("gst_answer", 1, f.gstAnswered, "Say if you have a GST number"),
    must("active_product", 3, f.readyProducts > 0, "Add at least 1 active product with a price, a photo and stock"),
    ...(f.sampleProducts > 0 ? [must("no_samples", 3, false, `Remove the ${f.sampleProducts} sample product(s)`)] : []),
    must("payment_method", 4, f.paymentMethods > 0, "Switch on cash on delivery or connect an online payment provider", f.paymentMethods > 0 && f.onlyTestPayments ? "Only test payments are possible now: no real money is collected." : undefined),
    must("policies", 5, f.publishedPolicies >= 5 && f.policiesConfirmed, f.publishedPolicies >= 5 ? "Read your 5 policies and confirm them" : "Create your 5 policies and confirm them"),
    must("shipping_setup", 6, f.shippingConfirmed, "Save your delivery charge"),
    must("plan", 7, f.planActive, "Have a running trial or plan"),
    nice("logo", 2, f.hasLogo, "Add your logo"),
    nice("second_product", 3, f.readyProducts > 1, "Add a second product"),
    ...(f.productsWithoutGst === null ? [] : [nice("gst_rates", 3, f.productsWithoutGst === 0, f.productsWithoutGst > 0 ? `Add HSN code and GST rate to ${f.productsWithoutGst} product(s); invoices need them` : "HSN code and GST rate of every product")]),
    nice("own_domain", 8, f.hasOwnDomain, "Connect your own domain"),
    nice("test_order", 8, f.hasOrder, "Place a test order after you go live"),
  ];
  return {
    checks, canGoLive: checks.every((c) => c.passed || !c.requiredForLaunch),
    score: Math.round((checks.filter((c) => c.passed).length / checks.length) * 100),
  };
}
