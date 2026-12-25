"use client";

import { useActionState, useState } from "react";
import { importProductsCsvAction, type CatalogActionState } from "@/lib/actions/catalog-actions";
import { Button } from "@/components/ui/button";

const initialState: CatalogActionState = { error: null, success: null };

const SAMPLE_CSV = `name,description,priceRupees,mrpRupees,sku,hsnCode,gstRatePercent,inventory,categorySlug,imageUrl,status
Masala Chai Blend,"Spiced Assam black tea with cardamom",299,399,CHAI-250,0902,5,40,,https://picsum.photos/seed/chai/800/800,ACTIVE`;

export function ProductsCsvPanel({ storeId }: { storeId: string }) {
  const [open, setOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [state, formAction, pending] = useActionState(
    importProductsCsvAction.bind(null, storeId),
    initialState
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <a
          href={`/api/stores/${storeId}/products/export`}
          className="inline-flex items-center rounded-xl border border-neutral-200 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
        >
          Export CSV
        </a>
        <Button type="button" variant="secondary" onClick={() => setOpen((v) => !v)} className="text-xs">
          {open ? "Close CSV import" : "Import CSV"}
        </Button>
      </div>

      {open && (
        <form action={formAction} className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-neutral-900">Bulk import / update products via CSV</h2>
            <label className="cursor-pointer text-xs font-semibold text-brand-700 hover:underline">
              Load .csv file
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setCsvText(await file.text());
                  }
                }}
              />
            </label>
          </div>
          <textarea
            name="csvText"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={5}
            className="w-full rounded-xl border border-neutral-300 p-3 font-mono text-xs text-neutral-800"
          />
          {state.error && <p className="text-xs text-neutral-900">{state.error}</p>}
          {state.success && <p className="text-xs text-neutral-900">{state.success}</p>}
          <Button type="submit" disabled={pending}>
            {pending ? "Importing..." : "Run CSV import"}
          </Button>
        </form>
      )}
    </div>
  );
}
