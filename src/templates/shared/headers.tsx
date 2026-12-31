import clsx from "clsx";
import { Clock, GitCompareArrows, Heart, Search, ShoppingBag, ShoppingCart, User } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { SectionOf } from "../core/define";
import type { MenuNode } from "../core/settings";
import { schemeStyle } from "./css";
import type { ThemeGlobals } from "./globals";
import type { boldHeader, classicHeader, electronicsHeader, foodHeader, minimalHeader } from "./header-sections";
import { CountIcon, FashionHeader, Logo, type FrameData } from "./layout";
import { MobileMenu, StickyShell } from "./sections/client";
import { SearchField } from "./shop-client";

type Props<D> = { section: SectionOf<D>; globals: ThemeGlobals; frame: FrameData };
const icon = { className: "h-5 w-5", strokeWidth: 1.75, "aria-hidden": true } as const;
const wrap = "mx-auto w-full max-w-(--container) px-4 md:px-6";
const accountOf = (frame: FrameData) => ({ href: frame.paths.account, label: frame.signedIn ? "My account" : "Sign in" });

/** A symbol with its word below, so nobody has to guess. */
function Named({ href, label, count = 0, children }: { href: string; label: string; count?: number; children: ReactNode }) {
  return (
    <Link href={href} aria-label={count > 0 ? `${label}, ${count} item${count === 1 ? "" : "s"}` : label} className="relative flex h-12 min-w-14 flex-col items-center justify-center gap-0.5 text-[11px]">
      {children}
      <span aria-hidden>{label}</span>
      {count > 0 && <span aria-hidden className="absolute top-0 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-(--c-accent) px-1 text-[10px] font-semibold text-(--c-accent-text)">{count > 99 ? "99+" : count}</span>}
    </Link>
  );
}

/** Departments in a row; one with more below opens a wide panel under the mouse or the keyboard. */
function Departments({ items, className }: { items: MenuNode[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Main" className={clsx("max-lg:hidden", className)}>
      <ul className={clsx(wrap, "relative flex flex-wrap gap-x-1")}>
        {items.map((item) => (
          <li key={item.id} className="group">
            <Link href={item.href} className="flex min-h-11 items-center px-3 text-[13px] font-medium underline-offset-8 group-hover:underline">{item.label}</Link>
            {item.children.length > 0 && (
              // The delay lets the mouse cross other words on its way to the panel.
              <div className="invisible absolute inset-x-4 top-full z-50 border border-(--c-border) bg-(--c-bg) p-6 text-(--c-text) opacity-0 shadow-xl transition-[opacity,visibility] group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 group-hover:delay-300">
                <ul className="grid grid-cols-3 gap-x-8 gap-y-1 xl:grid-cols-4">
                  <li><Link href={item.href} className="block py-2 text-[13px] font-semibold hover:underline">All {item.label}</Link></li>
                  {item.children.map((child) => <li key={child.id}><Link href={child.href} className="block py-2 text-[13px] hover:underline">{child.label}</Link></li>)}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

const SearchLink = ({ frame, className }: { frame: FrameData; className?: string }) => (
  <Link href={frame.paths.search} aria-label="Search" className={clsx("flex h-11 w-11 items-center justify-center", className)}><Search {...icon} /></Link>
);

/** On phones a shop with many products leads with the search field itself. */
function PhoneSearch({ frame }: { frame: FrameData }) {
  return (
    <form action={frame.paths.search} role="search" className={clsx(wrap, "pb-3 lg:hidden")}>
      <label className="flex min-h-11 items-center gap-2 rounded-(--r-corner) border border-(--c-border) bg-(--c-bg) px-3 text-(--c-text)">
        <Search aria-hidden className="h-4 w-4" />
        <span className="sr-only">Search products</span>
        <input type="search" name="q" minLength={2} maxLength={100} placeholder="Search products" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
      </label>
    </form>
  );
}

function ClassicHeader({ section, globals, frame }: Props<typeof classicHeader>) {
  const { settings: s } = section;
  const account = accountOf(frame);
  return (
    <StickyShell sticky={s.sticky}>
      <header data-section={section.id} style={schemeStyle(s.colorScheme)}>
        <div className={clsx(wrap, "flex items-center gap-3 py-2 lg:gap-8 lg:py-3")}>
          <MobileMenu items={s.menu} account={account} />
          <Logo globals={globals} frame={frame} dot={false} />
          <div className="flex-1 max-lg:hidden"><SearchField wide action={frame.paths.search} suggestPath={frame.paths.suggest} /></div>
          <div className="ml-auto flex items-center">
            <span className="max-lg:hidden"><Named href={account.href} label={account.label}><User {...icon} /></Named></span>
            {s.showWishlist && <Named href={frame.paths.wishlist} label="Wishlist" count={frame.wishlistCount}><Heart {...icon} /></Named>}
            <Named href={frame.paths.cart} label="Cart" count={frame.cartCount}><ShoppingCart {...icon} /></Named>
          </div>
        </div>
        <PhoneSearch frame={frame} />
        <div className="border-t border-(--line)"><Departments items={s.menu} /></div>
      </header>
    </StickyShell>
  );
}

function MinimalHeader({ section, globals, frame }: Props<typeof minimalHeader>) {
  const { settings: s } = section;
  const word = "flex min-h-11 items-center text-[13px] underline-offset-8 hover:underline";
  return (
    <StickyShell sticky={s.sticky}>
      <header data-section={section.id} style={schemeStyle(s.colorScheme)}>
        <div className={clsx(wrap, "grid min-h-18 grid-cols-[1fr_auto_1fr] items-center gap-4")}>
          <div>
            <MobileMenu items={s.menu} account={accountOf(frame)} />
            <nav aria-label="Main" className="max-lg:hidden">
              <ul className="flex flex-wrap gap-x-8">
                {s.menu.map((item) => <li key={item.id}><Link href={item.href} className={word}>{item.label}</Link></li>)}
              </ul>
            </nav>
          </div>
          <Logo globals={globals} frame={frame} dot={false} />
          <div className="flex items-center justify-end gap-x-6">
            {s.showSearch && <Link href={frame.paths.search} className={clsx(word, "max-sm:hidden")}>Search</Link>}
            {s.showAccount && <Link href={frame.paths.account} className={clsx(word, "max-lg:hidden")}>{frame.signedIn ? "Account" : "Sign in"}</Link>}
            {s.showWishlist && <Link href={frame.paths.wishlist} className={clsx(word, "max-lg:hidden")}>Saved{frame.wishlistCount > 0 && ` (${frame.wishlistCount})`}</Link>}
            <Link href={frame.paths.cart} className={word}>Bag{frame.cartCount > 0 && ` (${frame.cartCount})`}</Link>
          </div>
        </div>
      </header>
    </StickyShell>
  );
}

function BoldHeader({ section, globals, frame }: Props<typeof boldHeader>) {
  const { settings: s } = section;
  return (
    <StickyShell sticky={s.sticky}>
      <header data-section={section.id} style={schemeStyle(s.colorScheme)}>
        <div className={clsx(wrap, "flex items-center gap-4 py-1.5")}>
          <MobileMenu poster items={s.menu} account={accountOf(frame)} />
          <div className="uppercase [&_span]:text-3xl"><Logo globals={globals} frame={frame} dot={false} /></div>
          <nav aria-label="Main" className="flex-1 max-lg:hidden">
            <ul className="flex flex-wrap justify-center gap-x-8">
              {s.menu.map((item) => <li key={item.id}><Link href={item.href} className="flex min-h-12 items-center font-(family-name:--font-heading) text-lg uppercase decoration-4 underline-offset-4 hover:underline">{item.label}</Link></li>)}
            </ul>
          </nav>
          <div className="ml-auto flex items-center lg:ml-0">
            <SearchLink frame={frame} />
            {s.showAccount && <Link href={frame.paths.account} aria-label={accountOf(frame).label} className="flex h-11 w-11 items-center justify-center max-lg:hidden"><User {...icon} /></Link>}
            {s.showWishlist && <span className="max-sm:hidden"><CountIcon href={frame.paths.wishlist} label="Wishlist" count={frame.wishlistCount}><Heart {...icon} /></CountIcon></span>}
            <CountIcon href={frame.paths.cart} label="Bag" count={frame.cartCount}><ShoppingBag {...icon} /></CountIcon>
          </div>
        </div>
      </header>
    </StickyShell>
  );
}

function FoodHeader({ section, globals, frame }: Props<typeof foodHeader>) {
  const { settings: s } = section;
  const o = frame.ordering;
  const ways = o?.fresh ? [o.delivery && "Delivery", o.pickup && "Pickup"].filter(Boolean).join(" and ") : "";
  return (
    <>
    {/* Scrolls away; on a phone every line counts. */}
    {s.showHours && o?.fresh && (
          <div data-section={section.id} style={schemeStyle(s.colorScheme)} className="border-b border-(--c-border) text-xs">
            <p className={clsx(wrap, "flex min-h-9 flex-wrap items-center justify-center gap-x-4 gap-y-1 py-1.5 sm:justify-between")}>
              <span className="inline-flex items-center gap-2"><Clock aria-hidden className="h-3.5 w-3.5" /><strong className="font-semibold">{o.open ? "Open" : "Closed"}</strong> {o.text}</span>
              {ways && <span>{ways}{o.open && `, about ${o.prepMinutes} minutes`}</span>}
            </p>
          </div>
        )}
    <StickyShell sticky={s.sticky}>
      <header data-section={section.id} style={schemeStyle(s.colorScheme)}>
        <div className={clsx(wrap, "flex items-center gap-3 py-2")}>
          <MobileMenu items={s.menu} account={accountOf(frame)} />
          <Logo globals={globals} frame={frame} dot={false} />
          <nav aria-label="Main" className="ml-6 flex-1 max-lg:hidden">
            <ul className="flex flex-wrap gap-x-6">
              {s.menu.map((item) => <li key={item.id}><Link href={item.href} className="flex min-h-11 items-center text-[0.95em] font-medium underline-offset-8 hover:underline">{item.label}</Link></li>)}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            {s.showSearch && <SearchLink frame={frame} />}
            <Link href={frame.paths.account} aria-label={accountOf(frame).label} className="flex h-11 w-11 items-center justify-center max-lg:hidden"><User {...icon} /></Link>
            <Link href={frame.paths.cart} aria-label={frame.cartCount > 0 ? `Your order, ${frame.cartCount} item${frame.cartCount === 1 ? "" : "s"}` : "Your order"} className="inline-flex min-h-11 items-center gap-2 rounded-(--r-button) bg-(--c-primary) px-4 text-[13px] font-semibold text-(--c-primary-text)">
              <ShoppingBag {...icon} /> <span className="max-sm:hidden">Your order</span>{frame.cartCount > 0 && <span aria-hidden>{frame.cartCount}</span>}
            </Link>
          </div>
        </div>
      </header>
    </StickyShell>
    </>
  );
}

function ElectronicsHeader({ section, globals, frame }: Props<typeof electronicsHeader>) {
  const { settings: s } = section;
  const account = accountOf(frame);
  return (
    <StickyShell sticky={s.sticky}>
      <header data-section={section.id}>
        <div style={schemeStyle(s.colorScheme)}>
          <div className={clsx(wrap, "flex items-center gap-3 py-2.5 lg:gap-6")}>
            <MobileMenu items={s.menu} account={account} />
            <Logo globals={globals} frame={frame} dot={s.logoAccentDot} />
            <div className="flex-1 max-lg:hidden"><SearchField wide action={frame.paths.search} suggestPath={frame.paths.suggest} /></div>
            <div className="ml-auto flex items-center">
              {s.showCompare && <Link href={frame.paths.compare} aria-label="Compare" className="flex h-11 w-11 items-center justify-center"><GitCompareArrows {...icon} /></Link>}
              <Link href={account.href} aria-label={account.label} className="flex h-11 w-11 items-center justify-center max-lg:hidden"><User {...icon} /></Link>
              {s.showWishlist && <CountIcon href={frame.paths.wishlist} label="Wishlist" count={frame.wishlistCount}><Heart {...icon} /></CountIcon>}
              <CountIcon href={frame.paths.cart} label="Cart" count={frame.cartCount}><ShoppingCart {...icon} /></CountIcon>
            </div>
          </div>
          <PhoneSearch frame={frame} />
        </div>
        <div className="border-b border-(--c-border) bg-(--c-surface) text-(--c-text) max-lg:hidden"><Departments items={s.menu} /></div>
      </header>
    </StickyShell>
  );
}

const HEADERS = { fashion: FashionHeader, classic: ClassicHeader, minimal: MinimalHeader, bold: BoldHeader, food: FoodHeader, electronics: ElectronicsHeader };

export function Header(props: { section: never; globals: ThemeGlobals; frame: FrameData }) {
  const Own = HEADERS[props.globals.design ?? "fashion"];
  return <Own {...props} />;
}
