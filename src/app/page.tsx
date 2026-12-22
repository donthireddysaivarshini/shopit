import Link from "next/link";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { brandGradientText, fadeUpIn, liftCard } from "@/lib/design-tokens";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";
import { PricingGrid, type PricingPlanCard } from "@/components/marketing/pricing-grid";

export const dynamic = "force-dynamic";

export default async function MarketingHomePage() {
  const [templates, plans] = await Promise.all([
    prisma.template.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.plan.findMany({ orderBy: { priceInPaise: "asc" } }),
  ]);

  const pricingCards: PricingPlanCard[] = plans.map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    priceInPaise: p.priceInPaise,
    features: Array.isArray(p.features) ? (p.features as string[]) : [],
  }));

  return (
    <div className="min-h-screen overflow-hidden bg-white text-neutral-900">
      <MarketingHeader />

      <section className="relative px-6 py-24 text-center sm:py-28">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-144 bg-linear-to-br from-brand-100 via-fuchsia-50 to-accent-500/10 blur-3xl"
          style={{ maskImage: "radial-gradient(ellipse 60% 50% at 50% 0%, black, transparent)" }}
        />
        <div className={clsx("mx-auto max-w-3xl", fadeUpIn)}>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
            Built for Indian D2C Brands · Zero Transaction Fee
          </span>
          <h1 className="mt-6 text-5xl font-black tracking-tight sm:text-6xl">
            Launch your online store <span className={brandGradientText}>in under 30 minutes.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-neutral-500">
            Connect your own payment gateway, set up GST &amp; COD rules, customize your storefront, and go live on a
            custom domain or free Shopit subdomain.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-4">
            <Link href="/signup">
              <Button className="px-7 py-3.5 text-base">Start 14-day free trial</Button>
            </Link>
            <Link href="/storefront/demo">
              <Button variant="secondary" className="px-7 py-3.5 text-base">
                View live demo store
              </Button>
            </Link>
          </div>
          <div className="mt-8 flex flex-wrap justify-center gap-x-8 gap-y-2 text-xs font-semibold text-neutral-500">
            <span>✓ GSTIN &amp; HSN ready</span>
            <span>✓ BYO Razorpay &amp; PhonePe</span>
            <span>✓ Multi-staff RBAC</span>
            <span>✓ Custom domains + SSL</span>
          </div>
        </div>
      </section>

      {templates.length > 0 && (
        <section id="templates" className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="mb-2 text-center text-3xl font-extrabold">Industry storefront templates</h2>
          <p className="mb-10 text-center text-neutral-500">
            Pick a storefront layout tuned for your brand, then swap colors, fonts, and product cards in seconds.
          </p>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template, i) => (
              <div
                key={template.id}
                className={clsx(
                  "group overflow-hidden rounded-2xl border border-neutral-200 bg-white p-5",
                  liftCard,
                  fadeUpIn
                )}
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="mb-4 overflow-hidden rounded-xl border border-neutral-100 bg-neutral-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={template.previewImageUrl}
                    alt={`${template.name} template preview`}
                    className="h-40 w-full object-cover"
                  />
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-neutral-900">{template.name}</h3>
                    <p className="mt-1 text-sm text-neutral-500">{template.description}</p>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between text-xs font-semibold">
                  <Link href="/storefront/demo" className="text-brand-700 hover:underline">
                    Live demo →
                  </Link>
                  <Link href="/signup" className="text-neutral-500 hover:text-neutral-900">
                    Use template
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {pricingCards.length > 0 && (
        <section id="pricing" className="mx-auto max-w-5xl px-6 py-16">
          <div className="mb-10 text-center">
            <h2 className="text-3xl font-extrabold">Simple, predictable pricing</h2>
            <p className="mt-2 text-sm text-neutral-500">
              Start free for 14 days.{" "}
              <Link href="/pricing" className="font-semibold text-brand-700 underline">
                Compare all plans &amp; FAQ →
              </Link>
            </p>
          </div>
          <PricingGrid plans={pricingCards} />
        </section>
      )}

      <MarketingFooter />
    </div>
  );
}
