"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  confirmVerificationOtpAction,
  sendVerificationOtpAction,
  type OtpSendState,
} from "@/lib/actions/auth-actions";
import {
  confirmPoliciesAction,
  generateOnboardingPoliciesAction,
  loadSampleProductsAction,
  publishStoreAction,
  removeSampleProductsAction,
  saveOnboardingBrandAction,
  type OnboardingActionState,
} from "@/lib/actions/onboarding-actions";
import type { StoreReadiness } from "@/lib/onboarding";
import type { StoreTheme } from "@/lib/theme";
import { previewPath } from "@/lib/preview";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { LaunchChecklist } from "@/components/dashboard/launch-checklist";
import { SellerDetailsForm, type SellerDetails } from "@/components/dashboard/seller-details-form";
import { StoreShippingForm } from "@/components/dashboard/store-shipping-form";

const STEP_LABELS = [
  "1. Business & Verify",
  "2. Brand",
  "3. Products",
  "4. Payments",
  "5. Policies",
  "6. Shipping",
  "7. Plan",
  "8. Launch",
];

const initialActionState: OnboardingActionState = { error: null, success: null };
const initialOtpSend: OtpSendState = { error: null, sentTo: null, devCode: null };

export function OnboardingWizard({
  storeId,
  storeName,
  liveUrl,
  smsEnabled,
  storeStatus,
  productCardStyle,
  currentTemplateId,
  templates = [],
  theme,
  subscriptionStatus,
  subscriptionPlanName,
  isOwner,
  ownerEmail,
  ownerPhone,
  emailVerified,
  phoneVerified,
  seller,
  paymentMethods,
  shipping,
  activeProductCount,
  sampleProductCount,
  policies,
  readiness,
  initialStep,
}: {
  storeId: string;
  /** Phone codes need an SMS provider. */
  smsEnabled: boolean;
  storeName: string;
  /** Public address, built on the server where the store domain is known. */
  liveUrl: string;
  storeStatus: string;
  productCardStyle: string;
  currentTemplateId?: string;
  templates?: { id: string; key: string; name: string; description: string }[];
  theme: StoreTheme;
  subscriptionStatus: string | null;
  subscriptionPlanName: string | null;
  isOwner: boolean;
  ownerEmail: string;
  ownerPhone: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  seller: SellerDetails;
  /** What a shopper could pay with today. */
  paymentMethods: { label: string; description: string }[];
  shipping: { flatShippingInPaise: number; freeShippingThresholdInPaise: number };
  activeProductCount: number;
  sampleProductCount: number;
  policies: { slug: string; title: string }[];
  readiness: StoreReadiness;
  initialStep: number;
}) {
  const [step, setStep] = useState(initialStep);
  const [logoUrl, setLogoUrl] = useState(theme.logoUrl ?? "");
  const [primaryColor, setPrimaryColor] = useState(theme.primaryColor || "#0a0a0a");
  const [secondaryColor, setSecondaryColor] = useState(theme.secondaryColor || "#52525b");
  const [heroHeadline, setHeroHeadline] = useState(theme.heroHeadline || storeName);
  const [heroSubtext, setHeroSubtext] = useState(theme.heroSubtext || "Curated products delivered across India.");
  const [cardStyle, setCardStyle] = useState(productCardStyle);
  const [templateId, setTemplateId] = useState(currentTemplateId ?? templates[0]?.id ?? "");
  const selectedTemplateKey = templates.find((t) => t.id === templateId)?.key ?? "minimal";
  const isDarkPreview = selectedTemplateKey === "bold" || selectedTemplateKey === "electronics";
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sampleMsg, setSampleMsg] = useState<string | null>(null);
  const [pendingSamples, startSamples] = useTransition();

  const [brandState, brandAction, savingBrand] = useActionState(
    saveOnboardingBrandAction.bind(null, storeId),
    initialActionState
  );
  const [policyMsg, setPolicyMsg] = useState<{ error: string | null; success: string | null } | null>(null);
  const [savingPolicies, startPolicies] = useTransition();
  const [readPolicies, setReadPolicies] = useState(false);
  const policiesDone = readiness.checks.some((c) => c.id === "policies" && c.passed);
  const [pubState, pubAction, publishing] = useActionState(
    publishStoreAction.bind(null, storeId),
    initialActionState
  );

  const [otpSendState, otpSendAction, sendingOtp] = useActionState(sendVerificationOtpAction, initialOtpSend);
  const [otpConfirmState, otpConfirmAction, confirmingOtp] = useActionState(confirmVerificationOtpAction, {
    error: null,
  });

  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(
    `Check out ${storeName} online at ${liveUrl}`
  )}`;

  async function handleLogoUpload(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.set("storeId", storeId);
      fd.set("file", file);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setUploadError(data.error ?? "Upload failed.");
      } else {
        setLogoUrl(data.url);
      }
    } catch {
      setUploadError("Upload failed.");
    } finally {
      setUploadingLogo(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-extrabold text-neutral-900">Store setup wizard</h1>
            <StatusBadge status={storeStatus} />
          </div>
          <p className="mt-1 text-sm text-neutral-500">
            Readiness: <span className="font-semibold text-neutral-900">{readiness.score}%</span> · Target launch in
            under 30 minutes
          </p>
        </div>
        <Link href={previewPath(storeId)} target="_blank" className="text-sm font-semibold text-brand-700 underline">
          Preview storefront →
        </Link>
      </div>

      {/* 8-Step Stepper */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {STEP_LABELS.map((label, idx) => {
          const stepNum = idx + 1;
          const active = step === stepNum;
          return (
            <button
              key={label}
              type="button"
              onClick={() => setStep(stepNum)}
              className={clsx(
                "shrink-0 rounded-xl px-3 py-2 text-xs font-semibold transition-colors",
                active
                  ? "bg-brand-600 text-white shadow-xs"
                  : "border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Step 1: Account Verification & Business Info */}
      {step === 1 && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-neutral-900">Account verification</h2>
              <span
                className={clsx(
                  "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                  emailVerified || phoneVerified
                    ? "bg-neutral-100 text-neutral-900"
                    : "bg-neutral-100 text-neutral-900"
                )}
              >
                {emailVerified || phoneVerified ? "Verified" : "Verification required to go live"}
              </span>
            </div>

            {!(emailVerified || phoneVerified) && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <form action={otpSendAction} className="space-y-2 rounded-xl border border-neutral-200 p-4">
                  <input type="hidden" name="channel" value="email" />
                  <p className="text-xs font-semibold text-neutral-700">Verify email ({ownerEmail})</p>
                  {otpSendState.error && <p className="text-xs text-neutral-900">{otpSendState.error}</p>}
                  <Button type="submit" variant="secondary" disabled={sendingOtp}>
                    {sendingOtp ? "Sending..." : "Send email OTP"}
                  </Button>
                </form>

                {otpSendState.sentTo && (
                  <form action={otpConfirmAction} className="space-y-2 rounded-xl border border-neutral-300 bg-neutral-50 p-4">
                    <input type="hidden" name="channel" value={otpSendState.sentTo.startsWith("+") ? "phone" : "email"} />
                    <input type="hidden" name="phone" value={otpSendState.sentTo} />
                    <p className="text-xs font-semibold text-neutral-900">
                      Enter 6-digit OTP sent to {otpSendState.sentTo}
                    </p>
                    {otpSendState.devCode && (
                      <p className="font-mono text-xs text-neutral-900">Dev OTP: {otpSendState.devCode}</p>
                    )}
                    <div className="flex gap-2">
                      <Input name="code" placeholder="123456" maxLength={6} required />
                      <Button type="submit" disabled={confirmingOtp}>
                        Verify
                      </Button>
                    </div>
                    {otpConfirmState.error && <p className="text-xs text-neutral-900">{otpConfirmState.error}</p>}
                  </form>
                )}

                {smsEnabled && !otpSendState.sentTo && (
                  <form action={otpSendAction} className="space-y-2 rounded-xl border border-neutral-200 p-4">
                    <input type="hidden" name="channel" value="phone" />
                    <Label htmlFor="verify-phone">Or verify Indian mobile (+91)</Label>
                    <div className="flex gap-2">
                      <Input id="verify-phone" name="phone" defaultValue={ownerPhone} placeholder="9876543210" required />
                      <Button type="submit" variant="secondary" disabled={sendingOtp}>
                        Send OTP
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
            <h2 className="mb-4 text-base font-bold text-neutral-900">Store details</h2>
            <SellerDetailsForm storeId={storeId} values={seller} next={<Button type="button" variant="secondary" onClick={() => setStep(2)}>Next: Brand →</Button>} />
          </div>
        </div>
      )}

      {/* Step 2: Brand & Storefront */}
      {step === 2 && (
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          <form action={brandAction} className="space-y-4 rounded-xl border border-neutral-200 bg-white p-6">
            <h2 className="text-base font-medium text-neutral-950">Brand identity &amp; storefront look</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <Label htmlFor="primaryColor">Primary brand color</Label>
                  <span className="font-mono text-[11px] uppercase text-neutral-500">{primaryColor}</span>
                </div>
                <Input
                  id="primaryColor"
                  name="primaryColor"
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <Label htmlFor="secondaryColor">Secondary color</Label>
                  <span className="font-mono text-[11px] uppercase text-neutral-500">{secondaryColor}</span>
                </div>
                <Input
                  id="secondaryColor"
                  name="secondaryColor"
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="logoUrl">Brand logo URL (or upload image)</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="logoUrl"
                  name="logoUrl"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://..."
                />
                <label className="inline-flex cursor-pointer items-center rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-900 hover:border-black">
                  {uploadingLogo ? "Uploading..." : "Upload logo"}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
              {uploadError && <p className="mt-1 text-xs text-neutral-900">{uploadError}</p>}
            </div>

            <div>
              <Label htmlFor="heroHeadline">Hero headline</Label>
              <Input
                id="heroHeadline"
                name="heroHeadline"
                value={heroHeadline}
                onChange={(e) => setHeroHeadline(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="heroSubtext">Hero subtext</Label>
              <Input
                id="heroSubtext"
                name="heroSubtext"
                value={heroSubtext}
                onChange={(e) => setHeroSubtext(e.target.value)}
                required
              />
            </div>
            {templates.length > 0 && (
              <div>
                <Label htmlFor="templateId">Storefront template</Label>
                <Select
                  id="templateId"
                  name="templateId"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} — {t.description}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div>
              <Label htmlFor="productCardStyle">Product card layout</Label>
              <Select
                id="productCardStyle"
                name="productCardStyle"
                value={cardStyle}
                onChange={(e) => setCardStyle(e.target.value)}
              >
                <option value="MINIMAL">Minimal</option>
                <option value="IMAGE_FOCUSED">Image Focused</option>
                <option value="QUICK_ADD">Quick Add</option>
                <option value="DETAILED">Detailed</option>
              </Select>
            </div>

            {brandState.error && <p className="text-sm text-neutral-900">{brandState.error}</p>}
            {brandState.success && <p className="text-sm text-neutral-900">{brandState.success}</p>}

            <div className="flex items-center justify-between pt-2">
              <Button type="submit" disabled={savingBrand}>
                {savingBrand ? "Saving..." : "Save brand"}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setStep(3)}>
                Next: Products →
              </Button>
            </div>
          </form>

          {/* Live Side-by-Side Storefront Preview */}
          <div className={clsx("sticky top-24 overflow-hidden rounded-xl border", isDarkPreview ? "border-neutral-800 bg-neutral-950 text-white" : "border-neutral-200 bg-white text-neutral-950")}>
            <div className={clsx("flex items-center justify-between border-b px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider", isDarkPreview ? "border-neutral-800 bg-neutral-900 text-neutral-400" : "border-neutral-200 bg-neutral-50 text-neutral-500")}>
              <span>Live Preview ({selectedTemplateKey})</span>
              <span className="font-mono lowercase opacity-75">{liveUrl.replace(/^https?:\/\//, "")}</span>
            </div>
            <div className="p-4">
              <div className={clsx("flex items-center justify-between border-b pb-3", isDarkPreview ? "border-neutral-800" : "border-neutral-100")}>
                <div className="flex items-center gap-2">
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoUrl} alt={`${storeName} logo`} className="h-7 w-7 rounded object-cover" />
                  ) : (
                    <span
                      className="flex h-7 w-7 items-center justify-center rounded text-xs font-semibold text-white"
                      style={{ backgroundColor: primaryColor }}
                    >
                      {storeName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="text-sm font-medium">{storeName}</span>
                </div>
                <span className="text-[11px] opacity-60">Cart (0)</span>
              </div>

              <div
                className="mt-3 rounded-lg p-5 text-white"
                style={{ backgroundColor: primaryColor }}
              >
                <p className="text-base font-medium leading-snug">{heroHeadline || storeName}</p>
                <p className="mt-1 text-xs opacity-90">{heroSubtext || "Your store tagline appears here."}</p>
                <span
                  className="mt-3 inline-block rounded px-3 py-1 text-[11px] font-medium text-white"
                  style={{ backgroundColor: secondaryColor }}
                >
                  Shop now
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {["Featured Item", "Best Seller"].map((title, idx) => (
                  <div key={title} className="rounded-lg border border-neutral-200 p-2.5">
                    <div className="h-16 rounded bg-neutral-100" />
                    <p className="mt-2 text-xs font-medium text-neutral-900">{title}</p>
                    <p className="font-mono text-[11px] text-neutral-500">₹{idx === 0 ? "899" : "1,499"}</p>
                    {cardStyle === "QUICK_ADD" && (
                      <span
                        className="mt-2 block rounded py-1 text-center text-[10px] font-medium text-white"
                        style={{ backgroundColor: primaryColor }}
                      >
                        Add to cart
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Products & Sample Catalog */}
      {step === 3 && (
        <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="text-base font-bold text-neutral-900">Populate your catalog</h2>
          <p className="text-sm text-neutral-600">
            Active products right now: <span className="font-bold text-neutral-900">{activeProductCount}</span> (
            {sampleProductCount} sample)
          </p>

          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              disabled={pendingSamples}
              onClick={() =>
                startSamples(async () => {
                  const res = await loadSampleProductsAction(storeId);
                  setSampleMsg(res.error ?? res.success);
                })
              }
            >
              {pendingSamples ? "Working..." : "Load 3 sample products"}
            </Button>

            {sampleProductCount > 0 && (
              <Button
                type="button"
                variant="secondary"
                disabled={pendingSamples}
                onClick={() =>
                  startSamples(async () => {
                    const res = await removeSampleProductsAction(storeId);
                    setSampleMsg(res.error ?? res.success);
                  })
                }
              >
                Remove sample products
              </Button>
            )}

            <Link href={`/dashboard/stores/${storeId}/products/new`}>
              <Button type="button" variant="ghost">
                + Add custom product
              </Button>
            </Link>
          </div>

          {sampleMsg && <p className="text-sm text-neutral-900">{sampleMsg}</p>}

          <div className="flex justify-end pt-2">
            <Button type="button" variant="secondary" onClick={() => setStep(4)}>
              Next: Payments →
            </Button>
          </div>
        </div>
      )}

      {/* Step 4: Payments */}
      {step === 4 && (
        <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 text-sm shadow-lift">
          <h2 className="text-base font-bold text-neutral-900">How customers can pay</h2>
          {paymentMethods.length === 0 ? <p>Nobody can pay yet. Switch on cash on delivery or connect Razorpay or PhonePe.</p> : (
            <ul className="space-y-2">{paymentMethods.map((m) => <li key={m.label} className="rounded-xl border border-neutral-200 p-4"><strong className="block">{m.label}</strong><span className="text-xs text-neutral-600">{m.description}</span></li>)}</ul>
          )}
          {!isOwner && <p className="text-neutral-600">Only the owner can change payment methods.</p>}
          <div className="flex items-center justify-between pt-2">
            {isOwner ? <Link href={`/dashboard/stores/${storeId}/integrations`} className="font-semibold underline">Set up payments</Link> : <span />}
            <Button type="button" variant="secondary" onClick={() => setStep(5)}>Next: Policies →</Button>
          </div>
        </div>
      )}

      {/* Step 5: Policies */}
      {step === 5 && (
        <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 text-sm shadow-lift">
          <h2 className="text-base font-bold text-neutral-900">Policies</h2>
          <p className="text-neutral-600">We write five standard texts from your store details, return days and delivery charge. They are a starting point, not legal advice.</p>
          {policies.length > 0 && (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
              <p className="mb-2.5 text-xs font-medium text-neutral-600">Published store policies ({policies.length})</p>
              <div className="flex flex-wrap gap-2">
                {policies.map((p) => <Link key={p.slug} href={previewPath(storeId, `/policies/${p.slug}`)} target="_blank" className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium hover:border-black">{p.title}</Link>)}
              </div>
              <Link href={`/dashboard/stores/${storeId}/policies`} className="mt-3 inline-block text-xs underline">Change the texts</Link>
            </div>
          )}
          <Button type="button" disabled={savingPolicies} variant={policies.length >= 5 ? "ghost" : "primary"} onClick={() => startPolicies(async () => setPolicyMsg(await generateOnboardingPoliciesAction(storeId)))}>{savingPolicies ? "Please wait..." : policies.length >= 5 ? "Write the standard texts again" : "Create my 5 policies"}</Button>
          {policies.length >= 5 && !policiesDone && (
            <div className="space-y-3 border-t border-neutral-200 pt-4">
              <label className="flex items-center gap-2"><input type="checkbox" checked={readPolicies} onChange={(e) => setReadPolicies(e.target.checked)} /> I have read the five policies and they are right for my store</label>
              <Button type="button" disabled={savingPolicies || !readPolicies} onClick={() => startPolicies(async () => setPolicyMsg(await confirmPoliciesAction(storeId)))}>Confirm policies</Button>
            </div>
          )}
          {policiesDone && <p>You have confirmed your policies.</p>}
          {policyMsg && <p role={policyMsg.error ? "alert" : "status"}>{policyMsg.error ?? policyMsg.success}</p>}
          <div className="flex justify-end"><Button type="button" variant="secondary" onClick={() => setStep(6)}>Next: Shipping →</Button></div>
        </div>
      )}

      {/* Step 6: Shipping */}
      {step === 6 && (
        <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 text-sm shadow-lift">
          <h2 className="text-base font-bold text-neutral-900">Delivery charge</h2>
          <p className="text-neutral-600">Shoppers pay this at checkout. More rules are in the <Link href={`/dashboard/stores/${storeId}/settings`} className="underline">settings</Link>. Save it once, also if it is right already.</p>
          <StoreShippingForm storeId={storeId} {...shipping} />
          <div className="flex justify-end"><Button type="button" variant="secondary" onClick={() => setStep(7)}>Next: Plan →</Button></div>
        </div>
      )}

      {/* Step 7: Subscription & Trial */}
      {step === 7 && (
        <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="text-base font-bold text-neutral-900">Shopit subscription plan</h2>
          <p className="text-sm text-neutral-600">
            Current plan:{" "}
            <span className="font-semibold text-neutral-900">
              {subscriptionPlanName ? `${subscriptionPlanName} (${subscriptionStatus})` : "14-day Trial / Free Setup"}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {isOwner && (
              <Link href={`/dashboard/stores/${storeId}/billing`}>
                <Button type="button" variant="secondary">
                  Choose / manage plan
                </Button>
              </Link>
            )}
            <Button type="button" onClick={() => setStep(8)}>
              Continue to Launch check →
            </Button>
          </div>
        </div>
      )}

      {/* Step 8: Readiness Check & Go Live */}
      {step === 8 && (
        <div className="space-y-6 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-neutral-900">Go-Live readiness ({readiness.score}%)</h2>
            <StatusBadge status={storeStatus} />
          </div>

          <LaunchChecklist storeId={storeId} readiness={readiness} />

          {pubState.error && <p className="text-sm text-neutral-900">{pubState.error}</p>}
          {pubState.success && (
            <div className="rounded-xl border border-neutral-300 bg-neutral-50 p-4 text-sm font-semibold text-neutral-900">
              {pubState.success}
            </div>
          )}

          {storeStatus !== "ACTIVE" ? (
            isOwner ? (
              <form action={pubAction}>
                <Button type="submit" disabled={publishing || !readiness.canGoLive} className="w-full py-3 text-base">
                  {publishing ? "Publishing store..." : "Go Live now 🚀"}
                </Button>
              </form>
            ) : (
              <p className="text-sm text-neutral-500">Ask the store owner to publish once ready.</p>
            )
          ) : (
            <div className="space-y-3 rounded-xl border border-neutral-300 bg-neutral-50/70 p-4">
              <p className="font-bold text-neutral-900">Your store is LIVE!</p>
              <p className="text-sm text-neutral-900">
                Storefront URL:{" "}
                <a href={liveUrl} target="_blank" rel="noreferrer" className="font-mono font-semibold underline">
                  {liveUrl}
                </a>
              </p>
              <div className="flex flex-wrap gap-3">
                <a
                  href={whatsappShareHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center rounded-lg bg-black px-4 py-2 text-xs font-bold text-white hover:bg-black"
                >
                  Share on WhatsApp
                </a>
                <Link
                  href={liveUrl}
                  target="_blank"
                  className="inline-flex items-center rounded-lg border border-neutral-300 bg-white px-4 py-2 text-xs font-bold text-neutral-900 hover:bg-neutral-50"
                >
                  Open live store
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
