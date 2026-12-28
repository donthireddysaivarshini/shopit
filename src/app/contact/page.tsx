import { getSupportEmail } from "@/lib/hosts";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-16">
        <h1 className="text-3xl font-extrabold">Contact Shopit</h1>
        <p className="text-sm text-neutral-600">
          Need help migrating your catalog, verifying a custom domain, or setting up Razorpay/PhonePe? Reach our
          merchant success team.
        </p>
        <div className="grid gap-4 rounded-2xl border border-neutral-200 bg-neutral-50 p-6 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Merchant Support</p>
            <p className="mt-1 font-semibold text-neutral-900">{getSupportEmail()}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Operating Hours</p>
            <p className="mt-1 font-semibold text-neutral-900">Mon–Sat, 9:30 AM – 7:00 PM IST</p>
          </div>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
