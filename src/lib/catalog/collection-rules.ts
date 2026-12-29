import { z } from "zod";

/** Rules of an automatic collection (schema document §5.5). Safe for browser code. */
const amount = z.number().int().min(1).max(1_000_000_000);
const text = z.string().trim().min(1).max(80);

const condition = z.discriminatedUnion("field", [
  z.object({ field: z.literal("tag"), op: z.literal("is"), value: text.transform((v) => v.toLowerCase()) }),
  z.object({ field: z.literal("category"), op: z.literal("is"), value: text }),
  z.object({ field: z.literal("brand"), op: z.literal("is"), value: text }),
  z.object({ field: z.literal("productType"), op: z.literal("is"), value: text }),
  z.object({ field: z.literal("price"), op: z.enum(["lte", "gte"]), value: amount }), // paise
  z.object({ field: z.literal("createdWithinDays"), op: z.literal("lte"), value: z.number().int().min(1).max(3650) }),
  z.object({ field: z.literal("discounted"), op: z.literal("is"), value: z.literal(true) }),
  z.object({ field: z.literal("inStock"), op: z.literal("is"), value: z.literal(true) }),
  z.object({ field: z.literal("unitsSold"), op: z.literal("gte"), value: amount }),
]);

export const collectionRulesSchema = z.object({
  match: z.enum(["ALL", "ANY"]),
  conditions: z.array(condition).min(1, "Add at least one rule.").max(10, "Use at most 10 rules."),
});

export type CollectionRules = z.infer<typeof collectionRulesSchema>;
export type CollectionCondition = CollectionRules["conditions"][number];

export const COLLECTION_SORT_MODES = ["MANUAL", "NEWEST", "BEST_SELLING", "PRICE_ASC", "PRICE_DESC"] as const;
export type CollectionSortMode = (typeof COLLECTION_SORT_MODES)[number];

/** How far back "units sold" looks. */
export const SALES_WINDOW_DAYS = 90;

export const SYSTEM_COLLECTIONS = [
  {
    slug: "new-arrivals",
    name: "New arrivals",
    sortMode: "NEWEST",
    rules: { match: "ALL", conditions: [{ field: "createdWithinDays", op: "lte", value: 30 }] },
  },
  {
    slug: "best-sellers",
    name: "Best sellers",
    sortMode: "BEST_SELLING",
    rules: { match: "ALL", conditions: [{ field: "unitsSold", op: "gte", value: 1 }] },
  },
] as const satisfies readonly { slug: string; name: string; sortMode: CollectionSortMode; rules: CollectionRules }[];
