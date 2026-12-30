"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { saveProductFeedAction, type TrackingState } from "@/lib/actions/tracking-actions";
import type { FeedHealth, FeedSettings } from "@/lib/feed/google";

export function FeedPanel({ storeId, url, isEnabled, settings, health, canEdit }: { storeId: string; url: string; isEnabled: boolean; settings: FeedSettings; health: FeedHealth | null; canEdit: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(settings);
  const [on, setOn] = useState(isEnabled);
  const [state, setState] = useState<TrackingState | null>(null);
  const [pending, start] = useTransition();
  const product = (p: { id: string; name: string }) => <Link href={`/dashboard/stores/${storeId}/products/${p.id}`} className="underline">{p.name}</Link>;
  return (
    <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 text-sm">
      <h2 className="text-lg font-bold">Products on Google (Merchant Center)</h2>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setState(await saveProductFeedAction(storeId, { isEnabled: on, ...value }));
          router.refresh();
        });
      }}>
        <label className="flex items-center gap-2"><input type="checkbox" checked={on} disabled={!canEdit} onChange={(e) => setOn(e.target.checked)} /> Offer my product list to Google</label>
        <p className="text-neutral-600">For clothes Google wants to know who they are for. Used for every product that has no own custom field &quot;gender&quot; or &quot;age_group&quot;.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><Label htmlFor="feed-gender">For</Label><Select id="feed-gender" value={value.gender} onChange={(e) => setValue({ ...value, gender: e.target.value as FeedSettings["gender"] })}><option value="">Not set</option><option value="female">Women</option><option value="male">Men</option><option value="unisex">Everybody</option></Select></div>
          <div><Label htmlFor="feed-age">Age</Label><Select id="feed-age" value={value.ageGroup} onChange={(e) => setValue({ ...value, ageGroup: e.target.value as FeedSettings["ageGroup"] })}><option value="">Not set</option><option value="adult">Adults</option><option value="kids">Children 5 to 13</option><option value="toddler">Children 1 to 5</option><option value="infant">Babies 3 to 12 months</option><option value="newborn">Babies up to 3 months</option></Select></div>
          <div><Label htmlFor="feed-category">Google category (optional)</Label><Input id="feed-category" value={value.googleCategory} maxLength={200} onChange={(e) => setValue({ ...value, googleCategory: e.target.value })} placeholder="Apparel & Accessories > Clothing" /></div>
        </div>
        {canEdit && <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save product list"}</Button>}
        {state && <p role={state.error ? "alert" : "status"}>{state.error ?? state.success}</p>}
      </form>
      {isEnabled && health && (
        <div className="space-y-3 border-t border-neutral-200 pt-4">
          <p>Address for Google: <a href={url} className="break-all underline">{url}</a></p>
          <p>In Merchant Center: claim your website, add a product source of the kind &quot;file from a link&quot; with this address, and set up delivery and returns there.</p>
          <p>{health.items} items are in the list.</p>
          {health.leftCount > 0 && <div><p className="font-semibold">Left out ({health.leftCount})</p><ul>{health.left.map((p) => <li key={p.id}>{product(p)}: {p.reason}</li>)}</ul></div>}
          {health.incompleteCount > 0 && <div><p className="font-semibold">Google may refuse clothes without these ({health.incompleteCount})</p><ul>{health.incomplete.map((p) => <li key={p.id}>{product(p)}: {p.missing.join(", ")} missing</li>)}</ul></div>}
          {(health.leftCount > 20 || health.incompleteCount > 20) && <p className="text-neutral-600">The first 20 of each are shown.</p>}
        </div>
      )}
    </section>
  );
}
