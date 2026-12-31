"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { addSpecSetAction, toggleHighlightAction } from "@/lib/actions/custom-field-actions";
import { SPEC_SET_KEYS, SPEC_SETS, type SpecSetKey } from "@/lib/catalog/spec-sets";

const FOR_TEMPLATE: Record<string, SpecSetKey> = { electronics: "phone", food: "dish", fashion: "fashion", bold: "street" };

/** Fills in the usual fields for a kind of product, so nobody has to invent a specification sheet. */
export function SpecSets({ storeId, categories, first }: { storeId: string; categories: { id: string; name: string }[]; first: string }) {
  const router = useRouter();
  const [set, setSet] = useState<SpecSetKey>(FOR_TEMPLATE[first] ?? "home");
  const [categoryId, setCategoryId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const select = "h-11 w-full rounded-xl border border-neutral-300 bg-white px-3 text-sm";
  return (
    <form className="mb-6 space-y-3 rounded-2xl border border-neutral-200 bg-white p-5" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const result = await addSpecSetAction(storeId, { set, categoryId: categoryId || null });
        setMessage(result.error ?? (result.added ? `${result.added} ${result.added === 1 ? "field" : "fields"} added.` : "These fields were there already. They are now offered for this category too."));
        router.refresh();
      });
    }}>
      <h3 className="text-sm font-semibold">Add ready-made fields</h3>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div><Label htmlFor="spec-set">For</Label><select id="spec-set" value={set} onChange={(e) => setSet(e.target.value as SpecSetKey)} className={select}>{SPEC_SET_KEYS.map((key) => <option key={key} value={key}>{SPEC_SETS[key].label}</option>)}</select></div>
        <div><Label htmlFor="spec-category">In the category</Label><select id="spec-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={select}><option value="">All products</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <Button type="submit" disabled={pending}>{pending ? "Adding..." : "Add fields"}</Button>
      </div>
      <p className="text-xs text-neutral-600">{SPEC_SETS[set].fields.map((f) => f.label).join(", ")}</p>
      <p role="status" className="text-sm">{message}</p>
    </form>
  );
}

export function HighlightToggle({ storeId, id, label, on }: { storeId: string; id: string; label: string; on: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="flex min-h-9 items-center gap-2 text-xs">
      <input type="checkbox" checked={on} disabled={pending} onChange={(e) => {
        const next = e.target.checked;
        start(async () => {
          const { error } = await toggleHighlightAction(storeId, id, next);
          if (error) alert(error);
          router.refresh();
        });
      }} /> On cards<span className="sr-only">: {label}</span>
    </label>
  );
}
