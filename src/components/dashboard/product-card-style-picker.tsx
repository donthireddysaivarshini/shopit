"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { updateProductCardStyleAction } from "@/lib/actions/store-actions";

const CARD_STYLES = [
  { value: "MINIMAL", label: "Minimal", description: "Clean image + name + price." },
  { value: "IMAGE_FOCUSED", label: "Image-focused", description: "Large photo, info overlaid on hover." },
  { value: "QUICK_ADD", label: "Quick add", description: "Adds to cart straight from the grid." },
  { value: "DETAILED", label: "Detailed", description: "Shows custom-field badges (size, color...)." },
] as const;

export function ProductCardStylePicker({ storeId, current }: { storeId: string; current: string }) {
  const [selected, setSelected] = useState(current);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {CARD_STYLES.map((style) => (
        <button
          key={style.value}
          type="button"
          disabled={pending}
          onClick={() => {
            setSelected(style.value);
            const formData = new FormData();
            formData.set("productCardStyle", style.value);
            startTransition(async () => {
              await updateProductCardStyleAction(storeId, formData);
              router.refresh();
            });
          }}
          className={clsx(
            "rounded-xl border p-4 text-left transition-all duration-(--duration-fast) ease-out disabled:opacity-60",
            selected === style.value
              ? "border-brand-600 ring-2 ring-brand-600/30"
              : "border-neutral-200 hover:border-neutral-300"
          )}
        >
          <p className="font-semibold text-neutral-900">{style.label}</p>
          <p className="mt-1 text-xs text-neutral-500">{style.description}</p>
        </button>
      ))}
    </div>
  );
}
