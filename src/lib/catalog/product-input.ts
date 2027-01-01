import { readTaxChoice } from "@/lib/gst/tax-rules";
import { z } from "zod";
import { MAX_VARIANT_COMBINATIONS } from "@/lib/catalog";
import { MAX_PRODUCT_PHOTOS } from "@/lib/catalog/limits";
import { combinationKey, type IncomingVariantInput } from "@/lib/catalog/variant-diff";
import { readIndiaTime } from "@/lib/catalog/launch";
import { servingTimes, type ServingTimes } from "@/lib/ordering/hours";
import { rupeesToPaise } from "@/lib/money";
import { slugify } from "@/lib/store-resolution";

/** Reads the product form. Every wrong value becomes a message; nothing is dropped silently. */
const line = (max: number) => z.string().trim().max(max).refine((v) => !/[\u0000-\u001f]/.test(v), "must be one line of text");
const optionalLine = (max: number) => line(max).transform((v) => v || null);
const optionalMoney = z.number().positive().max(10_000_000).nullish().transform((v) => (v ? rupeesToPaise(v) : null));
const hex = z.string().regex(/^#[0-9a-f]{6}$/i).transform((v) => v.toLowerCase());

const optionId = z.string().min(1).max(40).optional().catch(undefined);
const optionSchema = z.object({
  /** Set for an option or value that is saved already, so that another name is not another thing. */
  id: optionId,
  name: line(40).min(1),
  values: z
    .array(
      z.union([
        line(40).min(1).transform((value) => ({ value, swatchHex: null as string | null, id: undefined as string | undefined })),
        z.object({ id: optionId, value: line(40).min(1), swatchHex: z.union([hex, z.literal("")]).nullish().transform((v) => v || null) }),
      ])
    )
    .min(1)
    .max(MAX_VARIANT_COMBINATIONS),
});

const variantSchema = z.object({
  id: z.string().optional(),
  optionValues: z.record(z.string().trim(), line(40).min(1)).optional(),
  optionName: z.string().trim().optional(),
  optionValue: z.string().trim().optional(),
  priceRupees: z.number().positive().max(10_000_000).optional(),
  mrpRupees: optionalMoney,
  inventory: z.number().int().min(0).max(1_000_000).default(0),
  sku: optionalLine(64).optional(),
  barcode: optionalLine(64).optional(),
  weightGrams: z.number().int().min(0).max(1_000_000).nullish(),
  isActive: z.boolean().default(true),
});

const photoSchema = z
  .object({
    mediaId: z.string().min(1),
    alt: line(200).default(""),
    /** The choices it shows, for example { Colour: "Red" }. Empty: it fits every variant. */
    shownFor: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)).optional(),
    optionName: z.string().optional(),
    optionValue: z.string().optional(),
  })
  .transform(({ optionName, optionValue, shownFor, ...photo }) => ({ ...photo, shownFor: shownFor ?? (optionName && optionValue ? { [optionName]: optionValue } : {}) }));

const faqSchema = z.object({ question: line(300), answer: z.string().trim().max(2000) });

export type ProductOptionInput = { id?: string; name: string; values: { id?: string; value: string; swatchHex: string | null }[] };

export type ProductInput = {
  fields: {
    name: string;
    description: string;
    shortDescription: string | null;
    brand: string | null;
    productType: string | null;
    tags: string[];
    shippingReturnsNote: string | null;
    /** Missing: not on this form, it stays as it is. */
    isReturnable?: boolean;
    countryOfOrigin: string | null;
    priceInPaise: number;
    mrpInPaise: number | null;
    costInPaise: number | null;
    sku: string | null;
    barcode: string | null;
    hsnCode: string | null;
    gstRatePercent: number | null;
    taxClassKey: string | null;
    weightGrams: number | null;
    seoTitle: string | null;
    seoDescription: string | null;
    trackInventory: boolean;
    lowStockThreshold: number;
    continueSellingOutOfStock: boolean;
    categoryId: string | null;
    sizeChartId: string | null;
    videoMediaId: string | null;
  };
  slug: string;
  /** Null when the form did not say; then a new product is active and an old one stays as it is. */
  status: "DRAFT" | "ACTIVE" | "ARCHIVED" | null;
  openingStock: number;
  photos: z.infer<typeof photoSchema>[] | null;
  /** Null (here and below) means: not on this form, leave it alone. */
  variants: { options: ProductOptionInput[]; rows: IncomingVariantInput[] } | null;
  faqs: { question: string; answer: string }[] | null;
  collectionIds: string[] | null;
  /** When and how it is sold. Only what the form showed; the rest stays as it is. */
  selling: { launchAt?: Date | null; servingTimes?: ServingTimes | null };
  /** Choice groups in their order. Null: not on this form. */
  modifierGroupIds: string[] | null;
  expectedUpdatedAt: Date | null;
};

class InputError extends Error {}

function readList<T>(formData: FormData, key: string, schema: z.ZodType<T>, what: string, max: number): T[] {
  const raw = String(formData.get(key) ?? "").trim();
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new InputError(`The ${what} could not be read. Reload the page and try again.`);
  }
  if (!Array.isArray(value)) throw new InputError(`The ${what} could not be read. Reload the page and try again.`);
  if (value.length > max) throw new InputError(`Use at most ${max} ${what}.`);
  return value.map((entry, i) => {
    const parsed = schema.safeParse(entry);
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    const field = issue.path.length > 0 ? ` (${issue.path.join(" ")})` : "";
    throw new InputError(`Row ${i + 1} of the ${what} is not valid${field}: ${issue.message}`);
  });
}

function readText(formData: FormData, key: string, label: string, max: number, multiline = false): string | null {
  const parsed = (multiline ? z.string().trim().max(max) : line(max)).safeParse(String(formData.get(key) ?? ""));
  if (!parsed.success) throw new InputError(`${label} can have at most ${max} characters${multiline ? "" : " on one line"}.`);
  return parsed.data || null;
}

function readNumber(formData: FormData, key: string, label: string, options: { min?: number; max: number; whole?: boolean }): number | null {
  const raw = String(formData.get(key) ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < (options.min ?? 0) || value > options.max || (options.whole && !Number.isInteger(value))) {
    throw new InputError(`${label} must be a ${options.whole ? "whole " : ""}number from ${options.min ?? 0} to ${options.max}.`);
  }
  return value;
}

function readVariants(formData: FormData, declared: ProductOptionInput[], basePriceInPaise: number) {
  const rows = readList(formData, "variantsJson", variantSchema, "variants", MAX_VARIANT_COMBINATIONS);
  const options: ProductOptionInput[] = declared.map((o) => ({ ...o, values: [...o.values] }));

  const variants = rows.map((row, i): IncomingVariantInput => {
    const given =
      row.optionValues && Object.keys(row.optionValues).length > 0
        ? row.optionValues
        : row.optionName && row.optionValue
          ? { [row.optionName]: row.optionValue }
          : null;
    if (!given) throw new InputError(`Row ${i + 1} of the variants needs an option and a value, for example Size and M.`);

    // Options that only exist on a row are added, so the list of options always covers every variant.
    for (const [name, value] of Object.entries(given)) {
      let option = options.find((o) => o.name.toLowerCase() === name.toLowerCase());
      if (!option) options.push((option = { name, values: [] }));
      if (!option.values.some((v) => v.value.toLowerCase() === value.toLowerCase())) option.values.push({ value, swatchHex: null });
    }
    const priceInPaise = row.priceRupees ? rupeesToPaise(row.priceRupees) : basePriceInPaise;
    if (row.mrpRupees !== null && row.mrpRupees < priceInPaise) {
      throw new InputError(`Row ${i + 1} of the variants: the MRP must not be lower than the selling price.`);
    }
    return {
      id: row.id,
      title: "",
      optionValues: given,
      optionName: "",
      optionValue: "",
      priceInPaise,
      mrpInPaise: row.mrpRupees,
      priceAdjustmentInPaise: priceInPaise - basePriceInPaise,
      inventory: row.inventory,
      sku: row.sku ?? null,
      barcode: row.barcode ?? null,
      weightGrams: row.weightGrams ?? null,
      isActive: row.isActive,
      sortOrder: i,
    };
  });

  if (options.length > 3) throw new InputError("A product can have at most 3 options, for example Size, Colour and Material.");
  const seen = new Set<string>();
  variants.forEach((variant, i) => {
    const ordered = options.map((option) => {
      const entry = Object.entries(variant.optionValues).find(([name]) => name.toLowerCase() === option.name.toLowerCase());
      if (!entry) throw new InputError(`Row ${i + 1} of the variants has no value for "${option.name}".`);
      return [option.name, option.values.find((v) => v.value.toLowerCase() === entry[1].toLowerCase())!.value] as const;
    });
    variant.optionValues = Object.fromEntries(ordered);
    variant.title = ordered.map(([, value]) => value).join(" / ");
    variant.optionName = ordered.length === 1 ? ordered[0][0] : "Variant";
    variant.optionValue = variant.title;
    const key = combinationKey(variant.optionValues);
    if (seen.has(key)) throw new InputError(`The variant "${variant.title}" is listed twice.`);
    seen.add(key);
  });
  return { options, rows: variants };
}

function readLaunch(raw: string): Date | null {
  if (!raw.trim()) return null;
  const at = readIndiaTime(raw.trim());
  if (!at) throw new InputError("Enter the launch as a date and a time.");
  return at;
}

/** Empty times: served whenever the kitchen is open. */
function readServing(formData: FormData): ServingTimes | null {
  const [from, to] = ["servingFrom", "servingTo"].map((key) => String(formData.get(key) ?? "").trim());
  if (!from && !to) return null;
  const days = formData.getAll("servingDays").map(Number);
  const parsed = servingTimes.safeParse({ from, to, days: days.length > 0 ? days : [1, 2, 3, 4, 5, 6, 7] });
  if (!parsed.success) throw new InputError("Enter from when to when the dish is served, for example 07:00 to 11:00.");
  return parsed.data;
}

export function readProductForm(formData: FormData): { input: ProductInput; error: null } | { input: null; error: string } {
  try {
    const name = readText(formData, "name", "The name", 200);
    const description = readText(formData, "description", "The description", 20_000, true);
    const priceRupees = readNumber(formData, "priceRupees", "The price", { max: 10_000_000 });
    if (!name || !description || !priceRupees) {
      throw new InputError("Name, description, and a price greater than ₹0 are required.");
    }
    const priceInPaise = rupeesToPaise(priceRupees);
    const mrpRupees = readNumber(formData, "mrpRupees", "The MRP", { max: 10_000_000 });
    if (mrpRupees && rupeesToPaise(mrpRupees) < priceInPaise) {
      throw new InputError("MRP / compare-at price must be greater than or equal to selling price.");
    }
    const costRupees = readNumber(formData, "costRupees", "The cost price", { max: 10_000_000 });

    const hsnCode = readText(formData, "hsnCode", "The HSN code", 8);
    if (hsnCode && !/^\d{4,8}$/.test(hsnCode)) throw new InputError("The HSN code has 4 to 8 digits.");
    // A rate, a tax class or empty for the default of the store.
    const tax = readTaxChoice(String(formData.get("gstRatePercent") ?? ""));
    if (!tax) throw new InputError("Choose one of the listed GST rates.");

    const tags = [...new Set(String(formData.get("tags") ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
    if (tags.length > 20 || tags.some((t) => t.length > 40)) throw new InputError("Use at most 20 tags of up to 40 characters.");

    const slug = slugify(String(formData.get("slug") ?? "").trim() || name);
    if (!slug) throw new InputError("The web address must contain letters or numbers. Type one in English letters.");

    // Outside addresses are not accepted for new photos (ADR-014).
    if (String(formData.get("images") ?? "").trim()) {
      throw new InputError("Photos are uploaded or chosen from the library; http addresses are not accepted.");
    }

    const names = new Set<string>();
    const declared = readList(formData, "optionsJson", optionSchema, "options", 3).map((option) => {
      if (names.has(option.name.toLowerCase())) throw new InputError(`The option "${option.name}" is listed twice.`);
      names.add(option.name.toLowerCase());
      return { id: option.id, name: option.name, values: [...new Map(option.values.map((v) => [v.value.toLowerCase(), v])).values()] };
    });
    const variants = formData.has("variantsJson") ? readVariants(formData, declared, priceInPaise) : null;

    const status = formData.has("status") ? z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).safeParse(formData.get("status")).data : null;
    if (status === undefined) throw new InputError("Choose draft, active or archived.");

    const expected = new Date(String(formData.get("expectedUpdatedAt") ?? ""));
    return {
      error: null,
      input: {
        fields: {
          name,
          description,
          shortDescription: readText(formData, "shortDescription", "The short description", 300),
          brand: readText(formData, "brand", "The brand", 80),
          productType: readText(formData, "productType", "The product type", 80),
          tags,
          shippingReturnsNote: readText(formData, "shippingReturnsNote", "The delivery and returns note", 1000, true),
          ...(formData.has("isReturnable") ? { isReturnable: formData.get("isReturnable") !== "off" } : {}),
          countryOfOrigin: readText(formData, "countryOfOrigin", "The country of origin", 60),
          priceInPaise,
          mrpInPaise: mrpRupees ? rupeesToPaise(mrpRupees) : null,
          costInPaise: costRupees ? rupeesToPaise(costRupees) : null,
          sku: readText(formData, "sku", "The SKU", 64),
          barcode: readText(formData, "barcode", "The barcode", 64),
          hsnCode,
          ...tax,
          weightGrams: readNumber(formData, "weightGrams", "The weight", { max: 1_000_000, whole: true }),
          seoTitle: readText(formData, "seoTitle", "The search title", 120),
          seoDescription: readText(formData, "seoDescription", "The search description", 320, true),
          trackInventory: formData.get("trackInventory") !== "off",
          lowStockThreshold: readNumber(formData, "lowStockThreshold", "The low-stock limit", { max: 1_000_000, whole: true }) ?? 5,
          continueSellingOutOfStock: formData.get("continueSellingOutOfStock") === "on",
          categoryId: String(formData.get("categoryId") ?? "") || null,
          sizeChartId: String(formData.get("sizeChartId") ?? "") || null,
          videoMediaId: String(formData.get("videoMediaId") ?? "") || null,
        },
        slug,
        status,
        openingStock: readNumber(formData, "inventory", "The opening stock", { max: 1_000_000, whole: true }) ?? 0,
        photos: formData.has("mediaJson") ? readList(formData, "mediaJson", photoSchema, "photos", MAX_PRODUCT_PHOTOS) : null,
        variants,
        faqs: formData.has("faqsJson")
          ? readList(formData, "faqsJson", faqSchema, "FAQs", 15).filter((f) => f.question && f.answer)
          : null,
        collectionIds: formData.has("collectionIdsJson") ? readList(formData, "collectionIdsJson", z.string(), "collections", 200) : null,
        selling: { ...(formData.has("launchAt") ? { launchAt: readLaunch(String(formData.get("launchAt"))) } : {}), ...(formData.has("servingFrom") ? { servingTimes: readServing(formData) } : {}) },
        modifierGroupIds: formData.has("modifierGroupIdsJson") ? [...new Set(readList(formData, "modifierGroupIdsJson", z.string().min(1).max(40), "choices", 12))] : null,
        expectedUpdatedAt: Number.isNaN(expected.getTime()) ? null : expected,
      },
    };
  } catch (err) {
    if (err instanceof InputError) return { input: null, error: err.message };
    throw err;
  }
}
