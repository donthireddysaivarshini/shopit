import { prisma } from "@/lib/db";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";
import { PricingGrid, type PricingPlanCard } from "@/components/marketing/pricing-grid";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const plans = await prisma.plan.findMany({ orderBy: { priceInPaise: "asc" } });
  const serialized: PricingPlanCard[] = plans.map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    priceInPaise: p.priceInPaise,
    features: Array.isArray(p.features) ? (p.features as string[]) : [],
  }));

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <MarketingHeader />
      <main className="mx-auto max-w-5xl px-6 py-16">
        <div className="mb-12 text-center">
          <span className="inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
            Zero transaction fee from Shopit
          </span>
          <h1 className="mt-4 text-4xl font-black tracking-tight sm:text-5xl">Simple, transparent pricing</h1>
          <p className="mx-auto mt-3 max-w-xl text-neutral-500">
            Start with a 14-day free trial. Connect your own Razorpay or PhonePe gateway and keep 100% of your sales.
          </p>
        </div>

        <PricingGrid plans={serialized} />

        <section className="mt-16 grid gap-6 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-8 sm:grid-cols-2">
          <div>
            <h2 className="font-bold text-neutral-900">Do I need a GSTIN to start?</h2>
            <p className="mt-1 text-sm text-neutral-600">
              No. You can launch immediately and add your GSTIN anytime in store settings.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-neutral-900">Can I connect a custom domain?</h2>
            <p className="mt-1 text-sm text-neutral-600">
              Yes. Every plan includes a free *.shopit.app subdomain, and Pro+ plans unlock verified custom domains.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-neutral-900">How do shopper payments work?</h2>
            <p className="mt-1 text-sm text-neutral-600">
              Customer payments settle directly into your own Razorpay, PhonePe, or Cashfree merchant account.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-neutral-900">What happens when my trial ends?</h2>
            <p className="mt-1 text-sm text-neutral-600">
              Your products and order history stay intact, and you can upgrade anytime with zero data loss.
            </p>
          </div>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
