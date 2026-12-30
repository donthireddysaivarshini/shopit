import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";

export default function RefundPolicyPage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-16">
        <h1 className="text-3xl font-extrabold">Platform Subscription Refund Policy</h1>
        <p className="text-xs text-neutral-400">Effective date: December 2026</p>
        <section className="space-y-3 text-sm leading-relaxed text-neutral-700">
          <p>
            Every Shopit store starts with a 14-day free trial with no automatic charge prior to plan activation.
          </p>
          <p>
            You may cancel your monthly or annual subscription before the next billing cycle from your Billing settings.
            A change to another plan starts when the time you have paid for is over, so no day is paid twice. Accidental
            duplicate charges are refunded in full within 5–7 business days.
          </p>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
