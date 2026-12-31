"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Categories that stay in view, the current one marked, and "only vegetarian". */
export function MenuFrame({ categories, navigation, dietFilter, children }: { categories: { id: string; name: string }[]; navigation: boolean; dietFilter: boolean; children: ReactNode }) {
  const [current, setCurrent] = useState(categories[0]?.id);
  const [vegOnly, setVegOnly] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  /** Below the header, however high the logo makes it; at the top when the header scrolls away. */
  const [top, setTop] = useState(0);
  useEffect(() => {
    const header = document.querySelector<HTMLElement>("[data-sticky-header]");
    if (!header) return;
    const watch = new ResizeObserver(() => setTop(header.offsetHeight));
    watch.observe(header);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!navigation) return;
    const watch = new IntersectionObserver((entries) => {
      const seen = entries.find((e) => e.isIntersecting);
      if (seen) setCurrent(seen.target.id.slice("menu-".length));
    }, { rootMargin: "-25% 0px -65% 0px" });
    for (const { id } of categories) {
      const part = document.getElementById(`menu-${id}`);
      if (part) watch.observe(part);
    }
    return () => watch.disconnect();
  }, [navigation, categories]);
  useEffect(() => {
    const link = list.current?.querySelector<HTMLElement>(`[data-for="${CSS.escape(current ?? "")}"]`);
    if (link && list.current) list.current.scrollTo({ left: link.offsetLeft - 24, behavior: "smooth" });
  }, [current]);
  return (
    <div className={clsx(vegOnly && "[&_[data-has-veg=false]]:hidden [&_[data-veg=false]]:hidden")}>
      {(navigation || dietFilter) && (
        <div className={clsx("z-20 border-y border-(--line) bg-(--bg)", navigation && "sticky")} style={{ top }}>
          <div className="mx-auto flex max-w-(--container) items-center gap-4 px-4 md:px-6">
            {navigation && (
              <nav aria-label="Menu categories" className="min-w-0 flex-1">
                <ul ref={list} className="theme-snap relative flex gap-1 overflow-x-auto">
                  {categories.map((c) => (
                    <li key={c.id} data-for={c.id} className="shrink-0">
                      <a href={`#menu-${c.id}`} aria-current={current === c.id ? "true" : undefined} className={clsx("flex min-h-12 items-center border-b-3 px-3 text-[0.95em]", current === c.id ? "border-(--c-primary) font-semibold" : "border-transparent")}>{c.name}</a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            {dietFilter && (
              <label className="flex min-h-12 shrink-0 cursor-pointer items-center gap-2 text-[0.93em]">
                <input type="checkbox" checked={vegOnly} onChange={(e) => setVegOnly(e.target.checked)} className="h-4 w-4 accent-[#0b7a2f]" /> Veg only
              </label>
            )}
          </div>
        </div>
      )}
      <div className="mx-auto max-w-(--container) px-4 md:px-6">{children}</div>
    </div>
  );
}
