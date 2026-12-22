import { notFound } from "next/navigation";
import { formatPaise } from "@/lib/money";
import { simulatePhonePeAction } from "@/lib/actions/phonepe-mock-actions";
import { getPhonePeConfig } from "@/lib/phonepe/config";

export default async function PhonePeMockPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  if (process.env.NODE_ENV === "production" || !getPhonePeConfig().isMock) {
    notFound();
  }

  const sp = await searchParams;
  const purpose = sp.purpose ?? "order";
  const amount = Number(sp.amount ?? 0);
  const isMandate = purpose === "subscription-mandate";

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#5f259f] px-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-lg">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#5f259f]">PhonePe · Sandbox mock</p>
        <h1 className="mt-2 text-lg font-semibold text-neutral-900">
          {isMandate ? "Set up UPI Autopay mandate" : "Complete payment"}
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          No real PhonePe credentials are configured, so this screen stands in for PhonePe&apos;s hosted checkout.
          Choosing an outcome below calls our own webhook with a correctly checksummed payload, exactly like PhonePe
          would.
        </p>

        <div className="mt-4 rounded-lg bg-neutral-50 p-3 text-sm text-neutral-700">
          <div className="flex justify-between">
            <span>Amount{isMandate ? " (max/mandate)" : ""}</span>
            <span className="font-semibold">{formatPaise(amount)}</span>
          </div>
        </div>

        <div className="mt-6 flex gap-3">
          <form action={simulatePhonePeAction} className="flex-1">
            <input type="hidden" name="purpose" value={purpose} />
            <input type="hidden" name="amount" value={sp.amount ?? "0"} />
            <input type="hidden" name="redirectUrl" value={sp.redirectUrl ?? ""} />
            <input type="hidden" name="callbackUrl" value={sp.callbackUrl ?? ""} />
            {isMandate ? (
              <input type="hidden" name="merchantSubscriptionId" value={sp.merchantSubscriptionId ?? ""} />
            ) : (
              <input type="hidden" name="merchantTransactionId" value={sp.merchantTransactionId ?? ""} />
            )}
            <input type="hidden" name="outcome" value="success" />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#5f259f] px-4 py-2 text-sm font-medium text-white hover:bg-[#4b1d7d]"
            >
              Simulate success
            </button>
          </form>
          <form action={simulatePhonePeAction} className="flex-1">
            <input type="hidden" name="purpose" value={purpose} />
            <input type="hidden" name="amount" value={sp.amount ?? "0"} />
            <input type="hidden" name="redirectUrl" value={sp.redirectUrl ?? ""} />
            <input type="hidden" name="callbackUrl" value={sp.callbackUrl ?? ""} />
            {isMandate ? (
              <input type="hidden" name="merchantSubscriptionId" value={sp.merchantSubscriptionId ?? ""} />
            ) : (
              <input type="hidden" name="merchantTransactionId" value={sp.merchantTransactionId ?? ""} />
            )}
            <input type="hidden" name="outcome" value="failure" />
            <button
              type="submit"
              className="w-full rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Simulate failure
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
