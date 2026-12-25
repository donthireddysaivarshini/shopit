"use client";

import { useState, useTransition } from "react";
import { bulkUpdateInventoryAction } from "@/lib/actions/catalog-actions";
import { Button } from "@/components/ui/button";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";

export type InventoryRow = {
  id: string;
  name: string;
  sku: string | null;
  priceInPaise: number;
  onHand: number;
  reservedQty: number;
  available: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  continueSellingOutOfStock: boolean;
};

export function InventoryTable({
  storeId,
  canWrite,
  rows,
}: {
  storeId: string;
  canWrite: boolean;
  rows: InventoryRow[];
}) {
  const [stocks, setStocks] = useState<Record<string, number>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.onHand]))
  );
  const [prices, setPrices] = useState<Record<string, number>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.priceInPaise / 100]))
  );
  const [savedId, setSavedId] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  function saveRow(row: InventoryRow) {
    startTransition(async () => {
      const fd = new FormData();
      fd.set("productId", row.id);
      fd.set("inventory", String(stocks[row.id] ?? row.onHand));
      fd.set("priceRupees", String(prices[row.id] ?? row.priceInPaise / 100));
      const res = await bulkUpdateInventoryAction(storeId, fd);
      if (!res.error) {
        setSavedId(row.id);
        setTimeout(() => setSavedId(null), 2000);
      }
    });
  }

  return (
    <TableContainer>
      <TableHead>
        <tr>
          <th className="px-4 py-3">Product</th>
          <th className="px-4 py-3">SKU</th>
          <th className="px-4 py-3">Price (₹)</th>
          <th className="px-4 py-3">On hand</th>
          <th className="px-4 py-3">Reserved (10m)</th>
          <th className="px-4 py-3">Available</th>
          <th className="px-4 py-3">Rules</th>
          {canWrite && <th className="px-4 py-3 text-right">Save</th>}
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => {
          const isLow = row.trackInventory && row.available <= row.lowStockThreshold && row.available > 0;
          const isOut = row.trackInventory && row.available <= 0;
          return (
            <tr key={row.id}>
              <td className="px-4 py-3 font-medium text-neutral-900">{row.name}</td>
              <td className="px-4 py-3 font-mono text-xs text-neutral-500">{row.sku || "—"}</td>
              <td className="px-4 py-3">
                {canWrite ? (
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    aria-label={`Price for ${row.name}`}
                    value={prices[row.id] ?? row.priceInPaise / 100}
                    onChange={(e) => setPrices((p) => ({ ...p, [row.id]: Number(e.target.value) || 0 }))}
                    className="w-24 rounded-lg border border-neutral-300 px-2 py-1 text-sm"
                  />
                ) : (
                  <span>₹{(row.priceInPaise / 100).toFixed(2)}</span>
                )}
              </td>
              <td className="px-4 py-3">
                {canWrite ? (
                  <input
                    type="number"
                    min="0"
                    step="1"
                    aria-label={`Stock for ${row.name}`}
                    value={stocks[row.id] ?? row.onHand}
                    onChange={(e) =>
                      setStocks((s) => ({ ...s, [row.id]: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-20 rounded-lg border border-neutral-300 px-2 py-1 text-sm"
                  />
                ) : (
                  <span>{row.onHand}</span>
                )}
              </td>
              <td className="px-4 py-3 font-mono text-xs text-neutral-600">{row.reservedQty}</td>
              <td className="px-4 py-3">
                <span
                  className={
                    isOut
                      ? "font-bold text-neutral-900"
                      : isLow
                        ? "font-bold text-neutral-900"
                        : "font-semibold text-neutral-900"
                  }
                >
                  {row.trackInventory ? row.available : "∞"}
                </span>
              </td>
              <td className="px-4 py-3 text-xs text-neutral-500">
                {!row.trackInventory ? "Untracked" : row.continueSellingOutOfStock ? "Backorder OK" : `Alert ≤ ${row.lowStockThreshold}`}
              </td>
              {canWrite && (
                <td className="px-4 py-3 text-right">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => saveRow(row)}
                    className="px-3 py-1 text-xs"
                  >
                    {savedId === row.id ? "Saved" : "Save"}
                  </Button>
                </td>
              )}
            </tr>
          );
        })}
      </TableBody>
    </TableContainer>
  );
}
