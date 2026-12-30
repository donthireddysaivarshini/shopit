import { prisma } from "@/lib/db";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";
import { taxNote } from "@/lib/billing/pricing";
import { PricingGrid, type PricingPlanCard } from "@/components/marketing/pricing-grid";
import { ScrollReveal } from "@/components/marketing/scroll-reveal";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const plans = await prisma.plan.findMany({ orderBy: { priceInPaise: "asc" } });
  const serialized: PricingPlanCard[] = plans.map((p) => ({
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
      <main className="mx-auto max-w-5xl px-6 py-20">
        <ScrollReveal>
          <div className="mb-14 text-center">
            <span className="inline-flex rounded-full border border-neutral-300 bg-neutral-50 px-3.5 py-1 text-[11px] font-medium uppercase tracking-wider text-black">
              0% Commission on Your Sales
            </span>
            <h1 className="mt-5 text-4xl font-light tracking-[-0.03em] text-black sm:text-5xl">
              Simple, clear pricing for every store.
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-base text-neutral-600">
              Try everything free for 14 days. No card needed to start. Keep 100% of the money from every order you
              sell.
            </p>
          </div>
        </ScrollReveal>

        <ScrollReveal delayMs={80}>
          <PricingGrid taxNote={taxNote()} plans={serialized} />
        </ScrollReveal>

        <ScrollReveal delayMs={120}>
          <section className="mt-20 grid gap-8 rounded-xl border border-neutral-200 bg-neutral-50 p-8 sm:grid-cols-2">
            <div>
              <h2 className="text-base font-medium text-black">Do I need a GST number to start?</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">
                No. You can open your store right away and add your GST number later in settings whenever you have it.
              </p>
            </div>
            <div>
              <h2 className="text-base font-medium text-black">Can I use my own website name?</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">
                Yes. Every plan gives you a free Shopit web address, and Growth &amp; Pro plans let you connect your own
                name like yourshop.in.
              </p>
            </div>
            <div>
              <h2 className="text-base font-medium text-black">How do I get paid when customers buy?</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">
                Money goes straight into your own Razorpay, PhonePe, or Cashfree account, or you can accept Cash on
                Delivery.
              </p>
            </div>
            <div>
              <h2 className="text-base font-medium text-black">What happens after the 14-day free trial?</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">
                Your products and orders stay completely safe. Pick any plan to keep selling without losing anything.
              </p>
            </div>
          </section>
        </ScrollReveal>
      </main>
      <MarketingFooter />
    </div>
  );
}
