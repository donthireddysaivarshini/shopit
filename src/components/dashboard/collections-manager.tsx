"use client";

import { useActionState, useState, useTransition } from "react";
import {
  createCollectionAction,
  createSizeChartAction,
  deleteCollectionAction,
  type CatalogActionState,
} from "@/lib/actions/catalog-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

const initialState: CatalogActionState = { error: null, success: null };

export function CollectionsManager({
  storeId,
  canWrite,
  collections,
  sizeCharts,
}: {
  storeId: string;
  canWrite: boolean;
  collections: { id: string; name: string; slug: string; type: string; manualCount: number }[];
  sizeCharts: { id: string; name: string; headers: string[]; rowsCount: number }[];
}) {
  const [colType, setColType] = useState<"MANUAL" | "SMART">("MANUAL");
  const [colState, colAction, creatingCol] = useActionState(
    createCollectionAction.bind(null, storeId),
    initialState
  );
  const [chartState, chartAction, creatingChart] = useActionState(
    createSizeChartAction.bind(null, storeId),
    initialState
  );
  const [busy, startTransition] = useTransition();

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-neutral-900">Collections</h2>
        {collections.length > 0 && (
          <ul className="space-y-2">
            {collections.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm"
              >
                <div>
                  <span className="font-semibold text-neutral-900">{c.name}</span>{" "}
                  <span className="ml-2 rounded bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-600">
                    {c.type}
                  </span>
                  {c.type === "MANUAL" && (
                    <span className="ml-2 text-xs text-neutral-400">({c.manualCount} products)</span>
                  )}
                </div>
                {canWrite && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => startTransition(() => deleteCollectionAction(storeId, c.id))}
                    className="text-xs font-semibold text-neutral-900 hover:underline"
                  >
                    Delete
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canWrite && (
          <form action={colAction} className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
            <h3 className="text-sm font-bold text-neutral-900">Create collection</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="col-name">Collection name</Label>
                <Input id="col-name" name="name" placeholder="Under ₹999 Favorites" required />
              </div>
              <div>
                <Label htmlFor="col-type">Type</Label>
                <Select
                  id="col-type"
                  name="type"
                  value={colType}
                  onChange={(e) => setColType(e.target.value as "MANUAL" | "SMART")}
                >
                  <option value="MANUAL">Manual curation</option>
                  <option value="SMART">Smart rule-based</option>
                </Select>
              </div>
            </div>
            {colType === "SMART" && (
              <div className="grid gap-3 rounded-xl bg-neutral-50 p-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="maxPriceRupees">Max price (₹, optional)</Label>
                  <Input id="maxPriceRupees" name="maxPriceRupees" type="number" min="1" placeholder="999" />
                </div>
                <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium text-neutral-700">
                  <input type="checkbox" name="inStockOnly" defaultChecked />
                  In-stock products only
                </label>
              </div>
            )}
            {colState.error && <p className="text-xs text-neutral-900">{colState.error}</p>}
            {colState.success && <p className="text-xs text-neutral-900">{colState.success}</p>}
            <Button type="submit" disabled={creatingCol}>
              {creatingCol ? "Saving..." : "Create collection"}
            </Button>
          </form>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-neutral-900">Size charts</h2>
        {sizeCharts.length > 0 && (
          <ul className="space-y-2">
            {sizeCharts.map((ch) => (
              <li
                key={ch.id}
                className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm"
              >
                <span className="font-semibold text-neutral-900">{ch.name}</span>
                <span className="text-xs text-neutral-500">
                  {ch.headers.join(" | ")} ({ch.rowsCount} rows)
                </span>
              </li>
            ))}
          </ul>
        )}

        {canWrite && (
          <form action={chartAction} className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
            <h3 className="text-sm font-bold text-neutral-900">Create size chart</h3>
            <div>
              <Label htmlFor="chart-name">Size chart name</Label>
              <Input id="chart-name" name="name" placeholder="Unisex T-Shirts Size Guide" required />
            </div>
            <div>
              <Label htmlFor="chart-headers">Columns (comma-separated)</Label>
              <Input id="chart-headers" name="headers" defaultValue="Size, Chest (in), Length (in)" required />
            </div>
            <div>
              <Label htmlFor="chart-rows">Rows (one per line, comma-separated)</Label>
              <textarea
                id="chart-rows"
                name="rows"
                rows={3}
                defaultValue={"S, 36, 26\nM, 38, 27\nL, 40, 28"}
                className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
            {chartState.error && <p className="text-xs text-neutral-900">{chartState.error}</p>}
            {chartState.success && <p className="text-xs text-neutral-900">{chartState.success}</p>}
            <Button type="submit" disabled={creatingChart}>
              {creatingChart ? "Saving..." : "Save size chart"}
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}
