import Link from "next/link";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";

export type InventoryRow = {
  productId: string;
  variantId: string | null;
  name: string;
  option: string | null;
  sku: string | null;
  onHand: number;
  held: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  continueSellingOutOfStock: boolean;
};

export const isOut = (row: InventoryRow) => row.trackInventory && row.onHand - row.held <= 0;
export const isLow = (row: InventoryRow) => row.trackInventory && row.onHand - row.held <= row.lowStockThreshold;

export function InventoryTable({ storeId, rows }: { storeId: string; rows: InventoryRow[] }) {
  return (
    <TableContainer>
      <TableHead>
        <tr>
          <th className="px-4 py-3">Product</th>
          <th className="px-4 py-3">SKU</th>
          <th className="px-4 py-3">In stock</th>
          <th className="px-4 py-3">Held for payment</th>
          <th className="px-4 py-3">Can be sold</th>
          <th className="px-4 py-3">Note</th>
          <th className="px-4 py-3 text-right">Action</th>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <tr key={`${row.productId}:${row.variantId ?? ""}`}>
            <td className="px-4 py-3 font-medium text-neutral-900">
              {row.name}
              {row.option && <span className="block text-xs font-normal text-neutral-500">{row.option}</span>}
            </td>
            <td className="px-4 py-3 font-mono text-xs text-neutral-500">{row.sku || "—"}</td>
            <td className="px-4 py-3">{row.trackInventory ? row.onHand : "—"}</td>
            <td className="px-4 py-3 text-neutral-600">{row.held}</td>
            <td className="px-4 py-3 font-semibold">{row.trackInventory ? Math.max(0, row.onHand - row.held) : "No limit"}</td>
            <td className="px-4 py-3 text-xs text-neutral-600">
              {!row.trackInventory
                ? "Not tracked"
                : row.continueSellingOutOfStock
                  ? "Sells without stock"
                  : isOut(row)
                    ? "Out of stock"
                    : isLow(row)
                      ? `Low (${row.lowStockThreshold} or less)`
                      : ""}
            </td>
            <td className="px-4 py-3 text-right">
              <Link href={`/dashboard/stores/${storeId}/inventory/${row.productId}`} className="text-xs font-semibold underline">
                Change or see history
              </Link>
            </td>
          </tr>
        ))}
      </TableBody>
    </TableContainer>
  );
}
