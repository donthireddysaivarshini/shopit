"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { hasStorePermission, type StorePermission, type StoreRoleType } from "@/lib/rbac";

type CommandItem = {
  label: string;
  href: string;
  permission: StorePermission;
};

export function CommandPalette({ storeId, role }: { storeId: string; role: StoreRoleType }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open quick navigation"
        className="fixed right-5 bottom-20 z-30 hidden rounded-full border border-neutral-200 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 shadow-lift hover:bg-neutral-50 md:inline-flex"
      >
        Quick jump (Ctrl+K)
      </button>
    );
  }

  const base = `/dashboard/stores/${storeId}`;
  const allItems: CommandItem[] = [
    { label: "Home overview", href: base, permission: "DASHBOARD_VIEW" },
    { label: "Orders", href: `${base}/orders`, permission: "ORDERS_READ" },
    { label: "New manual order", href: `${base}/orders/new`, permission: "ORDERS_FULFILL" },
    { label: "Returns & COD remittance", href: `${base}/returns`, permission: "ORDERS_READ" },
    { label: "Customers CRM", href: `${base}/customers`, permission: "CUSTOMERS_READ" },
    { label: "Products", href: `${base}/products`, permission: "CATALOG_READ" },
    { label: "Inventory", href: `${base}/inventory`, permission: "CATALOG_READ" },
    { label: "Discounts", href: `${base}/discounts`, permission: "DISCOUNTS_WRITE" },
    { label: "Integrations (Payments & Shipping)", href: `${base}/integrations`, permission: "INTEGRATIONS_READ" },
    { label: "Notifications", href: `${base}/notifications`, permission: "THEME_WRITE" },
    { label: "Analytics", href: `${base}/analytics`, permission: "ANALYTICS_VIEW" },
    { label: "Settings (Domains, Tax & Shipping)", href: `${base}/settings`, permission: "DOMAINS_READ" },
  ];
  const items = allItems.filter(
    (item) =>
      hasStorePermission(role, item.permission) &&
      item.label.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-24"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          aria-label="Jump to dashboard section"
          placeholder="Jump to Orders, Products, Integrations..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full border-b border-neutral-200 px-4 py-3 text-sm text-neutral-900 focus:outline-none"
        />
        <ul className="max-h-72 overflow-y-auto p-2">
          {items.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-neutral-500">No matching sections.</li>
          ) : (
            items.map((item) => (
              <li key={item.href}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setQuery("");
                    router.push(item.href);
                  }}
                  className="w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-neutral-700 hover:bg-brand-50 hover:text-brand-700"
                >
                  {item.label}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
