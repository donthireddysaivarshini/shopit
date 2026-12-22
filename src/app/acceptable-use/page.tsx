import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";

export default function AcceptableUsePage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-16">
        <h1 className="text-3xl font-extrabold">Acceptable Use Policy</h1>
        <p className="text-xs text-neutral-400">Effective date: December 2026</p>
        <section className="space-y-3 text-sm leading-relaxed text-neutral-700">
          <p>
            Merchants may not use Shopit to sell prohibited, counterfeit, illegal, or regulated goods restricted under
            Indian e-commerce and RBI payment regulations.
          </p>
          <p>
            Stores found conducting fraudulent transactions, phishing, or abuse of platform APIs are subject to
            immediate suspension.
          </p>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
