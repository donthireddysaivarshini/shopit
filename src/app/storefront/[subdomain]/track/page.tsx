import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { formatPaise } from "@/lib/money";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { TrackReturnForm } from "@/components/storefront/track-return-form";

function phoneDigitsTail(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export const metadata = { ...PRIVATE_PAGE, title: "Track your order" };

export default async function TrackOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ subdomain: string }>;
  searchParams: Promise<{ orderNumber?: string; phone?: string }>;
}) {
  const { subdomain } = await params;
  const sp = await searchParams;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const orderNumber = (sp.orderNumber ?? "").trim().toUpperCase();
  const phone = (sp.phone ?? "").trim();

  let matchedOrder: Awaited<
    ReturnType<
      typeof prisma.order.findFirst<{
        include: { items: true; events: true };
      }>
    >
  > = null;
  let lookupError: string | null = null;

  if (orderNumber && phone) {
    const candidate = await prisma.order.findFirst({
      where: { storeId: store.id, orderNumber },
      include: { items: true, events: { orderBy: { createdAt: "desc" } } },
    });
    if (!candidate || phoneDigitsTail(candidate.customerPhone) !== phoneDigitsTail(phone)) {
      lookupError = "No order found matching that order number and phone number.";
    } else {
      matchedOrder = candidate;
    }
  } else if (orderNumber || phone) {
    lookupError = "Enter both your order number and the phone number used at checkout.";
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Track your order</h1>
        <p className="mt-1 text-sm opacity-70">Enter your order number and checkout phone number to check live status.</p>
      </div>

      <form method="GET" className="grid gap-3 rounded-2xl border border-current/15 bg-white p-5 text-neutral-900 sm:grid-cols-2">
        <div>
          <label htmlFor="track-order-number" className="block text-xs font-semibold text-neutral-700">
            Order number
          </label>
          <input
            id="track-order-number"
            name="orderNumber"
            defaultValue={orderNumber}
            placeholder="SO-..."
            required
            className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 font-mono text-sm uppercase"
          />
        </div>
        <div>
          <label htmlFor="track-phone" className="block text-xs font-semibold text-neutral-700">
            Phone number
          </label>
          <input
            id="track-phone"
            name="phone"
            type="tel"
            defaultValue={phone}
            placeholder="9876543210"
            required
            className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          className="sm:col-span-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
          style={{ background: "var(--store-primary)" }}
        >
          Track order
        </button>
      </form>

      {lookupError && <p className="text-sm font-medium text-neutral-900">{lookupError}</p>}

      {matchedOrder && (
        <div className="space-y-4 rounded-2xl border border-current/15 bg-white p-6 text-neutral-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-sm font-bold">{matchedOrder.orderNumber}</p>
              <p className="text-xs text-neutral-500">
                Placed {matchedOrder.createdAt.toLocaleDateString("en-IN")} · Total {formatPaise(matchedOrder.totalInPaise)}
              </p>
            </div>
            <StatusBadge status={matchedOrder.status} />
          </div>

          {(matchedOrder.courierName || matchedOrder.trackingNumber) && (
            <div className="rounded-xl bg-neutral-50 p-3 text-xs">
              <p className="font-semibold">Shipment tracking</p>
              <p className="text-neutral-600">
                {matchedOrder.courierName || "Courier"}: <span className="font-mono">{matchedOrder.trackingNumber || "—"}</span>
              </p>
            </div>
          )}

          <div className="space-y-1.5 border-t border-neutral-100 pt-3 text-sm">
            {matchedOrder.items.map((item) => (
              <div key={item.id} className="flex justify-between">
                <span>
                  {item.productNameSnapshot} × {item.quantity}
                </span>
                <span>{formatPaise(item.priceInPaiseSnapshot * item.quantity)}</span>
              </div>
            ))}
          </div>

          {matchedOrder.events.length > 0 && (
            <div className="border-t border-neutral-100 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase text-neutral-500">Updates</p>
              <ol className="space-y-2 text-xs">
                {matchedOrder.events
                  .filter((e) => e.type !== "NOTE_ADDED" && e.type !== "INVENTORY_RESTOCKED")
                  .map((evt) => (
                    <li key={evt.id} className="flex justify-between gap-3 border-l-2 border-neutral-200 pl-3">
                      <span>{evt.message}</span>
                      <span className="shrink-0 text-neutral-400">{evt.createdAt.toLocaleDateString("en-IN")}</span>
                    </li>
                  ))}
              </ol>
            </div>
          )}
          {["DELIVERED", "FULFILLED", "SHIPPED"].includes(matchedOrder.status) && (
            <TrackReturnForm subdomainParam={subdomain} orderNumber={matchedOrder.orderNumber} phone={phone} />
          )}
        </div>
      )}
    </div>
  );
}
