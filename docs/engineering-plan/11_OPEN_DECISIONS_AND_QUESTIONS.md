# 11 — Open Decisions, Missing Requirements & Business Approvals

Before starting implementation beyond Phase 1 security fixes, the following **business, product, legal, and infrastructure decisions** require explicit sign-off.

---

## 1. Business & Pricing Decisions (PRD Section 24.3 + Audit Findings)

| # | Decision Needed | Options / Context | Cost / Engineering Impact | Recommendation |
|---|---|---|---|---|
| **D1** | **Final Root Domain & Trademark Check** | PRD uses `.shopit.in` / `.shopit.app` interchangeably (`README.md` and `create-store-form.tsx` hardcode `.shopit.app`). | Root domain affects Caddy wildcard DNS-01 cert, `NEXT_PUBLIC_ROOT_DOMAIN`, email `From:` domain (`orders@...`), and store URLs. | Lock final root domain (e.g., `shopit.in`) before Phase 4 onboarding & Phase 9 Caddy DNS setup. |
| **D2** | **Final Subscription Plan Pricing, Limits & Trial Entitlements** | Seed currently has `basic` (₹499) & `pro` (₹1,499). PRD proposes `Starter` (₹499/mo, 100 products, 1 staff, 1 gateway + COD), `Growth` (₹999/mo, 1,000 products, 3 staff), `Pro` (₹1,999/mo, unlimited, 10 staff), 14-day Growth trial. | Determines seeded `Plan.entitlements` JSON and Razorpay Plan IDs in Phase 5. | Approve proposed Starter/Growth/Pro matrix with ₹4,990 / ₹9,990 / ₹19,990 yearly pricing. |
| **D3** | **Shopit Platform SMS / WhatsApp vs. Pure BYO** | Platform OTP SMS (`AUTH-01`, `SHO-01`) requires Shopit's own DLT entity & MSG91 credits (~₹0.15–₹0.25/SMS). Should small merchants also use a shared Shopit WhatsApp/SMS sender (reselling credits), or stay 100% BYO for store alerts? | Shared sender adds credit wallet/billing ledger complexity and TRAI/Meta compliance liability on Shopit. | **Phase 1: Platform pays ONLY for Auth/Shopper OTP SMS** (capped/monitored); transactional order SMS/WhatsApp stays **100% BYO**. Revisit shared credits in Phase 2. |
| **D4** | **Default GST Invoice Generation Trigger** | Generate invoice automatically on `CONFIRMED` (payment/COD placement) OR on `READY_TO_SHIP` / `SHIPPED`? | Generating on `CONFIRMED` means pre-shipment cancellations require issuing a `CreditNote` (`GST-06`); generating on `SHIPPED` avoids voiding/credit notes for quick cancellations but delays email invoice attachment (`GST-04`). | Default to **`ON_CONFIRMATION`** (with automatic `CreditNote` on cancel/refund) and allow merchant toggle in `TaxSettings` (`GST-02`). |
| **D5** | **Helpdesk Tool Choice (`ADM-10`)** | Built-in support ticket inbox inside Super-Admin vs. embedding Freshdesk/Zoho Desk/email link. | Built-in ticket inbox adds non-core UI/email-threading scope in Phase 18. | Use **internal `MerchantSupportNote` + Freshdesk/email link** in Phase 1; defer full ticketing inbox. |
| **D6** | **Shopit's Own GSTIN & Billing Invoice Details** | Needed for generating GST invoices to merchants on Shopit SaaS subscriptions (`BIL-08`). | Required before charging paying merchants via Razorpay Subscriptions. | Provide Shopit's legal entity name, registered state, GSTIN, and SAC code (`998314` / SaaS) before Phase 5. |

---

## 2. Technical & Architecture Decisions Requiring Sign-Off

| # | Choice | Options | Tradeoff & Cost Implication | Recommendation |
|---|---|---|---|---|
| **T1** | **Hosting Provider & Database Topology (Phase 1)** | **Option A:** Single Indian VPS (8 vCPU / 16 GB, ~₹3,000–₹4,500/mo) running Caddy + Next.js + BullMQ + Postgres + Redis.<br>**Option B:** VPS (app+worker+Redis) + Managed PostgreSQL (~₹6,000–₹8,500/mo). | Option A minimizes initial burn and keeps network latency `<1ms`; Option B eliminates manual PG WAL/PITR maintenance. | Start staging/early launch on **Option A** with automated encrypted B2 + WAL backups; migrate to **Option B** at ~250 active merchants. |
| **T2** | **Object Storage & CDN Provider** | Backblaze B2 + Cloudflare CDN (Bandwidth Alliance = zero egress via Cloudflare) vs. AWS S3 + CloudFront. | B2 + Cloudflare is significantly cheaper (~₹500/TB storage, ₹0 egress) than S3 + CloudFront for image-heavy storefronts. | **Backblaze B2 + Cloudflare CDN** (S3-compatible SDK `@aws-sdk/client-s3` so switching to S3/R2 later is config-only). |
| **T3** | **PDF Generation Engine** | `pdfkit` / `@react-pdf/renderer` (pure Node, fast, `< 300ms`, ~20 MB RAM) vs. Playwright/Chromium headless HTML-to-PDF (~300+ MB RAM per render). | Running headless Chromium on a 16 GB single VPS alongside Postgres + Redis + Next.js risks OOM under concurrent invoice/label bursts. | Use **`@react-pdf/renderer` or `pdfkit`** for GST Tax Invoices, Credit Notes, and Manifests; pass through courier-provided PDFs for shipping labels. |
| **T4** | **Variant Matrix Upper Bound** | Shopify allows 2,048 variants across 3 options; generating 2,048 rows synchronously on save is slow for SMB UIs. | Capping Phase 1 at **3 options and ≤ 250–500 variants per product** prevents browser/form freezes and oversized payloads. | Enforce **3 options, max 250 variants/product** in Phase 1 validation. |
| **T5** | **Storefront URL Strategy on Custom Domains & Dev Mode** | Clean root paths (`/products/slug`) in prod vs. current `/storefront/[subdomain]/products/slug` everywhere. | Keeping `/storefront/__customdomain__...` in links hurts SEO (`MAR-04`) and looks unprofessional on custom domains. | Refactor `storefrontUrl()` helper in Phase 8 so production custom domains & subdomains use clean `/` paths, while local `?store=` dev mode rewrites seamlessly. |
| **T6** | **Legacy PhonePe MVP Migration Path** | Keep `src/lib/phonepe/` v1 salt-key code for anything, or replace cleanly? | Official PhonePe docs confirm Standard Checkout v2 uses **OAuth 2.0 + Basic Auth webhooks**, and PRD specifies **Razorpay Subscriptions** for SaaS billing. | **Decommission** `src/lib/phonepe/` salt-key client and `scripts/run-subscription-executions.ts` completely during Phases 5 & 11; replace with `BillingProvider` (Razorpay) and `PaymentProvider` (`PhonePe v2 OAuth`). |

---

## 3. Unverified External Dependencies Requiring Live Sandbox Accounts Before Go-Live

The following external integrations cannot be verified end-to-end against live APIs until test/sandbox credentials are provisioned by the business:
1. **Razorpay Subscriptions** test/live keys (`BIL-02`) + webhook secret.
2. **PhonePe Business v2 OAuth** UAT `client_id`, `client_secret`, `client_version` (`PAY-01`).
3. **Cashfree PG v3** Sandbox `App ID` & `Secret Key` (`PAY-01`).
4. **Delhivery B2C** staging API token & registered warehouse name (`SHP-01`).
5. **Shiprocket** API user credentials (`SHP-01`).
6. **MSG91** DLT Entity ID, Sender ID, and approved OTP templates (`AUTH-01`, `SHO-01`).
7. **Amazon SES** production access (out of sandbox) for `shopit.in` (`NOT-01`).
8. **Meta WhatsApp Cloud API** test Business Account (`MSG-01`).

*(All local development and CI tests will run against full contract-matched `Mock` adapters until these credentials are available.)*
