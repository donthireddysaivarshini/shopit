"use client";

import clsx from "clsx";
import { Check, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { addToCartAction } from "@/lib/actions/cart-actions";
import { MAX_COMPARE } from "@/lib/catalog/compare";
import { notifyMeAction } from "@/lib/actions/shop-actions";
import { track } from "@/lib/tracking/events";
import { announceAdded, showMessage, useShop } from "./shop-client";

/** Puts a product without choices into the bag from a list. */
export function QuickAdd({ productId, name, label, className, compact = false }: { productId: string; name: string; label: string; className?: string; compact?: boolean }) {
  const shop = useShop();
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!shop) return null;
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`${label}: ${name}`}
      className={className}
      onClick={() =>
        start(async () => {
          const form = new FormData();
          form.set("quantity", "1");
          const result = await addToCartAction(shop.param, productId, form).catch(() => ({ error: "This did not work. Please try again." }));
          if (result.error) {
            showMessage({ text: result.error });
            return;
          }
          if ("added" in result && result.added) track({ type: "cart_item_added", item: result.added });
          const notice = "notice" in result && result.notice;
          announceAdded(shop, notice || `${name} is in your bag`, "View bag", Boolean(notice));
          router.refresh();
        })
      }
    >
      {pending ? "Adding..." : label}
      {compact && !pending && <Plus aria-hidden className="ml-1 inline h-3.5 w-3.5" />}
    </button>
  );
}

// ---------- Compare ----------


type Picked = { id: string; name: string };
const CHANGED = "shop:compare";
const compareKey = (storeId: string) => `compare:${storeId}`;
const readRaw = (storeId: string) => {
  try {
    return localStorage.getItem(compareKey(storeId)) ?? "[]";
  } catch {
    return "[]";
  }
};
function parse(raw: string): Picked[] {
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((p): p is Picked => typeof p?.id === "string" && typeof p?.name === "string").slice(0, MAX_COMPARE) : [];
  } catch {
    return [];
  }
}
function write(storeId: string, list: Picked[]) {
  try {
    localStorage.setItem(compareKey(storeId), JSON.stringify(list));
  } catch {
    // Private windows can refuse to store; everything else works.
  }
  window.dispatchEvent(new Event(CHANGED));
}
function useCompared(): Picked[] {
  const storeId = useShop()?.storeId ?? "";
  const raw = useSyncExternalStore(
    (notify) => {
      window.addEventListener(CHANGED, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(CHANGED, notify);
        window.removeEventListener("storage", notify);
      };
    },
    () => readRaw(storeId),
    () => "[]"
  );
  return useMemo(() => parse(raw), [raw]);
}

export function CompareToggle({ productId, name, className }: { productId: string; name: string; className?: string }) {
  const shop = useShop();
  const list = useCompared();
  if (!shop) return null;
  const chosen = list.some((p) => p.id === productId);
  return (
    <label className={clsx("inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs", className)}>
      <input
        type="checkbox"
        checked={chosen}
        className="h-4 w-4 accent-(--c-primary)"
        onChange={() => {
          if (chosen) write(shop.storeId, list.filter((p) => p.id !== productId));
          else if (list.length >= MAX_COMPARE) showMessage({ text: `You can compare ${MAX_COMPARE} products at once. Take one away first.` });
          else write(shop.storeId, [...list, { id: productId, name }]);
        }}
      />
      Compare<span className="sr-only"> {name}</span>
    </label>
  );
}

/** Stays at the bottom while products are chosen, so nobody has to remember them. */
export function CompareTray({ href }: { href: string }) {
  const shop = useShop();
  const list = useCompared();
  if (!shop || list.length === 0) return null;
  return (
    <div role="region" aria-label="Products to compare" className="sticky bottom-0 z-30 border-t border-(--c-border) bg-(--c-bg) text-(--c-text) shadow-[0_-4px_16px_rgb(0_0_0/0.08)]">
      <div className="mx-auto flex max-w-(--container) flex-wrap items-center gap-3 px-4 py-2 text-xs md:px-6">
        <ul className="flex min-w-0 flex-1 flex-wrap gap-2">
          {list.map((p) => (
            <li key={p.id} className="inline-flex max-w-48 items-center rounded-(--r-corner) border border-(--c-border) pl-3">
              <span className="truncate">{p.name}</span>
              <button type="button" aria-label={`Do not compare ${p.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center" onClick={() => write(shop.storeId, list.filter((x) => x.id !== p.id))}><X aria-hidden className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
        {list.length > 1
          ? <Link href={`${href}?ids=${list.map((p) => p.id).join(",")}`} className="inline-flex min-h-11 items-center rounded-(--r-button) bg-(--c-primary) px-6 font-medium text-(--c-primary-text)">Compare {list.length} products</Link>
          : <p>Choose one more to compare</p>}
      </div>
    </div>
  );
}

export function RemoveCompared({ productId, name, href }: { productId: string; name: string; href: string }) {
  const shop = useShop();
  const router = useRouter();
  return (
    <button type="button" aria-label={`Remove ${name} from the comparison`} className="min-h-9 text-xs underline underline-offset-2" onClick={() => {
      if (shop) write(shop.storeId, parse(readRaw(shop.storeId)).filter((p) => p.id !== productId));
      router.push(href);
    }}>Remove</button>
  );
}

// ---------- Launch ----------

const parts = (ms: number) => [
  ["days", Math.floor(ms / 86_400_000)], ["hours", Math.floor(ms / 3_600_000) % 24], ["minutes", Math.floor(ms / 60_000) % 60], ["seconds", Math.floor(ms / 1000) % 60],
] as const;

/** Counts down to a moment, then loads the page again so the product can be bought. The date is always written too. */
export function Countdown({ to, className }: { to: string; className?: string }) {
  const router = useRouter();
  const target = new Date(to).getTime();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    let done = false;
    const tick = () => {
      const next = Math.max(0, target - Date.now());
      setLeft(next);
      if (next === 0 && !done) {
        done = true;
        router.refresh();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [target, router]);
  return (
    // Not read out every second; the date beside it says the same.
    <p role="timer" aria-live="off" aria-label="Time left" className={clsx("flex gap-3 tabular-nums", className)}>
      {parts(left ?? 0).map(([name, value]) => (
        <span key={name} className="flex min-w-12 flex-col items-center">
          <span className="text-[2em] leading-none">{left === null ? "--" : String(value).padStart(2, "0")}</span>
          <span className="mt-1 text-[11px] tracking-normal normal-case">{name}</span>
        </span>
      ))}
    </p>
  );
}

export function NotifyMe({ productId, label, buttonClassName }: { productId: string; label: string; buttonClassName: string }) {
  const shop = useShop();
  const id = useId();
  const [pending, start] = useTransition();
  const [state, setState] = useState<{ error: string | null } | null>(null);
  if (!shop) return null;
  if (state && state.error === null) return <p role="status" className="flex items-center gap-2 text-sm"><Check aria-hidden className="h-4 w-4" /> We will write to you once, when you can buy it.</p>;
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const email = String(new FormData(e.currentTarget).get("email") ?? "");
        start(async () => setState(await notifyMeAction(shop.param, productId, email).catch(() => ({ error: "This did not work. Please try again." }))));
      }}
    >
      <label htmlFor={id} className="block text-sm">{label}</label>
      <div className="flex flex-wrap gap-2">
        <input id={id} name="email" type="email" required maxLength={254} autoComplete="email" placeholder="Email address" aria-describedby={state?.error ? `${id}-error` : undefined} className="min-h-11 min-w-0 flex-1 rounded-(--r-corner) border border-(--c-border) bg-transparent px-3 text-sm" />
        <button type="submit" disabled={pending} className={buttonClassName}>{pending ? "..." : "Tell me"}</button>
      </div>
      {state?.error && <p id={`${id}-error`} role="alert" className="text-xs">{state.error}</p>}
    </form>
  );
}
