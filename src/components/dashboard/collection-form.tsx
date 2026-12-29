"use client";

import { useState, useTransition } from "react";
import { ImageField } from "@/components/dashboard/image-field";
import type { LibraryPhoto } from "@/components/dashboard/media-picker";
import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createCollectionAction,
  setCollectionProductsAction,
  updateCollectionAction,
  type CollectionFormState,
} from "@/lib/actions/collection-actions";
import { SALES_WINDOW_DAYS, type CollectionCondition, type CollectionRules } from "@/lib/catalog/collection-rules";
import { thumbnailUrl } from "@/lib/image-sizes";

type Choice = { id: string; name: string };
type RuleDraft = { kind: string; value: string };

/** Every rule as the merchant reads it. Prices are typed in rupees and kept in paise. */
const RULES: Record<string, { label: string; field: CollectionCondition["field"]; op: "is" | "lte" | "gte"; input: "text" | "number" | "category" | "none" }> = {
  tag: { label: "Tag is", field: "tag", op: "is", input: "text" },
  category: { label: "Category is", field: "category", op: "is", input: "category" },
  priceMax: { label: "Price is at most (₹)", field: "price", op: "lte", input: "number" },
  priceMin: { label: "Price is at least (₹)", field: "price", op: "gte", input: "number" },
  brand: { label: "Brand is", field: "brand", op: "is", input: "text" },
  productType: { label: "Product type is", field: "productType", op: "is", input: "text" },
  createdWithinDays: { label: "Published in the last (days)", field: "createdWithinDays", op: "lte", input: "number" },
  unitsSold: { label: `Pieces sold in ${SALES_WINDOW_DAYS} days, at least`, field: "unitsSold", op: "gte", input: "number" },
  discounted: { label: "Price is below the MRP", field: "discounted", op: "is", input: "none" },
  inStock: { label: "Is in stock", field: "inStock", op: "is", input: "none" },
};

function toDrafts(rules: CollectionRules | null): RuleDraft[] {
  return (rules?.conditions ?? []).map((c) => ({
    kind: Object.keys(RULES).find((k) => RULES[k].field === c.field && RULES[k].op === c.op)!,
    value: c.field === "price" ? String(c.value / 100) : c.value === true ? "" : String(c.value),
  }));
}

function toRulesJson(match: string, drafts: RuleDraft[]): string {
  return JSON.stringify({
    match,
    conditions: drafts.map(({ kind, value }) => {
      const { field, op, input } = RULES[kind];
      const number = value.trim() === "" ? null : Number(value);
      return { field, op, value: input === "none" ? true : field === "price" && number !== null ? Math.round(number * 100) : input === "number" ? number : value };
    }),
  });
}

export type EditableCollection = {
  id: string;
  name: string;
  slug: string;
  type: string;
  rules: CollectionRules | null;
  sortMode: string;
  description: string | null;
  imageMediaId: string | null;
  isActive: boolean;
  isSystem: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
};

const initial: CollectionFormState = { error: null };

export function CollectionForm({ storeId, collection, categories, library }: { storeId: string; collection?: EditableCollection; categories: Choice[]; library: LibraryPhoto[] }) {
  const { state, pending, onSubmit } = useKeptForm(
    collection ? updateCollectionAction.bind(null, storeId, collection.id) : createCollectionAction.bind(null, storeId),
    initial
  );
  const [type, setType] = useState(collection?.type ?? "MANUAL");
  const [match, setMatch] = useState<string>(collection?.rules?.match ?? "ALL");
  const [rules, setRules] = useState<RuleDraft[]>(() => {
    const drafts = toDrafts(collection?.rules ?? null);
    return drafts.length > 0 ? drafts : [{ kind: "tag", value: "" }];
  });
  const [visible, setVisible] = useState(collection?.isActive ?? true);
  const patch = (index: number, change: Partial<RuleDraft>) => setRules((prev) => prev.map((r, i) => (i === index ? { ...r, ...change } : r)));

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="col-name">Collection name</Label>
          <Input id="col-name" name="name" maxLength={80} defaultValue={collection?.name} placeholder="Festive picks" required />
        </div>
        <div>
          <Label htmlFor="col-type">Products are</Label>
          <Select id="col-type" name="type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="MANUAL">Chosen by me</option>
            <option value="SMART">Added automatically by rules</option>
          </Select>
        </div>
      </div>

      {type === "SMART" && (
        <fieldset className="space-y-2 rounded-xl bg-neutral-50 p-3">
          <legend className="sr-only">Rules</legend>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            A product must match
            <select value={match} onChange={(e) => setMatch(e.target.value)} className="rounded-lg border border-neutral-300 px-2 py-1.5">
              <option value="ALL">all rules</option>
              <option value="ANY">any rule</option>
            </select>
          </label>
          {rules.map((rule, i) => {
            const { input } = RULES[rule.kind];
            const label = `Value of rule ${i + 1}`;
            return (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <select aria-label={`Rule ${i + 1}`} value={rule.kind} onChange={(e) => patch(i, { kind: e.target.value, value: "" })} className="rounded-lg border border-neutral-300 px-2 py-1.5 text-sm">
                  {Object.entries(RULES).map(([kind, r]) => (
                    <option key={kind} value={kind}>
                      {r.label}
                    </option>
                  ))}
                </select>
                {input === "category" && (
                  <select aria-label={label} value={rule.value} onChange={(e) => patch(i, { value: e.target.value })} className="rounded-lg border border-neutral-300 px-2 py-1.5 text-sm">
                    <option value="">Choose...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                {(input === "text" || input === "number") && (
                  <input aria-label={label} type={input} min={input === "number" ? 1 : undefined} step={rule.kind.startsWith("price") ? "0.01" : undefined} value={rule.value} onChange={(e) => patch(i, { value: e.target.value })} className="w-40 rounded-lg border border-neutral-300 px-2 py-1.5 text-sm" />
                )}
                {rules.length > 1 && (
                  <button type="button" aria-label={`Remove rule ${i + 1}`} onClick={() => setRules((prev) => prev.filter((_, n) => n !== i))} className="text-xs underline">
                    Remove
                  </button>
                )}
              </div>
            );
          })}
          {rules.length < 10 && (
            <Button type="button" variant="ghost" className="px-3 py-1 text-xs" onClick={() => setRules((prev) => [...prev, { kind: "tag", value: "" }])}>
              + Add rule
            </Button>
          )}
          <input type="hidden" name="rulesJson" value={toRulesJson(match, rules)} />
        </fieldset>
      )}

      <div>
        <Label htmlFor="col-sort">Order in the store</Label>
        <Select id="col-sort" name="sortMode" defaultValue={collection?.sortMode ?? "MANUAL"} key={type}>
          {type === "MANUAL" && <option value="MANUAL">The order I choose</option>}
          <option value="NEWEST">Newest first</option>
          <option value="BEST_SELLING">Best selling first</option>
          <option value="PRICE_ASC">Lowest price first</option>
          <option value="PRICE_DESC">Highest price first</option>
        </Select>
      </div>
      <ImageField storeId={storeId} library={library} initialId={collection?.imageMediaId} />
      <div>
        <Label htmlFor="col-description">Description</Label>
        <Textarea id="col-description" name="description" rows={2} maxLength={2000} defaultValue={collection?.description ?? ""} />
      </div>
      <details>
        <summary className="cursor-pointer text-xs font-medium text-neutral-600">Web address and search engines</summary>
        <div className="mt-3 space-y-3">
          <div>
            <Label htmlFor="col-slug">Web address</Label>
            <Input id="col-slug" name="slug" defaultValue={collection?.slug} disabled={collection?.isSystem} placeholder="Made from the name" />
          </div>
          <div>
            <Label htmlFor="col-seoTitle">Search title</Label>
            <Input id="col-seoTitle" name="seoTitle" maxLength={120} defaultValue={collection?.seoTitle ?? ""} />
          </div>
          <div>
            <Label htmlFor="col-seoDescription">Search description</Label>
            <Textarea id="col-seoDescription" name="seoDescription" rows={2} maxLength={320} defaultValue={collection?.seoDescription ?? ""} />
          </div>
        </div>
      </details>
      <label className="flex items-center gap-2 text-sm text-neutral-700">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
        Show in the store
        <input type="hidden" name="isActive" value={visible ? "on" : "off"} />
      </label>
      {state.error && <p role="alert" className="text-sm text-neutral-900">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : collection ? "Save collection" : "Create collection"}
      </Button>
    </form>
  );
}

type ProductChoice = { id: string; name: string; image: string | null; hidden: boolean };

/** Hand-picked collections: all members in order. Automatic ones: the pinned products. */
export function CollectionProducts({ storeId, collectionId, smart, ordered, chosen, products }: { storeId: string; collectionId: string; smart: boolean; ordered: boolean; chosen: string[]; products: ProductChoice[] }) {
  const [ids, setIds] = useState(chosen);
  const [search, setSearch] = useState("");
  const [state, setState] = useState<CollectionFormState>(initial);
  const [pending, start] = useTransition();
  const byId = new Map(products.map((p) => [p.id, p]));
  const q = search.trim().toLowerCase();
  const found = products.filter((p) => !ids.includes(p.id) && p.name.toLowerCase().includes(q)).slice(0, 20);

  function move(from: number, to: number) {
    const next = [...ids];
    next.splice(to, 0, ...next.splice(from, 1));
    setIds(next);
  }

  return (
    <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
      <div>
        <h2 className="text-sm font-bold text-neutral-900">{smart ? "Always shown first" : "Products"}</h2>
        {smart && <p className="text-xs text-neutral-500">Pinned products stay in front, whatever the rules say.</p>}
      </div>
      <ol className="space-y-2">
        {ids.map((id, i) => {
          const product = byId.get(id);
          return (
            <li key={id} className="flex items-center gap-3 rounded-lg border border-neutral-200 p-2 text-sm">
              {/* eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host */}
              {product?.image && <img src={thumbnailUrl(product.image)} alt="" className="h-9 w-9 rounded object-cover" />}
              <span className="flex-1">
                {product?.name ?? "Deleted product"}
                {product?.hidden && <span className="text-neutral-500"> (not visible in the store)</span>}
              </span>
              {ordered && (
                <>
                  <button type="button" aria-label={`Move ${product?.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30">↑</button>
                  <button type="button" aria-label={`Move ${product?.name} down`} disabled={i === ids.length - 1} onClick={() => move(i, i + 1)} className="rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30">↓</button>
                </>
              )}
              <button type="button" aria-label={`Take ${product?.name} out`} onClick={() => setIds(ids.filter((n) => n !== id))} className="text-xs underline">
                Remove
              </button>
            </li>
          );
        })}
      </ol>
      <div>
        <Label htmlFor="add-products">Add products</Label>
        <Input id="add-products" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name" />
        <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto">
          {found.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setIds([...ids, p.id])} className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-neutral-100">
                + {p.name}
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="text-sm text-neutral-500">No other product found.</li>}
        </ul>
      </div>
      {state.error && <p role="alert" className="text-sm text-neutral-900">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <Button type="button" disabled={pending} onClick={() => start(async () => setState(await setCollectionProductsAction(storeId, collectionId, ids)))}>
        {pending ? "Saving..." : "Save products"}
      </Button>
    </section>
  );
}
