"use client";

import { useState, useTransition } from "react";
import { ImageField } from "@/components/dashboard/image-field";
import type { LibraryPhoto } from "@/components/dashboard/media-picker";
import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { deleteStoreOptionPresetAction } from "@/lib/actions/option-preset-actions";
import { createSizeChartAction, deleteSizeChartAction, updateSizeChartAction, type SizeChartState } from "@/lib/actions/size-chart-actions";

export type SizeChartRow = { id: string; name: string; headers: string[]; rows: string[][]; imageMediaId: string | null; notes: string | null; products: number };
const initial: SizeChartState = { error: null };

function SizeChartForm({ storeId, chart, library }: { storeId: string; chart?: SizeChartRow; library: LibraryPhoto[] }) {
  const { state, pending, onSubmit } = useKeptForm(chart ? updateSizeChartAction.bind(null, storeId, chart.id) : createSizeChartAction.bind(null, storeId), initial);
  const id = (field: string) => `${chart?.id ?? "chart"}-${field}`;
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div>
        <Label htmlFor={id("name")}>Size chart name</Label>
        <Input id={id("name")} name="name" maxLength={80} defaultValue={chart?.name} placeholder="Women's kurtas" required />
      </div>
      <div>
        <Label htmlFor={id("headers")}>Columns, separated by commas</Label>
        <Input id={id("headers")} name="headers" defaultValue={chart?.headers.join(", ")} placeholder="Size, Bust (in), Bust (cm)" />
      </div>
      <div>
        <Label htmlFor={id("rows")}>Rows, one per line</Label>
        <Textarea id={id("rows")} name="rows" rows={4} defaultValue={chart?.rows.map((r) => r.join(", ")).join("\n")} placeholder={"S, 36, 91\nM, 38, 96"} />
      </div>
      <div>
        <p className="mb-1.5 text-xs text-neutral-600">Or a picture of the chart</p>
        <ImageField storeId={storeId} library={library} initialId={chart?.imageMediaId} />
      </div>
      <div>
        <Label htmlFor={id("notes")}>Notes</Label>
        <Textarea id={id("notes")} name="notes" rows={2} maxLength={1000} defaultValue={chart?.notes ?? ""} placeholder="How to measure" />
      </div>
      {state.error && <p role="alert" className="text-sm text-neutral-900">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save size chart"}</Button>
    </form>
  );
}

export function SizeChartsManager({ storeId, canWrite, charts, library }: { storeId: string; canWrite: boolean; charts: SizeChartRow[]; library: LibraryPhoto[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-bold text-neutral-900">Size charts</h2>
      <ul className="space-y-2">
        {charts.map((chart) => (
          <li key={chart.id} className="rounded-xl border border-neutral-200 bg-white p-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1 font-semibold text-neutral-900">
                {chart.name} <span className="font-normal text-neutral-500">(used by {chart.products} products)</span>
              </span>
              {canWrite && (
                <>
                  <button type="button" aria-label={`Edit ${chart.name}`} className="text-xs underline" onClick={() => setEditing(editing === chart.id ? null : chart.id)}>
                    {editing === chart.id ? "Close" : "Edit"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${chart.name}`}
                    disabled={pending}
                    className="text-xs underline"
                    onClick={() => {
                      if (confirm(`Delete "${chart.name}"? ${chart.products} products will no longer show it.`)) start(() => deleteSizeChartAction(storeId, chart.id));
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
            {editing === chart.id && (
              <div className="mt-4 border-t border-neutral-200 pt-4">
                <SizeChartForm storeId={storeId} chart={chart} library={library} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {canWrite && (
        <div className="rounded-2xl border border-neutral-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-bold text-neutral-900">New size chart</h3>
          <SizeChartForm key={charts.length} storeId={storeId} library={library} />
        </div>
      )}
    </section>
  );
}

export function OptionPresets({ storeId, canWrite, presets }: { storeId: string; canWrite: boolean; presets: { id: string; name: string; values: { value: string; swatchHex?: string }[] }[] }) {
  const [pending, start] = useTransition();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold text-neutral-900">Saved option lists</h2>
      <p className="text-sm text-neutral-500">Lists such as sizes or colours that you reuse. Save one while you edit the options of a product.</p>
      <ul className="space-y-2">
        {presets.map((preset) => (
          <li key={preset.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-white p-3 text-sm">
            <span className="font-semibold">{preset.name}:</span>
            <span className="flex flex-1 flex-wrap gap-2">
              {preset.values.map((v) => (
                <span key={v.value} className="flex items-center gap-1">
                  {v.swatchHex && <span className="h-3 w-3 rounded-full border border-neutral-300" style={{ background: v.swatchHex }} />}
                  {v.value}
                </span>
              ))}
            </span>
            {canWrite && (
              <button type="button" aria-label={`Delete list ${preset.name}`} disabled={pending} className="text-xs underline" onClick={() => start(() => deleteStoreOptionPresetAction(storeId, preset.id))}>
                Delete
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
