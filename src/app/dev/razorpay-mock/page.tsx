import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { simulateRazorpayBillingAction } from "@/lib/actions/razorpay-mock-actions";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";

/** Development only: what the payment page of Razorpay would do. */
export default async function RazorpayMockPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { id = "" } = await searchParams;
  const attempt = await prisma.payment.findFirst({ where: { providerOrderId: id, provider: "MOCK", purpose: "SUBSCRIPTION_MANDATE" } });
  if (!attempt) notFound();
  const terms = attempt.rawResponse as { planName: string; cycle: string; startsAt: string | null };
  return (
    <div className="mx-auto my-16 max-w-md rounded-2xl border border-neutral-200 bg-white p-8">
      <p className="text-xs font-bold">Only for development and tests</p>
      <h1 className="mt-3 text-2xl font-extrabold">Payment simulator</h1>
      <p className="mt-2 text-sm text-neutral-600">{terms.planName}, {terms.cycle === "YEARLY" ? "yearly" : "monthly"}. {terms.startsAt ? `First payment on ${new Date(terms.startsAt).toLocaleDateString("en-IN")}.` : "First payment now."}</p>
      <p className="mt-4 text-2xl font-extrabold">{formatPaise(attempt.amountInPaise)}</p>
      <form action={simulateRazorpayBillingAction} className="mt-6 space-y-3">
        <input type="hidden" name="id" value={id} />
        {terms.startsAt && <Button type="submit" name="outcome" value="allow" className="w-full">Allow the payments</Button>}
        <Button type="submit" name="outcome" value="pay" variant={terms.startsAt ? "secondary" : "primary"} className="w-full">Pay now</Button>
        <Button type="submit" name="outcome" value="fail" variant="ghost" className="w-full">The payment fails</Button>
      </form>
    </div>
  );
}
