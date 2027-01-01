"use client";

import clsx from "clsx";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

export const SCREENS = [
  { key: "desktop", label: "Computer", icon: Monitor, width: 1280 },
  { key: "tablet", label: "Tablet", icon: Tablet, width: 768 },
  { key: "phone", label: "Phone", icon: Smartphone, width: 390 },
] as const;
export type Screen = (typeof SCREENS)[number]["key"];

export function ScreenButtons({ screens = SCREENS, value, onChange }: { screens?: readonly (typeof SCREENS)[number][]; value: Screen; onChange: (screen: Screen) => void }) {
  return (
    <div role="group" aria-label="Screen size" className="flex">
      {screens.map(({ key, label, icon: Icon }) => (
        <button key={key} type="button" aria-label={label} title={label} aria-pressed={value === key} onClick={() => onChange(key)} className={clsx("flex h-10 w-10 items-center justify-center rounded-lg", value === key && "bg-neutral-200")}><Icon className="h-4 w-4" aria-hidden /></button>
      ))}
    </div>
  );
}

/**
 * The real shop in a window as wide as the chosen screen. When there is less room it is shown smaller,
 * never squeezed: a squeezed window would show the phone layout and call it a computer.
 * Give it another "key" for another address, so that it shows again that it is loading.
 */
export function ScaledFrame({ src, title, frame, screen }: { src: string; title: string; frame: RefObject<HTMLIFrameElement | null>; screen: Screen }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const { width } = SCREENS.find((s) => s.key === screen)!;
  // A computer is as wide as there is room, from 1280 on; a tablet and a phone have their own width.
  const wanted = screen === "desktop" ? Math.max(width, size.width) : width;
  const scale = size.width ? Math.min(1, size.width / wanted) : 1;
  return (
    <div ref={box} className="relative h-full w-full overflow-hidden">
      <iframe
        ref={frame}
        title={title}
        src={src}
        onLoad={() => setLoading(false)}
        className={clsx("absolute top-0 left-1/2 max-w-none origin-top bg-white", screen !== "desktop" && "shadow-lg")}
        style={{ width: wanted, height: size.height ? size.height / scale : "100%", transform: `translateX(-50%) scale(${scale})` }}
      />
      {loading && <p role="status" className="absolute inset-0 flex items-center justify-center bg-neutral-100 text-sm text-neutral-700">Opening your shop...</p>}
    </div>
  );
}

/** The preview of the setup wizard: computer and phone. */
export function PreviewFrame({ src, title, frame }: { src: string; title: string; frame: RefObject<HTMLIFrameElement | null> }) {
  const [screen, setScreen] = useState<Screen>("desktop");
  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100">
      <div className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-white px-3 py-1.5">
        <p className="text-xs font-medium text-neutral-700">Live preview of your real shop</p>
        <ScreenButtons screens={SCREENS.filter((s) => s.key !== "tablet")} value={screen} onChange={setScreen} />
      </div>
      <div className="h-[70dvh] min-h-100"><ScaledFrame src={src} title={title} frame={frame} screen={screen} /></div>
    </div>
  );
}
