"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { createProductAction, updateProductAction, type FormState } from "@/lib/actions/product-actions";
import { toIndiaInput } from "@/lib/catalog/launch";
import { fieldsFor } from "@/lib/custom-fields";
import { readServingTimes, WEEKDAYS } from "@/lib/ordering/hours";
import { TAX_CHOICES, taxChoiceValue } from "@/lib/gst/tax-rules";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { DynamicCustomFields } from "@/components/dashboard/dynamic-custom-fields";
import type { LibraryPhoto } from "@/components/dashboard/media-picker";
import { ProductPhotos, ProductVideo, type ProductPhotoDraft } from "@/components/dashboard/product-photos";
import { toOptionDrafts, VariantEditor, type OptionPreset } from "@/components/dashboard/variant-editor";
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

/** One numbered part of the form, with a line that says what it is for. */
function Part({ number, title, about, children }: { number: number; title: string; about?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6">
      <div>
        <h2 className="text-base font-semibold text-neutral-950"><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-neutral-900 text-xs text-white">{number}</span>{title}</h2>
        {about && <p className="mt-1 text-sm text-neutral-600">{about}</p>}
      </div>
      {children}
    </section>
  );
}
/** Closed until somebody needs it. The browser opens it when a field inside is not right (see the form). */
function More({ title, about, open = false, children }: { title: string; about: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group rounded-xl border border-neutral-200">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <span className="flex-1"><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-neutral-600">{about}</span></span>
        <span aria-hidden className="text-lg transition-transform group-open:rotate-45">+</span>
      </summary>
      <div className="space-y-4 border-t border-neutral-200 p-4">{children}</div>
    </details>
  );
}
const Hint = ({ children }: { children: ReactNode }) => <p className="mt-1 text-xs text-neutral-600">{children}</p>;

type FullProduct = Product & {
  variants?: ProductVariant[];
  options?: (ProductOption & { values: ProductOptionValue[] })[];
  faqs?: ProductFaq[];
  collections?: ProductCollection[];
  modifierGroups?: { groupId: string }[];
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
  template = "",
  choiceGroups = [],
}: {
  storeId: string;
  product?: FullProduct;
  customFieldDefinitions?: CustomFieldDefinition[];
  categories?: { id: string; name: string; parentId?: string | null }[];
  collections?: Collection[];
  sizeCharts?: SizeChart[];
  library?: LibraryPhoto[];
  presets?: OptionPreset[];
  /** Template of the store: a restaurant sees dishes, choices and serving times. */
  template?: string;
  choiceGroups?: { id: string; name: string }[];
}) {
  const boundAction = product
    ? updateProductAction.bind(null, storeId, product.id)
    : createProductAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  const [photos, setPhotos] = useState<ProductPhotoDraft[]>(product?.photos ?? []);
  const [options, setOptions] = useState(() => toOptionDrafts(product?.options ?? [], product?.variants ?? []));
  const [trackInventory, setTrackInventory] = useState(product ? product.trackInventory : template !== "food");
  const food = template === "food";
  const thing = food ? "dish" : "product";
  const times = readServingTimes(product?.servingTimes);
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [groupIds, setGroupIds] = useState(product?.modifierGroups?.map((g) => g.groupId) ?? []);
  const fields = fieldsFor(customFieldDefinitions, categoryId ? { id: categoryId, parentId: categories.find((c) => c.id === categoryId)?.parentId ?? null } : null);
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
  const [name, setName] = useState(product?.name ?? "");
  const [basePrice, setBasePrice] = useState(product ? String(product.priceInPaise / 100) : "");
  const [mrp, setMrp] = useState(product?.mrpInPaise ? String(product.mrpInPaise / 100) : "");
  const [returnable, setReturnable] = useState(product?.isReturnable ?? true);
  const [keepSelling, setKeepSelling] = useState(product?.continueSellingOutOfStock ?? false);
  const discount = Number(basePrice) > 0 && Number(mrp) > Number(basePrice) ? Math.round((1 - Number(basePrice) / Number(mrp)) * 100) : 0;

  const onFormCollections = collections.filter((c) => c.type === "MANUAL" || c.isSystem);
  const namedOptions = options.map((o) => ({ name: o.name.trim(), values: o.values })).filter((o) => o.name && o.values.length > 0);

  const hasChoices = namedOptions.length > 0;

  return (
    <form
      className="space-y-5"
      onChange={() => (unsaved.current = true)}
      // A field that is not right may be in a closed part; the browser can only point at it when it is open.
      onInvalidCapture={(event) => (event.target as HTMLElement).closest("details")?.setAttribute("open", "")}
      // Not "action={...}": React would empty the fields after a refused save, and typed text must stay.
      onSubmit={(event) => {
        event.preventDefault();
        unsaved.current = false;
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {product && <input type="hidden" name="expectedUpdatedAt" value={product.updatedAt.toISOString()} />}
      <Part number={1} title={`About the ${thing}`}>
        <div>
          <Label htmlFor="name">{food ? "Name of the dish" : "Product name"}</Label>
          <Input id="name" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder={food ? "For example: Garden pizza" : "For example: Cotton kurta with block print"} required />
        </div>
        <div>
          <Label htmlFor="description">Description</Label>
          <textarea id="description" name="description" defaultValue={product?.description} required rows={4} placeholder={food ? "What is in it, how does it taste?" : "What is it, and why is it good?"} className={textareaClasses} />
          <Hint>Write **two stars** around words to make them bold, and start a line with - for a list.</Hint>
        </div>
        <div>
          <Label htmlFor="shortDescription">Short description (optional)</Label>
          <Input id="shortDescription" name="shortDescription" maxLength={300} defaultValue={product?.shortDescription ?? ""} placeholder="One line under the name" />
        </div>
        <ProductPhotos storeId={storeId} library={library} photos={photos} onChange={setPhotos} options={namedOptions} />
        <More title="Video" about="A short clip next to the photos (optional)" open={Boolean(product?.video)}>
          <ProductVideo storeId={storeId} initial={product?.video ?? null} />
        </More>
      </Part>

      <Part number={2} title="Price">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="priceRupees">Selling price (₹)</Label>
            <Input id="priceRupees" name="priceRupees" type="number" min="1" step="0.01" value={basePrice} onChange={(e) => setBasePrice(e.target.value)} required />
            <Hint>What the shopper pays.</Hint>
          </div>
          <div>
            <Label htmlFor="mrpRupees">MRP (₹), optional</Label>
            <Input id="mrpRupees" name="mrpRupees" type="number" min="1" step="0.01" value={mrp} onChange={(e) => setMrp(e.target.value)} />
            <Hint>{discount > 0 ? `Shown crossed out: ${discount}% off.` : "Shown crossed out when it is higher."}</Hint>
          </div>
          <div>
            <Label htmlFor="costRupees">Your cost (₹), optional</Label>
            <Input id="costRupees" name="costRupees" type="number" min="0" step="0.01" defaultValue={product?.costInPaise ? product.costInPaise / 100 : ""} />
            <Hint>Only you see it.</Hint>
          </div>
        </div>
      </Part>

      <Part number={3} title="Stock">
        {hasChoices ? (
          <>
            <p className="text-sm text-neutral-700">This {thing} comes in different ones, so the stock is set for each of them in part 4.</p>
            <input type="hidden" name="inventory" value={product?.inventory ?? 0} />
            <input type="hidden" name="sku" value={product?.sku ?? ""} />
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="inventory">{product ? "Pieces in stock" : "How many pieces do you have?"}</Label>
              <Input id="inventory" name="inventory" type="number" min="0" step="1" defaultValue={product?.inventory ?? ""} placeholder="0" disabled={Boolean(product)} />
              {product && <Link href={`/dashboard/stores/${storeId}/inventory/${product.id}`} className="mt-1 block text-xs underline">Change stock and see its history</Link>}
            </div>
            <div>
              <Label htmlFor="sku">SKU, your own code (optional)</Label>
              <Input id="sku" name="sku" maxLength={64} defaultValue={product?.sku ?? ""} placeholder="KURTA-01" />
            </div>
          </div>
        )}
        <More title="Stock rules" about={`${trackInventory ? "We count your stock" : "Stock is not counted"}. When it runs out, shoppers ${!trackInventory || keepSelling ? "can still order" : "see \"Sold out\""}.`}>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={trackInventory} onChange={(e) => setTrackInventory(e.target.checked)} />
            <span>Count the stock of this product<Hint>Switch it off for things you make to order.</Hint></span>
          </label>
          <input type="hidden" name="trackInventory" value={trackInventory ? "on" : "off"} />
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="continueSellingOutOfStock" className="mt-0.5 h-4 w-4" checked={keepSelling} onChange={(e) => setKeepSelling(e.target.checked)} />
            <span>Keep selling when nothing is left<Hint>Only if you can make or buy more in time.</Hint></span>
          </label>
          <div className="max-w-60">
            <Label htmlFor="lowStockThreshold">Tell me when fewer are left than</Label>
            <Input id="lowStockThreshold" name="lowStockThreshold" type="number" min="0" step="1" defaultValue={product?.lowStockThreshold ?? 5} />
          </div>
        </More>
      </Part>

      <Part number={4} title={food ? "Sizes and choices" : template === "electronics" ? "Versions" : "Sizes and colours"} about={food ? "Sizes have their own price. Crust, toppings and other extras are choices." : "Only if the product comes in different ones. We make all combinations for you."}>
        <VariantEditor
          storeId={storeId} productId={product?.id} productName={name} template={template} variants={product?.variants} options={options} onOptionsChange={setOptions}
          onRename={(option, to) => setPhotos((prev) => prev.map((photo) => ({
            ...photo,
            shownFor: Object.fromEntries(Object.entries(photo.shownFor).map(([name, value]) => (name !== option ? [name, value] : "option" in to ? [to.option, value] : [name, value === to.from ? to.value : value]))),
          })))}
          presets={presets} basePriceRupees={basePrice} trackInventory={trackInventory}
        />
        {(food || choiceGroups.length > 0) && (
          <fieldset className="border-t border-neutral-200 pt-4">
            <legend className="sr-only">Choices and extras</legend>
            <input type="hidden" name="modifierGroupIdsJson" value={JSON.stringify(groupIds)} />
            <p className="mb-2 text-sm font-medium">Choices and extras</p>
            {choiceGroups.length === 0 ? <p className="text-sm text-neutral-700">Crust, toppings or milk? <Link href={`/dashboard/stores/${storeId}/menu/choices`} className="underline">Write your first choice</Link>, then tick it here.</p> : (
              <div className="flex flex-wrap gap-x-6">
                {choiceGroups.map((g) => <label key={g.id} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={groupIds.includes(g.id)} onChange={(e) => setGroupIds((now) => (e.target.checked ? [...now, g.id] : now.filter((id) => id !== g.id)))} /> {g.name}</label>)}
              </div>
            )}
          </fieldset>
        )}
        {!food && sizeCharts.length > 0 && (
          <div className="max-w-md">
            <Label htmlFor="sizeChartId">Size guide (optional)</Label>
            <select id="sizeChartId" name="sizeChartId" defaultValue={product?.sizeChartId ?? ""} className={selectClasses}>
              <option value="">No size guide</option>
              {sizeCharts.map((chart) => <option key={chart.id} value={chart.id}>{chart.name}</option>)}
            </select>
            <Hint>Shoppers open it next to the sizes.</Hint>
          </div>
        )}
      </Part>

      <Part number={5} title="Where shoppers find it">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            {categories.length > 0 ? (
              <>
                <Label htmlFor="categoryId">Category</Label>
                <select id="categoryId" name="categoryId" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={selectClasses}>
                  <option value="">No category</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </>
            ) : <p className="text-sm text-neutral-700">You have no categories yet. <Link href={`/dashboard/stores/${storeId}/categories`} className="underline">Add categories</Link> such as Sarees or Kurtas.</p>}
          </div>
          <div>
            <Label htmlFor="status">Who can see it?</Label>
            <select id="status" name="status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClasses}>
              <option value="ACTIVE">Everybody: shoppers can buy it</option>
              <option value="DRAFT">Only my team: not finished yet</option>
              <option value="ARCHIVED">Nobody: no longer offered</option>
            </select>
            {status === "ACTIVE" && photos.length === 0 && <Hint>This product has no photo yet. Shoppers will see an empty picture.</Hint>}
          </div>
        </div>
        {onFormCollections.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium text-neutral-700">Also show it in</legend>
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
          </fieldset>
        )}
      </Part>

      <Part number={6} title="More details" about="All optional. Open only what you need; the rest has sensible defaults.">
        <More title="When it is sold" about={food ? "Only at breakfast, or from a certain day" : "A launch at a certain day and time"} open={Boolean(times || product?.launchAt)}>
          <div className="max-w-xs">
            <Label htmlFor="launchAt">On sale from (optional)</Label>
            <Input id="launchAt" name="launchAt" type="datetime-local" defaultValue={toIndiaInput(product?.launchAt ?? null)} />
            <Hint>Before this time shoppers see it with a countdown and can leave their email. India time.</Hint>
          </div>
          {food && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Served only between (optional)</legend>
              <div className="flex items-center gap-2 text-sm"><Input name="servingFrom" type="time" aria-label="Served from" defaultValue={times?.from ?? ""} className="w-32" /> and <Input name="servingTo" type="time" aria-label="Served until" defaultValue={times?.to ?? ""} className="w-32" /></div>
              <div className="flex flex-wrap gap-x-4">{WEEKDAYS.map((day, i) => <label key={day} className="flex min-h-9 items-center gap-1.5 text-sm"><input type="checkbox" name="servingDays" value={i + 1} defaultChecked={!times || times.days.includes(i + 1)} /> {day.slice(0, 3)}</label>)}</div>
            </fieldset>
          )}
        </More>
        <More title="Returns" about={returnable ? "Follows the rules of your store" : `This ${thing} cannot be returned`} open={!returnable}>
          <input type="hidden" name="isReturnable" value={returnable ? "on" : "off"} />
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={!returnable} onChange={(e) => setReturnable(!e.target.checked)} />
            <span>This {thing} cannot be returned<Hint>For example underwear, food or things made to order. The product page says so. Damaged or wrong items can still be reported.</Hint></span>
          </label>
        </More>
        <More title={food ? "Diet, allergens and spice" : template === "electronics" ? "Specifications and warranty" : "Material, care and other details"} about={fields.length > 0 ? fields.slice(0, 5).map((d) => d.label).join(", ") : "Brand, type, tags"} open={food}>
          {customFieldDefinitions.length > fields.length && <Hint>{categoryId ? "These are the details for this category." : "Choose a category in part 5 to see the details that belong to it."}</Hint>}
          <DynamicCustomFields definitions={fields} values={product?.customFields} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="brand">Brand</Label>
              <Input id="brand" name="brand" maxLength={80} defaultValue={product?.brand ?? ""} />
            </div>
            <div>
              <Label htmlFor="productType">Product type</Label>
              <Input id="productType" name="productType" maxLength={80} defaultValue={product?.productType ?? ""} placeholder="Kurta" />
            </div>
          </div>
          <div>
            <Label htmlFor="tags">Tags, separated by commas</Label>
            <Input id="tags" name="tags" defaultValue={product?.tags.join(", ") ?? ""} placeholder="cotton, festive" />
            <Hint>Words that help the search and automatic collections.</Hint>
          </div>
        </More>
        <More title="Tax and delivery" about="HSN code, GST, weight, country, barcode">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="hsnCode">HSN code</Label>
              <Input id="hsnCode" name="hsnCode" inputMode="numeric" pattern="[0-9]{4,8}" title="4 to 8 digits" defaultValue={product?.hsnCode ?? ""} placeholder="6204" />
              <Hint>Tax number of this kind of product, printed on GST invoices. Your accountant knows it.</Hint>
            </div>
            <div>
              <Label htmlFor="gstRatePercent">GST</Label>
              <select id="gstRatePercent" name="gstRatePercent" defaultValue={product ? taxChoiceValue(product) : ""} className={selectClasses}>
                <option value="">Same as my store setting</option>
                {TAX_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="weightGrams">Weight when packed (grams)</Label>
              <Input id="weightGrams" name="weightGrams" type="number" min="0" defaultValue={product?.weightGrams ?? ""} placeholder="400" />
              <Hint>The courier charges by weight.</Hint>
            </div>
            <div>
              <Label htmlFor="countryOfOrigin">Country of origin</Label>
              <Input id="countryOfOrigin" name="countryOfOrigin" maxLength={60} defaultValue={product ? product.countryOfOrigin ?? "" : "India"} />
              <Hint>Online shops in India have to show it.</Hint>
            </div>
            <div>
              <Label htmlFor="barcode">Barcode</Label>
              <Input id="barcode" name="barcode" maxLength={64} defaultValue={product?.barcode ?? ""} />
            </div>
          </div>
          <div>
            <Label htmlFor="shippingReturnsNote">Delivery and returns note for this product</Label>
            <textarea id="shippingReturnsNote" name="shippingReturnsNote" maxLength={1000} rows={2} defaultValue={product?.shippingReturnsNote ?? ""} placeholder="Leave empty to show your store policy" className={textareaClasses} />
          </div>
        </More>
        <More title="Questions and answers" about="Shown on the product page" open={faqs.length > 0}>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span />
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
        </More>
        <More title="Google and web address" about="How the product looks in search results">
          {product && (
            <div>
              <Label htmlFor="slug">Web address</Label>
              <Input id="slug" name="slug" defaultValue={product.slug} />
              <Hint>Old links keep working when you change it.</Hint>
            </div>
          )}
          <div>
            <Label htmlFor="seoTitle">Title in search results</Label>
            <Input id="seoTitle" name="seoTitle" defaultValue={product?.seoTitle ?? ""} placeholder="Empty: the product name" />
          </div>
          <div>
            <Label htmlFor="seoDescription">Text in search results</Label>
            <textarea id="seoDescription" name="seoDescription" rows={2} defaultValue={product?.seoDescription ?? ""} placeholder="Empty: the start of the description" className={textareaClasses} />
          </div>
        </More>
      </Part>

      {state.error && (
        <p role="alert" className="rounded-lg border border-neutral-900 p-3 text-sm text-neutral-900">
          {state.error}
        </p>
      )}
      <div className="sticky bottom-0 z-10 -mx-1 flex items-center gap-3 border-t border-neutral-200 bg-white/95 px-1 py-3 backdrop-blur">
        <Button type="submit" disabled={pending} className="px-6 py-3">
          {pending ? "Saving..." : product ? "Save changes" : "Add product"}
        </Button>
        <p className="text-xs text-neutral-600">{product ? "Shoppers see changes at once." : "You can change everything later."}</p>
      </div>
    </form>
  );
}
