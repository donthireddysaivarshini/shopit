import clsx from "clsx";

const STYLES: Record<string, string> = {
  DRAFT: "bg-neutral-100 text-neutral-600 ring-neutral-200",
  TRIALING: "bg-brand-50 text-brand-700 ring-brand-200",
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  SUSPENDED: "bg-red-50 text-red-700 ring-red-200",
  EXPIRED: "bg-red-50 text-red-700 ring-red-200",
  PENDING: "bg-amber-50 text-amber-700 ring-amber-200",
  PAST_DUE: "bg-amber-50 text-amber-700 ring-amber-200",
  CANCELLED: "bg-red-50 text-red-700 ring-red-200",
  PAID: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  PENDING_PAYMENT: "bg-amber-50 text-amber-700 ring-amber-200",
  FULFILLED: "bg-brand-50 text-brand-700 ring-brand-200",
  FAILED: "bg-red-50 text-red-700 ring-red-200",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={clsx(
        "rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset",
        STYLES[status] ?? "bg-neutral-100 text-neutral-600 ring-neutral-200"
      )}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}
