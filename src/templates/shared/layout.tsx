import clsx from "clsx";
import { Heart, Search, ShoppingBag, User } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { SectionOf } from "../core/define";
import { FONT_KEYS, type MenuNode, type OrderingInfo } from "../core/settings";
import { globalStyle, schemeStyle } from "./css";
import { fontClasses } from "./fonts";
import type { ThemeGlobals } from "./globals";
import type * as defs from "./sections";
import { Announcements, BackToTop, MobileMenu, StickyShell } from "./sections/client";
import { Messages, NewsletterForm, SearchField, ShopProvider, WhatsAppButton } from "./shop-client";
import { Heading, Photo, RichText, SmartLink } from "./ui";

/** Everything the frame of a page needs to know about the store and the shopper. */
export type FrameData = {
  storeId: string;
  storeName: string;
  paths: { home: string; search: string; suggest: string; account: string; wishlist: string; cart: string; track: string; contact: string; compare: string };
  signedIn: boolean;
  cartCount: number;
  wishlistCount: number;
  policies: { title: string; href: string }[];
  contact: { email: string | null; phone: string | null; address: string | null };
  /** "Sold by" details that every shop has to show (ADR-038). */
  seller: { legalName: string | null; gstin: string | null };
  whatsappNumber: string | null;
  paymentMethods: string[];
  /** Hours and pickup; only loaded for the food template. */
  ordering: OrderingInfo | null;
  mustShowPoweredBy: boolean;
};

export function PageRoot({ globals, shop, editing, children }: { globals: ThemeGlobals; /** Inside the editor every font can be chosen without loading the page again. */ editing: boolean; shop: { param: string; storeId: string; wishlist: string[]; cartHref: string; drawer?: boolean }; children: ReactNode }) {
  const t = globals.typography;
  return (
    <div
      data-template={globals.design ?? "fashion"}
      data-animations={globals.layout.animations ? "on" : "off"}
      className={clsx("flex min-h-screen flex-col bg-(--c-bg) font-(family-name:--font-body) text-(length:--fs-base) tracking-normal text-(--c-text)", fontClasses(editing ? [...FONT_KEYS] : [t.headingFont, t.bodyFont, t.logoFont, t.quoteFont]))}
      style={globalStyle(globals)}
    >
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-(--c-bg) focus:p-3 focus:text-(--c-text)">
        Skip to content
      </a>
      <ShopProvider shop={shop}>
        {children}
        <Messages />
      </ShopProvider>
    </div>
  );
}

export function AnnouncementBar({ section, frame }: { section: SectionOf<typeof defs.announcementBar>; frame: FrameData }) {
  const { settings: s } = section;
  const messages = section.blocks.filter((b) => b.settings.text);
  if (messages.length === 0) return null;
  return (
    <div role="region" aria-label="Announcements" data-section={section.id} style={schemeStyle(s.colorScheme)}>
      <Announcements
        seconds={s.rotateSeconds}
        dismissible={s.dismissible}
        storageKey={`announcement:${frame.storeId}`}
        messages={messages.map(({ id, settings: m }) =>
          m.link ? (
            <SmartLink key={id} link={m.link} className="underline-offset-2 hover:underline">
              {m.text}
            </SmartLink>
          ) : (
            <span key={id}>{m.text}</span>
          )
        )}
      />
    </div>
  );
}

export function Logo({ globals, frame, dot }: { globals: ThemeGlobals; frame: FrameData; dot: boolean }) {
  const { logo, logoWidthDesktop, logoWidthMobile } = globals.brand;
  return (
    <Link href={frame.paths.home} aria-label={`${frame.storeName}, home`} className="flex min-h-11 items-center">
      {logo ? (
        <span className="block w-(--logo-s) md:w-(--logo-l)" style={{ "--logo-s": `${logoWidthMobile}px`, "--logo-l": `${logoWidthDesktop}px` } as React.CSSProperties}>
          <Photo image={logo} alt="" contain priority sizes={`${logoWidthDesktop}px`} className="h-auto max-h-16 w-full" />
        </span>
      ) : (
        <span className="line-clamp-1 font-(family-name:--font-logo) text-xl md:text-2xl">
          {frame.storeName}
          {dot && <span aria-hidden className="text-(--mark)">.</span>}
        </span>
      )}
    </Link>
  );
}

function DesktopMenu({ items }: { items: MenuNode[] }) {
  const link = "flex min-h-11 items-center text-xs tracking-wide underline-offset-8 hover:underline";
  return (
    <nav aria-label="Main" className="max-lg:hidden">
      <ul className="flex flex-wrap items-center gap-x-7">
        {items.map((item) => (
          // The list below opens under the mouse and when the keyboard is inside.
          <li key={item.id} className="group relative">
            <Link href={item.href} className={link}>
              {item.label}
            </Link>
            {item.children.length > 0 && (
              <ul className="invisible absolute top-full left-0 z-50 min-w-52 border border-(--line) bg-(--bg) py-2 opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                {item.children.map((child) => (
                  <li key={child.id}>
                    <Link href={child.href} className="block px-4 py-2.5 text-xs hover:underline">
                      {child.label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function CountIcon({ href, label, count, children }: { href: string; label: string; count: number; children: ReactNode }) {
  return (
    <Link href={href} aria-label={count > 0 ? `${label}, ${count} item${count === 1 ? "" : "s"}` : label} className="relative flex h-11 w-11 items-center justify-center">
      {children}
      {count > 0 && (
        <span aria-hidden className="absolute top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-(--c-accent) px-1 text-[10px] font-semibold text-(--c-accent-text)">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}

export function FashionHeader({ section, globals, frame }: { section: SectionOf<typeof defs.header>; globals: ThemeGlobals; frame: FrameData }) {
  const { settings: s } = section;
  const account = s.showAccount ? { href: frame.paths.account, label: frame.signedIn ? "My account" : "Sign in" } : null;
  const icon = { className: "h-5 w-5", strokeWidth: 1.5, "aria-hidden": true } as const;
  const search = s.searchStyle !== "none";
  const centred = s.logoPosition === "center";
  return (
    <StickyShell sticky={s.sticky}>
      <header data-section={section.id} style={schemeStyle(s.colorScheme)}>
        <div className={clsx("mx-auto grid max-w-(--container) grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-2 md:px-6 md:py-3", !centred && "lg:grid-cols-[auto_1fr_auto] lg:gap-10")}>
          <div className={clsx("flex items-center", !centred && "lg:order-2 lg:justify-center")}>
            <MobileMenu items={s.menu} account={account} />
            <DesktopMenu items={s.menu} />
          </div>
          <div className={clsx(!centred && "lg:order-1")}>
            <Logo globals={globals} frame={frame} dot={s.logoAccentDot} />
          </div>
          <div className="order-3 flex items-center justify-end">
            {s.searchStyle === "box" && <SearchField action={frame.paths.search} suggestPath={frame.paths.suggest} />}
            {search && (
              <Link href={frame.paths.search} aria-label="Search" className={clsx("flex h-11 w-11 items-center justify-center", s.searchStyle === "box" && "lg:hidden")}>
                <Search {...icon} />
              </Link>
            )}
            {account && (
              <Link href={account.href} aria-label={account.label} className="flex h-11 w-11 items-center justify-center max-lg:hidden">
                <User {...icon} />
              </Link>
            )}
            {s.showWishlist && (
              <span className="max-sm:hidden">
                <CountIcon href={frame.paths.wishlist} label="Wishlist" count={frame.wishlistCount}>
                  <Heart {...icon} />
                </CountIcon>
              </span>
            )}
            {s.showCart && (
              <CountIcon href={frame.paths.cart} label="Bag" count={frame.cartCount}>
                <ShoppingBag {...icon} />
              </CountIcon>
            )}
          </div>
        </div>
      </header>
    </StickyShell>
  );
}

const socialName = (raw: string) => raw.trim().replace(/^@/, "").replace(/[^A-Za-z0-9._-]/g, "");

function socialLinks(g: ThemeGlobals["social"]) {
  const [instagram, facebook, youtube] = [socialName(g.instagram), socialName(g.facebook), socialName(g.youtube)];
  return [
    ...(instagram ? [{ label: "Instagram", href: `https://www.instagram.com/${instagram}` }] : []),
    ...(facebook ? [{ label: "Facebook", href: `https://www.facebook.com/${facebook}` }] : []),
    ...(youtube ? [{ label: "YouTube", href: `https://www.youtube.com/@${youtube}` }] : []),
  ];
}

export function Footer({ section, globals, frame }: { section: SectionOf<typeof defs.footer>; globals: ThemeGlobals; frame: FrameData }) {
  const { settings: s } = section;
  const social = socialLinks(globals.social);
  const design = globals.design ?? "fashion";
  const o = frame.ordering;
  const link = "inline-flex min-h-8 items-center underline-offset-4 hover:underline";
  const columns = section.blocks.flatMap((block) => {
    if (block.type === "brand") {
      return [
        <div key={block.id} className="space-y-4">
          {block.settings.showLogo && <Logo globals={globals} frame={frame} dot={false} />}
          {block.settings.tagline && <p className="max-w-xs whitespace-pre-line text-(--quiet)">{block.settings.tagline}</p>}
          {block.settings.showSocial && social.length > 0 && (
            <ul className="flex flex-wrap gap-x-5">
              {social.map((x) => (
                <li key={x.label}>
                  <a href={x.href} target="_blank" rel="noopener noreferrer" className={link}>
                    {x.label}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>,
      ];
    }
    if (block.type === "menu_column") {
      if (block.settings.menu.length === 0) return [];
      return [
        <nav key={block.id} aria-label={block.settings.heading || "Footer"}>
          <Heading size="sm" className="mb-3">{block.settings.heading}</Heading>
          <ul>
            {block.settings.menu.map((item) => (
              <li key={item.id}>
                <Link href={item.href} className={link}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>,
      ];
    }
    if (block.type === "contact") {
      const address = block.settings.address || frame.contact.address;
      return [
        <div key={block.id}>
          <Heading size="sm" className="mb-3">{block.settings.heading}</Heading>
          <ul>
            {frame.contact.phone && <li><a href={`tel:${frame.contact.phone.replace(/[^\d+]/g, "")}`} className={link}>{frame.contact.phone}</a></li>}
            {frame.contact.email && <li><a href={`mailto:${frame.contact.email}`} className={link}>{frame.contact.email}</a></li>}
            {address && <li className="py-1 whitespace-pre-line">{address}</li>}
            {block.settings.hours && <li className="py-1">{block.settings.hours}</li>}
            <li><Link href={frame.paths.contact} className={link}>Write to us</Link></li>
            <li><Link href={frame.paths.track} className={link}>Track an order</Link></li>
          </ul>
        </div>,
      ];
    }
    if (block.type === "text") {
      if (!block.settings.text && !block.settings.heading) return [];
      return [
        <div key={block.id}>
          <Heading size="sm" className="mb-3">{block.settings.heading}</Heading>
          <RichText text={block.settings.text} className="space-y-3 text-(--quiet)" />
        </div>,
      ];
    }
    return [
      <div key={block.id}>
        <Heading size="sm" className="mb-3">{block.settings.heading}</Heading>
        {block.settings.text && <p className="mb-3 text-(--quiet)">{block.settings.text}</p>}
        <NewsletterForm buttonLabel={block.settings.buttonLabel || "Sign up"} successMessage="Thank you for signing up." />
      </div>,
    ];
  });
  return (
    <footer data-section={section.id} className="mt-auto text-[0.9em]" style={schemeStyle(s.colorScheme)}>
      {design === "classic" && <a href="#main" className="block border-b border-(--line) py-3 text-center text-xs font-medium hover:underline">Back to top</a>}
      {design === "food" && o?.fresh && (
        <div className="border-b border-(--line)">
          <div className="mx-auto grid max-w-(--container) gap-8 px-4 py-10 md:grid-cols-[1fr_auto] md:px-6">
            <div>
              <Heading size="sm" className="mb-3">Opening hours</Heading>
              <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-1">
                {o.hours.map((h) => <div key={h.day} className={clsx("contents", h.today && "font-semibold")}><dt>{h.day}</dt><dd>{h.text || "Closed"}</dd></div>)}
              </dl>
            </div>
            {o.fssai && <p className="self-end text-xs">FSSAI licence number {o.fssai}</p>}
          </div>
        </div>
      )}
      <div className={clsx("mx-auto max-w-(--container) px-4 md:px-6", design === "minimal" ? "py-24" : "py-12")}>
        {design === "bold" && <p aria-hidden className="mb-10 font-(family-name:--font-heading) text-[clamp(3.5rem,15vw,13rem)] leading-[0.85] break-words uppercase">{frame.storeName}</p>}
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">{columns}</div>
        <div className="mt-10 space-y-4 border-t border-(--line) pt-6 text-xs text-(--quiet)">
          {s.showPolicyLinks && frame.policies.length > 0 && (
            <ul className="flex flex-wrap gap-x-6">
              {frame.policies.map((p) => (
                <li key={p.href}><Link href={p.href} className={link}>{p.title}</Link></li>
              ))}
            </ul>
          )}
          {s.showPaymentIcons && frame.paymentMethods.length > 0 && <p>Pay with {frame.paymentMethods.join(", ")}</p>}
          <p>
            Sold by {frame.seller.legalName || frame.storeName}
            {frame.seller.gstin && `, GSTIN ${frame.seller.gstin}`}
          </p>
          <p>
            {s.copyrightText}
            {(s.showPoweredBy || frame.mustShowPoweredBy) && <span className="ml-3">Powered by Shopit</span>}
          </p>
        </div>
      </div>
    </footer>
  );
}

export function FloatingButtons({ globals, frame }: { globals: ThemeGlobals; frame: FrameData }) {
  const digits = frame.whatsappNumber?.replace(/\D/g, "") ?? "";
  return (
    <>
      {globals.social.backToTop && <BackToTop />}
      {globals.social.whatsappButton && digits.length >= 10 && (
        <WhatsAppButton number={digits.length === 10 ? `91${digits}` : digits} />
      )}
    </>
  );
}
