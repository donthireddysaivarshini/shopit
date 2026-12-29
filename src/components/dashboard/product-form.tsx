"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createProductAction, updateProductAction, type FormState } from "@/lib/actions/product-actions";
import { TAX_CHOICES, taxChoiceValue } from "@/lib/gst/tax-rules";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { DynamicCustomFields } from "@/components/dashboard/dynamic-custom-fields";
import type { LibraryPhoto } from "@/components/dashboard/media-picker";
import { ProductPhotos, ProductVideo, type ProductPhotoDraft } from "@/components/dashboard/product-photos";
import { toOptionDrafts, valuesOf, VariantEditor, type OptionPreset } from "@/components/dashboard/variant-editor";
import type {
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
  photos?: ProductPhotoDraft[];
  video?: { mediaId: string; url: string } | null;
};

export function ProductForm({
  storeId,
  product,
  customFieldDefinitions = [],
  categories = [],
  collections = [],
  sizeCharts = [],
  library = [],
  presets = [],
}: {
  storeId: string;
  product?: FullProduct;
  customFieldDefinitions?: CustomFieldDefinition[];
  categories?: { id: string; name: string }[];
  collections?: Collection[];
  sizeCharts?: SizeChart[];
  library?: LibraryPhoto[];
  presets?: OptionPreset[];
}) {
  const boundAction = product
    ? updateProductAction.bind(null, storeId, product.id)
    : createProductAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  const [photos, setPhotos] = useState<ProductPhotoDraft[]>(product?.photos ?? []);
  const [options, setOptions] = useState(() => toOptionDrafts(product?.options ?? [], product?.variants ?? []));
  const [trackInventory, setTrackInventory] = useState(product ? product.trackInventory : true);
  const [status, setStatus] = useState<string>(product?.status ?? "ACTIVE");

  // Warn before leaving with unsaved changes; saving itself is not a warning.
  const unsaved = useRef(false);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  useEffect(() => {
    if (state.error) unsaved.current = true;
  }, [state]);

  const [selectedCollections, setSelectedCollections] = useState<string[]>(
    product?.collections
      // In an automatic collection the box means "keep it there", not "the rules matched".
      ?.filter((c) => c.pinned || collections.find((x) => x.id === c.collectionId)?.type === "MANUAL")
      .map((c) => c.collectionId) ?? []
  );
  const [faqs, setFaqs] = useState<{ question: string; answer: string }[]>(
    product?.faqs?.map((f) => ({ question: f.question, answer: f.answer })) ?? []
  );
  const [basePrice, setBasePrice] = useState(product ? String(product.priceInPaise / 100) : "");

  const onFormCollections = collections.filter((c) => c.type === "MANUAL" || c.isSystem);
  const namedOptions = options.map((o) => ({ name: o.name.trim(), values: valuesOf(o) })).filter((o) => o.name && o.values.length > 0);

  return (
    <form
      className="space-y-5"
      onChange={() => (unsaved.current = true)}
      // Not "action={...}": React would empty the fields after a refused save, and typed text must stay.
      onSubmit={(event) => {
        event.preventDefault();
        unsaved.current = false;
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {product && <input type="hidden" name="expectedUpdatedAt" value={product.updatedAt.toISOString()} />}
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

      <div>
        <Label htmlFor="shortDescription">Short description (for product cards)</Label>
        <Input id="shortDescription" name="shortDescription" maxLength={300} defaultValue={product?.shortDescription ?? ""} placeholder="Optional" />
      </div>

      <ProductPhotos storeId={storeId} library={library} photos={photos} onChange={setPhotos} options={namedOptions} />
      <ProductVideo storeId={storeId} initial={product?.video ?? null} />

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
            onChange={(e) => setBasePrice(e.target.value)}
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
            <input type="checkbox" checked={trackInventory} onChange={(e) => setTrackInventory(e.target.checked)} />
            <input type="hidden" name="trackInventory" value={trackInventory ? "on" : "off"} />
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
          <Input id="hsnCode" name="hsnCode" inputMode="numeric" pattern="[0-9]{4,8}" title="4 to 8 digits" defaultValue={product?.hsnCode ?? ""} placeholder="6204" />
        </div>
        <div>
          <Label htmlFor="gstRatePercent">GST</Label>
          <select id="gstRatePercent" name="gstRatePercent" defaultValue={product ? taxChoiceValue(product) : ""} className={selectClasses}>
            <option value="">Default of the store</option>
            {TAX_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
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

      {/* Details for filters, automatic collections and shopping ads */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="brand">Brand</Label>
          <Input id="brand" name="brand" maxLength={80} defaultValue={product?.brand ?? ""} placeholder="Optional" />
        </div>
        <div>
          <Label htmlFor="productType">Product type</Label>
          <Input id="productType" name="productType" maxLength={80} defaultValue={product?.productType ?? ""} placeholder="Kurta" />
        </div>
        <div>
          <Label htmlFor="tags">Tags, separated by commas</Label>
          <Input id="tags" name="tags" defaultValue={product?.tags.join(", ") ?? ""} placeholder="cotton, festive" />
        </div>
        <div>
          <Label htmlFor="countryOfOrigin">Country of origin</Label>
          <Input id="countryOfOrigin" name="countryOfOrigin" maxLength={60} defaultValue={product ? product.countryOfOrigin ?? "" : "India"} />
        </div>
        <div>
          <Label htmlFor="barcode">Barcode</Label>
          <Input id="barcode" name="barcode" maxLength={64} defaultValue={product?.barcode ?? ""} placeholder="Optional" />
        </div>
      </div>
      <div>
        <Label htmlFor="shippingReturnsNote">Delivery and returns note for this product</Label>
        <textarea
          id="shippingReturnsNote"
          name="shippingReturnsNote"
          maxLength={1000}
          rows={2}
          defaultValue={product?.shippingReturnsNote ?? ""}
          placeholder="Leave empty to show your store policy"
          className={textareaClasses}
        />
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
      {onFormCollections.length > 0 && (
        <div className="space-y-2 rounded-xl border border-neutral-200 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Collections</p>
          <div className="flex flex-wrap gap-3">
            {onFormCollections.map((col) => {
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
                    {col.type === "SMART" && " (always show)"}
                  </label>
                );
              })}
          </div>
          <input type="hidden" name="collectionIdsJson" value={JSON.stringify(selectedCollections)} />
        </div>
      )}

      {/* 3-Option Matrix & Variants */}
      <VariantEditor
        storeId={storeId}
        variants={product?.variants}
        options={options}
        onOptionsChange={setOptions}
        presets={presets}
        basePriceRupees={basePrice}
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

      <div className="space-y-2">
        <Label htmlFor="status">Status</Label>
        <select id="status" name="status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClasses}>
          <option value="ACTIVE">Active: shoppers can see and buy it</option>
          <option value="DRAFT">Draft: only your team can see it</option>
          <option value="ARCHIVED">Archived: no longer offered</option>
        </select>
        {status === "ACTIVE" && photos.length === 0 && (
          <p className="text-xs text-neutral-600">This product has no photo yet. Shoppers will see an empty picture.</p>
        )}
      </div>

      {state.error && (
        <p role="alert" className="rounded-lg border border-neutral-900 p-3 text-sm text-neutral-900">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : product ? "Save changes" : "Add product"}
      </Button>
    </form>
  );
}
