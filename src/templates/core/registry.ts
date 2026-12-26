import { z } from "zod";
import {
  safeHrefSchema,
  storeThemeDocumentSchema,
  type SectionDefinition,
  type StoreThemeDocument,
  type TemplateKind,
} from "./types";

const announcementBarSchema = z.object({
  text: z.string().trim().min(1).max(180),
  href: safeHrefSchema.optional().default(""),
});

const heroBannerSchema = z.object({
  eyebrow: z.string().trim().max(80).optional().default(""),
  headline: z.string().trim().min(1).max(160),
  subtext: z.string().trim().max(320).optional().default(""),
  ctaLabel: z.string().trim().max(60).optional().default("Shop collection"),
  ctaHref: safeHrefSchema.optional().default("#catalogue"),
  imageUrl: safeHrefSchema.optional().default(""),
});

const categoryStripSchema = z.object({
  heading: z.string().trim().max(80).optional().default("Curated categories"),
  categorySlugs: z.array(z.string().trim().min(1)).max(12).default([]),
});

const productGridSchema = z.object({
  heading: z.string().trim().max(80).optional().default("Featured pieces"),
  columns: z.enum(["2", "3", "4"]).default("3"),
  productIds: z.array(z.string().trim().min(1)).max(24).optional().default([]),
  showFilters: z.boolean().default(true),
});

const editorialSplitSchema = z.object({
  eyebrow: z.string().trim().max(80).optional().default(""),
  heading: z.string().trim().min(1).max(140),
  body: z.string().trim().max(500).default(""),
  ctaLabel: z.string().trim().max(60).optional().default(""),
  ctaHref: safeHrefSchema.optional().default(""),
  imageUrl: safeHrefSchema.optional().default(""),
  imageSide: z.enum(["left", "right"]).default("right"),
});

const featureStripSchema = z.object({
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(60),
        description: z.string().trim().max(140).default(""),
      })
    )
    .min(1)
    .max(6),
});

const newsletterBannerSchema = z.object({
  heading: z.string().trim().min(1).max(120),
  subtext: z.string().trim().max(240).optional().default(""),
  buttonLabel: z.string().trim().min(1).max(40).default("Subscribe"),
});

export const SECTION_REGISTRY: Record<string, SectionDefinition> = {
  "announcement-bar": {
    type: "announcement-bar",
    label: "Announcement Bar",
    settingsSchema: announcementBarSchema as z.ZodType<Record<string, unknown>>,
    defaultSettings: { text: "Complimentary shipping on prepaid orders above ₹999", href: "" },
  },
  "hero-banner": {
    type: "hero-banner",
    label: "Hero Banner",
    settingsSchema: heroBannerSchema as z.ZodType<Record<string, unknown>>,
    defaultSettings: {
      eyebrow: "New season",
      headline: "Effortless everyday silhouettes.",
      subtext: "Clean cuts, breathable fabrics, and thoughtful details designed for daily wear.",
      ctaLabel: "Explore collection",
      ctaHref: "#catalogue",
      imageUrl: "",
    },
  },
  "category-strip": {
    type: "category-strip",
    label: "Category Strip",
    settingsSchema: categoryStripSchema as z.ZodType<Record<string, unknown>>,
    defaultSettings: { heading: "Shop by category", categorySlugs: [] },
  },
  "product-grid": {
    type: "product-grid",
    label: "Product Grid",
    settingsSchema: productGridSchema as z.ZodType<Record<string, unknown>>,
    defaultSettings: { heading: "Featured pieces", columns: "3", productIds: [], showFilters: true },
  },
  "editorial-split": {
    type: "editorial-split",
    label: "Editorial Split",
    settingsSchema: editorialSplitSchema as z.ZodType<Record<string, unknown>>,
    defaultSettings: {
      eyebrow: "Craft",
      heading: "Made to move with you.",
      body: "Designed in small batches with natural blends and durable stitching.",
      ctaLabel: "View all",
      ctaHref: "#catalogue",
      imageUrl: "",
      imageSide: "right",
    },
  },
  "feature-strip": {
    type: "feature-strip",
    label: "Store Promises",
    settingsSchema: featureStripSchema as z.ZodType<Record<string, unknown>>,
    defaultSettings: {
      items: [
        { title: "Fast dispatch", description: "Orders ship within 24–48 business hours." },
        { title: "Easy exchanges", description: "Simple size exchanges within 7 days of delivery." },
        { title: "Secure checkout", description: "UPI, cards, netbanking, and Cash on Delivery." },
      ],
    },
  },
  "newsletter-banner": {
    type: "newsletter-banner",
    label: "Newsletter Banner",
    settingsSchema: newsletterBannerSchema as z.ZodType<Record<string, unknown>>,
    defaultSettings: {
      heading: "Get early access to new drops.",
      subtext: "Occasional notes on restocks and seasonal edits. No clutter.",
      buttonLabel: "Subscribe",
    },
  },
};

export function getTemplateKind(templateKey: string): TemplateKind {
  return templateKey === "fashion" ? "SECTIONED" : "LEGACY";
}

export function validateThemeDocument(
  input: unknown
): { ok: true; document: StoreThemeDocument } | { ok: false; errors: string[] } {
  const base = storeThemeDocumentSchema.safeParse(input);
  if (!base.success) {
    return {
      ok: false,
      errors: base.error.issues.map((issue) => `${issue.path.join(".") || "document"}: ${issue.message}`),
    };
  }

  const errors: string[] = [];
  for (const section of base.data.sections) {
    const def = SECTION_REGISTRY[section.type];
    if (!def) {
      errors.push(`sections.${section.id}: Unknown section type "${section.type}".`);
      continue;
    }
    const parsedSettings = def.settingsSchema.safeParse(section.settings);
    if (!parsedSettings.success) {
      for (const issue of parsedSettings.error.issues) {
        errors.push(`sections.${section.id}.${issue.path.join(".")}: ${issue.message}`);
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, document: base.data };
}
