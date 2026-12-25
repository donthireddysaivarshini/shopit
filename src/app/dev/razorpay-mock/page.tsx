import { notFound } from "next/navigation";
import { simulateRazorpayBillingAction } from "@/lib/actions/razorpay-mock-actions";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/money";

export default async function RazorpayMockPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  const sp = await searchParams;
  const subscriptionId = sp.subscriptionId ?? "";
  const providerSubscriptionId = sp.providerSubscriptionId ?? "";
  const planKey = sp.planKey ?? "";
  const billingCycle = sp.billingCycle ?? "MONTHLY";
  const amount = Number(sp.amount ?? 0);
  const redirectUrl = sp.redirectUrl ?? "/dashboard";
  const callbackUrl = sp.callbackUrl ?? "";

  return (
    <div className="mx-auto my-16 max-w-md rounded-2xl border border-neutral-200 bg-white p-8 shadow-lift">
      <span className="inline-block rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-bold text-neutral-900">
        Dev / Test Mode
      </span>
      <h1 className="mt-3 text-2xl font-extrabold text-neutral-900">Razorpay Subscriptions Mock</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Simulates a signed Razorpay webhook (<code className="font-mono text-xs">x-razorpay-signature</code>) for plan{" "}
        <strong className="uppercase">{planKey}</strong> ({billingCycle}).
      </p>

      <div className="mt-5 rounded-xl bg-neutral-50 p-4 text-sm">
        <p className="text-neutral-500">Subscription subtotal (before 18% GST)</p>
        <p className="mt-0.5 text-2xl font-extrabold text-neutral-900">{formatPaise(amount)}</p>
      </div>

      <form action={simulateRazorpayBillingAction} className="mt-6 space-y-3">
        <input type="hidden" name="subscriptionId" value={subscriptionId} />
        <input type="hidden" name="providerSubscriptionId" value={providerSubscriptionId} />
        <input type="hidden" name="amount" value={String(amount)} />
        <input type="hidden" name="redirectUrl" value={redirectUrl} />
        <input type="hidden" name="callbackUrl" value={callbackUrl} />

        <Button type="submit" name="event" value="subscription.activated" className="w-full">
          Authorize &amp; activate subscription
        </Button>
        <Button type="submit" name="event" value="invoice.payment_failed" variant="secondary" className="w-full">
          Simulate payment failure (Past Due + 7d grace)
        </Button>
        <Button type="submit" name="event" value="subscription.halted" variant="ghost" className="w-full text-neutral-900">
          Simulate subscription halted (Expired)
        </Button>
      </form>
    </div>
  );
}
