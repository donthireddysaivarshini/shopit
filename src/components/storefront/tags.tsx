"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { takePurchaseEventAction } from "@/lib/actions/tracking-actions";
import { onTrack, toGoogle, toMeta, track, type TrackEvent, type TrackItem } from "@/lib/tracking/events";
import { CONSENT_COOKIE, isConfirmationPath, isSensitivePath, type TagIds } from "@/lib/tracking/providers";

type Win = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; fbq?: ((...args: unknown[]) => void) & Record<string, unknown>; _fbq?: unknown; clarity?: ((...args: unknown[]) => void) & { q?: unknown[] }; __shopTags?: boolean };

const YEAR = 31_536_000;
const CHANGED = "shop:consent";
const readChoice = () => document.cookie.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=(yes|no)`))?.[1] ?? "";
const subscribe = (tell: () => void) => {
  window.addEventListener(CHANGED, tell);
  return () => window.removeEventListener(CHANGED, tell);
};
const choose = (value: "yes" | "no" | "") => {
  document.cookie = `${CONSENT_COOKIE}=${value}; path=/; max-age=${value ? YEAR : 0}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  window.dispatchEvent(new Event(CHANGED));
};

function addScript(src: string) {
  const el = document.createElement("script");
  el.async = true;
  el.src = src;
  // Tag Manager passes the key on to the tags inside the container of the merchant.
  el.nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ?? "";
  document.head.appendChild(el);
}

/** The ids were checked on the server and stand only inside encoded addresses or as arguments, never in script text. */
function load(ids: TagIds, purchaseOnly: boolean) {
  const w = window as Win;
  if (w.__shopTags) return;
  w.__shopTags = true;
  w.dataLayer ??= [];
  if (ids.GTM) {
    w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    addScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(ids.GTM)}`);
  } else if (ids.GA4) {
    // eslint-disable-next-line prefer-rest-params -- Google reads the arguments object itself
    w.gtag = function gtag() { w.dataLayer!.push(arguments); };
    w.gtag("js", new Date());
    w.gtag("config", ids.GA4);
    addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ids.GA4)}`);
  }
  if (ids.META_PIXEL) {
    const queue: unknown[] = [];
    const fbq = Object.assign((...args: unknown[]) => {
      const call = fbq.callMethod as ((...a: unknown[]) => void) | undefined;
      if (call) call.apply(fbq, args);
      else queue.push(args);
    }, { push: undefined as unknown, loaded: true, version: "2.0", queue, callMethod: undefined as unknown });
    fbq.push = fbq;
    w.fbq = fbq as unknown as Win["fbq"];
    w._fbq = fbq;
    fbq("init", ids.META_PIXEL);
    fbq("track", "PageView");
    addScript("https://connect.facebook.net/en_US/fbevents.js");
  }
  if (ids.CLARITY && !purchaseOnly) {
    const clarity: NonNullable<Win["clarity"]> = (...args) => void (clarity.q ??= []).push(args);
    w.clarity = clarity;
    clarity("consent");
    addScript(`https://www.clarity.ms/tag/${encodeURIComponent(ids.CLARITY)}`);
  }
}

function send(ids: TagIds, event: TrackEvent) {
  const w = window as Win;
  const google = toGoogle(event);
  if (ids.GTM) {
    w.dataLayer!.push({ ecommerce: null });
    w.dataLayer!.push(event.type === "search_submitted" || event.type === "newsletter_subscribed" ? { event: google.name, ...google.params } : { event: google.name, ecommerce: google.params });
  } else if (ids.GA4) w.gtag!("event", google.name, google.params);
  const meta = ids.META_PIXEL ? toMeta(event) : null;
  if (meta) w.fbq!("track", meta.name, meta.params, ...(meta.eventId ? [{ eventID: meta.eventId }] : []));
}

/**
 * Loads what the merchant connected: only on browsing pages, only after consent where the store asks for
 * it. Pages about money and accounts are opened fresh, so that nothing loaded before stays in memory there.
 */
export function Tags({ ids, needsConsent, ga4Server, param }: { ids: TagIds; needsConsent: boolean; ga4Server: boolean; param: string }) {
  const path = usePathname();
  const choice = useSyncExternalStore(subscribe, readChoice, () => "unknown");
  const [bag, setBag] = useState<{ items: TrackItem[]; valueInPaise: number } | null>(null);
  const allowed = choice === "yes" || (!needsConsent && choice === "");
  const browsing = !isSensitivePath(path);
  const confirmation = isConfirmationPath(path);

  useEffect(() => {
    if (!browsing || !allowed) return;
    load(ids, false);
    return onTrack((event) => {
      if (event.type === "cart_viewed") setBag({ items: event.items, valueInPaise: event.valueInPaise });
      send(ids, event);
    });
  }, [ids, browsing, allowed]);

  // The order page gets them for one report, handed out once by the server.
  useEffect(() => {
    if (!confirmation || !allowed) return;
    const ask = async () => {
      const event = await takePurchaseEventAction(param, path.split("/")[2]).catch(() => null);
      if (!event) return;
      // Analytics hears of it from the server then; telling it twice would count twice.
      const here = ga4Server ? { ...ids, GA4: undefined } : ids;
      load(here, true);
      send(here, event);
    };
    void ask();
    // The payment may be confirmed while the page is open.
    window.addEventListener("shop:order-confirmed", ask);
    return () => window.removeEventListener("shop:order-confirmed", ask);
  }, [ids, confirmation, allowed, ga4Server, param, path]);

  useEffect(() => {
    if (!browsing && (window as Win).__shopTags && !confirmation) window.location.reload();
  }, [browsing, confirmation, path]);
  useEffect(() => {
    const leave = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.origin !== location.origin || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || link.target || !isSensitivePath(link.pathname) || !(window as Win).__shopTags) return;
      if (link.pathname === "/checkout" && bag) track({ ...bag, type: "checkout_started" });
      e.preventDefault();
      e.stopPropagation();
      location.assign(link.href);
    };
    document.addEventListener("click", leave, true);
    return () => document.removeEventListener("click", leave, true);
  }, [bag]);

  if (!needsConsent || choice === "unknown" || !browsing) return null;
  if (choice !== "") {
    return (
      <button type="button" className="mx-auto block min-h-11 px-4 text-xs underline underline-offset-4" onClick={() => {
        choose("");
        if ((window as Win).__shopTags) window.location.reload();
      }}>Change cookie choice</button>
    );
  }
  const button = "min-h-11 flex-1 border border-black bg-white px-5 text-sm font-medium text-black";
  return (
    <section aria-label="Cookies" className="fixed inset-x-0 bottom-0 z-50 border-t border-black bg-white p-4 text-black">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-4">
        <p className="min-w-60 flex-1 text-sm">May we use cookies of outside services to see how our shop is used and to measure our advertising? The shop works the same without them.</p>
        <div className="flex w-full gap-3 sm:w-72">
          <button type="button" className={button} onClick={() => choose("no")}>Decline</button>
          <button type="button" className={button} onClick={() => choose("yes")}>Accept</button>
        </div>
      </div>
    </section>
  );
}
