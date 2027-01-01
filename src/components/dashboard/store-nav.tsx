"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { ChefHat, UtensilsCrossed,
  BarChart3,
  Bell,
  CreditCard,
  FileText,
  FolderTree,
  History,
  Home,
  Images,
  Inbox,
  ListTree,
  Scale,
  Layers,
  Menu,
  Package,
  Palette,
  Percent,
  Plug,
  Rocket,
  RotateCcw,
  Settings,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Users,
  UserCheck,
  Wallet,
  Warehouse,
} from "lucide-react";
import { Bell as ToDo } from "@/components/dashboard/bell";
import { Drawer } from "@/components/ui/drawer";
import type { Attention } from "@/lib/attention";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { StoreSwitcher, type StoreSwitcherOption } from "@/components/dashboard/store-switcher";
import { getRoleLabel, hasStorePermission, type StorePermission, type StoreRoleType } from "@/lib/rbac";

type NavItem = {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: StorePermission;
  exact?: boolean;
};

export function StoreNav({
  storeId,
  storeName,
  storeStatus,
  role,
  storeOptions,
  attention,
  food,
}: {
  storeId: string;
  storeName: string;
  storeStatus: string;
  role: StoreRoleType;
  storeOptions: StoreSwitcherOption[];
  attention: Attention[];
  /** The template for restaurants brings its own two pages. */
  food: boolean;
}) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const base = `/dashboard/stores/${storeId}`;
  const allNavItems: NavItem[] = [
    { label: "Home", href: base, icon: Home, permission: "DASHBOARD_VIEW", exact: true },
    { label: "Setup wizard", href: `${base}/onboarding`, icon: Rocket, permission: "THEME_WRITE" },
    ...(food ? [{ label: "Kitchen", href: `${base}/kitchen`, icon: ChefHat, permission: "ORDERS_READ" as const }, { label: "Menu", href: `${base}/menu`, icon: UtensilsCrossed, permission: "CATALOG_READ" as const }] : []),
    { label: "Orders", href: `${base}/orders`, icon: ShoppingBag, permission: "ORDERS_READ" },
    { label: "Customers", href: `${base}/customers`, icon: UserCheck, permission: "CUSTOMERS_READ" },
    { label: "Returns & COD", href: `${base}/returns`, icon: RotateCcw, permission: "ORDERS_READ" },
    { label: "Products", href: `${base}/products`, icon: Package, permission: "CATALOG_READ" },
    { label: "Inventory", href: `${base}/inventory`, icon: Warehouse, permission: "CATALOG_READ" },
    { label: "Categories", href: `${base}/categories`, icon: FolderTree, permission: "CATALOG_READ" },
    { label: "Collections", href: `${base}/collections`, icon: Layers, permission: "CATALOG_READ" },
    { label: "Photos", href: `${base}/media`, icon: Images, permission: "CATALOG_READ" },
    { label: "Discounts", href: `${base}/discounts`, icon: Percent, permission: "DISCOUNTS_WRITE" },
    { label: "Customize", href: `${base}/customize`, icon: Palette, permission: "THEME_WRITE" },
    { label: "Navigation", href: `${base}/navigation`, icon: ListTree, permission: "THEME_WRITE" },
    { label: "Pages", href: `${base}/pages`, icon: FileText, permission: "THEME_WRITE" },
    { label: "Policies", href: `${base}/policies`, icon: Scale, permission: "SETTINGS_WRITE" },
    { label: "Reviews", href: `${base}/reviews`, icon: Star, permission: "CATALOG_WRITE" },
    { label: "Messages", href: `${base}/inbox`, icon: Inbox, permission: "THEME_WRITE" },
    { label: "Custom fields", href: `${base}/custom-fields`, icon: SlidersHorizontal, permission: "CATALOG_READ" },
    { label: "Analytics", href: `${base}/analytics`, icon: BarChart3, permission: "ANALYTICS_VIEW" },
    { label: "Notifications", href: `${base}/notifications`, icon: Bell, permission: "SETTINGS_WRITE" },
    { label: "Billing", href: `${base}/billing`, icon: CreditCard, permission: "BILLING_MANAGE" },
    { label: "Payments", href: `${base}/payments`, icon: Wallet, permission: "INTEGRATIONS_READ" },
    { label: "Integrations", href: `${base}/integrations`, icon: Plug, permission: "INTEGRATIONS_READ" },
    { label: "Staff", href: `${base}/staff`, icon: Users, permission: "STAFF_MANAGE" },
    { label: "Activity", href: `${base}/activity`, icon: History, permission: "ACTIVITY_VIEW" },
    { label: "Settings", href: `${base}/settings`, icon: Settings, permission: "SETTINGS_WRITE" },
  ];

  const navItems = allNavItems.filter((item) => hasStorePermission(role, item.permission));

  const isActive = (item: NavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const bottomItems = navItems.slice(0, 3);

  // The menu is longer than most screens and scrolls by itself: bring the open page into view.
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const open = menu.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (open && menu.current) menu.current.scrollTop = Math.max(0, open.offsetTop - menu.current.clientHeight / 2);
  }, [pathname]);
  /** The design editor needs the room: there the menu is a row of icons at the edge of the window. */
  const slim = pathname === `${base}/customize`;

  return (
    <>
      {/* Desktop Sidebar */}
      {slim ? (
        <aside ref={menu} className="fixed inset-y-0 left-0 z-46 hidden w-14 overflow-y-auto overscroll-contain border-r border-neutral-200 bg-white py-2 [scrollbar-width:none] md:block">
          <nav className="flex flex-col items-center gap-0.5" aria-label="Store navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <Link key={item.href} href={item.href} prefetch={false} title={item.label} aria-label={item.label} aria-current={active ? "page" : undefined} className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", active ? "bg-black text-white" : "text-neutral-600 hover:bg-neutral-100 hover:text-black")}>
                  <Icon className="h-4 w-4" aria-hidden />
                </Link>
              );
            })}
          </nav>
        </aside>
      ) : (
      <aside ref={menu} className="sticky top-15 hidden h-[calc(100dvh-3.75rem)] w-60 shrink-0 overflow-y-auto overscroll-contain border-r border-neutral-200 bg-white [scrollbar-width:thin] md:block">
        <div className="p-3">
          <StoreSwitcher currentStoreId={storeId} options={storeOptions} />
          <div className="mb-3 border-b border-neutral-100 px-2 pb-3">
            <p className="truncate text-sm font-medium tracking-tight text-black">{storeName}</p>
            <div className="mt-1.5 flex items-center gap-2">
              <StatusBadge status={storeStatus} />
              <span className="text-[11px] font-normal text-neutral-500">{getRoleLabel(role)}</span>
            </div>
          </div>
          <ToDo items={attention} />
          <nav className="space-y-0.5" aria-label="Store navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                    active
                      ? "bg-black font-medium text-white"
                      : "font-normal text-neutral-600 hover:bg-neutral-100 hover:text-black"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </aside>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile store navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-white/95 backdrop-blur md:hidden"
      >
        <div className="grid grid-cols-4">
          {bottomItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  "flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold",
                  active ? "text-brand-700" : "text-neutral-500"
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="More store sections"
            className="flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold text-neutral-500"
          >
            <Menu className="h-4 w-4" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile Hamburger / More Drawer */}
      <Drawer open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} title={storeName} side="left">
        <StoreSwitcher currentStoreId={storeId} options={storeOptions} />
        <div className="mb-4 flex items-center gap-2">
          <StatusBadge status={storeStatus} />
          <span className="text-xs font-medium text-neutral-500">{getRoleLabel(role)}</span>
        </div>
        <ToDo items={attention} />
        <nav className="space-y-1" aria-label="Full store navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={clsx(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium",
                  active ? "bg-brand-50 text-brand-700" : "text-neutral-700 hover:bg-neutral-50"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </Drawer>
    </>
  );
}
