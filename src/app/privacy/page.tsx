import { getSupportEmail } from "@/lib/hosts";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/marketing-chrome";

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-16">
        <h1 className="text-3xl font-extrabold">Privacy Policy</h1>
        <p className="text-xs text-neutral-400">Effective date: December 2026</p>
        <section className="space-y-3 text-sm leading-relaxed text-neutral-700">
          <p>
            Shopit collects account registration details, store business metadata (including optional GSTIN), and
            operational audit logs strictly necessary to operate and secure merchant stores.
          </p>
          <p>
            All third-party API secrets and gateway credentials are encrypted at rest using AES-256-GCM. Tenant data is
            isolated by store boundary and role-based permissions.
          </p>
          <p>
            To request data export or account deletion under India&apos;s Digital Personal Data Protection Act, contact
            {getSupportEmail()}.
          </p>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
