"use client";

import clsx from "clsx";
import { ChevronLeft, ChevronRight, Menu, Pause, Play, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { MenuNode } from "../../core/settings";

const QUIET = "(prefers-reduced-motion: reduce)";
const useReducedMotion = () =>
  useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(QUIET);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(QUIET).matches,
    () => false
  );

/** Shows one child after the other. Stops under the mouse, with keyboard focus inside, and on request. */
function useRotation(count: number, seconds: number, enabled: boolean) {
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const running = enabled && count > 1 && !held && !paused && !reduced;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % count), seconds * 1000);
    return () => clearTimeout(timer);
  }, [running, index, count, seconds]);
  return { index: count > 0 ? index % count : 0, setIndex, setHeld, paused, setPaused, automatic: enabled && count > 1 && !reduced };
}

export function Announcements({ messages, seconds, dismissible, storageKey }: { messages: ReactNode[]; seconds: number; dismissible: boolean; storageKey: string }) {
  const { index, setHeld } = useRotation(messages.length, seconds, true);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    // Read after the first render, so server and browser agree on the first picture.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (dismissible && sessionStorage.getItem(storageKey)) setClosed(true);
  }, [dismissible, storageKey]);
  if (closed) return null;
  return (
    <div className="relative px-10 py-2 text-center text-xs tracking-wide" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div className="grid">
        {messages.map((message, i) => (
          <div key={i} inert={i !== index} className={clsx("col-start-1 row-start-1 transition-opacity duration-700 motion-reduce:transition-none", i === index ? "opacity-100" : "opacity-0")}>
            {message}
          </div>
        ))}
      </div>
      {dismissible && (
        <button
          type="button"
          aria-label="Close announcement"
          className="absolute top-1/2 right-1 flex h-9 w-9 -translate-y-1/2 items-center justify-center"
          onClick={() => {
            sessionStorage.setItem(storageKey, "1");
            setClosed(true);
          }}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

export function Slides({
  slides, autoplay, seconds, transition, arrows, indicators, pauseOnHover, className,
}: {
  slides: ReactNode[]; autoplay: boolean; seconds: number; transition: "fade" | "slide"; arrows: boolean; indicators: boolean; pauseOnHover: boolean; className: string;
}) {
  const { index, setIndex, setHeld, paused, setPaused, automatic } = useRotation(slides.length, seconds, autoplay);
  const touch = useRef<number | null>(null);
  const go = (to: number) => setIndex((to + slides.length) % slides.length);
  if (slides.length === 1) return <div className={clsx("relative overflow-hidden", className)}>{slides[0]}</div>;
  const arrow = "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center bg-white/80 text-black hover:bg-white";
  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label="Highlights"
      className={clsx("relative overflow-hidden", className)}
      onMouseEnter={() => pauseOnHover && setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const moved = e.changedTouches[0].clientX - (touch.current ?? e.changedTouches[0].clientX);
        if (Math.abs(moved) > 50) go(index + (moved < 0 ? 1 : -1));
        touch.current = null;
      }}
    >
      {slides.map((slide, i) => (
        <div
          key={i}
          role="group"
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${slides.length}`}
          inert={i !== index}
          className="absolute inset-0 transition-all duration-1000 motion-reduce:transition-none"
          style={transition === "fade" ? { opacity: i === index ? 1 : 0 } : { transform: `translateX(${(i - index) * 100}%)` }}
        >
          {slide}
        </div>
      ))}
      {arrows && (
        <>
          <button type="button" aria-label="Previous slide" className={clsx(arrow, "left-3 max-md:hidden")} onClick={() => go(index - 1)}>
            <ChevronLeft aria-hidden />
          </button>
          <button type="button" aria-label="Next slide" className={clsx(arrow, "right-3 max-md:hidden")} onClick={() => go(index + 1)}>
            <ChevronRight aria-hidden />
          </button>
        </>
      )}
      <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-center">
        {indicators &&
          slides.map((_, i) => (
            <button key={i} type="button" aria-label={`Show slide ${i + 1}`} aria-current={i === index} onClick={() => go(i)} className="flex h-11 w-11 items-center justify-center">
              <span className={clsx("block h-0.5 w-8 bg-white shadow-sm", i !== index && "opacity-50")} />
            </button>
          ))}
        {automatic && (
          <button type="button" aria-label={paused ? "Start changing slides" : "Stop changing slides"} className="flex h-11 w-11 items-center justify-center text-white" onClick={() => setPaused(!paused)}>
            {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />}
          </button>
        )}
      </div>
    </div>
  );
}

/** Keeps the header at the top and draws its line once the page has moved. */
export function StickyShell({ sticky, children }: { sticky: boolean; children: ReactNode }) {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!sticky) return;
    const check = () => setMoved(window.scrollY > 8);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [sticky]);
  return <div data-sticky-header={sticky || undefined} className={clsx("z-40 border-b transition-colors", sticky && "sticky top-0", moved ? "border-(--line)" : "border-transparent")}>{children}</div>;
}

export function MobileMenu({ items, account, poster = false, children }: { items: MenuNode[]; account: { href: string; label: string } | null; /** Fills the screen with large words. */ poster?: boolean; children?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const close = () => dialog.current?.close();
  // The page behind the menu changed: the menu has done its work.
  useEffect(() => close(), [pathname]);
  const row = clsx("flex min-h-11 w-full items-center py-2", poster && "font-(family-name:--font-heading) text-4xl uppercase");
  return (
    <>
      <button type="button" aria-label="Open menu" aria-haspopup="dialog" className="-ml-2 flex h-11 w-11 items-center justify-center lg:hidden" onClick={() => dialog.current?.showModal()}>
        <Menu className="h-5 w-5" aria-hidden />
      </button>
      {/* A real dialog: the browser keeps the focus inside, closes on Escape and gives the focus back. */}
      <dialog
        ref={dialog}
        aria-label="Menu"
        onClick={(e) => e.target === e.currentTarget && close()}
        className={clsx("theme-drawer m-0 h-dvh max-h-none overflow-y-auto p-5 backdrop:bg-black/50", poster ? "w-full max-w-none bg-(--c-primary) text-(--c-primary-text)" : "w-[82%] max-w-96 bg-(--c-bg) text-(--c-text)")}
      >
        <div className="mb-3 flex justify-end">
          <button type="button" aria-label="Close menu" className="flex h-11 w-11 items-center justify-center" onClick={close}>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {children}
        <nav aria-label="Main">
          <ul className="divide-y divide-(--c-border)">
            {items.map((item) => (
              <li key={item.id}>
                {item.children.length > 0 ? (
                  <details>
                    <summary className={clsx(row, "cursor-pointer justify-between")}>{item.label}</summary>
                    <ul className="pb-2 pl-4">
                      <li>
                        <Link href={item.href} className={row} onClick={close}>
                          All {item.label}
                        </Link>
                      </li>
                      {item.children.map((child) => (
                        <li key={child.id}>
                          <Link href={child.href} className={row} onClick={close}>
                            {child.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <Link href={item.href} className={row} onClick={close}>
                    {item.label}
                  </Link>
                )}
              </li>
            ))}
            {account && (
              <li>
                <Link href={account.href} className={row} onClick={close}>
                  {account.label}
                </Link>
              </li>
            )}
          </ul>
        </nav>
      </dialog>
    </>
  );
}

export function BackToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const check = () => setShown(window.scrollY > 800);
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);
  if (!shown) return null;
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="fixed right-4 bottom-20 z-40 flex h-11 items-center border border-(--c-border) bg-(--c-bg) px-3 text-xs text-(--c-text)">
      Back to top
    </button>
  );
}

/**
 * The line of the timeline fills while the shopper scrolls and each stage lights up when it is reached.
 * Without script or with reduced motion everything is simply shown complete.
 */
export function TimelineTrack({ children }: { children: ReactNode }) {
  const list = useRef<HTMLOListElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const el = list.current;
    if (!el || reduced || el.closest('[data-animations="off"]')) return;
    const draw = () => {
      const line = window.innerHeight * 0.6;
      const box = el.getBoundingClientRect();
      el.style.setProperty("--filled", String(Math.min(1, Math.max(0, (line - box.top) / box.height))));
      for (const stage of el.querySelectorAll<HTMLElement>("[data-stage]")) stage.dataset.lit = stage.getBoundingClientRect().top < line ? "yes" : "no";
    };
    draw();
    window.addEventListener("scroll", draw, { passive: true });
    window.addEventListener("resize", draw);
    return () => {
      window.removeEventListener("scroll", draw);
      window.removeEventListener("resize", draw);
      el.style.removeProperty("--filled");
      for (const stage of el.querySelectorAll<HTMLElement>("[data-stage]")) delete stage.dataset.lit;
    };
  }, [reduced]);
  return (
    <ol ref={list} className="relative mx-auto max-w-4xl space-y-12 pl-8 md:pl-0">
      <span aria-hidden className="absolute inset-y-0 left-0 w-px bg-(--line) md:left-1/2">
        <span className="block h-full w-full origin-top bg-(--mark)" style={{ transform: "scaleY(var(--filled, 1))" }} />
      </span>
      {children}
    </ol>
  );
}

/** With a photo, nothing is loaded from the video service before the shopper presses play. */
export function VideoFrame({ videoId, title, poster }: { videoId: string; title: string; poster: ReactNode }) {
  const [playing, setPlaying] = useState(!poster);
  if (!playing) {
    return (
      <button type="button" aria-label={`Play video: ${title}`} onClick={() => setPlaying(true)} className="group relative block aspect-video w-full overflow-hidden">
        {poster}
        <span aria-hidden className="absolute top-1/2 left-1/2 flex h-16 w-16 -translate-1/2 items-center justify-center rounded-full bg-black/70 text-white transition-transform group-hover:scale-110"><Play className="h-7 w-7" /></span>
      </button>
    );
  }
  return (
    <iframe
      src={`https://www.youtube-nocookie.com/embed/${videoId}${poster ? "?autoplay=1" : ""}`}
      title={title}
      loading="lazy"
      allow="autoplay; encrypted-media; picture-in-picture"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      className="aspect-video w-full border-0"
    />
  );
}
