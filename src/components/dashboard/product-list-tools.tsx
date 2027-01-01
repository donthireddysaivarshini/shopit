"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { bulkUpdateProductsAction, duplicateProductAction, restoreProductAction } from "@/lib/actions/product-actions";

type Choice = { id: string; name: string };
const field = "rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm";

/** Wraps the product table; its rows contain check boxes named "productId". */
export function BulkEdit({ storeId, categories, collections, children }: { storeId: string; categories: Choice[]; collections: Choice[]; children: React.ReactNode }) {
  const [selected, setSelected] = useState(0);
  const [kind, setKind] = useState("status");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const productIds = data.getAll("productId").map(String);
    const value = String(data.get("value") ?? "");
    const change = kind === "category" && value === "none" ? { kind, value: null } : { kind, value };
    start(async () => {
      const result = await bulkUpdateProductsAction(storeId, { productIds, change } as Parameters<typeof bulkUpdateProductsAction>[1]);
      setMessage(result.error ?? `${result.changed} products changed.`);
      if (!result.error) {
        form.querySelectorAll<HTMLInputElement>('input[name="productId"]').forEach((box) => (box.checked = false));
        setSelected(0);
      }
    });
  }

  return (
    <form
      onSubmit={submit}
      onChange={(e) => setSelected(e.currentTarget.querySelectorAll('input[name="productId"]:checked').length)}
      className="space-y-3"
    >
      {children}
      {selected > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-900 bg-white p-3 text-sm">
          <span className="font-semibold">{selected} selected:</span>
          <select aria-label="What to change" value={kind} onChange={(e) => setKind(e.target.value)} className={field}>
            <option value="status">Set status</option>
            <option value="category">Change category</option>
            <option value="collection">Add to collection</option>
            <option value="tag">Add tag</option>
            <option value="returnable">Returns</option>
          </select>
          {kind === "tag" ? (
            <input key={kind} name="value" aria-label="New tag" maxLength={40} required className={field} />
          ) : (
            <select key={kind} name="value" aria-label="New value" required className={field}>
              {kind === "status" && (
                <>
                  <option value="ACTIVE">Active</option>
                  <option value="DRAFT">Draft</option>
                  <option value="ARCHIVED">Archived</option>
                </>
              )}
              {kind === "returnable" && (
                <>
                  <option value="no">Cannot be returned</option>
                  <option value="yes">Follows the store</option>
                </>
              )}
              {kind === "category" && <option value="none">No category</option>}
              {(kind === "category" ? categories : kind === "collection" ? collections : []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}
          <Button type="submit" disabled={pending} className="px-3 py-1.5 text-xs">{pending ? "Saving..." : "Apply"}</Button>
        </div>
      )}
      {message && <p role="status" className="text-sm text-neutral-700">{message}</p>}
    </form>
  );
}

export function ProductRowButton({ storeId, productId, name, action }: { storeId: string; productId: string; name: string; action: "duplicate" | "restore" }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [label, run] = action === "duplicate" ? (["Duplicate", duplicateProductAction] as const) : (["Restore", restoreProductAction] as const);
  return (
    <>
      <button type="button" aria-label={`${label} ${name}`} disabled={pending} className="text-sm hover:underline disabled:opacity-50" onClick={() => start(async () => setError((await run(storeId, productId))?.error ?? null))}>
        {label}
      </button>
      {error && <span role="alert" className="text-xs">{error}</span>}
    </>
  );
}
