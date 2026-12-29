"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { createProductAction, updateProductAction, type FormState } from "@/lib/actions/product-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { DynamicCustomFields } from "@/components/dashboard/dynamic-custom-fields";
import { VariantEditor } from "@/components/dashboard/variant-editor";
import type {
  Category,
  Collection,
  CustomFieldDefinition,
  Product,
  ProductCollection,
  ProductFaq,
  ProductOption,
  ProductOptionValue,
  ProductVariant,
  SizeChart,
} from "@/generated/prisma/client";

const initialState: FormState = { error: null };
const textareaClasses =
  "w-full rounded-xl border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 transition-all duration-(--duration-fast) ease-out focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30";
const selectClasses =
  "w-full rounded-xl border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30";

type FullProduct = Product & {
  variants?: ProductVariant[];
  options?: (ProductOption & { values: ProductOptionValue[] })[];
  faqs?: ProductFaq[];
  collections?: ProductCollection[];
};

export function ProductForm({
  storeId,
  product,
  customFieldDefinitions = [],
  categories = [],
  collections = [],
  sizeCharts = [],
}: {
  storeId: string;
  product?: FullProduct;
  customFieldDefinitions?: CustomFieldDefinition[];
  categories?: Category[];
  collections?: Collection[];
  sizeCharts?: SizeChart[];
}) {
  const boundAction = product
    ? updateProductAction.bind(null, storeId, product.id)
    : createProductAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  const [imagesText, setImagesText] = useState(product?.images.join("\n") ?? "");
  const [imageAlts, setImageAlts] = useState<Record<string, string>>(
    product?.imageAlts && typeof product.imageAlts === "object" && !Array.isArray(product.imageAlts)
      ? (product.imageAlts as Record<string, string>)
      : {}
  );
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const [selectedCollections, setSelectedCollections] = useState<string[]>(
    product?.collections?.map((c) => c.collectionId) ?? []
  );
  const [faqs, setFaqs] = useState<{ question: string; answer: string }[]>(
    product?.faqs?.map((f) => ({ question: f.question, answer: f.answer })) ?? []
  );
  const [basePriceRupees, setBasePriceRupees] = useState<number>(
    product ? product.priceInPaise / 100 : 499
  );

  const imageList = imagesText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);

  async function handleFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploadErr(null);
    setUploading(true);
    try {
      const nextUrls = [...imageList];
      for (const file of Array.from(files).slice(0, Math.max(0, 10 - nextUrls.length))) {
        const fd = new FormData();
        fd.set("storeId", storeId);
        fd.set("file", file);
        const res = await fetch("/api/uploads", { method: "POST", body: fd });
        const data = (await res.json()) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          setUploadErr(data.error ?? "Upload failed.");
        } else {
          nextUrls.push(data.url);
        }
      }
      setImagesText(nextUrls.join("\n"));
    } catch {
      setUploadErr("Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function removeImageAt(idx: number) {
    const next = imageList.filter((_, i) => i !== idx);
    setImagesText(next.join("\n"));
  }

  return (
    <form action={formAction} className="space-y-5">
      <div>
        <Label htmlFor="name">Product name</Label>
        <Input id="name" name="name" defaultValue={product?.name} required />
      </div>

      {product && (
        <div>
          <Label htmlFor="slug">URL slug (auto-creates redirect if changed)</Label>
          <Input id="slug" name="slug" defaultValue={product.slug} />
        </div>
      )}

      <div>
        <Label htmlFor="description">Description</Label>
        <textarea
          id="description"
          name="description"
          defaultValue={product?.description}
          required
          rows={4}
          className={textareaClasses}
        />
        <p className="mt-1 text-xs text-neutral-400">Supports **bold** and *italic*.</p>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="priceRupees">Selling price (₹)</Label>
          <Input
            id="priceRupees"
            name="priceRupees"
            type="number"
            min="1"
            step="0.01"
            defaultValue={product ? product.priceInPaise / 100 : undefined}
            onChange={(e) => setBasePriceRupees(Number(e.target.value) || 0)}
            required
          />
        </div>
        <div>
          <Label htmlFor="mrpRupees">MRP / Compare-at (₹)</Label>
          <Input
            id="mrpRupees"
            name="mrpRupees"
            type="number"
            min="1"
            step="0.01"
            defaultValue={product?.mrpInPaise ? product.mrpInPaise / 100 : ""}
            placeholder="Optional"
          />
        </div>
        <div>
          <Label htmlFor="costRupees">Cost price / COGS (₹)</Label>
          <Input
            id="costRupees"
            name="costRupees"
            type="number"
            min="0"
            step="0.01"
            defaultValue={product?.costInPaise ? product.costInPaise / 100 : ""}
            placeholder="Internal only"
          />
        </div>
      </div>

      {/* Inventory Controls */}
      <div className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50/70 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Inventory &amp; Stock Alerts</p>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label htmlFor="inventory">{product ? "Stock now" : "Opening stock"}</Label>
            <Input
              id="inventory"
              name="inventory"
              type="number"
              min="0"
              step="1"
              defaultValue={product?.inventory ?? 0}
              disabled={Boolean(product)}
            />
            {product && (
              <Link href={`/dashboard/stores/${storeId}/inventory/${product.id}`} className="mt-1 block text-xs underline">
                Change stock and see its history
              </Link>
            )}
          </div>
          <div>
            <Label htmlFor="lowStockThreshold">Low-stock alert threshold</Label>
            <Input
              id="lowStockThreshold"
              name="lowStockThreshold"
              type="number"
              min="0"
              step="1"
              defaultValue={product?.lowStockThreshold ?? 5}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-6 text-xs text-neutral-700">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="trackInventory" defaultChecked={product ? product.trackInventory : true} />
            Track inventory
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="continueSellingOutOfStock"
              defaultChecked={product?.continueSellingOutOfStock ?? false}
            />
            Continue selling when out of stock
          </label>
        </div>
      </div>

      {/* Tax, SKU & Shipping Metadata */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div>
          <Label htmlFor="sku">SKU</Label>
          <Input id="sku" name="sku" defaultValue={product?.sku ?? ""} placeholder="COF-250G" />
        </div>
        <div>
          <Label htmlFor="hsnCode">HSN code</Label>
          <Input id="hsnCode" name="hsnCode" defaultValue={product?.hsnCode ?? ""} placeholder="0901" />
        </div>
        <div>
          <Label htmlFor="gstRatePercent">GST slab (%)</Label>
          <select
            id="gstRatePercent"
            name="gstRatePercent"
            defaultValue={String(product?.gstRatePercent ?? 18)}
            className={selectClasses}
          >
            <option value="0">0%</option>
            <option value="5">5%</option>
            <option value="12">12%</option>
            <option value="18">18%</option>
            <option value="28">28%</option>
          </select>
        </div>
        <div>
          <Label htmlFor="weightGrams">Weight (g)</Label>
          <Input
            id="weightGrams"
            name="weightGrams"
            type="number"
            min="0"
            defaultValue={product?.weightGrams ?? ""}
            placeholder="250"
          />
        </div>
      </div>

      {/* Media Upload + Image URLs + Alt Text */}
      <div className="space-y-3 rounded-xl border border-neutral-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="images">Product images (up to 10)</Label>
          <label className="inline-flex cursor-pointer items-center rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800">
            {uploading ? "Uploading WebP..." : "+ Upload image(s)"}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void handleFileUpload(e.target.files)}
            />
          </label>
        </div>
        {uploadErr && <p className="text-xs text-neutral-900">{uploadErr}</p>}
        <textarea
          id="images"
          name="images"
          value={imagesText}
          onChange={(e) => setImagesText(e.target.value)}
          rows={3}
          placeholder="Paste https:// URLs or use Upload above"
          className={textareaClasses}
        />
        {imageList.length > 0 && (
          <div className="space-y-2">
            {imageList.map((src, idx) => (
              <div key={`${src}-${idx}`} className="flex items-center gap-2 rounded-lg border border-neutral-100 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={imageAlts[src] ?? ""} className="h-12 w-12 rounded object-cover" />
                <input
                  type="text"
                  placeholder="Alt text for accessibility & SEO"
                  value={imageAlts[src] ?? ""}
                  onChange={(e) => setImageAlts((prev) => ({ ...prev, [src]: e.target.value }))}
                  className="flex-1 rounded border border-neutral-200 px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => removeImageAt(idx)}
                  className="text-xs text-neutral-900 hover:underline"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
        <input type="hidden" name="imageAltsJson" value={JSON.stringify(imageAlts)} />
      </div>

      {/* Category & Size Chart */}
      <div className="grid gap-4 sm:grid-cols-2">
        {categories.length > 0 && (
          <div>
            <Label htmlFor="categoryId">Category (optional)</Label>
            <select
              id="categoryId"
              name="categoryId"
              defaultValue={product?.categoryId ?? ""}
              className={selectClasses}
            >
              <option value="">No category</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {sizeCharts.length > 0 && (
          <div>
            <Label htmlFor="sizeChartId">Size guide (optional)</Label>
            <select
              id="sizeChartId"
              name="sizeChartId"
              defaultValue={product?.sizeChartId ?? ""}
              className={selectClasses}
            >
              <option value="">No size chart</option>
              {sizeCharts.map((chart) => (
                <option key={chart.id} value={chart.id}>
                  {chart.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Manual Collections Assignment */}
      {collections.filter((c) => c.type === "MANUAL").length > 0 && (
        <div className="space-y-2 rounded-xl border border-neutral-200 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Manual collections</p>
          <div className="flex flex-wrap gap-3">
            {collections
              .filter((c) => c.type === "MANUAL")
              .map((col) => {
                const checked = selectedCollections.includes(col.id);
                return (
                  <label key={col.id} className="flex items-center gap-1.5 text-xs font-medium text-neutral-700">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedCollections((prev) =>
                          checked ? prev.filter((id) => id !== col.id) : [...prev, col.id]
                        )
                      }
                    />
                    {col.name}
                  </label>
                );
              })}
          </div>
          <input type="hidden" name="collectionIdsJson" value={JSON.stringify(selectedCollections)} />
        </div>
      )}

      {/* 3-Option Matrix & Variants */}
      <VariantEditor
        variants={product?.variants}
        options={product?.options}
        basePriceRupees={basePriceRupees}
      />

      {/* Product FAQs */}
      <div className="space-y-2 rounded-xl border border-neutral-200 p-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Product FAQs (optional)</p>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setFaqs((prev) => [...prev, { question: "", answer: "" }])}
            className="px-2 py-1 text-xs"
          >
            + Add FAQ
          </Button>
        </div>
        {faqs.map((f, idx) => (
          <div key={idx} className="space-y-1.5 rounded-lg bg-neutral-50 p-2.5">
            <Input
              placeholder="Question (e.g. Is this machine washable?)"
              value={f.question}
              onChange={(e) =>
                setFaqs((prev) => prev.map((row, i) => (i === idx ? { ...row, question: e.target.value } : row)))
              }
            />
            <div className="flex gap-2">
              <Input
                placeholder="Answer"
                value={f.answer}
                onChange={(e) =>
                  setFaqs((prev) => prev.map((row, i) => (i === idx ? { ...row, answer: e.target.value } : row)))
                }
              />
              <button
                type="button"
                onClick={() => setFaqs((prev) => prev.filter((_, i) => i !== idx))}
                className="text-xs text-neutral-900 hover:underline"
              >
                Remove
              </button>
            </div>
          </div>
        ))}
        <input type="hidden" name="faqsJson" value={JSON.stringify(faqs.filter((f) => f.question && f.answer))} />
      </div>

      {/* SEO Fields */}
      <details className="rounded-xl border border-neutral-200 p-4">
        <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-neutral-500">
          Search engine metadata (SEO)
        </summary>
        <div className="mt-3 space-y-3">
          <div>
            <Label htmlFor="seoTitle">SEO title</Label>
            <Input id="seoTitle" name="seoTitle" defaultValue={product?.seoTitle ?? ""} placeholder="Optional" />
          </div>
          <div>
            <Label htmlFor="seoDescription">Meta description</Label>
            <textarea
              id="seoDescription"
              name="seoDescription"
              rows={2}
              defaultValue={product?.seoDescription ?? ""}
              className={textareaClasses}
            />
          </div>
        </div>
      </details>

      <DynamicCustomFields definitions={customFieldDefinitions} values={product?.customFields} />

      {product && (
        <label className="flex items-center gap-2 text-sm text-neutral-700">
          <input type="checkbox" name="isActive" defaultChecked={product.isActive} />
          Visible in storefront
        </label>
      )}

      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : product ? "Save changes" : "Add product"}
      </Button>
    </form>
  );
}
