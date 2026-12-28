import Link from "next/link";
import { getStorefrontUrl, storefrontHostLabel } from "@/lib/storefront-url";
import clsx from "clsx";
import {
  BarChart3,
  Check,
  CreditCard,
  FileText,
  Globe,
  Package,
  ShoppingBag,
  Tag,
  Truck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { fadeUpIn, liftCard } from "@/lib/design-tokens";
import { BrandMark, MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";
import { PricingGrid, type PricingPlanCard } from "@/components/marketing/pricing-grid";
import { ScrollReveal } from "@/components/marketing/scroll-reveal";

export const dynamic = "force-dynamic";

const DEMO_SUBDOMAINS = ["demo", "atelier-verve"];

const QUICK_STATS = [
  { value: "0%", label: "Extra sales cut", detail: "Keep every rupee from your orders" },
  { value: "30 min", label: "To open your shop", detail: "Step-by-step setup, no coding" },
  { value: "1 place", label: "For your whole business", detail: "Orders, stock, bills, and delivery" },
  { value: "14 days", label: "Free trial", detail: "Try everything before you pay" },
];

const WITHOUT_SHOPIT = [
  "Paying ₹25,000+ to hire a website developer",
  "Waiting weeks just to change product photos or prices",
  "Taking orders on WhatsApp and losing track in notebooks",
  "Confusing spreadsheets for bills, stock, and delivery",
];

const WITH_SHOPIT = [
  "Create your own store yourself in 30 minutes",
  "Add products, prices, and photos in a few clicks",
  "Customers order on your site and pay by UPI, card, or COD",
  "Manage orders, bills, and shipping from one simple screen",
];

const FEATURES = [
  {
    icon: Package,
    title: "Add & Organize Products Easily",
    description:
      "Upload photos, add sizes and colors, track stock counts, or import hundreds of products at once from an Excel/CSV sheet.",
  },
  {
    icon: BarChart3,
    title: "One Simple Store Dashboard",
    description:
      "See today's sales, total orders, low-stock alerts, and customer history in one clean screen on your phone or computer.",
  },
  {
    icon: CreditCard,
    title: "Accept Online Payments & Cash on Delivery",
    description:
      "Let buyers pay by UPI, cards, netbanking, or Cash on Delivery. Money goes directly into your own bank account.",
  },
  {
    icon: Truck,
    title: "Ship Orders in One Click",
    description:
      "Check delivery pincodes automatically, book Shiprocket or Delhivery pickups, and print shipping labels easily.",
  },
  {
    icon: FileText,
    title: "Automatic GST Bills & Returns",
    description:
      "Every order gets a ready-to-download bill with your store name and tax split, plus simple return and refund handling.",
  },
  {
    icon: Globe,
    title: "Your Own Website Name & Design",
    description:
      "Pick from 6 store layouts, change your logo and colors with live preview, and connect your own website name like yourshop.in.",
  },
  {
    icon: UserCheck,
    title: "Easy Customer Login & Order Tracking",
    description:
      "Buyers sign in with a quick 6-digit phone code, save delivery addresses, and track their parcel without calling you.",
  },
  {
    icon: Users,
    title: "Add Your Staff Safely",
    description:
      "Give your team separate logins so order staff can pack shipments while only you control money and settings.",
  },
  {
    icon: Tag,
    title: "Discount Codes & Cart Reminders",
    description:
      "Create festival coupon codes, offer free delivery above an order amount, and remind buyers who left items in their cart.",
  },
];

const FAQS = [
  {
    q: "Do I need to know coding or website design?",
    a: "No. If you can use WhatsApp, you can run a Shopit store. Just type your store name, pick a ready layout, upload product photos, and your shop is ready.",
  },
  {
    q: "Does Shopit take a percentage from my sales?",
    a: "No. We charge only a simple monthly or yearly plan fee. You keep 100% of what your customers pay.",
  },
  {
    q: "How do customers pay me?",
    a: "You connect your own Razorpay, PhonePe, or Cashfree account, or turn on Cash on Delivery. Payments go straight to you.",
  },
  {
    q: "Can I see how a finished store looks first?",
    a: "Yes. Click 'View demo store' anytime to browse products, add to cart, and test checkout just like a real customer.",
  },
];

export default async function MarketingHomePage() {
  const [templates, plans, demoStores] = await Promise.all([
    prisma.template.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.plan.findMany({ orderBy: { priceInPaise: "asc" } }),
    prisma.store.findMany({
      where: { subdomain: { in: DEMO_SUBDOMAINS }, status: "ACTIVE" },
      select: { subdomain: true, templateId: true },
    }),
  ]);

  // Only link demo stores that exist and use the template they are shown under.
  const demoUrlByTemplate = new Map(demoStores.map((d) => [d.templateId, getStorefrontUrl(d.subdomain)]));
  const mainDemo = DEMO_SUBDOMAINS.find((name) => demoStores.some((d) => d.subdomain === name));
  const mainDemoUrl = mainDemo ? getStorefrontUrl(mainDemo) : null;

  const pricingCards: PricingPlanCard[] = plans.map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    priceInPaise: p.priceInPaise,
    yearlyPriceInPaise: p.yearlyPriceInPaise,
    features: Array.isArray(p.features) ? (p.features as string[]) : [],
    entitlements: (p.entitlements as PricingPlanCard["entitlements"]) ?? null,
  }));

  return (
    <div className="min-h-screen bg-white text-neutral-950">
      <MarketingHeader />

      {/* 1. HERO: Simple Language + Visual Dashboard Preview */}
      <section className="border-b border-neutral-200 px-6 pt-16 pb-20 sm:pt-24 sm:pb-28">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-12">
          <div className={clsx("lg:col-span-6", fadeUpIn)}>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">
              Built for Indian Shop Owners &amp; Brands
            </p>
            <h1 className="mt-4 text-4xl font-light tracking-[-0.035em] leading-[1.06] text-black sm:text-6xl">
              Your Own Online Store.{" "}
              <span className="font-editorial italic font-normal">Ready in 30 Minutes.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-neutral-600 sm:text-lg">
              Create your online shop without coding. Add your products, accept UPI, cards, or Cash on Delivery, and
              manage every order from one clean dashboard.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link href="/signup">
                <Button className="px-7 py-3.5 text-sm font-medium">Start Your Free Trial ↗</Button>
              </Link>
              <Link
                href="#how-it-works"
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-5 py-3 text-sm font-medium text-black transition-colors hover:border-black"
              >
                See How It Works
              </Link>
            </div>
            <p className="mt-4 text-xs text-neutral-500">
              14-day free trial · No credit card needed · Zero sales commission
            </p>
          </div>

          {/* Illustrative Store Dashboard Visual */}
          <div className={clsx("lg:col-span-6", fadeUpIn)} style={{ animationDelay: "120ms" }}>
            <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-pop">
              <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-5 py-3">
                <div className="flex items-center gap-2">
                  <BrandMark className="h-4 w-4 text-black" />
                  <span className="text-xs font-medium text-black">Your Store Dashboard</span>
                </div>
                <span className="rounded-full border border-neutral-300 bg-white px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                  Illustrative Preview
                </span>
              </div>

              <div className="p-5 sm:p-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-neutral-200 bg-white p-3.5">
                    <p className="text-[11px] text-neutral-500">Today&apos;s Sales</p>
                    <p className="mt-1 font-mono text-lg font-medium tabular-nums text-black">₹18,450</p>
                  </div>
                  <div className="rounded-lg border border-neutral-200 bg-white p-3.5">
                    <p className="text-[11px] text-neutral-500">Total Orders</p>
                    <p className="mt-1 font-mono text-lg font-medium tabular-nums text-black">142</p>
                  </div>
                  <div className="rounded-lg border border-neutral-200 bg-white p-3.5">
                    <p className="text-[11px] text-neutral-500">Products Listed</p>
                    <p className="mt-1 font-mono text-lg font-medium tabular-nums text-black">38</p>
                  </div>
                  <div className="rounded-lg border border-black bg-black p-3.5 text-white">
                    <p className="text-[11px] text-neutral-400">To Ship</p>
                    <p className="mt-1 font-mono text-lg font-medium tabular-nums">6</p>
                  </div>
                </div>

                {/* Mini Order Feed */}
                <div className="mt-4 rounded-lg border border-neutral-200">
                  <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                    <span>Recent Orders</span>
                    <span>Status</span>
                  </div>
                  <div className="divide-y divide-neutral-100 text-xs">
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <div>
                        <p className="font-medium text-black">Ananya S. · Cotton Kurta Set</p>
                        <p className="text-neutral-500">UPI Paid · Bengaluru</p>
                      </div>
                      <span className="rounded-full bg-black px-2.5 py-0.5 text-[10px] font-medium text-white">
                        PAID
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <div>
                        <p className="font-medium text-black">Rahul M. · Ceramic Coffee Mug</p>
                        <p className="text-neutral-500">Cash on Delivery · Pune</p>
                      </div>
                      <span className="rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-[10px] font-medium text-black">
                        READY TO SHIP
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. QUICK BENEFITS METRICS */}
      <section className="border-b border-neutral-200 bg-neutral-50 px-6 py-12">
        <div className="mx-auto grid max-w-6xl gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_STATS.map((item, idx) => (
            <ScrollReveal key={item.label} delayMs={idx * 60}>
              <div className="rounded-xl border border-neutral-200 bg-white p-6">
                <p className="text-3xl font-light tracking-tight tabular-nums text-black">{item.value}</p>
                <p className="mt-2 text-sm font-medium text-black">{item.label}</p>
                <p className="mt-1 text-xs text-neutral-500">{item.detail}</p>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </section>

      {/* 3. HOW IT WORKS (3 Visual Step Cards) */}
      <section id="how-it-works" className="border-b border-neutral-200 px-6 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <ScrollReveal>
            <div className="max-w-2xl">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">How It Works</p>
              <h2 className="mt-3 text-3xl font-light tracking-[-0.025em] text-black sm:text-4xl">
                Three simple steps to open your online shop.
              </h2>
            </div>
          </ScrollReveal>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {/* Step 01 */}
            <ScrollReveal delayMs={60}>
              <div className="flex h-full flex-col justify-between rounded-xl border border-neutral-200 bg-white p-6">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-medium text-black">01</span>
                    <Globe className="h-4 w-4 text-neutral-400" />
                  </div>
                  <h3 className="mt-4 text-lg font-medium text-black">Create Your Store</h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-600">
                    Type your shop name, pick a clean layout, and choose your store web link.
                  </p>
                </div>
                <div className="mt-6 rounded-lg border border-neutral-200 bg-neutral-50 p-3.5 text-xs">
                  <p className="text-[10px] uppercase tracking-wider text-neutral-500">Store Link</p>
                  <p className="mt-1 rounded border border-neutral-200 bg-white px-2.5 py-1.5 font-mono text-black">
                    {storefrontHostLabel("yourbrand")}
                  </p>
                </div>
              </div>
            </ScrollReveal>

            {/* Step 02 */}
            <ScrollReveal delayMs={140}>
              <div className="flex h-full flex-col justify-between rounded-xl border border-neutral-200 bg-white p-6">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-medium text-black">02</span>
                    <Package className="h-4 w-4 text-neutral-400" />
                  </div>
                  <h3 className="mt-4 text-lg font-medium text-black">Add Your Products</h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-600">
                    Upload product photos, set prices, add sizes or colors, and write a short description.
                  </p>
                </div>
                <div className="mt-6 rounded-lg border border-neutral-200 bg-neutral-50 p-3.5 text-xs">
                  <div className="flex items-center justify-between rounded border border-neutral-200 bg-white p-2.5">
                    <div>
                      <p className="font-medium text-black">Handmade Tote Bag</p>
                      <p className="text-neutral-500">In stock: 24 · Sizes: M, L</p>
                    </div>
                    <span className="font-mono font-medium text-black">₹799</span>
                  </div>
                </div>
              </div>
            </ScrollReveal>

            {/* Step 03 */}
            <ScrollReveal delayMs={220}>
              <div className="flex h-full flex-col justify-between rounded-xl border border-black bg-black p-6 text-white">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-medium text-neutral-300">03</span>
                    <ShoppingBag className="h-4 w-4 text-neutral-400" />
                  </div>
                  <h3 className="mt-4 text-lg font-medium text-white">Start Selling</h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-300">
                    Share your link on WhatsApp and Instagram, receive payments, and ship orders in one click.
                  </p>
                </div>
                <div className="mt-6 rounded-lg border border-neutral-800 bg-neutral-900 p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-neutral-300">New order received</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-black">
                      Paid ₹1,299
                    </span>
                  </div>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </div>
      </section>

      {/* 4. PAIN POINTS & SOLUTIONS (Before vs After) */}
      <section className="border-b border-neutral-200 bg-neutral-50 px-6 py-20 sm:py-24">
        <div className="mx-auto max-w-5xl">
          <ScrollReveal>
            <div className="text-center">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">Why Business Owners Switch</p>
              <h2 className="mt-3 text-3xl font-light tracking-[-0.025em] text-black sm:text-4xl">
                Stop struggling with messy tools.
              </h2>
            </div>
          </ScrollReveal>

          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <ScrollReveal delayMs={60}>
              <div className="h-full rounded-xl border border-neutral-200 bg-white p-8">
                <p className="text-xs font-medium uppercase tracking-wider text-neutral-500">Without Shopit</p>
                <h3 className="mt-2 text-xl font-medium text-black">Expensive and confusing</h3>
                <ul className="mt-6 space-y-4">
                  {WITHOUT_SHOPIT.map((item) => (
                    <li key={item} className="flex items-start gap-3 text-sm text-neutral-600">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-neutral-300 text-neutral-500">
                        <X className="h-3 w-3" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </ScrollReveal>

            <ScrollReveal delayMs={140}>
              <div className="h-full rounded-xl border border-black bg-black p-8 text-white">
                <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">With Shopit</p>
                <h3 className="mt-2 text-xl font-medium text-white">Simple, fast, and in your control</h3>
                <ul className="mt-6 space-y-4">
                  {WITH_SHOPIT.map((item) => (
                    <li key={item} className="flex items-start gap-3 text-sm text-neutral-200">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-black">
                        <Check className="h-3 w-3" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </ScrollReveal>
          </div>
        </div>
      </section>

      {/* 5. FEATURES IN SIMPLE LANGUAGE */}
      <section id="features" className="border-b border-neutral-200 px-6 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <ScrollReveal>
            <div className="max-w-2xl">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">What You Can Do</p>
              <h2 className="mt-3 text-3xl font-light tracking-[-0.025em] text-black sm:text-4xl">
                Built for daily selling,{" "}
                <span className="font-editorial italic">not complicated setups.</span>
              </h2>
            </div>
          </ScrollReveal>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <ScrollReveal key={feat.title} delayMs={idx * 45}>
                  <div className="flex h-full flex-col justify-between rounded-xl border border-neutral-200 bg-white p-7 transition-colors hover:border-neutral-400">
                    <div>
                      <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-50 text-black">
                        <Icon className="h-4 w-4" />
                      </div>
                      <h3 className="mt-5 text-base font-medium tracking-tight text-black">{feat.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-neutral-600">{feat.description}</p>
                    </div>
                  </div>
                </ScrollReveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. STORE EXAMPLES (Templates from DB) */}
      {templates.length > 0 && (
        <section id="templates" className="border-b border-neutral-200 bg-neutral-50 px-6 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl">
            <ScrollReveal>
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div className="max-w-2xl">
                  <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">Store Examples</p>
                  <h2 className="mt-3 text-3xl font-light tracking-[-0.025em] text-black sm:text-4xl">
                    See how your finished online store can look.
                  </h2>
                  <p className="mt-2 text-sm text-neutral-600">
                    Pick any style and switch anytime without losing your products or orders.
                  </p>
                </div>
                {mainDemoUrl && (
                  <a href={mainDemoUrl} className="text-sm font-medium text-black underline underline-offset-4">
                    Open live demo store ↗
                  </a>
                )}
              </div>
            </ScrollReveal>

            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {templates.map((template, i) => (
                <ScrollReveal key={template.id} delayMs={i * 50}>
                  <div
                    className={clsx(
                      "group flex h-full flex-col justify-between overflow-hidden rounded-xl border border-neutral-200 bg-white p-5",
                      liftCard
                    )}
                  >
                    <div>
                      <div className="mb-4 overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={template.previewImageUrl}
                          alt={`${template.name} template preview`}
                          className="h-44 w-full object-cover grayscale transition-all duration-300 group-hover:grayscale-0"
                        />
                      </div>
                      <h3 className="text-base font-medium tracking-tight text-black">{template.name}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">{template.description}</p>
                    </div>
                    <div className="mt-5 flex items-center justify-between border-t border-neutral-100 pt-4 text-xs font-medium">
                      {demoUrlByTemplate.has(template.id) ? (
                        <a href={demoUrlByTemplate.get(template.id)} className="text-black underline underline-offset-4">
                          View demo store ↗
                        </a>
                      ) : (
                        <span />
                      )}
                      <Link
                        href={`/signup?template=${encodeURIComponent(template.key)}`}
                        className="text-neutral-500 transition-colors hover:text-black"
                      >
                        Start with this
                      </Link>
                    </div>
                  </div>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 7. PRICING */}
      {pricingCards.length > 0 && (
        <section id="pricing" className="border-b border-neutral-200 px-6 py-20 sm:py-24">
          <div className="mx-auto max-w-5xl">
            <ScrollReveal>
              <div className="mb-12 text-center">
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">Simple Pricing</p>
                <h2 className="mt-3 text-3xl font-light tracking-[-0.025em] text-black sm:text-4xl">
                  Clear monthly plans. Zero commission.
                </h2>
                <p className="mt-3 text-sm text-neutral-600">
                  Start with a 14-day free trial.{" "}
                  <Link href="/pricing" className="font-medium text-black underline underline-offset-4">
                    See full pricing details ↗
                  </Link>
                </p>
              </div>
            </ScrollReveal>
            <ScrollReveal delayMs={80}>
              <PricingGrid plans={pricingCards} />
            </ScrollReveal>
          </div>
        </section>
      )}

      {/* 8. FAQS */}
      <section className="border-b border-neutral-200 bg-neutral-50 px-6 py-20 sm:py-24">
        <div className="mx-auto max-w-4xl">
          <ScrollReveal>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">Questions &amp; Answers</p>
            <h2 className="mt-3 text-3xl font-light tracking-[-0.025em] text-black">
              Everything explained in plain words.
            </h2>
          </ScrollReveal>
          <div className="mt-10 divide-y divide-neutral-200 border-y border-neutral-200 bg-white px-6 rounded-xl border">
            {FAQS.map((item, idx) => (
              <ScrollReveal key={item.q} delayMs={idx * 40}>
                <div className="py-6">
                  <h3 className="text-base font-medium text-black">{item.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-600">{item.a}</p>
                </div>
              </ScrollReveal>
            ))}
          </div>
        </div>
      </section>

      {/* 9. FINAL BLACK CTA BAND */}
      <section className="bg-black px-6 py-20 text-white sm:py-24">
        <ScrollReveal>
          <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-400">Get Started Today</p>
              <h2 className="mt-3 text-3xl font-light tracking-[-0.025em] sm:text-4xl">
                Open your store in 30 minutes. <span className="font-editorial italic">Free for 14 days.</span>
              </h2>
            </div>
            <div className="flex flex-wrap gap-4">
              <Link href="/signup">
                <Button variant="inverted" className="px-7 py-3.5 text-sm font-medium">
                  Create Your Store ↗
                </Button>
              </Link>
              {mainDemoUrl && (
                <a href={mainDemoUrl}>
                  <Button variant="inverted-outline" className="px-6 py-3.5 text-sm font-medium">
                    View demo store
                  </Button>
                </a>
              )}
            </div>
          </div>
        </ScrollReveal>
      </section>

      <MarketingFooter />
    </div>
  );
}
