# Shopit — Project Architecture Audit

> **Scope:** Read-only architectural audit of the existing Shopit local MVP (`Shopit/Shopit/`) compared against the Shopit Phase 1 PRD v1.0.
> **Note for Django/PostgreSQL developers:** Throughout this document, Next.js 16 and Prisma 7 concepts are mapped to their closest Django/DRF equivalents where helpful.

---

## 1. High-Level Application Architecture

Shopit is currently a **single-deployment monolith** built on **Next.js 16.2.10 (App Router, React 19, TypeScript strict mode)** backed by **PostgreSQL** via **Prisma 7** (`@prisma/adapter-pg`).

One Next.js process serves three distinct surfaces:
1. **Platform Marketing Site:** `/` ([src/app/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/page.tsx)), `/login`, `/signup`
2. **Merchant Dashboard:** `/dashboard/**` ([src/app/dashboard/](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/page.tsx))
3. **Multi-Tenant Storefronts:** `/storefront/[subdomain]/**` ([src/app/storefront/[subdomain]/](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/page.tsx)), reached transparently via host-based rewrites in [src/proxy.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/proxy.ts).
4. **Dev Simulator:** `/dev/phonepe-mock` ([src/app/dev/phonepe-mock/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dev/phonepe-mock/page.tsx))

```mermaid
flowchart TD
    Browser["Browser / Webhook Caller"] --> Proxy["src/proxy.ts (Next.js 16 Middleware + Auth.js)"]
    Proxy -->|"Root Host (localhost / root domain)"| RootApp["Marketing (/), Auth (/login, /signup), Dashboard (/dashboard/*)"]
    Proxy -->|"*.ROOT_DOMAIN or Custom Domain"| Rewrite["Rewrite to /storefront/[subdomain]/*"]
    Proxy -->|"/api/* (excluded by matcher)"| API["Route Handlers (/api/auth/*, /api/webhooks/phonepe/*)"]
    RootApp --> ServerActions["Server Actions (src/lib/actions/*.ts)"]
    Rewrite --> ServerActions
    ServerActions --> DAL["src/lib/dal.ts (Auth & Ownership)"]
    DAL --> Prisma["Prisma 7 + @prisma/adapter-pg"]
    API --> Prisma
    ServerActions --> PhonePe["src/lib/phonepe/client.ts"]
    PhonePe -->|"Mock Mode"| MockPage["/dev/phonepe-mock"]
    PhonePe -->|"Live Mode"| PhonePeAPI["PhonePe PG API"]
    Prisma --> Postgres[("PostgreSQL")]
```

### Key Missing Architectural Layers (Required by PRD)
- **No Redis / BullMQ job queue:** No background worker process exists (`scripts/run-subscription-executions.ts` is a manual CLI script). Needed for notifications, abandoned carts, tracking sync, CSV imports, and payment reconciliation.
- **No Object Storage / CDN / Image Pipeline:** Product and logo images are plain URL text strings (`String[]`) entered manually by merchants; no S3/Backblaze B2 upload or `sharp` optimization exists.
- **No Reverse Proxy / On-Demand TLS Layer:** No Caddy configuration or internal domain-approval endpoint (`/api/internal/domain-allowed`) exists.
- **No PDF Engine:** No server-side PDF generation for GST invoices, credit notes, shipping labels, or manifests.
- **No Super-Admin Application/Surface:** No admin routes, models, or impersonation support exist.

---

## 2. Frontend Architecture

### Next.js App Router & React Server Components (RSC)
- **Django Mental Model:** In Next.js App Router, `.tsx` files in `src/app/` named `page.tsx` and `layout.tsx` are **React Server Components** by default. They execute only on the server (like Django class-based views + server templates combined), can query PostgreSQL directly via `prisma`, and stream rendered UI to the browser with zero client JS bundle overhead unless a component opts into `"use client"`.
- **Client Components (`"use client"`):** Used selectively for interactive forms, state, and charts:
  - Auth forms: [login-form.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/auth/login-form.tsx), [signup-form.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/auth/signup-form.tsx)
  - Dashboard forms & charts: `product-form.tsx`, `variant-editor.tsx`, `theme-form.tsx`, `domain-form.tsx`, `discount-form.tsx`, `revenue-chart.tsx` (Recharts)
  - Storefront widgets: `add-to-cart-form.tsx`, `cart-quantity-form.tsx`, `checkout-form.tsx`, `variant-selector.tsx`, `product-gallery.tsx`, `review-form.tsx`, `wishlist-button.tsx`, `quick-add.tsx`
- **Form Handling Pattern:** Most forms use React 19's `useActionState(serverAction, initialState)` paired with native HTML `FormData` (and occasional `useTransition` + `router.refresh()`). Note: `react-hook-form` and `@hookform/resolvers` are installed in `package.json`, **but are not actually used anywhere in `src/`**.

### Design System & Styling
- **Tailwind CSS 4** configured via CSS `@theme` blocks in [src/app/globals.css](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/globals.css) and helper class constants in [src/lib/design-tokens.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/design-tokens.ts).
- **UI Primitives:** Only `Button` ([src/components/ui/button.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/ui/button.tsx)) and `Input`/`Label` ([src/components/ui/input.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/ui/input.tsx)) exist. Complex UI primitives (selects, textareas, tables, drawers, modals, tabs, toasts, empty states, responsive mobile bottom nav) are written ad-hoc per page.
- **Per-Tenant Storefront Theming:** [src/lib/theme.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/theme.ts) parses `Store.theme` JSON via Zod (`themeSchema`) and injects CSS variables (`--store-primary`, `--store-secondary`, `--store-glow`, `--store-primary-soft`) on the wrapper `<div>` in [src/app/storefront/[subdomain]/layout.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/layout.tsx).

### Storefront Template & Card-Style Registries
- **Templates:** [src/lib/template-registry.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/template-registry.tsx) maps `Template.key` (`minimal`, `classic`, `bold`, `fashion`, `food`, `electronics`) to `{ Layout, Home, ProductDetail }` React components under `src/components/storefront/templates/*`.
- **Product Card Styles:** [src/lib/card-style-registry.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/card-style-registry.tsx) maps `Store.productCardStyle` (`MINIMAL`, `IMAGE_FOCUSED`, `QUICK_ADD`, `DETAILED`) independently of the chosen template.
- **Architectural observation:** All 6 `ProductDetail.tsx` components duplicate the same JSX structure (gallery + title + wishlist + ratings + `VariantSelector`/`AddToCartForm` + `renderRichText` + `ProductSpecs` + `ReviewList`/`ReviewForm` + `RelatedProducts`) with only minor Tailwind class differences.

---

## 3. Backend Architecture

### Server Actions vs. Route Handlers
- **Django Mental Model:** Instead of REST endpoints in Django REST Framework for every mutation, Shopit uses **Next.js Server Actions** (`"use server"` functions in `src/lib/actions/*.ts`). Next.js compiles each exported function into an internal POST RPC endpoint with built-in origin/CSRF checks, invoked directly by `<form action={...}>` or client transitions.
- **Existing Server Actions (`src/lib/actions/`):**
  - `auth-actions.ts`: `loginAction`, `signupAction`, `logoutAction`
  - `store-actions.ts`: `createStoreAction`, `updateThemeAction`, `updateStoreNameAction`, `updateProductCardStyleAction`, `updateStoreCustomFieldsAction`
  - `product-actions.ts`: `createProductAction`, `updateProductAction`, `deleteProductAction`
  - `category-actions.ts`: `createCategoryAction`, `deleteCategoryAction`
  - `custom-field-actions.ts`: `createCustomFieldDefinitionAction`, `deleteCustomFieldDefinitionAction`
  - `discount-actions.ts`: `createDiscountAction`, `toggleDiscountActiveAction`
  - `domain-actions.ts`: `setCustomDomainAction`, `verifyDomainAction`, `removeCustomDomainAction`
  - `order-actions.ts`: `updateOrderStatusAction`
  - `billing-actions.ts`: `subscribeToPlanAction`
  - `cart-actions.ts`, `wishlist-actions.ts`, `checkout-actions.ts`, `review-actions.ts`
  - `phonepe-mock-actions.ts`: `simulatePhonePeAction`
- **Existing HTTP Route Handlers (`src/app/api/`):**
  - `GET/POST /api/auth/[...nextauth]` — Auth.js v5 endpoints
  - `POST /api/webhooks/phonepe/order` — Storefront order payment webhook
  - `POST /api/webhooks/phonepe/subscription` — Merchant subscription webhook

### Data Access Layer (DAL) & Cache Revalidation
- **DAL:** [src/lib/dal.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/dal.ts) exposes `requireUser()` and `requireStoreOwnership(storeId)` (analogous to Django `@login_required` + object-level owner check).
- **Cache Revalidation:** Mutations call `revalidatePath(...)` to purge Next.js's server-side Router/Full Route Cache for affected paths. Note that `updateThemeAction` and `updateProductCardStyleAction` revalidate `/dashboard/stores/${storeId}/customize` **but do not revalidate `/storefront/...`** (storefront pages are dynamic per-request today because they read cookies via `CartLink`/`WishlistLink`, so they don't cache statically yet, but once ISR/caching is added per PRD NFRs, cross-surface invalidation will be mandatory).

### Cart & Wishlist Persistence
- Both are **stateless HTTP-only cookies** scoped per store (`shopit_cart_${storeId}` in [src/lib/cart.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/cart.ts) and `shopit_wishlist_${storeId}` in [src/lib/wishlist.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/wishlist.ts)). There is no server-side DB persistence, no shopper account sync, and no abandoned-cart tracking.

---

## 4. Database Architecture (Summary)

- **Prisma 7** configured in [prisma.config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/prisma.config.ts) with generated client output in `src/generated/prisma/` (outside `node_modules`) and `@prisma/adapter-pg` driver adapter instantiated as a global singleton in [src/lib/db.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/db.ts).
- **Django Mental Model:** Prisma replaces Django `models.py` + `makemigrations`/`migrate`. Unlike Django's `QuerySet`, Prisma queries return plain typed objects and require explicit `include` / `select` for joins.
- All monetary values are stored as **`Int` in paise** (INR minor unit, e.g., `49900` = ₹499).
- **Multi-tenancy strategy:** Shared schema / shared database with logical tenant isolation via `storeId` foreign keys on `Product`, `Category`, `CustomFieldDefinition`, `Discount`, `Order`, and `Subscription`. (`Review` and `ProductVariant` are scoped indirectly via `productId`; `OrderItem` via `orderId`; `Payment` via `orderId` or `subscriptionId`).

*(See [DATABASE_AUDIT.md](./DATABASE_AUDIT.md) for the complete model-by-model and migration risk analysis.)*

---

## 5. Authentication & Authorization Architecture

- **Library:** Auth.js v5 (`next-auth@5.0.0-beta.31`) + `@auth/prisma-adapter` in [src/lib/auth.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/auth.ts).
- **Session Strategy:** `strategy: "jwt"`. Even though `Account`, `Session`, and `VerificationToken` models exist in `schema.prisma`, Auth.js does **not** write DB sessions because `strategy: "jwt"` is active (the adapter is effectively unused for sessions while only `Credentials` provider is enabled).
- **Auth Provider:** Single `Credentials` provider verifying `email` + `passwordHash` (`bcryptjs`, cost factor 10). No OAuth (Google), no mobile OTP, no email verification flow, no password reset flow, no 2FA, no rate limiting or account lockout.
- **Two-Layer Gate:**
  1. **Optimistic Gate (`src/proxy.ts`):** Wraps `auth(...)` to check JWT cookie presence for `/dashboard/*` routes and redirects unauthenticated requests to `/login?callbackUrl=...`. Does not hit the DB.
  2. **Authoritative Gate (`src/lib/dal.ts`):** `requireUser()` checks `session?.user?.id` (redirects to `/login`); `requireStoreOwnership(storeId)` checks `store.ownerId === user.id` (calls `notFound()` on mismatch).
- **Gaps:**
  - Single-owner model (`Store.ownerId`) — no RBAC, no `StoreMember` roles (`OWNER`, `MANAGER`, `ORDER_STAFF`, `CATALOG_STAFF`).
  - No shopper authentication (`Customer` does not exist).
  - No Shopit super-admin authentication (`AdminUser` does not exist).
  - Because sessions are stateless JWTs without a `sessionVersion` or DB check, revoking a user or staff member cannot invalidate an active JWT before expiry.

---

## 6. Routing & Multi-Tenant Resolution

- **Next.js 16 `src/proxy.ts`:** Next.js 16 renamed `middleware.ts` to `proxy.ts`. It runs on Node/Edge before route matching (excluding `/api/*`, `_next/static`, `_next/image`, `favicon.ico`, and filenames containing `.`).
- **Host Resolution (`resolveSubdomain` in `src/proxy.ts`):**
  1. In non-production (`NODE_ENV !== "production"`), `?store=<slug>` overrides host resolution for local testing.
  2. Reserved hosts (`NEXT_PUBLIC_ROOT_DOMAIN`, `localhost`, `127.0.0.1`) return `null` (served as root marketing/dashboard app).
  3. Subdomains ending in `.${ROOT_DOMAIN}` (e.g., `demo.localhost:3000` or `demo.shopit.in`) extract the `<slug>`.
  4. Any other host (e.g., `www.mybrand.com`) returns `__customdomain__${hostname}`.
- **Rewrite Behavior:** For non-global paths (paths not starting with `/storefront/`, `/dashboard`, `/login`, `/signup`, `/dev/`), `proxy.ts` internally rewrites `/` or `/products/foo` to `/storefront/${subdomain}/...`.
- **Downstream Store Lookup ([src/lib/store-resolution.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/store-resolution.ts)):** `getStoreByParam(param)` uses React's per-request `cache()` to deduplicate DB reads between `layout.tsx` and `page.tsx`, querying `Store` by `subdomain` or `customDomain`.
- **Critical Gaps in Tenant Routing:**
  - **No cross-request cache:** Every storefront request hits PostgreSQL for `Store` + `Template` (PRD `DOM-08` requires < 5 ms cached lookup via Redis/in-memory with 60s TTL).
  - **Unverified custom domains served:** `getStoreByParam` matches `customDomain` without filtering `domainStatus: "VERIFIED"`.
  - **Draft stores publicly accessible:** `StorefrontLayout` only blocks `store.status === "SUSPENDED"`, allowing `DRAFT` stores to be browsed and checked out.
  - **Canonical / 301 redirects absent:** No primary domain redirect between subdomain, `apex`, and `www`.
  - **Subdomain link coupling:** All internal storefront `<Link>` tags hardcode `/storefront/${subdomainParam}/...` in URLs instead of clean root-relative paths on custom domains/subdomains (leaky abstraction required only because of the dev `?store=` fallback, which also hurts SEO canonical URLs in production).

---

## 7. Existing Integrations & Code Quality Summary

### Existing Integrations
| Integration | Status | Notes |
|---|---|---|
| **PhonePe PG (Storefront Checkout)** | Mock-only / Partially broken for live | `src/lib/phonepe/client.ts` + `/api/webhooks/phonepe/order`. Uses platform-wide env vars (`PHONEPE_MERCHANT_ID`), NOT per-merchant BYO keys. Live `/pg/v1/pay` checksum omits endpoint path; modern PhonePe uses OAuth. |
| **PhonePe Autopay (Subscriptions)** | Mock-only | `subscribeToPlanAction` + `scripts/run-subscription-executions.ts` + `/api/webhooks/phonepe/subscription`. PRD replaces this with **Razorpay Subscriptions** (`BIL-02`, `BIL-03`). |
| **Node DNS TXT lookup** | Minimal ownership check | `verifyDomainAction` runs `dns/promises.resolveTxt('_shopit-verify.<domain>')`. No A/CNAME checks, no registrar detection, no Caddy TLS. |
| **Razorpay / Cashfree / COD** | Not present | — |
| **Delhivery / Shiprocket / Self-ship** | Not present | — |
| **SMTP / MSG91 / WhatsApp Cloud API** | Not present | — |
| **GA4 / GTM / Meta Pixel / S3 / PDF** | Not present | — |

### Existing Implementation Quality & Technical Debt
1. **Zero automated tests:** No unit, integration, contract, or Playwright E2E test files exist in the repository (only a manual verification note in `README.md`).
2. **Duplicate template code:** The 6 `ProductDetail.tsx` and `Home.tsx` files copy-paste nearly identical markup, hooks, and review/cart wiring across 12 files instead of sharing parameterized layout primitives.
3. **Unused dependencies:** `react-hook-form` and `@hookform/resolvers` are installed in `package.json` but unused; forms rely on raw `FormData` with inconsistent ad-hoc validation (`zod` is only used in `theme.ts`, `custom-fields.ts`, and `parseVariants` in `product-actions.ts`).
4. **Inconsistent error handling:** Several actions (`subscribeToPlanAction`, `updateOrderStatusAction`, `verifyDomainAction`) return `void` and either throw unhandled errors or silently `return` on invalid state/input without surfacing user feedback. Webhook routes use unchecked `await request.json() as ...` without `try/catch` or schema validation.
5. **N+1 / In-memory scaling bottlenecks:**
   - `filterByCustomFields` (`src/lib/product-discovery.ts`) loads **all** active products + all review ratings for a store into Node memory and filters in JS.
   - `getLowStockProducts` (`src/lib/analytics.ts`) loads **all** active products + variants into memory and filters in JS.
   - Storefront `Home` fetches all products without pagination (`take`/`skip`).
6. **Destructive variant updates:** `updateProductAction` deletes all `ProductVariant` rows and recreates them on every product edit, invalidating existing `variantId` references in shopper cart cookies and breaking referential traceability with `OrderItem.variantId`.
