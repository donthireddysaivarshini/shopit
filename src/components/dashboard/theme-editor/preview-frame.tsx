"use client";

import clsx from "clsx";
import { Monitor, Smartphone } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

const DESKTOP_WIDTH = 1280;
const PHONE_WIDTH = 390;

/** The real shop with the unpublished design. The layout for computers is shown smaller, never squeezed. */
export function PreviewFrame({ src, title, frame }: { src: string; title: string; frame: RefObject<HTMLIFrameElement | null> }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"desktop" | "phone">("desktop");
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const wanted = view === "desktop" ? DESKTOP_WIDTH : PHONE_WIDTH;
  const scale = size.width ? Math.min(1, size.width / wanted) : 1;
  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100">
      <div className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-white px-3 py-1.5">
        <p className="text-xs font-medium text-neutral-700">Live preview of your real shop</p>
        <div role="group" aria-label="Screen size" className="flex">
          {([["desktop", "Computer", Monitor], ["phone", "Phone", Smartphone]] as const).map(([key, label, Icon]) => (
            <button key={key} type="button" aria-label={label} aria-pressed={view === key} onClick={() => setView(key)} className={clsx("flex h-10 w-10 items-center justify-center rounded-lg", view === key && "bg-neutral-100")}><Icon className="h-4 w-4" aria-hidden /></button>
          ))}
        </div>
      </div>
      <div ref={box} className="relative h-[70dvh] min-h-100 overflow-hidden">
        <iframe
          ref={frame}
          title={title}
          src={src}
          className="absolute top-0 left-1/2 max-w-none origin-top bg-white"
          style={{ width: wanted, height: size.height ? size.height / scale : "100%", transform: `translateX(-50%) scale(${scale})` }}
        />
      </div>
    </div>
  );
}
