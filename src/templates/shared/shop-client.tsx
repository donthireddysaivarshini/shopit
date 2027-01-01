"use client";

import clsx from "clsx";
import { Heart, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { getRecentlyViewedAction, subscribeNewsletterAction } from "@/lib/actions/shop-actions";
import { toggleWishlistAction } from "@/lib/actions/wishlist-actions";
import { thumbnailUrl } from "@/lib/image-sizes";
import { formatPaise } from "@/lib/money";
import type { ProductCardData } from "../core/settings";

/** What small parts anywhere on the page need to know about this shop and shopper. */
type Shop = { param: string; storeId: string; wishlist: string[]; cartHref: string; /** The bag opens at the side after adding. */ drawer?: boolean };
const ShopContext = createContext<Shop | null>(null);

export function ShopProvider({ shop, children }: { shop: Shop; children: ReactNode }) {
  return <ShopContext value={shop}>{children}</ShopContext>;
}
export const useShop = () => useContext(ShopContext);

// ---------- Short messages ----------

type Message = { text: string; link?: { href: string; label: string } };
const TOAST = "shop:message";
export const showMessage = (message: Message) => window.dispatchEvent(new CustomEvent<Message>(TOAST, { detail: message }));

export const BAG_OPEN = "shop:bag";
/** Something went into the bag: the bag itself, or a short message, as the merchant wants it. News always gets its message. */
export function announceAdded(shop: Shop, text: string, linkLabel: string, isNews: boolean) {
  if (shop.drawer) window.dispatchEvent(new Event(BAG_OPEN));
  if (!shop.drawer || isNews) showMessage({ text, link: { href: shop.cartHref, label: linkLabel } });
}

export function Messages() {
  const [message, setMessage] = useState<Message | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (event: Event) => {
      clearTimeout(timer);
      setMessage((event as CustomEvent<Message>).detail);
      timer = setTimeout(() => setMessage(null), 5000);
    };
    window.addEventListener(TOAST, show);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(TOAST, show);
    };
  }, []);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
      {message && (
        <p className="pointer-events-auto flex items-center gap-4 bg-(--c-primary) px-5 py-3 text-[13px] text-(--c-primary-text) shadow-lg">
          {message.text}
          {message.link && <Link href={message.link.href} className="underline underline-offset-2">{message.link.label}</Link>}
        </p>
      )}
    </div>
  );
}

// ---------- Wishlist ----------

export function WishlistHeart({ productId, name, withText = false }: { productId: string; name: string; withText?: boolean }) {
  const shop = useShop();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flipped, setFlipped] = useState<boolean | null>(null);
  if (!shop) return null;
  const saved = flipped ?? shop.wishlist.includes(productId);
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={withText ? undefined : `${saved ? "Remove from" : "Add to"} wishlist: ${name}`}
      disabled={pending}
      className={clsx("inline-flex min-h-11 min-w-11 items-center justify-center gap-2", withText && "text-xs underline-offset-4 hover:underline")}
      onClick={() => {
        setFlipped(!saved);
        start(async () => {
          await toggleWishlistAction(shop.param, productId);
          router.refresh();
        });
      }}
    >
      <Heart aria-hidden strokeWidth={1.5} className={clsx("h-5 w-5", !withText && "drop-shadow-[0_0_2px_#fff]", saved && "fill-current")} />
      {withText && (saved ? "Saved in wishlist" : "Add to wishlist")}
    </button>
  );
}

// ---------- Recently viewed ----------

const recentKey = (storeId: string) => `recent:${storeId}`;
function readRecent(storeId: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(recentKey(storeId)) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function RememberProduct({ productId }: { productId: string }) {
  const shop = useShop();
  useEffect(() => {
    if (!shop) return;
    try {
      localStorage.setItem(recentKey(shop.storeId), JSON.stringify([productId, ...readRecent(shop.storeId).filter((id) => id !== productId)].slice(0, 8)));
    } catch {
      // Private windows can refuse to store; the shop works without it.
    }
  }, [shop, productId]);
  return null;
}

/** Draws nothing until there is something to show, so the page never jumps for a new shopper. */
export function RecentlyViewedList({ limit, exclude, render }: { limit: number; exclude?: string; render: (products: ProductCardData[]) => ReactNode }) {
  const shop = useShop();
  const [products, setProducts] = useState<ProductCardData[]>([]);
  useEffect(() => {
    if (!shop) return;
    const ids = readRecent(shop.storeId).filter((id) => id !== exclude);
    if (ids.length === 0) return;
    let current = true;
    getRecentlyViewedAction(shop.param, ids).then((found) => current && setProducts(found.slice(0, limit)), () => undefined);
    return () => {
      current = false;
    };
  }, [shop, limit, exclude]);
  return products.length > 0 ? render(products) : null;
}

// ---------- Newsletter ----------

export function NewsletterForm({ buttonLabel, successMessage }: { buttonLabel: string; successMessage: string }) {
  const shop = useShop();
  const id = useId();
  const [state, setState] = useState<{ error: string | null } | null>(null);
  const [pending, start] = useTransition();
  if (state && !state.error) return <p role="status">{successMessage}</p>;
  return (
    <form
      className="flex flex-wrap items-stretch gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const email = String(new FormData(e.currentTarget).get("email") ?? "");
        if (shop) start(async () => setState(await subscribeNewsletterAction(shop.param, email)));
      }}
    >
      <label htmlFor={id} className="sr-only">Email address</label>
      <input id={id} name="email" type="email" required maxLength={254} autoComplete="email" placeholder="Email address" aria-describedby={state?.error ? `${id}-error` : undefined} className="min-h-11 min-w-0 flex-1 rounded-(--r-corner) border border-(--line) bg-transparent px-3 placeholder:text-(--quiet)" />
      <button type="submit" disabled={pending} className="min-h-11 rounded-(--r-button) border border-(--fg) bg-(--fg) px-6 text-xs font-medium text-(--bg) disabled:opacity-50">{pending ? "..." : buttonLabel}</button>
      {state?.error && <p id={`${id}-error`} role="alert" className="w-full text-xs">{state.error}</p>}
    </form>
  );
}

// ---------- Search with suggestions ----------

type Suggested = { products: { name: string; href: string; priceInPaise: number; image: string | null }[]; groups: { name: string; href: string }[] };

export function SearchField({ action, suggestPath, wide = false }: { action: string; suggestPath: string; /** The main way into the shop, not a small extra. */ wide?: boolean }) {
  const id = useId();
  const router = useRouter();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; result: Suggested } | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLFormElement>(null);
  const q = text.trim();

  useEffect(() => {
    if (q.length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${suggestPath}?q=${encodeURIComponent(q)}`, { signal: abort.signal });
        if (res.ok) {
          setFound({ q, result: (await res.json()) as Suggested });
          setActive(-1);
        }
      } catch {
        // A newer question replaced this one, or the network failed: Enter still searches.
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [q, suggestPath]);

  const items = found && q.length >= 2 ? [...found.result.groups.map((g) => ({ ...g, image: null, price: null as number | null })), ...found.result.products.map((p) => ({ ...p, price: p.priceInPaise as number | null }))] : [];
  const shown = open && q.length >= 2 && found !== null && found.q === q;

  return (
    <form
      ref={box}
      action={action}
      role="search"
      className={clsx("relative flex items-center max-lg:hidden", wide ? "rounded-(--r-corner) border border-(--c-border) bg-(--c-bg) pl-3 text-(--c-text)" : "mr-3 border-b border-(--line)")}
      onBlur={(e) => !box.current?.contains(e.relatedTarget) && setOpen(false)}
      onSubmit={(e) => {
        if (shown && active >= 0) {
          e.preventDefault();
          setOpen(false);
          router.push(items[active].href);
        }
      }}
    >
      <Search className="h-4 w-4" strokeWidth={1.5} aria-hidden />
      <input
        type="search"
        name="q"
        role="combobox"
        aria-label="Search products"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        placeholder="Search"
        minLength={2}
        maxLength={100}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (!shown || items.length === 0 || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
          e.preventDefault();
          setActive((i) => (e.key === "ArrowDown" ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1));
        }}
        className={clsx("bg-transparent px-2 outline-none placeholder:text-(--quiet)", wide ? "h-11 min-w-0 flex-1 text-sm" : "h-10 w-36 text-xs xl:w-48")}
      />
      {shown && (
        <div className={clsx("absolute top-full right-0 z-50 border border-(--c-border) bg-(--c-bg) text-(--c-text) shadow-lg", wide ? "left-0" : "w-80")}>
          {items.length === 0 && <p role="status" className="p-4 text-xs">No results for “{q}”</p>}
          <ul id={`${id}-list`} role="listbox" aria-label="Suggestions">
            {items.map((item, i) => (
              <li key={item.href} id={`${id}-${i}`} role="option" aria-selected={i === active}>
                <Link href={item.href} tabIndex={-1} onClick={() => setOpen(false)} className={clsx("flex min-h-11 items-center gap-3 px-3 py-2 text-xs", i === active ? "bg-(--c-surface)" : "hover:bg-(--c-surface)")}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a stored small size */}
                  {item.image && <img src={thumbnailUrl(item.image)} alt="" className="h-12 w-9 object-cover" />}
                  <span className="flex-1">{item.name}</span>
                  {item.price !== null && <span>{formatPaise(item.price)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

// ---------- WhatsApp ----------

export function WhatsAppButton({ number }: { number: string }) {
  return (
    <a
      href={`https://wa.me/${number}`}
      target="_blank"
      rel="noopener noreferrer"
      className="fixed right-4 bottom-5 z-30 inline-flex min-h-11 items-center rounded-full bg-(--c-primary) px-5 text-xs font-medium text-(--c-primary-text) shadow-lg max-md:bottom-24"
      onClick={(e) => {
        // On a product page the message names the product. Asked at the click: only then the page is known.
        const onProduct = /\/products\/[^/]+$/.test(window.location.pathname);
        const name = document.querySelector("h1")?.textContent;
        const text = onProduct && name ? `Hello, I have a question about ${name}: ${window.location.href.split("?")[0]}` : "";
        e.currentTarget.href = `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
      }}
    >
      Chat on WhatsApp
    </a>
  );
}
