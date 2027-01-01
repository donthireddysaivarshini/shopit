import clsx from "clsx";

const STYLES: Record<string, string> = {
  DRAFT: "bg-white text-neutral-600 ring-neutral-300",
  TRIALING: "bg-neutral-100 text-neutral-900 ring-neutral-300",
  ACTIVE: "bg-black text-white ring-black",
  SUSPENDED: "bg-white text-black ring-black",
  EXPIRED: "bg-white text-neutral-500 ring-neutral-400",
  PENDING: "bg-neutral-100 text-neutral-700 ring-neutral-300",
  PAST_DUE: "bg-white text-black ring-black",
  CANCELLED: "bg-neutral-100 text-neutral-500 ring-neutral-300",
  PAID: "bg-black text-white ring-black",
  CONFIRMED: "bg-black text-white ring-black",
  READY_TO_SHIP: "bg-neutral-200 text-neutral-950 ring-neutral-300",
  SHIPPED: "bg-neutral-900 text-white ring-neutral-900",
  DELIVERED: "bg-black text-white ring-black",
  RETURN_REQUESTED: "bg-white text-black ring-black",
  RETURNED: "bg-neutral-100 text-neutral-700 ring-neutral-300",
  REFUNDED: "bg-neutral-200 text-neutral-900 ring-neutral-300",
  PENDING_PAYMENT: "bg-neutral-100 text-neutral-700 ring-neutral-300",
  FULFILLED: "bg-black text-white ring-black",
  FAILED: "bg-white text-black ring-black",
};

export function StatusBadge({ status, label }: { status: string; /** Better words than the name of the status. */ label?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider ring-1 ring-inset",
        STYLES[status] ?? "bg-neutral-100 text-neutral-700 ring-neutral-300"
      )}
    >
      {label ?? status.replace(/_/g, " ")}
    </span>
  );
}
