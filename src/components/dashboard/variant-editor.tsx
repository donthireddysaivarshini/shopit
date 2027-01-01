"use client";

import clsx from "clsx";
import { ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { ColourFields } from "@/components/dashboard/colour-fields";
import { Button } from "@/components/ui/button";
import type { ProductOption, ProductOptionValue, ProductVariant } from "@/generated/prisma/client";
import { saveStoreOptionPresetAction } from "@/lib/actions/option-preset-actions";
import { PRODUCT_COLOUR_OPTION } from "@/lib/catalog/limits";
import { addValues, buildRows, changeRows, colourOf, fillSkus, inScope, renameOption, renameRowValue, renameValue, sortSizes, titleOf, type OptionDraft, type Scope, type VariantRow } from "@/lib/catalog/variant-draft";
import { combinationKey } from "@/lib/catalog/variant-diff";

export type OptionPreset = { id: string; name: string; values: { value: string; swatchHex?: string | null }[] };

const toNumber = (text: string) => (text.trim() === "" ? undefined : Number(text));

export function toOptionDrafts(options: (ProductOption & { values: ProductOptionValue[] })[], variants: ProductVariant[]): OptionDraft[] {
  if (options.length > 0) {
    return options.map((o) => ({
      id: o.id,
      valueIds: Object.fromEntries(o.values.map((v) => [v.value.toLowerCase(), v.id])),
      name: o.name,
      values: o.values.map((v) => v.value),
      swatches: Object.fromEntries(o.values.filter((v) => v.swatchHex).map((v) => [v.value.toLowerCase(), v.swatchHex!])),
    }));
  }
  // Older products have variants but no list of options.
  const found = new Map<string, Set<string>>();
  for (const variant of variants.filter((v) => v.isActive)) {
    for (const [name, value] of Object.entries(savedValues(variant))) found.set(name, (found.get(name) ?? new Set()).add(value));
  }
  return [...found].map(([name, values]) => ({ name, values: [...values], swatches: {} }));
}

function savedValues(v: ProductVariant): Record<string, string> {
  const values = v.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues) ? (v.optionValues as Record<string, string>) : {};
  return Object.keys(values).length > 0 ? values : { [v.optionName]: v.optionValue };
}

function toRow(v: ProductVariant, basePriceInPaise: number): VariantRow {
  const price = v.priceInPaise ?? basePriceInPaise + v.priceAdjustmentInPaise;
  return {
    id: v.id,
    optionValues: savedValues(v),
    priceRupees: price === basePriceInPaise ? "" : String(price / 100),
    mrpRupees: v.mrpInPaise ? String(v.mrpInPaise / 100) : "",
    inventory: String(v.inventory),
    sku: v.sku ?? "",
    barcode: v.barcode ?? "",
    isActive: v.isActive,
  };
}

const cell = "min-h-10 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-sm focus:border-neutral-900 focus:outline-none disabled:bg-neutral-100 disabled:text-neutral-500";
const pill = "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 text-sm hover:border-black";
const SIZE_LISTS = [["S", "M", "L", "XL"], ["XS", "S", "M", "L", "XL", "XXL"], ["28", "30", "32", "34", "36"], ["Free size"]];
/** What other shops offer to choose, with values to start from. Dishes come in Small and Large, not in XL. */
const DISH_SIZES = [["Small", "Medium", "Large"], ["Regular", "Large"], ["Half", "Full"]];
const MORE_LISTS: Record<string, string[][]> = { storage: [["64 GB", "128 GB", "256 GB"], ["256 GB", "512 GB", "1 TB"]], memory: [["8 GB", "16 GB"], ["8 GB", "16 GB", "32 GB"]] };
const COLOUR_LIST = ["Black", "White", "Red", "Pink", "Yellow", "Green", "Blue", "Maroon"];
const isColour = (name: string) => PRODUCT_COLOUR_OPTION.test(name);
const isSize = (name: string) => /size/i.test(name);

/** One option, for example Size, with its values as small tags. */
function OptionCard({ option, presets, saving, food, onChange, onRenameValue, onRemove, onSaveList }: {
  /** False when the name is taken or empty. */
  onRenameValue: (from: string, to: string) => boolean;
  option: OptionDraft; food: boolean; presets: OptionPreset[]; saving: boolean; onChange: (next: OptionDraft) => void; onRemove: () => void; onSaveList: () => void;
}) {
  const [text, setText] = useState("");
  const [naming, setNaming] = useState(option.name === "");
  const [name, setName] = useState(option.name);
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [nameError, setNameError] = useState(false);
  const label = option.name || "this option";
  const colour = isColour(option.name);
  // Colours of the store first, so that "Wine Red" is the same red in every product.
  const own = colour ? [...new Map(presets.filter((p) => isColour(p.name)).flatMap((p) => p.values).filter((v) => v.swatchHex).map((v) => [v.value.toLowerCase(), { value: v.value, hex: v.swatchHex! }])).values()] : [];
  const hexOf = (value: string) => own.find((c) => c.value.toLowerCase() === value.trim().toLowerCase())?.hex ?? colourOf(value);
  const edit = (value: string | null) => {
    setEditing(value);
    setNewName(value ?? "");
    setNameError(false);
  };
  const saveName = () => {
    if (editing === null || newName.trim() === editing) return;
    if (!onRenameValue(editing, newName)) return setNameError(true);
    edit(newName.trim().replace(/\s+/g, " ").slice(0, 40));
  };
  const setValues = (values: string[], swatches = option.swatches) => {
    const colours = colour ? Object.fromEntries(values.flatMap((v) => (hexOf(v) ? [[v.toLowerCase(), hexOf(v)!]] : []))) : {};
    onChange({ ...option, values: isSize(option.name) ? sortSizes(values) : values, swatches: { ...colours, ...swatches } });
  };
  const add = (raw: string) => {
    if (raw.trim()) {
      const values = addValues(option.values, raw);
      setValues(values);
      // Nobody can guess the colour of "Sunset Orange": ask for it at once.
      const unknown = colour && values.find((v) => !option.values.includes(v) && !hexOf(v) && !option.swatches[v.toLowerCase()]);
      if (unknown) edit(unknown);
    }
    setText("");
  };
  const rename = () => {
    if (!name.trim()) return;
    onChange({ ...option, name: name.trim() });
    setNaming(false);
  };
  const suggestions = isSize(option.name) ? (food ? DISH_SIZES : SIZE_LISTS) : colour ? [...new Map([...own.map((c) => c.value), ...COLOUR_LIST].map((c) => [c.toLowerCase(), c])).values()].filter((c) => !option.values.some((v) => v.toLowerCase() === c.toLowerCase())).slice(0, 20).map((c) => [c]) : (MORE_LISTS[option.name.toLowerCase()] ?? []);

  return (
    <div role="group" aria-label={option.name || "New option"} className="space-y-3 rounded-xl border border-neutral-200 p-4">
      <div className="flex items-center gap-3">
        {naming ? (
          <input
            autoFocus className={clsx(cell, "max-w-60")} aria-label="What do shoppers choose?" placeholder="For example: Material" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onBlur={rename}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              rename();
            }}
          />
        ) : <h3 className="text-sm font-semibold">{option.name}</h3>}
        <span className="flex-1" />
        {!naming && <button type="button" aria-label={`Rename ${label}`} className="text-xs text-neutral-600 underline" onClick={() => setNaming(true)}>Rename</button>}
        <button type="button" className="text-xs text-neutral-600 underline" onClick={onRemove}>Remove {label}</button>
      </div>

      {option.values.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {option.values.map((value) => {
            const key = value.toLowerCase();
            return (
              <li key={key} className={clsx("inline-flex min-h-10 items-center rounded-full bg-neutral-100 text-sm", editing === value && "ring-2 ring-neutral-900")}>
                <button type="button" aria-expanded={editing === value} aria-label={`Change ${value}`} title={colour ? "Change the name or colour" : "Change the name"} className="inline-flex min-h-10 items-center gap-2 rounded-full pr-1 pl-3 hover:underline" onClick={() => edit(editing === value ? null : value)}>
                  {colour && <span aria-hidden className={clsx("h-5 w-5 rounded-full border", option.swatches[key] ? "border-neutral-400" : "border-dashed border-neutral-600")} style={{ background: option.swatches[key] || undefined }} />}
                  {value}
                </button>
                <button type="button" aria-label={`Remove ${value} from ${label}`} className="flex h-10 w-9 items-center justify-center rounded-full hover:bg-neutral-200" onClick={() => {
                  setValues(option.values.filter((v) => v !== value));
                  if (editing === value) edit(null);
                }}><X className="h-3.5 w-3.5" aria-hidden /></button>
              </li>
            );
          })}
        </ul>
      )}

      {editing !== null && option.values.includes(editing) && (
        <div role="group" aria-label={`Change ${editing}`} className="max-w-md space-y-3 rounded-xl border border-neutral-300 bg-neutral-50 p-3">
          <label className="block text-xs text-neutral-700">{colour ? "Name shoppers see" : "Name"}
            <input
              className={clsx(cell, "mt-1")} aria-label={`Name of ${editing}`} maxLength={40} value={newName} aria-invalid={nameError} onBlur={saveName}
              onChange={(e) => {
                setNewName(e.target.value);
                setNameError(false);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                saveName();
              }}
            />
          </label>
          {nameError && <p role="alert" className="text-xs text-red-800">This name is empty, in the list already, or has a comma.</p>}
          {colour && <ColourFields key={option.valueIds?.[editing.toLowerCase()] ?? editing} name={editing} hex={option.swatches[editing.toLowerCase()] ?? ""} onChange={(hex) => onChange({ ...option, swatches: { ...option.swatches, [editing.toLowerCase()]: hex } })} />}
          <Button type="button" variant="secondary" className="px-4 py-1.5 text-sm" onClick={() => edit(null)}>Done</Button>
        </div>
      )}

      <div className="flex max-w-md gap-2">
        <input
          className={cell} aria-label={`Add to ${label}`} placeholder={isSize(option.name) ? "Type a size and press Enter" : isColour(option.name) ? "Type a colour and press Enter" : "Type a choice and press Enter"} value={text}
          onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
          onBlur={() => add(text)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add(text);
          }}
        />
        <Button type="button" variant="secondary" className="shrink-0 px-4 py-1.5 text-sm" onClick={() => add(text)}>Add</Button>
      </div>

      {(suggestions.length > 0 || presets.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-neutral-500">Quick add:</span>
          {suggestions.map((list) => <button key={list.join()} type="button" className={pill} aria-label={`Add ${list.join(", ")}`} onClick={() => add(list.join(","))}>{isColour(option.name) && <span aria-hidden className="h-3.5 w-3.5 rounded-full border border-neutral-300" style={{ background: hexOf(list[0]) }} />}{list.join(" · ")}</button>)}
          {!colour && presets.filter((p) => p.name.toLowerCase() === option.name.toLowerCase() || !option.name).map((p) => (
            <button key={p.id} type="button" className={pill} onClick={() => setValues(addValues(option.values, p.values.map((v) => v.value).join(",")), { ...option.swatches, ...Object.fromEntries(p.values.filter((v) => v.swatchHex).map((v) => [v.value.toLowerCase(), v.swatchHex!])) })}>
              My list: {p.values.slice(0, 3).map((v) => v.value).join(", ")}{p.values.length > 3 ? "..." : ""}
            </button>
          ))}
        </div>
      )}
      {option.name && option.values.length > 1 && <button type="button" disabled={saving} className="text-xs text-neutral-600 underline disabled:opacity-40" onClick={onSaveList}>Remember {colour ? "these colours" : "this list"} for other products</button>}
    </div>
  );
}

export function VariantEditor({ storeId, productId, productName, variants = [], options, onOptionsChange, onRename, presets, basePriceRupees, trackInventory, template = "" }: {
  /** The template of the store: what it sells decides which choices are offered first. */
  template?: string;
  storeId: string;
  productId?: string;
  productName: string;
  variants?: ProductVariant[];
  options: OptionDraft[];
  onOptionsChange: (options: OptionDraft[]) => void;
  /** An option, or one of its values, has another name now; photos follow. */
  onRename: (option: string, to: { option: string } | { from: string; value: string }) => void;
  presets: OptionPreset[];
  basePriceRupees: string;
  trackInventory: boolean;
}) {
  const [saved] = useState(() => variants.map((v) => toRow(v, Math.round(Number(basePriceRupees) * 100))));
  const [rows, setRows] = useState<VariantRow[]>(() => {
    const built = buildRows(options, saved).rows;
    // On first sight a combination nobody saved is shown as "not sold", so saving adds nothing by surprise.
    return saved.length > 0 ? built.map((row) => (row.id ? row : { ...row, isActive: false })) : built;
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [scopeKey, setScopeKey] = useState("");
  const [fill, setFill] = useState({ price: "", stock: "" });
  const [saving, startSaving] = useTransition();

  function change(next: OptionDraft[], known = rows) {
    // A row that has another name now must not come back a second time under its old one.
    const built = buildRows(next, [...known, ...saved.filter((s) => !known.some((k) => k.id === s.id))]);
    setError(built.error && "That makes too many combinations. A product can have up to 100.");
    onOptionsChange(next);
    if (!built.error) setRows(built.rows);
    setScopeKey("");
  }
  const has = (test: (name: string) => boolean) => options.some((o) => test(o.name));
  const addOption = (name: string) => change([...options, { name, values: [], swatches: {} }]);
  const patchRow = (index: number, patch: Partial<VariantRow>) => setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  function savePreset(option: OptionDraft) {
    startSaving(async () => {
      const values = option.values.map((value) => ({ value, swatchHex: option.swatches[value.toLowerCase()] || undefined }));
      // Colours are collected: those of an earlier product stay in the list.
      const before = isColour(option.name) ? (presets.find((p) => p.name.toLowerCase() === option.name.toLowerCase())?.values ?? []) : [];
      const more = before.filter((b) => !values.some((v) => v.value.toLowerCase() === b.value.toLowerCase())).map((b) => ({ value: b.value, swatchHex: b.swatchHex ?? undefined }));
      const result = await saveStoreOptionPresetAction(storeId, { name: option.name, values: [...values, ...more].slice(0, 100) });
      setNotice(result.ok ? `"${option.name}" can now be reused in other products.` : result.error);
    });
  }

  const scopes = options.filter((o) => o.name).flatMap((o) => o.values.map((value) => ({ option: o.name, value })));
  const scope: Scope = scopes.find((s) => `${s.option}\n${s.value}` === scopeKey) ?? null;
  const chosen = rows.filter((r) => inScope(r, scope));
  const onSale = rows.filter((r) => r.isActive).length;
  const columns = "sm:grid-cols-[2.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)_6.5rem_2.5rem]";
  const statusOf = (row: VariantRow) => (!row.isActive ? "Not sold" : !trackInventory || Number(row.inventory) > 0 ? "Available" : "Sold out");

  return (
    <div className="space-y-4">
      {options.map((option, i) => (
        <OptionCard
          key={i} food={template === "food"} option={option} presets={presets} saving={saving} onSaveList={() => savePreset(option)}
          onRenameValue={(from, to) => {
            const next = renameValue(option, from, to);
            if (!next) return false;
            const value = next.values[option.values.indexOf(from)];
            change(options.map((o, n) => (n === i ? next : o)), renameRowValue(rows, option.name, from, value));
            onRename(option.name, { from, value });
            return true;
          }}
          onChange={(next) => {
            change(options.map((o, n) => (n === i ? next : o)), next.name === option.name ? rows : renameOption(rows, option.name, next.name));
            if (next.name !== option.name) onRename(option.name, { option: next.name });
          }} onRemove={() => change(options.filter((_, n) => n !== i))}
        />
      ))}

      {options.length < 3 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-neutral-700">{options.length === 0 ? "Shoppers can choose a:" : "Add another choice:"}</span>
          {template !== "electronics" && !has(isSize) && <Button type="button" variant="secondary" className="px-4 py-2 text-sm" onClick={() => addOption("Size")}>+ Size</Button>}
          {template === "electronics" && ["Storage", "Memory"].filter((n) => !has((name) => name.toLowerCase() === n.toLowerCase())).map((n) => <Button key={n} type="button" variant="secondary" className="px-4 py-2 text-sm" onClick={() => addOption(n)}>+ {n}</Button>)}
          {template !== "food" && !has(isColour) && <Button type="button" variant="secondary" className="px-4 py-2 text-sm" onClick={() => addOption("Colour")}>+ Colour</Button>}
          <Button type="button" variant="ghost" className="px-4 py-2 text-sm" onClick={() => addOption("")}>+ Something else</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-neutral-900">{error}</p>}
      {notice && <p role="status" className="text-xs text-neutral-700">{notice}</p>}

      {rows.length > 0 && (
        <section aria-label="Price and stock of each choice" className="space-y-3 border-t border-neutral-200 pt-4">
          <div>
            <h3 className="text-sm font-semibold">Price and stock of each choice</h3>
            <p className="text-xs text-neutral-600">{onSale} of {rows.length} are sold in your shop. Leave a price empty to use the selling price{basePriceRupees ? ` (₹${basePriceRupees})` : ""}. Untick what you do not have.</p>
          </div>

          <div role="group" aria-label="Change many at once" className="grid grid-cols-2 items-end gap-2 rounded-xl bg-neutral-50 p-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]">
            <label className="text-xs text-neutral-700 max-sm:col-span-2">Change
              <select className={cell} value={scopeKey} onChange={(e) => setScopeKey(e.target.value)}>
                <option value="">all choices at once</option>
                {options.length > 1 && scopes.map((s) => <option key={`${s.option}\n${s.value}`} value={`${s.option}\n${s.value}`}>only {s.value} ({s.option})</option>)}
              </select>
            </label>
            <label className="text-xs text-neutral-700">Price (₹)<input type="number" min="0" step="0.01" className={cell} value={fill.price} onChange={(e) => setFill({ ...fill, price: e.target.value })} /></label>
            <label className="text-xs text-neutral-700">Stock<input type="number" min="0" step="1" className={cell} value={fill.stock} onChange={(e) => setFill({ ...fill, stock: e.target.value })} /></label>
            <Button
              type="button" variant="secondary" className="min-h-10 px-4 py-1.5 text-sm max-sm:col-span-2" disabled={!fill.price && !fill.stock}
              onClick={() => {
                setRows(changeRows(rows, scope, fill));
                setNotice(fill.stock && chosen.some((r) => r.id) ? "Stock of choices that are already saved is changed on the stock page." : null);
                setFill({ price: "", stock: "" });
              }}
            >Set</Button>
            <div className="col-span-full flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <button type="button" className="min-h-8 underline" onClick={() => setRows(changeRows(rows, scope, { isActive: !chosen.every((r) => r.isActive) }))}>{chosen.every((r) => r.isActive) ? "Stop selling these" : "Sell these"}</button>
              <button type="button" className="min-h-8 underline" onClick={() => setRows(fillSkus(rows, productName))}>Fill empty SKUs for me</button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-neutral-200">
            <div aria-hidden className={clsx("hidden gap-3 border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-600 sm:grid", columns)}><span>Sell</span><span>Choice</span><span>Price (₹)</span><span>Stock</span><span>Shoppers see</span><span /></div>
            <ul className="divide-y divide-neutral-200">
              {rows.map((row, i) => {
                const title = titleOf(row);
                const key = combinationKey(row.optionValues);
                const status = statusOf(row);
                const field = (label: string, id: "priceRupees" | "mrpRupees" | "inventory" | "sku" | "barcode", number?: string, placeholder?: string) => (
                  <input
                    type={number ? "number" : "text"} min={number ? 0 : undefined} step={number} maxLength={number ? undefined : 64} aria-label={`${label} of ${title}`} placeholder={placeholder} className={cell} value={row[id]}
                    disabled={!row.isActive || (id === "inventory" && Boolean(row.id))} onChange={(e) => patchRow(i, { [id]: e.target.value })}
                  />
                );
                return (
                  <li key={key} className={clsx(!row.isActive && "bg-neutral-50")}>
                    <div className={clsx("grid grid-cols-[2.5rem_1fr_1fr_2.5rem] items-center gap-x-3 gap-y-2 px-3 py-2", columns)}>
                      <label className="flex min-h-10 items-center"><input type="checkbox" className="h-5 w-5" aria-label={`Sell ${title}`} checked={row.isActive} onChange={(e) => patchRow(i, { isActive: e.target.checked })} /></label>
                      <span className={clsx("flex items-center gap-2 text-sm font-medium max-sm:col-span-2", !row.isActive && "text-neutral-500")}>
                        {options.filter((o) => isColour(o.name)).map((o) => <span key={o.name} aria-hidden className="h-4 w-4 shrink-0 rounded-full border border-neutral-300" style={{ background: o.swatches[(row.optionValues[o.name] ?? "").toLowerCase()] }} />)}
                        {title}
                      </span>
                      <span className="max-sm:order-3 max-sm:col-span-2 max-sm:pl-0"><span aria-hidden className="text-[11px] text-neutral-500 sm:hidden">Price (₹)</span>{field("Price (₹)", "priceRupees", "0.01", basePriceRupees || "Same")}</span>
                      <span className="max-sm:order-3 max-sm:col-span-2"><span aria-hidden className="text-[11px] text-neutral-500 sm:hidden">Stock</span>{field("Stock", "inventory", "1")}</span>
                      <span className={clsx("text-xs max-sm:order-4 max-sm:col-span-full", status === "Available" ? "text-green-800" : status === "Sold out" ? "text-red-800" : "text-neutral-500")}>{status}</span>
                      <button type="button" aria-expanded={open === key} aria-label={`More about ${title}`} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-neutral-100 max-sm:order-2" onClick={() => setOpen(open === key ? null : key)}><ChevronDown className={clsx("h-4 w-4 transition-transform", open === key && "rotate-180")} aria-hidden /></button>
                    </div>
                    {open === key && (
                      <div className="grid gap-3 border-t border-dashed border-neutral-200 px-3 py-3 text-xs text-neutral-600 sm:grid-cols-3">
                        <span>MRP (₹), if different{field("MRP (₹)", "mrpRupees", "0.01")}</span>
                        <span>SKU, your own code{field("SKU", "sku")}</span>
                        <span>Barcode{field("Barcode", "barcode")}</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          {productId && rows.some((r) => r.id) && <p className="text-xs text-neutral-600">Stock of saved choices is changed on the <Link href={`/dashboard/stores/${storeId}/inventory/${productId}`} className="underline">stock page</Link>, which also shows its history.</p>}
        </section>
      )}

      <input type="hidden" name="optionsJson" value={JSON.stringify(options.map((o) => ({ id: o.id, name: o.name.trim(), values: o.values.map((value) => ({ id: o.valueIds?.[value.toLowerCase()], value, swatchHex: o.swatches[value.toLowerCase()] || null })) })).filter((o) => o.name && o.values.length > 0))} />
      <input
        type="hidden"
        name="variantsJson"
        value={JSON.stringify(
          rows
            // A combination that was never saved and is not sold does not need a record.
            .filter((row) => row.id || row.isActive)
            .map(({ priceRupees, mrpRupees, inventory, ...row }) => ({ ...row, priceRupees: toNumber(priceRupees), mrpRupees: toNumber(mrpRupees) ?? null, inventory: toNumber(inventory) ?? 0 }))
        )}
      />
    </div>
  );
}
