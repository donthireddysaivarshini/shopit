"use client";

import { SlidersHorizontal, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";

/** Sends the chosen filters as one tidy address. Without JavaScript the browser sends the same form. */
function useFilterForm() {
  const router = useRouter();
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const grouped = new Map<string, string[]>();
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value.trim()) grouped.set(name, [...(grouped.get(name) ?? []), value.trim()]);
    }
    const query = new URLSearchParams([...grouped].map(([name, values]) => [name, values.join(",")])).toString().replaceAll("%2C", ",");
    router.push(query ? `?${query}` : event.currentTarget.action.split("?")[0], { scroll: false });
  };
}

export function FilterDrawer({ count, total, children, action }: { count: number; total: number; children: ReactNode; action: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submit = useFilterForm();
  return (
    <>
      <button type="button" aria-haspopup="dialog" className="inline-flex min-h-11 items-center gap-2 text-xs" onClick={() => dialog.current?.showModal()}>
        <SlidersHorizontal className="h-4 w-4" aria-hidden /> Filter{count > 0 && ` (${count})`}
      </button>
      <dialog ref={dialog} aria-label="Filters" onClick={(e) => e.target === e.currentTarget && dialog.current?.close()} className="fashion-drawer m-0 h-dvh max-h-none w-[88%] max-w-96 bg-(--c-bg) text-(--c-text) backdrop:bg-black/50">
        <form
          method="get"
          action={action}
          className="flex h-full flex-col"
          onSubmit={(e) => {
            submit(e);
            dialog.current?.close();
          }}
        >
          <div className="flex items-center justify-between border-b border-(--c-border) px-5 py-2">
            <p className="font-medium">Filters</p>
            <button type="button" aria-label="Close filters" className="-mr-3 flex h-11 w-11 items-center justify-center" onClick={() => dialog.current?.close()}>
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-5">{children}</div>
          <div className="border-t border-(--c-border) p-4">
            <button type="submit" className="min-h-11 w-full rounded-(--r-button) bg-(--c-primary) text-xs font-medium text-(--c-primary-text)">
              Show products
            </button>
            <p className="mt-2 text-center text-xs text-(--c-muted)">{total} shown now</p>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function FilterSidebar({ children, action }: { children: ReactNode; action: string }) {
  const submit = useFilterForm();
  return (
    <form method="get" action={action} aria-label="Filters" onSubmit={submit} onChange={(e) => (e.target as unknown as HTMLInputElement).type === "checkbox" && e.currentTarget.requestSubmit()}>
      {children}
      <button type="submit" className="mt-4 min-h-11 w-full border border-(--c-text) text-xs">
        Apply
      </button>
    </form>
  );
}

export function SortSelect({ value, options, hrefs }: { value: string; options: { value: string; label: string }[]; hrefs: Record<string, string> }) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-xs">
      <span className="max-sm:sr-only">Sort by</span>
      <select value={value} onChange={(e) => router.push(hrefs[e.target.value], { scroll: false })} className="min-h-11 bg-transparent">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * "Load more" is a real link to the next page. With JavaScript the products of that page are taken
 * from it and added below, so there is one source for both ways.
 */
export function LoadMore({ href, listId, remaining }: { href: string; listId: string; remaining: number }) {
  const [next, setNext] = useState<{ href: string; remaining: number } | null>({ href, remaining });
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const router = useRouter();
  if (!next) return null;

  async function load(target: string) {
    setState("busy");
    try {
      const res = await fetch(target);
      if (!res.ok) throw new Error(String(res.status));
      const page = new DOMParser().parseFromString(await res.text(), "text/html");
      const incoming = page.getElementById(listId);
      const list = document.getElementById(listId);
      if (!incoming || !list) throw new Error("list missing");
      const known = new Set([...list.children].map((li) => li.getAttribute("data-product")));
      const added = [...incoming.children].filter((li) => !known.has(li.getAttribute("data-product"))).map((li) => document.importNode(li, true));
      list.append(...added);
      added[0]?.querySelector("a")?.focus({ preventScroll: true });
      window.history.replaceState(window.history.state, "", target);
      const link = page.querySelector<HTMLAnchorElement>("a[data-load-more]");
      setNext(link ? { href: link.getAttribute("href")!, remaining: Number(link.dataset.remaining) } : null);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="mt-10 text-center" aria-live="polite">
      <a
        href={next.href}
        data-load-more
        data-remaining={next.remaining}
        aria-disabled={state === "busy"}
        className="inline-flex min-h-11 items-center border border-(--c-text) px-8 text-xs"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          if (state !== "busy") void load(next.href);
        }}
      >
        {state === "busy" ? "Loading..." : `Load more (${next.remaining} left)`}
      </a>
      {state === "failed" && (
        <p role="alert" className="mt-2 text-xs">
          The products could not be loaded. <button type="button" className="underline" onClick={() => router.push(next.href)}>Open the next page</button>
        </p>
      )}
    </div>
  );
}
