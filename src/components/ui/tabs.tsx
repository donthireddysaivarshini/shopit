import Link from "next/link";
import clsx from "clsx";

export type TabItem = {
  key: string;
  label: string;
  href: string;
  count?: number;
};

export function Tabs({ items, activeKey }: { items: TabItem[]; activeKey: string }) {
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-neutral-200 pb-px" aria-label="Tabs">
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <Link
            key={item.key}
            href={item.href}
            className={clsx(
              "inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "border-black text-black"
                : "border-transparent text-neutral-500 hover:border-neutral-300 hover:text-black"
            )}
          >
            {item.label}
            {typeof item.count === "number" && (
              <span
                className={clsx(
                  "rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums",
                  active ? "bg-black text-white" : "bg-neutral-100 text-neutral-600"
                )}
              >
                {item.count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
