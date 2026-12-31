import { z } from "zod";

/**
 * Setting types of the theme engine (THEME_CUSTOMIZATION_ARCHITECTURE §6.1). One definition gives the
 * form field in the editor, the check on save and the default at render time. Safe for browser code.
 */
type Base<Id extends string> = { id: Id; label: string; info?: string; /** Publishing asks for a value. */ required?: boolean };

export type SettingDef<Id extends string = string> =
  | (Base<Id> & { type: "text" | "textarea" | "richtext"; maxLength: number; default: string })
  | (Base<Id> & { type: "range"; min: number; max: number; step: number; unit?: string; default: number })
  | (Base<Id> & { type: "checkbox"; default: boolean })
  | (Base<Id> & { type: "select"; options: readonly { value: string; label: string }[]; default: string })
  | (Base<Id> & { type: "color"; default: string })
  | (Base<Id> & { type: "font"; default: FontKey })
  | (Base<Id> & { type: "icon"; default: IconKey })
  | (Base<Id> & { type: "image"; default: null })
  | (Base<Id> & { type: "video"; default: null })
  | (Base<Id> & { type: "link"; default: LinkValue | null })
  | (Base<Id> & { type: "collection" | "category" | "product" | "page"; default: string })
  | (Base<Id> & { type: "menu"; default: string })
  | (Base<Id> & { type: "product_list" | "category_list"; max: number; default: readonly string[] });

// ---------- Fixed lists ----------

export const FONT_KEYS = [
  "jost", "dm-sans", "playfair-display", "poppins", "inter", "lato", "montserrat", "nunito-sans",
  "work-sans", "cormorant-garamond", "lora", "libre-baskerville", "marcellus", "karla",
  "anton", "space-grotesk",
] as const;
export type FontKey = (typeof FONT_KEYS)[number];

export const ICON_KEYS = [
  "truck", "refresh", "shield", "lock", "gift", "heart", "leaf", "star", "sparkles", "phone", "map-pin", "clock", "scissors", "hand", "wallet", "award",
] as const;
export type IconKey = (typeof ICON_KEYS)[number];

export const COLOR_SCHEMES = ["default", "muted", "inverse", "accent"] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

// ---------- Stored values ----------

const id = z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9:_-]+$/, "Choose an entry from the list.");
export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a colour like #1a2b3c.").transform((v) => v.toLowerCase());

/** Web, mail and phone addresses only: never "javascript:" or "data:". */
export const outsideUrl = z
  .string()
  .trim()
  .max(500)
  .refine((raw) => {
    try {
      const url = new URL(raw);
      return ["https:", "http:"].includes(url.protocol) ? Boolean(url.hostname) && !url.username : ["mailto:", "tel:"].includes(url.protocol);
    } catch {
      return false;
    }
  }, "Type a full address that starts with https://");

/** Links keep the id of what they point to, so a renamed product or page never breaks a button. */
export const linkValueSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("home") }),
  z.object({ kind: z.literal("all_products") }),
  z.object({ kind: z.literal("search") }),
  z.object({ kind: z.literal("contact") }),
  z.object({ kind: z.literal("collection"), id }),
  z.object({ kind: z.literal("category"), id }),
  z.object({ kind: z.literal("product"), id }),
  z.object({ kind: z.literal("page"), id }),
  z.object({ kind: z.literal("policy"), id }),
  z.object({ kind: z.literal("url"), url: outsideUrl, newTab: z.boolean().optional() }),
]);
export type LinkValue = z.infer<typeof linkValueSchema>;

export const imageValueSchema = z.object({
  mediaId: id,
  alt: z.string().trim().max(200).default(""),
  focalX: z.number().min(0).max(100).optional(),
  focalY: z.number().min(0).max(100).optional(),
});
export type ImageValue = z.infer<typeof imageValueSchema>;

/** YouTube videos are kept as their id, so no other website can be embedded. */
const YOUTUBE = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;
export const videoValueSchema = z.object({
  kind: z.literal("youtube"),
  videoId: z.string().trim().transform((v, ctx) => {
    const found = v.match(/^[A-Za-z0-9_-]{11}$/)?.[0] ?? v.match(YOUTUBE)?.[1];
    if (found) return found;
    ctx.addIssue({ code: "custom", message: "Paste the address of a YouTube video." });
    return z.NEVER;
  }),
});
export type VideoValue = z.infer<typeof videoValueSchema>;

const plain = (max: number, multiline: boolean) =>
  z
    .string()
    .max(max, `Use at most ${max} characters.`)
    .transform((v) => v.replace(multiline ? /[\u0000-\u0008\u000b-\u001f]/g : /[\u0000-\u001f]+/g, multiline ? "" : " ").trim());

/** The check for one stored value. */
export function settingSchema(def: SettingDef): z.ZodType {
  switch (def.type) {
    case "text":
      return plain(def.maxLength, false);
    case "textarea":
    case "richtext":
      return plain(def.maxLength, true);
    case "range":
      return z.number().min(def.min).max(def.max);
    case "checkbox":
      return z.boolean();
    case "select":
      return z.string().refine((v) => def.options.some((o) => o.value === v), "Choose one of the options.");
    case "color":
      return hexColor;
    case "font":
      return z.enum(FONT_KEYS);
    case "icon":
      return z.enum(ICON_KEYS);
    case "image":
      return imageValueSchema.nullable();
    case "video":
      return videoValueSchema.nullable();
    case "link":
      return linkValueSchema.nullable();
    case "collection":
    case "category":
    case "product":
    case "page":
    case "menu":
      return z.union([z.literal(""), id]);
    case "product_list":
    case "category_list":
      return z.array(id).max(def.max, `Choose at most ${def.max}.`);
  }
}

/** True when a required setting has no value yet. */
export const isBlank = (value: unknown): boolean =>
  value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

// ---------- Values as section components receive them ----------

export type ResolvedImage = { url: string; alt: string; width: number | null; height: number | null; blurDataUrl: string | null; position: string };
export type ResolvedLink = { href: string; newTab: boolean };
export type ResolvedCategory = { id: string; name: string; href: string; image: ResolvedImage | null };
export type ResolvedCollection = { id: string; name: string; href: string; description: string | null; image: ResolvedImage | null };
export type MenuNode = { id: string; label: string; href: string; newTab: boolean; children: MenuNode[] };
export type ProductCardData = {
  id: string;
  name: string;
  href: string;
  priceInPaise: number;
  mrpInPaise: number | null;
  /** Variants have different prices; the card says "From". */
  hasPriceRange: boolean;
  inStock: boolean;
  isNew: boolean;
  isBestSeller: boolean;
  images: ResolvedImage[];
  swatches: { name: string; hex: string }[];
  rating: { average: number; count: number } | null;
  categoryId: string | null;
  brand: string | null;
  shortDescription: string | null;
  /** The few specifications the merchant marked as important. */
  highlights: { label: string; value: string }[];
  /** "Veg", "Non-veg", "Egg" or "Vegan" for food. */
  diet: string | null;
  /** Not for sale before this time. */
  launchAt: string | null;
  /** Nothing to choose: one click puts it into the bag. */
  quickAdd: boolean;
};

/** Opening state and place of a shop that cooks to order. */
export type OrderingInfo = {
  fresh: boolean; open: boolean; text: string; delivery: boolean; pickup: boolean; prepMinutes: number;
  /** Monday first; an empty text is a closed day. */
  hours: { day: string; text: string; today: boolean }[];
  address: string | null; phone: string | null; fssai: string;
};

export type ResolvedValue<D> = D extends { type: "select"; options: readonly { value: infer V }[] }
  ? V
  : D extends { type: "text" | "textarea" | "richtext" | "color" }
    ? string
    : D extends { type: "range" }
      ? number
      : D extends { type: "checkbox" }
        ? boolean
        : D extends { type: "font" }
          ? FontKey
          : D extends { type: "icon" }
            ? IconKey
            : D extends { type: "image" }
              ? ResolvedImage | null
              : D extends { type: "video" }
                ? VideoValue | null
                : D extends { type: "link" | "page" }
                  ? ResolvedLink | null
                  : D extends { type: "collection" }
                    ? ResolvedCollection | null
                    : D extends { type: "category" }
                      ? ResolvedCategory | null
                      : D extends { type: "category_list" }
                        ? ResolvedCategory[]
                        : D extends { type: "product" }
                          ? ProductCardData | null
                          : D extends { type: "product_list" }
                            ? ProductCardData[]
                            : D extends { type: "menu" }
                              ? MenuNode[]
                              : never;

export type ResolvedSettings<S extends readonly SettingDef[]> = { [D in S[number] as D["id"]]: ResolvedValue<D> };

// ---------- Short ways to write definitions ----------

type Extra = { info?: string; required?: boolean };
const textLike =
  <const T extends "text" | "textarea" | "richtext">(type: T) =>
  <const Id extends string>(settingId: Id, label: string, maxLength: number, fallback = "", extra: Extra = {}) => ({ id: settingId, type, label, maxLength, default: fallback, ...extra });
const reference =
  <const T extends "collection" | "category" | "product" | "page" | "menu">(type: T) =>
  <const Id extends string>(settingId: Id, label: string, fallback = "", extra: Extra = {}) => ({ id: settingId, type, label, default: fallback, ...extra });
const empty =
  <const T extends "image" | "video">(type: T) =>
  <const Id extends string>(settingId: Id, label: string, extra: Extra = {}) => ({ id: settingId, type, label, default: null, ...extra });
const list =
  <const T extends "product_list" | "category_list">(type: T) =>
  <const Id extends string>(settingId: Id, label: string, max: number, extra: Extra = {}) => ({ id: settingId, type, label, max, default: [] as readonly string[], ...extra });

export const s = {
  text: textLike("text"),
  textarea: textLike("textarea"),
  richtext: textLike("richtext"),
  range: <const Id extends string>(settingId: Id, label: string, min: number, max: number, fallback: number, extra: Extra & { step?: number; unit?: string } = {}) => ({
    id: settingId, type: "range" as const, label, min, max, step: 1, default: fallback, ...extra,
  }),
  checkbox: <const Id extends string>(settingId: Id, label: string, fallback: boolean, extra: Extra = {}) => ({ id: settingId, type: "checkbox" as const, label, default: fallback, ...extra }),
  select: <const Id extends string, const O extends readonly { value: string; label: string }[]>(settingId: Id, label: string, options: O, fallback: O[number]["value"], extra: Extra = {}) => ({
    id: settingId, type: "select" as const, label, options, default: fallback as string, ...extra,
  }),
  color: <const Id extends string>(settingId: Id, label: string, fallback: string, extra: Extra = {}) => ({ id: settingId, type: "color" as const, label, default: fallback, ...extra }),
  font: <const Id extends string>(settingId: Id, label: string, fallback: FontKey) => ({ id: settingId, type: "font" as const, label, default: fallback }),
  icon: <const Id extends string>(settingId: Id, label: string, fallback: IconKey) => ({ id: settingId, type: "icon" as const, label, default: fallback }),
  link: <const Id extends string>(settingId: Id, label: string, fallback: LinkValue | null = null) => ({ id: settingId, type: "link" as const, label, default: fallback }),
  image: empty("image"),
  video: empty("video"),
  collection: reference("collection"),
  category: reference("category"),
  product: reference("product"),
  page: reference("page"),
  menu: reference("menu"),
  productList: list("product_list"),
  categoryList: list("category_list"),
};
