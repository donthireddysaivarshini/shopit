# Shopit

A multi-tenant e-commerce SaaS ("Shopify for India"). Merchants sign up, pick a
store template, customize it, add products with variants and custom
attributes, subscribe to a Shopit plan via PhonePe UPI Autopay, and get a live
storefront on their own subdomain where shoppers can search, filter, review,
wishlist, and buy via PhonePe one-time checkout.

This is a **local MVP** — everything runs end-to-end on your machine, but it
is not yet deployed to live infrastructure and has no real PhonePe
credentials wired in (see [PhonePe integration](#phonepe-integration) below).

## Tech stack

- **Next.js 16** (App Router, TypeScript, Turbopack) — one codebase for the
  marketing site, merchant dashboard, and every merchant's storefront.
- **PostgreSQL + Prisma 7** (with `@prisma/adapter-pg`) for data.
- **Auth.js v5** (Credentials provider, JWT sessions) for merchant accounts.
- **Tailwind CSS 4** for styling, with a custom "bold & vibrant" design-token
  layer (gradients, layered shadows, motion) in `src/app/globals.css` /
  `src/lib/design-tokens.ts`.
- **Recharts** for the merchant analytics revenue chart.
- **PhonePe** for payments — UPI Autopay/Subscription API for merchant
  billing, standard Payment Gateway for storefront checkout.

## Feature overview

**Merchant dashboard**
- Store creation with a template picker (6 templates — see below) and a live
  checklist to get a store to `ACTIVE`.
- Theme customization (colors, hero copy) + an independent, store-wide
  **product card style** picker (Minimal / Image-focused / Quick-add /
  Detailed) — the card style is orthogonal to the store template.
- Product management: price, inventory, up to 6 images (with thumbnail
  preview), markdown-lite rich descriptions (`**bold**`, `*italic*`),
  **variants** (flat option-value rows like "Size: Large" with their own
  price adjustment + inventory), categories, and **typed custom fields**
  (text/number/boolean/dropdown/color-swatch) merchants define themselves —
  scoped to either Products or the Store itself.
- Categories, discount codes (percent or fixed, with expiry), and an order
  fulfillment lifecycle (mark **Paid** orders **Fulfilled** or **Cancelled**).
- Analytics: 30-day revenue chart, top-selling products, low-stock alerts
  (variant-aware).
- Billing via PhonePe UPI Autopay, custom domain linking with DNS-TXT
  ownership verification.

**Storefront (per merchant)**
- 6 templates: **Minimal**, **Classic**, **Bold** (general-purpose) and
  **Fashion**, **Food & Restaurant**, **Electronics** (industry-flavored
  layouts — editorial lookbook, warm menu grid, dark spec-forward tech
  store). All share the same underlying components (product grid, gallery,
  variant selector, reviews, wishlist), so features work identically across
  every template.
- Search, category filter, dropdown-attribute filter (any typed `SELECT`
  custom field, e.g. Size/Color), and sort — all plain `?query` params, no
  client JS required for the filtering itself.
- Product variants with live price recalculation, a multi-image gallery,
  related products, star ratings, and guest-submitted reviews.
- Cookie-based wishlist and cart (no shopper accounts — guest checkout only).
- Checkout with an optional discount code, PhonePe one-time payment, and an
  order confirmation page with a live status indicator (processing → paid →
  fulfilled, or failed/cancelled).

## Prerequisites

- Node.js 20.9+
- PostgreSQL running locally. This was built against a Homebrew Postgres
  install (`brew install postgresql@15 && brew services start postgresql@15`);
  any local Postgres works.

## Setup

```bash
npm install

createdb shopit          # or any Postgres database; update DATABASE_URL in .env to match

npm run db:migrate       # applies prisma/migrations
npm run db:seed          # seeds templates, plans, and a fully-populated demo store

npm run dev
```

Then visit:

- **Marketing site / merchant signup**: http://localhost:3000
- **Demo storefront**: http://demo.localhost:3000 (see [Subdomains in local dev](#subdomains-in-local-dev))
- **Demo merchant login**: `demo@shopit.app` / `password123`

`.env` is already populated with working local defaults (see the file for
what each variable does) — `PHONEPE_ENV=mock` means payments work fully
without any real PhonePe account.

### ⚠️ Don't mix `next build` and `next dev` on the same `.next` directory

Running a production `npm run build` while a `next dev` server has ever run
against the same `.next` folder (or vice versa) can leave the dev server's
route manifest stale for deeply-nested dynamic routes — pages 404 even
though the route file and data are both fine. If you build for any reason
(e.g. to type-check), **delete `.next` before starting `npm run dev` again**:

```bash
rm -rf .next && npm run dev
```

This is a local-tooling quirk, not an application bug — it doesn't affect a
real `next build && next start` production deploy, only alternating with a
long-running `next dev` on the same machine.

## Subdomains in local dev

Every store gets a subdomain like `mystore.shopit.app` in production. Locally
that's `mystore.localhost:3000` — modern Chrome/Firefox/Safari resolve any
`*.localhost` hostname to `127.0.0.1` automatically, no `/etc/hosts` edits
needed.

If `*.localhost` doesn't resolve in your environment, every storefront page
also works via a dev-only fallback query param: `http://localhost:3000/?store=demo`.
The dashboard shows both links for every store you create.

In production this is handled by `src/proxy.ts`, which reads the `Host`
header and rewrites requests into the `/storefront/[subdomain]/...` route
tree (or resolves a merchant's linked custom domain — see below).

## Custom domains

Merchants can link a custom domain from **Settings**. Shopit generates a TXT
record to add (`_shopit-verify.<domain>`) and a "Verify DNS" button that
checks it via Node's `dns` module. This proves domain ownership — **it does
not yet make the domain reachable**: routing real traffic to a custom domain
requires DNS/reverse-proxy/SSL provisioning that isn't automated in this
MVP (see [Non-goals](#non-goals)).

## Custom fields

Merchants define typed fields per store from **Custom fields** in the
dashboard — `TEXT`, `NUMBER`, `BOOLEAN`, `SELECT` (dropdown), or
`COLOR_SWATCH`, each scoped to either `PRODUCT` (shown on every product form
and the storefront product page/cards) or `STORE` (shown once, in Settings).
Values are stored as plain JSON on `Product.customFields` /
`Store.customFields` — there's no separate values table, since this app's
scale doesn't need relational querying over attribute values (filtering by a
`SELECT` field on the storefront is done in-memory over the store's already-
small product list; see `src/lib/product-discovery.ts`).

## PhonePe integration

All PhonePe logic lives in `src/lib/phonepe/` (`client.ts`, `checksum.ts`,
`config.ts`) — nothing outside that folder knows the endpoint paths, payload
shapes, or checksum scheme, so correcting them later never touches business
logic elsewhere. **This was written without live PhonePe credentials**, so
endpoint paths and field names are based on PhonePe's publicly documented PG
Standard Checkout API and should be re-verified against current PhonePe docs
before going live — look for the `VERIFY AGAINST CURRENT PHONEPE DOCS`
comment at the top of `client.ts`.

Two distinct flows share the same client:

1. **Merchant subscription billing** (Shopit's own revenue) — UPI Autopay
   mandate setup (`createSubscriptionSetup`) + periodic execution
   (`executeSubscriptionTransaction`), webhook at
   `/api/webhooks/phonepe/subscription`.
2. **Storefront checkout** (shopper → merchant) — one-time payment
   (`createOneTimePayment`), webhook at `/api/webhooks/phonepe/order`. This
   webhook is also where discount amounts are already baked into
   `Payment.amountInPaise` (computed at checkout time) and where variant vs.
   plain-product inventory decrement is branched.

### Mock mode (default)

With `PHONEPE_ENV=mock` (or no `PHONEPE_MERCHANT_ID` set), every PhonePe call
is faked: instead of redirecting to PhonePe's hosted checkout, users land on
an internal `/dev/phonepe-mock` page. Choosing "Simulate success/failure"
there calls our own webhook route with a **correctly checksummed** payload —
exercising the exact same signature-verification and DB-update code a real
PhonePe callback would, without ever touching PhonePe's servers.

### Going live

Set real values for `PHONEPE_MERCHANT_ID`, `PHONEPE_SALT_KEY`,
`PHONEPE_SALT_INDEX`, `PHONEPE_BASE_URL`, and `PHONEPE_ENV=production` in
`.env`. Re-verify `src/lib/phonepe/client.ts` against PhonePe's current API
docs first — in particular, PhonePe's newer Subscription/Autopay product may
require OAuth bearer auth rather than the salt-key checksum scheme used here.

### Recurring billing execution

A real deployment would trigger subscription renewals on a schedule (Vercel
Cron, node-cron, etc). For this MVP, run it manually:

```bash
npm run subscriptions:execute
```

This charges every `ACTIVE` subscription whose `currentPeriodEnd` has passed.

## Project structure

```
prisma/schema.prisma          Full data model — Store, Product, ProductVariant, Category,
                                CustomFieldDefinition, Review, Discount, Order, Payment, ...
prisma/seed.ts                 Seeds 6 templates, 2 plans, and a fully-populated demo store
                                (custom fields, variants, categories, reviews, a discount code)
src/proxy.ts                   Host-based subdomain routing + optimistic auth gate
src/lib/phonepe/                PhonePe client (checksum, mock mode)
src/lib/dal.ts                  Data access layer — real (non-optimistic) authorization
src/lib/actions/                Server actions (auth, stores, products, cart, checkout, billing,
                                domains, custom fields, categories, discounts, orders, reviews, wishlist)
src/lib/template-registry.tsx   Store-template registry (Layout/Home/ProductDetail per template)
src/lib/card-style-registry.tsx Product-card-style registry (independent of store template)
src/lib/design-tokens.ts        Shared "bold & vibrant" visual building blocks
src/components/storefront/templates/{minimal,classic,bold,fashion,food,electronics}/
src/components/storefront/product-cards/{minimal,image-focused,quick-add,detailed}.tsx
src/app/dashboard/               Merchant dashboard (stores, products, orders, billing, settings,
                                custom-fields, categories, discounts, analytics, customize)
src/app/storefront/[subdomain]/  Public storefront (home, product, cart, checkout, confirmation, wishlist)
src/app/dev/phonepe-mock/        Dev-only PhonePe simulator
scripts/run-subscription-executions.ts   Manual recurring-billing runner
```

## Non-goals (this MVP)

- No drag-and-drop visual page builder — templates and product cards are
  config-driven React component registries (`theme` JSON + a `templateId` /
  `productCardStyle` field on `Store`), not a WYSIWYG builder.
- No real domain registration/purchase, and no automated DNS/SSL
  provisioning for custom domains (see [Custom domains](#custom-domains)).
- No shopper accounts — cart and wishlist are cookie-based, checkout is
  guest-only.
- No combinatorial variant matrix — variants are a flat, single-selection
  list (e.g. "Size: Large", "Color: Red" as separate rows), not crossed
  option grids.
- No multi-currency or shipping-rate integrations.
- No Shopit-staff admin panel.
- No transactional email delivery (order confirmations etc. are in-app only).
- Not yet deployed to live hosting — this is a local, fully-functional MVP.

## Verified

The full merchant + shopper loop was driven end-to-end with Playwright
against a local run of this app across every feature above: signup → create
a store on each of the 6 templates → build custom fields → add products with
variants/images/rich descriptions/categories → set a product card style →
subscribe via PhonePe (mock) → storefront goes live → search/filter/sort →
wishlist → variant selection → checkout with a discount code via PhonePe
(mock) → order appears in the dashboard → mark fulfilled → reflected in
analytics and on the shopper-facing confirmation page — with zero console
errors at every step.
