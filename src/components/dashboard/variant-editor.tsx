"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { generateVariantMatrixCombinations } from "@/lib/catalog";
import type { ProductOption, ProductOptionValue, ProductVariant } from "@/generated/prisma/client";

export type VariantRow = {
  /** Set for options that are already saved; their stock is changed on the stock page. */
  id?: string;
  title: string;
  optionValues: Record<string, string>;
  optionName: string;
  optionValue: string;
  priceRupees: number;
  inventory: number;
  sku: string;
};

type OptionAxisDraft = { name: string; valuesCsv: string };

function toRows(variants: ProductVariant[], basePriceInPaise: number): VariantRow[] {
  return variants.map((v) => ({
    id: v.id,
    title: v.title || `${v.optionName}: ${v.optionValue}`,
    optionValues:
      v.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues)
        ? (v.optionValues as Record<string, string>)
        : { [v.optionName]: v.optionValue },
    optionName: v.optionName,
    optionValue: v.optionValue,
    priceRupees: (v.priceInPaise ?? basePriceInPaise + v.priceAdjustmentInPaise) / 100,
    inventory: v.inventory,
    sku: v.sku ?? "",
  }));
}

function toAxes(options: (ProductOption & { values: ProductOptionValue[] })[]): OptionAxisDraft[] {
  return options.slice(0, 3).map((o) => ({
    name: o.name,
    valuesCsv: o.values.map((v) => v.value).join(", "),
  }));
}

const inputClasses =
  "w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30";

export function VariantEditor({
  variants = [],
  options = [],
  basePriceRupees = 499,
}: {
  variants?: ProductVariant[];
  options?: (ProductOption & { values: ProductOptionValue[] })[];
  basePriceRupees?: number;
}) {
  const [axes, setAxes] = useState<OptionAxisDraft[]>(toAxes(options));
  const [rows, setRows] = useState<VariantRow[]>(toRows(variants, Math.round(basePriceRupees * 100)));
  const [matrixError, setMatrixError] = useState<string | null>(null);

  function addAxis() {
    if (axes.length >= 3) return;
    const defaults = [
      { name: "Size", valuesCsv: "S, M, L" },
      { name: "Color", valuesCsv: "Black, White" },
      { name: "Material", valuesCsv: "Cotton" },
    ];
    setAxes((prev) => [...prev, defaults[prev.length] ?? { name: "", valuesCsv: "" }]);
  }

  function removeAxis(index: number) {
    setAxes((prev) => prev.filter((_, i) => i !== index));
  }

  function generateMatrix() {
    setMatrixError(null);
    const parsedAxes = axes.map((a) => ({
      name: a.name.trim(),
      values: a.valuesCsv
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    }));
    const { combos, error } = generateVariantMatrixCombinations(parsedAxes);
    if (error) {
      setMatrixError(error);
      return;
    }

    const existingMap = new Map(rows.map((r) => [r.title, r]));
    const nextRows: VariantRow[] = combos.map((combo) => {
      const prev = existingMap.get(combo.title);
      const keys = Object.keys(combo.optionValues);
      return {
        id: prev?.id,
        title: combo.title,
        optionValues: combo.optionValues,
        optionName: keys.length === 1 ? keys[0] : "Variant",
        optionValue: keys.length === 1 ? combo.optionValues[keys[0]] : combo.title,
        priceRupees: prev?.priceRupees ?? (basePriceRupees > 0 ? basePriceRupees : 499),
        inventory: prev?.inventory ?? 10,
        sku: prev?.sku ?? "",
      };
    });
    setRows(nextRows);
  }

  function updateRow(index: number, patch: Partial<VariantRow>) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  function addSingleRow() {
    setRows((prev) => [
      ...prev,
      {
        title: "",
        optionValues: {},
        optionName: "Size",
        optionValue: "",
        priceRupees: basePriceRupees > 0 ? basePriceRupees : 499,
        inventory: 10,
        sku: "",
      },
    ]);
  }

  const normalizedAxesPayload = axes
    .map((a) => ({
      name: a.name.trim(),
      values: a.valuesCsv
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    }))
    .filter((a) => a.name && a.values.length > 0);

  return (
    <div className="space-y-4 rounded-xl border border-dashed border-neutral-300 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
          Variants &amp; Option Matrix (up to 3 axes)
        </p>
        <div className="flex gap-2">
          {axes.length < 3 && (
            <Button type="button" variant="secondary" onClick={addAxis} className="px-2.5 py-1 text-xs">
              + Option axis ({axes.length}/3)
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={addSingleRow} className="px-2.5 py-1 text-xs">
            + Single row
          </Button>
        </div>
      </div>

      {axes.length > 0 && (
        <div className="space-y-2 rounded-lg bg-neutral-50 p-3">
          {axes.map((axis, i) => (
            <div key={i} className="grid grid-cols-12 items-center gap-2">
              <input
                className={`${inputClasses} col-span-4`}
                placeholder="Option name (e.g. Size)"
                value={axis.name}
                onChange={(e) =>
                  setAxes((prev) => prev.map((a, idx) => (idx === i ? { ...a, name: e.target.value } : a)))
                }
              />
              <input
                className={`${inputClasses} col-span-6`}
                placeholder="Comma-separated values (S, M, L)"
                value={axis.valuesCsv}
                onChange={(e) =>
                  setAxes((prev) => prev.map((a, idx) => (idx === i ? { ...a, valuesCsv: e.target.value } : a)))
                }
              />
              <button
                type="button"
                onClick={() => removeAxis(i)}
                className="col-span-2 text-xs text-neutral-900 hover:underline"
              >
                Remove
              </button>
            </div>
          ))}
          <div className="pt-1">
            <Button type="button" variant="secondary" onClick={generateMatrix} className="px-3 py-1 text-xs">
              Generate matrix ({rows.length} active)
            </Button>
          </div>
          {matrixError && <p className="text-xs text-neutral-900">{matrixError}</p>}
        </div>
      )}

      {rows.length > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-12 gap-2 text-[10px] font-semibold uppercase text-neutral-400">
            <span className="col-span-4">Combination</span>
            <span className="col-span-3">Price (₹)</span>
            <span className="col-span-2">Stock</span>
            <span className="col-span-2">SKU</span>
            <span className="col-span-1" />
          </div>
          {rows.map((row, i) => {
            const isMatrixRow = Object.keys(row.optionValues).length > 1;
            return (
              <div key={i} className="grid grid-cols-12 items-center gap-2">
                {isMatrixRow ? (
                  <span className="col-span-4 truncate text-xs font-semibold text-neutral-800">{row.title}</span>
                ) : (
                  <div className="col-span-4 grid grid-cols-2 gap-1">
                    <input
                      className={inputClasses}
                      placeholder="Size"
                      value={row.optionName}
                      onChange={(e) => updateRow(i, { optionName: e.target.value })}
                    />
                    <input
                      className={inputClasses}
                      placeholder="Large"
                      value={row.optionValue}
                      onChange={(e) => updateRow(i, { optionValue: e.target.value })}
                    />
                  </div>
                )}
                <input
                  type="number"
                  step="0.01"
                  className={`${inputClasses} col-span-3`}
                  value={row.priceRupees}
                  onChange={(e) => updateRow(i, { priceRupees: Number(e.target.value) || 0 })}
                />
                <input
                  type="number"
                  className={`${inputClasses} col-span-2`}
                  value={row.inventory}
                  disabled={Boolean(row.id)}
                  title={row.id ? "Change stock on the stock page" : undefined}
                  aria-label={`Stock of ${row.title || row.optionValue}`}
                  onChange={(e) => updateRow(i, { inventory: Math.max(0, Number(e.target.value) || 0) })}
                />
                <input
                  className={`${inputClasses} col-span-2`}
                  placeholder="SKU"
                  value={row.sku}
                  onChange={(e) => updateRow(i, { sku: e.target.value })}
                />
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  aria-label={`Remove option ${row.title || `${row.optionName}: ${row.optionValue}`}`}
                  className="col-span-1 text-xs text-neutral-900 hover:underline"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      <input type="hidden" name="optionsJson" value={JSON.stringify(normalizedAxesPayload)} />
      <input type="hidden" name="variantsJson" value={JSON.stringify(rows)} />
    </div>
  );
}
