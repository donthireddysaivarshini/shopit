"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setDishSoldOutAction } from "@/lib/actions/food-actions";
import { thumbnailUrl } from "@/lib/image-sizes";

export type DishRow = { id: string; name: string; price: string; photo: string | null; diet: string; choices: string[]; serving: string; soldOut: boolean; hidden: boolean };

export function DishList({ storeId, dishes, canWrite }: { storeId: string; dishes: DishRow[]; canWrite: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <p role="alert" className="mb-2 text-sm">{error}</p>}
      <ul className="divide-y divide-neutral-200 rounded-2xl border border-neutral-200 bg-white">
        {dishes.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-4 p-3 sm:flex-nowrap">
            {/* eslint-disable-next-line @next/next/no-img-element -- a stored small size */}
            {d.photo ? <img src={thumbnailUrl(d.photo)} alt="" className="h-14 w-14 rounded-lg object-cover" /> : <span aria-hidden className="h-14 w-14 rounded-lg bg-neutral-100" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{canWrite ? <Link href={`/dashboard/stores/${storeId}/products/${d.id}`} className="underline-offset-4 hover:underline">{d.name}</Link> : d.name}</p>
              <p className="text-xs text-neutral-600">{[d.price, d.diet, d.serving, d.choices.length > 0 && `Choices: ${d.choices.join(", ")}`, d.hidden && "Not visible to shoppers"].filter(Boolean).join(" · ")}</p>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={d.soldOut} disabled={!canWrite || pending} onChange={(e) => {
                const soldOut = e.target.checked;
                start(async () => {
                  setError((await setDishSoldOutAction(storeId, d.id, soldOut)).error);
                  router.refresh();
                });
              }} />
              Sold out today<span className="sr-only"> for {d.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}
