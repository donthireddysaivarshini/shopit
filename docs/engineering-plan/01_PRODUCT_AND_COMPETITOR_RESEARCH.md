# 01 — Product & Competitor Research

**Research Date:** 2026-12-20  
**Scope:** Comparative product and technical benchmark of 6 established e-commerce platforms (**Shopify**, **WooCommerce**, **BigCommerce**, **Wix eCommerce**, **Dukaan**, **Zoho Commerce**) across merchant onboarding, store management, catalog, storefront, checkout, fulfilment, payments, Indian compliance (GST/DLT), and platform administration.

> **Epistemic Discipline:** Verified platform capabilities below are sourced from official documentation and product pages retrieved on `2026-12-20`. Where pricing or tier thresholds vary regionally or are subject to promotional changes, they are explicitly marked as *point-in-time observations*. Recommendations reflect engineering and product synthesis for Shopit's Phase 1 Indian SMB market.

---

## 1. Platform Profiles & Official Sources

| Platform | Target Market & Positioning | Architecture Pattern | Official Reference Sources (Retrieved 2026-12-20) |
|---|---|---|---|
| **Shopify** | Global D2C & SMB SaaS leader | Proprietary multi-tenant SaaS, Liquid themes + Checkout Extensibility + App ecosystem | [Shopify Staff Permissions](https://help.shopify.com/en/manual/your-account/users/permissions/store-permissions), [Shopify Product Permissions](https://help.shopify.com/en/manual/your-account/users/permissions/store-permissions/products-permissions), [Shopify Checkout Extensibility](https://www.shopify.com/enterprise/blog/checkout-extensibility) |
| **WooCommerce** | Self-hosted WordPress merchants globally & in India | Open-source PHP plugin; single-tenant per site; third-party plugins for GST/Shiprocket/Razorpay | [WooCommerce Managing Products](https://woocommerce.com/document/managing-products/), [WooCommerce Payment Gateways API](https://woocommerce.com/document/payment-gateways/), [WooCommerce Taxes](https://woocommerce.com/document/setting-up-taxes-in-woocommerce/), [WooCommerce Shipping Zones](https://woocommerce.com/document/setting-up-shipping-zones/), [WooCommerce REST API](https://woocommerce.github.io/woocommerce-rest-api-docs/), [WooCommerce Webhooks](https://woocommerce.com/document/webhooks/) |
| **BigCommerce** | Mid-market / enterprise & multi-channel brands | SaaS with Multi-Storefront (MSF) shared catalog & Channels; v3 Catalog APIs | [BigCommerce Multi-Storefront Intro](https://developer.bigcommerce.com/docs/storefront/multi-storefront/guide/intro), [BigCommerce Product Options v3](https://support.bigcommerce.com/s/article/Product-Options-v3), [BigCommerce User Roles](https://support.bigcommerce.com/s/article/User-Roles-Permissions) |
| **Wix eCommerce** | Micro-SMBs / design-first site builders | Multi-tenant SaaS website builder + pluggable regional payment providers (Razorpay/Cashfree/PayU in India) | [Wix Help Center](https://support.wix.com), [Razorpay Wix Integration](https://razorpay.com/docs/) |
| **Dukaan** | Mobile-first Indian SMBs & D2C brands | Multi-tenant SaaS with built-in plugins (no external app store), subscription + per-order service fee | [Dukaan Official](https://mydukaan.io) |
| **Zoho Commerce** | Indian & global SMBs in the Zoho suite | Multi-tenant SaaS tightly integrated with Zoho Books (GST), Zoho Inventory, ONDC, Shiprocket, Delhivery | [Zoho Commerce Official](https://www.zoho.com/commerce/) |

---

## 2. Deep-Dive Feature Benchmark

### A. Merchant Onboarding & Billing
- **Shopify:** Free trial with `.myshopify.com` subdomain immediately provisioned; custom domain optional later; guided checklist on dashboard home; multi-store switching under one organization (Shopify Plus). Charges monthly subscription + transaction fee unless using Shopify Payments (not available domestically in India like Razorpay/PhonePe).
- **WooCommerce:** High friction — merchant provisions hosting, WordPress, SSL, WooCommerce wizard, and separately installs GST/payment/shipping plugins. Zero platform SaaS fee, high maintenance burden.
- **BigCommerce:** 15-day free trial, guided store setup, multi-storefront channels under one control panel (overkill for Shopit Phase 1).
- **Wix eCommerce:** Visual onboarding wizard; free site creation, paid business plan required to accept online payments; automatic SSL on custom domains.
- **Dukaan:** Mobile-first signup -> instant store live; tiered annual plans (Free with 4.99% order service fee down to Infinity at ~₹39,999/yr + 0.99% service fee, capped per order).
- **Zoho Commerce:** 14-day free trial, 0% transaction fees across paid plans, product/user/storage caps per tier (Standard ~500 products/2 users, Professional ~2,500 products/5 users, Premium ~10,000 products/10 users).

**Shopit Takeaways:**
- **Adopt:** Zoho Commerce's **14-day no-card trial + 0% transaction fee** positioning paired with Dukaan's **mobile-first low-TAT onboarding wizard** and **BYO Razorpay/PhonePe/Cashfree keys** (so Shopit never becomes a payment aggregator under RBI rules).
- **Postpone:** BigCommerce's shared-catalog Multi-Storefront (MSF) and Shopify's public App Store (Phase 2+).

### B. Store Management & RBAC
- **Shopify:** Granular RBAC (e.g., separate *View products*, *Manage inventory*, *Edit price*, *Delete products*). Store Owner holds billing/ownership transfer exclusively.
- **BigCommerce:** Built-in roles (*Sales Staff*, *Sales Manager*, *Store Administrator*, *Store Owner*) plus group-based *Team Permissions*. Standard roles are global across storefronts.
- **Wix:** Role-based collaborator model (*Payments Admin / Financial Manager* separated from store design/order operations).
- **Dukaan & Zoho Commerce:** Plan-capped staff seats (2–20 staff depending on tier) with role-scoped dashboard modules.

**Shopit Takeaways:**
- **Essential for Phase 1:** `StoreMember` join table with 4 crisp roles (`OWNER`, `MANAGER`, `ORDER_STAFF`, `CATALOG_STAFF`) matching PRD Section 3.1. Do **not** build custom per-permission policy builders like Shopify/BigCommerce Team Permissions yet — 4 fixed roles cover 95% of Indian SMB needs with minimal UI and security complexity.

### C. Product Catalog, Variants & Inventory
- **Shopify:** Up to **3 options** (e.g., Size × Color × Material) and **2,048 variants** per product; per-variant SKU, barcode, price, compare-at price, cost, weight, image, and inventory.
- **WooCommerce:** Attributes marked *"Used for variations"* auto-generate combinations; each variation has independent price, SKU, stock, weight, and tax class.
- **BigCommerce:** v3 catalog separates product options from variant SKUs; supports Swatch, Radio, Rectangle List, and Dropdown selectors.
- **Wix / Dukaan / Zoho Commerce:** Option matrix with per-variant pricing/stock/SKU, bulk CSV import/export, SEO meta fields, and categories/collections.

**Shopit Takeaways:**
- **Critical Gap Identified:** Shopit's current `ProductVariant` is a **flat single-option row** (`optionName`, `optionValue`, `priceAdjustmentInPaise`), which cannot model a T-shirt with both `Size: M` and `Color: Black` sharing stock/price/SKU.
- **Recommendation:** Adopt Shopify/WooCommerce's **3-option combinatorial matrix** (`ProductOption` + `ProductOptionValue` + `ProductVariant` with independent `priceInPaise`, `compareAtPriceInPaise`, `sku`, `barcode`, `weightGrams`, `inventory`, `imageUrl`), while preserving existing flat variants via a safe backfill migration.

### D. Storefront, Custom Domains & SSL
- **Shopify / Wix / Dukaan / Zoho Commerce:** Mobile-first themes, live split-screen theme customizer (Draft vs Publish), configurable homepage sections, header/footer menus, static policy/contact pages, automatic SSL on custom domains, and primary domain 301 redirects (apex <-> `www`).
- **Shopit Current State:** Has 6 solid code-based templates and 4 orthogonal card styles, **but** no Draft/Publish customizer, no homepage sections, no menus/pages, no template switcher UI, and custom domain routing only checks TXT records without SSL or primary redirects.
- **Recommendation:** Use **Caddy On-Demand TLS** with an internal `/api/internal/domain-allowed` `ask` endpoint (Caddy's documented industry pattern for multi-tenant SaaS) and store-owned `Domain` records (`apex` + `www` + `isPrimary` 301 redirect). Avoid building a full WYSIWYG drag-and-drop page builder in Phase 1 (keep section-based JSON configuration, which is far faster to maintain and preserves Lighthouse mobile ≥ 85).

### E. Checkout, Payments & Indian Logistics (COD, RTO, GST)
- **Payments in India (Wix / WooCommerce / Dukaan / Zoho):** Merchants bring their own **Razorpay**, **PhonePe PG**, or **Cashfree** credentials; UPI (Intent/Collect/QR), Cards, Netbanking, and **COD** are mandatory.
- **Important Technical Verification (PhonePe):** Official PhonePe Standard Checkout v2 documentation confirms PhonePe migrated from v1 salt-key `X-VERIFY` checksums to **OAuth 2.0 `client_id` / `client_secret` / `client_version` (`O-Bearer <token>`)** and **HTTP Basic Auth webhooks**. Shopit's existing `src/lib/phonepe/` uses the legacy v1 checksum scheme and even omits the path hash on `/pg/v1/pay`.
- **Logistics & COD/RTO (Dukaan / Zoho / WooCommerce):** Direct API integration with **Shiprocket** and **Delhivery** for pincode serviceability, EDD/rates, 1-click AWB + label PDF, pickup scheduling, webhook/polling tracking updates, and COD RTO mitigation (OTP confirmation / pincode COD filtering).
- **GST Invoicing (Zoho Commerce / WooCommerce India plugins):** Intra-state (`CGST + SGST`) vs inter-state (`IGST`), HSN code + GST slab (`0/5/12/18/28%`), inclusive vs exclusive tax pricing, FY-sequential tax invoice numbering (`PREFIX/2026-27/0001`), Bill of Supply for non-GST/composition sellers, Credit Notes on refunds/returns, and GSTR-1 CSV export. Zoho delegates this to Zoho Books; Dukaan relies on companion billing apps. Having **built-in GST invoicing** is a genuine competitive moat for Shopit over Shopify (which requires paid third-party apps) and Dukaan.

### F. Marketing, Notifications & Platform Super-Admin
- **Dukaan / Shopify / Zoho:** Native discount rules, abandoned-cart recovery (Email/SMS/WhatsApp), GA4/Meta Pixel, Google/Meta catalog feeds, SEO (`sitemap.xml`, `robots.txt`, JSON-LD `Product`/`Offer`), and WhatsApp chat widget.
- **India Messaging Constraint:** Transactional/promotional SMS in India requires **TRAI DLT entity & template registration** (e.g., via MSG91); WhatsApp requires **Meta Business + WhatsApp Cloud API** approved templates. Providing pre-written copy-paste DLT/WhatsApp templates inside Shopit's guided setup drawer directly solves the #1 merchant drop-off point.

---

## 3. Strategic Recommendations for Shopit Phase 1

| Feature Area | Competitors' Pattern | Essential for Shopit Phase 1? | Shopit Approach |
|---|---|---|---|
| **BYO Payment Gateways (0% commission)** | Wix/WooCommerce/Zoho model | **Yes (Core Differentiator)** | `PaymentProvider` adapter for Razorpay, PhonePe v2 (OAuth), Cashfree, COD, + Mock |
| **SaaS Subscription Billing** | Shopify/Zoho Subscriptions | **Yes** | Replace PhonePe Autopay mock with **Razorpay Subscriptions** (`BillingProvider`) + 14-day trial + DB entitlements |
| **Variant Matrix (3 options)** | Shopify/WooCommerce | **Yes** | `ProductOption` + `ProductOptionValue` + `ProductVariant` (cap at 3 options / 250–500 variants for SMB sanity) |
| **1-Click Courier & COD/RTO** | Dukaan/Zoho Shiprocket+Delhivery | **Yes** | `ShippingProvider` adapter (Delhivery + Shiprocket + Self-ship), pincode check, label PDF pass-through |
| **Built-in GST Invoices & Credit Notes** | Zoho Books / Woo GST plugins | **Yes (Moat vs Shopify)** | Native transactional `InvoiceSequence` + PDF generator + GSTR-1 export |
| **Section-Based Storefront Customizer** | Shopify OS 2.0 Sections | **Yes (Light)** | Reorderable JSON `ThemeSection` blocks across existing 6 templates (defer full WYSIWYG drag-drop to Phase 2+) |
| **Multi-Storefront Shared Catalog** | BigCommerce MSF | **No** | Defer — 1 `Store` = 1 catalog is simpler and matches Indian SMB mental model |
| **Public App Marketplace / Merchant REST API** | Shopify / WooCommerce | **No** | Defer to Phase 2+ — build internal adapter interfaces cleanly first |
| **ONDC / POS / Loyalty Points** | Zoho / Dukaan | **No** | Defer to Phase 2+ per PRD Section 2.2 |
