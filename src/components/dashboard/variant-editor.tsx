"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { saveStoreOptionPresetAction } from "@/lib/actions/option-preset-actions";
import { generateVariantMatrixCombinations } from "@/lib/catalog";
import { PRODUCT_COLOUR_OPTION } from "@/lib/catalog/limits";
import { combinationKey } from "@/lib/catalog/variant-diff";
import type { ProductOption, ProductOptionValue, ProductVariant } from "@/generated/prisma/client";

export type OptionDraft = { name: string; valuesCsv: string; swatches: Record<string, string> };
export type OptionPreset = { id: string; name: string; values: { value: string; swatchHex?: string | null }[] };

export type VariantRow = {
  /** Set for variants that are already saved; their stock is changed on the stock page. */
  id?: string;
  optionValues: Record<string, string>;
  priceRupees: string;
  mrpRupees: string;
  inventory: string;
  sku: string;
  barcode: string;
  isActive: boolean;
};

export const valuesOf = (option: OptionDraft) => [
  ...new Map(option.valuesCsv.split(",").map((v) => v.trim()).filter(Boolean).map((v) => [v.toLowerCase(), v])).values(),
];
const titleOf = (row: VariantRow) => Object.values(row.optionValues).join(" / ");
const toNumber = (text: string) => (text.trim() === "" ? undefined : Number(text));

export function toOptionDrafts(options: (ProductOption & { values: ProductOptionValue[] })[], variants: ProductVariant[]): OptionDraft[] {
  if (options.length > 0) {
    return options.map((o) => ({
      name: o.name,
      valuesCsv: o.values.map((v) => v.value).join(", "),
      swatches: Object.fromEntries(o.values.filter((v) => v.swatchHex).map((v) => [v.value.toLowerCase(), v.swatchHex!])),
    }));
  }
  // Older products have variants but no list of options.
  const found = new Map<string, Set<string>>();
  for (const variant of variants.filter((v) => v.isActive)) {
    for (const [name, value] of Object.entries(savedValues(variant))) found.set(name, (found.get(name) ?? new Set()).add(value));
  }
  return [...found].map(([name, values]) => ({ name, valuesCsv: [...values].join(", "), swatches: {} }));
}

function savedValues(v: ProductVariant): Record<string, string> {
  const values = v.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues) ? (v.optionValues as Record<string, string>) : {};
  return Object.keys(values).length > 0 ? values : { [v.optionName]: v.optionValue };
}

function toRow(v: ProductVariant, basePriceInPaise: number): VariantRow {
  return {
    id: v.id,
    optionValues: savedValues(v),
    priceRupees: String((v.priceInPaise ?? basePriceInPaise + v.priceAdjustmentInPaise) / 100),
    mrpRupees: v.mrpInPaise ? String(v.mrpInPaise / 100) : "",
    inventory: String(v.inventory),
    sku: v.sku ?? "",
    barcode: v.barcode ?? "",
    isActive: v.isActive,
  };
}

/** One row for each combination. Known combinations keep their id, price and SKU. */
function buildRows(options: OptionDraft[], known: VariantRow[], price: string): { rows: VariantRow[]; error: string | null } {
  const { combos, error } = generateVariantMatrixCombinations(options.map((o) => ({ name: o.name, values: valuesOf(o) })));
  if (error) return { rows: [], error };
  const byKey = new Map([...known].reverse().map((row) => [combinationKey(row.optionValues), row]));
  return {
    error: null,
    rows: combos.map(({ optionValues }) => {
      const old = byKey.get(combinationKey(optionValues));
      return old
        ? { ...old, optionValues }
        : { optionValues, priceRupees: price, mrpRupees: "", inventory: "0", sku: "", barcode: "", isActive: true };
    }),
  };
}

const cell = "w-full min-w-0 rounded-lg border border-neutral-300 px-2 py-1.5 text-sm focus:border-neutral-900 focus:outline-none disabled:bg-neutral-100";

export function VariantEditor({
  storeId,
  variants = [],
  options,
  onOptionsChange,
  presets,
  basePriceRupees,
}: {
  storeId: string;
  variants?: ProductVariant[];
  options: OptionDraft[];
  onOptionsChange: (options: OptionDraft[]) => void;
  presets: OptionPreset[];
  basePriceRupees: string;
}) {
  const [saved] = useState(() => variants.map((v) => toRow(v, Math.round(Number(basePriceRupees) * 100))));
  const [rows, setRows] = useState<VariantRow[]>(() => {
    const built = buildRows(options, saved, basePriceRupees).rows;
    // On first sight a combination nobody saved is shown as "not on sale", so saving adds nothing by surprise.
    return saved.length > 0 ? built.map((row) => (row.id ? row : { ...row, isActive: false })) : built;
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fill, setFill] = useState({ priceRupees: "", inventory: "" });
  const [saving, startSaving] = useTransition();

  function change(next: OptionDraft[], rebuild = true) {
    onOptionsChange(next);
    if (rebuild) build(next);
  }
  function build(from = options) {
    const built = buildRows(from, [...rows, ...saved], basePriceRupees);
    setError(built.error);
    if (!built.error) setRows(built.rows);
  }
  const patchOption = (index: number, patch: Partial<OptionDraft>, rebuild = false) =>
    change(options.map((o, i) => (i === index ? { ...o, ...patch } : o)), rebuild);
  const patchRow = (index: number, patch: Partial<VariantRow>) =>
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  function addOption() {
    const suggestion = [{ name: "Size", valuesCsv: "S, M, L" }, { name: "Color", valuesCsv: "Black, White" }, { name: "Material", valuesCsv: "Cotton" }].find(
      (s) => !options.some((o) => o.name.toLowerCase() === s.name.toLowerCase())
    );
    change([...options, { name: "", valuesCsv: "", ...suggestion, swatches: {} }]);
  }

  function applyPreset(index: number, presetId: string) {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    patchOption(
      index,
      {
        name: options[index].name || preset.name,
        valuesCsv: preset.values.map((v) => v.value).join(", "),
        swatches: Object.fromEntries(preset.values.filter((v) => v.swatchHex).map((v) => [v.value.toLowerCase(), v.swatchHex!])),
      },
      true
    );
  }

  function savePreset(option: OptionDraft) {
    startSaving(async () => {
      const result = await saveStoreOptionPresetAction(storeId, {
        name: option.name,
        values: valuesOf(option).map((value) => ({ value, swatchHex: option.swatches[value.toLowerCase()] || undefined })),
      });
      setNotice(result.ok ? `"${option.name}" can now be reused in other products.` : result.error);
    });
  }

  const onSale = rows.filter((r) => r.isActive).length;

  return (
    <fieldset className="space-y-4 rounded-xl border border-neutral-200 p-4">
      <legend className="px-1 text-sm font-medium text-neutral-700">Options and variants</legend>
      <p className="text-xs text-neutral-500">For products that come in sizes, colours or other choices. Up to 3 options and 100 combinations.</p>

      {options.map((option, i) => (
        <div key={i} className="space-y-2 rounded-lg bg-neutral-50 p-3">
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
            <input
              className={cell}
              aria-label={`Name of option ${i + 1}`}
              placeholder="Size"
              maxLength={40}
              value={option.name}
              onChange={(e) => patchOption(i, { name: e.target.value })}
              onBlur={() => build()}
            />
            <input
              className={cell}
              aria-label={`Values of ${option.name || `option ${i + 1}`}, separated by commas`}
              placeholder="S, M, L"
              value={option.valuesCsv}
              onChange={(e) => patchOption(i, { valuesCsv: e.target.value })}
              onBlur={() => build()}
            />
          </div>
          {PRODUCT_COLOUR_OPTION.test(option.name) && (
            <div className="flex flex-wrap gap-3">
              {valuesOf(option).map((value) => {
                const key = value.toLowerCase();
                return (
                  <span key={key} className="flex items-center gap-1.5 text-xs text-neutral-700">
                    <input
                      type="color"
                      aria-label={`Colour shown for ${value}`}
                      value={option.swatches[key] || "#ffffff"}
                      onChange={(e) => patchOption(i, { swatches: { ...option.swatches, [key]: e.target.value } })}
                      className="h-7 w-7 cursor-pointer rounded border border-neutral-300"
                    />
                    {value}
                    {!option.swatches[key] && <span className="text-neutral-400">(not chosen)</span>}
                  </span>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {presets.length > 0 && (
              <select aria-label={`Fill option ${i + 1} from a saved list`} value="" onChange={(e) => applyPreset(i, e.target.value)} className="rounded border border-neutral-300 px-2 py-1">
                <option value="">Use a saved list...</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" disabled={saving || !option.name.trim() || valuesOf(option).length === 0} onClick={() => savePreset(option)} className="underline disabled:opacity-40">
              Save this list for other products
            </button>
            <button type="button" onClick={() => change(options.filter((_, n) => n !== i))} className="underline">
              Remove {option.name || "option"}
            </button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {options.length < 3 && (
          <Button type="button" variant="secondary" className="px-3 py-1 text-xs" onClick={addOption}>
            + Add option
          </Button>
        )}
        {rows.length > 0 && (
          <span className="text-xs text-neutral-500">
            {onSale} of {rows.length} combinations on sale
          </span>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-neutral-900">{error}</p>}
      {notice && <p role="status" className="text-xs text-neutral-700">{notice}</p>}

      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-end gap-2 text-xs">
            <label>
              Price for all
              <input type="number" min="0" step="0.01" className={cell} value={fill.priceRupees} onChange={(e) => setFill({ ...fill, priceRupees: e.target.value })} />
            </label>
            <label>
              Opening stock for new ones
              <input type="number" min="0" step="1" className={cell} value={fill.inventory} onChange={(e) => setFill({ ...fill, inventory: e.target.value })} />
            </label>
            <Button
              type="button"
              variant="ghost"
              className="px-3 py-1.5 text-xs"
              onClick={() =>
                setRows((prev) =>
                  prev.map((row) => ({
                    ...row,
                    priceRupees: fill.priceRupees || row.priceRupees,
                    inventory: row.id || !fill.inventory ? row.inventory : fill.inventory,
                  }))
                )
              }
            >
              Fill all rows
            </Button>
          </div>
          <ul className="space-y-2">
            {rows.map((row, i) => {
              const title = titleOf(row);
              const field = (label: string, key: "priceRupees" | "mrpRupees" | "inventory" | "sku" | "barcode", number?: string) => (
                <label className="text-[11px] text-neutral-500">
                  {label}
                  <input
                    type={number ? "number" : "text"}
                    min={number ? 0 : undefined}
                    step={number}
                    maxLength={number ? undefined : 64}
                    aria-label={`${label} of ${title}`}
                    className={cell}
                    value={row[key]}
                    disabled={!row.isActive || (key === "inventory" && Boolean(row.id))}
                    title={key === "inventory" && row.id ? "Change stock on the stock page" : undefined}
                    onChange={(e) => patchRow(i, { [key]: e.target.value })}
                  />
                </label>
              );
              return (
                <li key={combinationKey(row.optionValues)} className="rounded-lg border border-neutral-200 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className={row.isActive ? "text-sm font-semibold text-neutral-900" : "text-sm text-neutral-400 line-through"}>{title}</span>
                    <button
                      type="button"
                      className="text-xs underline"
                      aria-label={row.isActive ? `Remove option ${title}` : `Put ${title} on sale`}
                      onClick={() => patchRow(i, { isActive: !row.isActive })}
                    >
                      {row.isActive ? "Take off sale" : "Put on sale"}
                    </button>
                  </div>
                  {row.isActive && (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {field("Price (₹)", "priceRupees", "0.01")}
                      {field("MRP (₹)", "mrpRupees", "0.01")}
                      {field("Stock", "inventory", "1")}
                      {field("SKU", "sku")}
                      {field("Barcode", "barcode")}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <input
        type="hidden"
        name="optionsJson"
        value={JSON.stringify(
          options
            .map((o) => ({ name: o.name.trim(), values: valuesOf(o).map((value) => ({ value, swatchHex: o.swatches[value.toLowerCase()] || null })) }))
            .filter((o) => o.name && o.values.length > 0)
        )}
      />
      <input
        type="hidden"
        name="variantsJson"
        value={JSON.stringify(
          rows
            // A combination that was never saved and is not on sale does not need a record.
            .filter((row) => row.id || row.isActive)
            .map((row) => ({
              id: row.id,
              optionValues: row.optionValues,
              priceRupees: toNumber(row.priceRupees),
              mrpRupees: toNumber(row.mrpRupees) ?? null,
              inventory: toNumber(row.inventory) ?? 0,
              sku: row.sku,
              barcode: row.barcode,
              isActive: row.isActive,
            }))
        )}
      />
    </fieldset>
  );
}
