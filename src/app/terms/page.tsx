import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-16">
        <h1 className="text-3xl font-extrabold">Terms of Service</h1>
        <p className="text-xs text-neutral-400">Effective date: December 2026</p>
        <section className="space-y-3 text-sm leading-relaxed text-neutral-700">
          <p>
            Shopit provides multi-tenant e-commerce store infrastructure for Indian merchants. By creating an account
            or store, you agree to comply with applicable Indian laws, GST invoicing obligations, and our Acceptable Use
            Policy.
          </p>
          <p>
            Merchants retain full ownership of their product catalog, customer lists, order records, and payment gateway
            settlements. Shopit charges subscription fees as published on our pricing page plus applicable GST.
          </p>
          <p>
            Disputes arising from merchant transactions with end shoppers are governed between the merchant and the
            shopper; Shopit acts solely as technology infrastructure.
          </p>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
