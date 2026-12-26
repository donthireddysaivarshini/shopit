import { z } from "zod";

export type TemplateKind = "SECTIONED" | "LEGACY";

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex value like #000000.");

export const safeHrefSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      val === "" ||
      val.startsWith("/") ||
      val.startsWith("#") ||
      val.startsWith("https://") ||
      val.startsWith("http://"),
    "Link must be a relative path or http(s) URL."
  );

export const themeTokensSchema = z.object({
  background: hexColorSchema,
  foreground: hexColorSchema,
  surface: hexColorSchema,
  muted: hexColorSchema,
  accent: hexColorSchema,
  accentForeground: hexColorSchema,
  border: hexColorSchema,
  displayFont: z.string().trim().min(1).max(60),
  bodyFont: z.string().trim().min(1).max(60),
  editorialFont: z.string().trim().min(1).max(60),
  radius: z.enum(["none", "sm", "md"]),
  containerMaxWidth: z.enum(["narrow", "standard", "wide"]),
});

export type ThemeTokens = z.infer<typeof themeTokensSchema>;

export const sectionInstanceSchema = z.object({
  id: z.string().trim().min(1).max(64),
  type: z.string().trim().min(1).max(64),
  enabled: z.boolean().default(true),
  settings: z.record(z.string(), z.unknown()).default({}),
});

export type SectionInstance = z.infer<typeof sectionInstanceSchema>;

export const storeThemeDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  templateKey: z.string().trim().min(1).max(64),
  tokens: themeTokensSchema,
  sections: z.array(sectionInstanceSchema).max(30),
});

export type StoreThemeDocument = z.infer<typeof storeThemeDocumentSchema>;

export type SectionDefinition<TSettings = Record<string, unknown>> = {
  type: string;
  label: string;
  settingsSchema: z.ZodType<TSettings>;
  defaultSettings: TSettings;
};

export type ThemeResolutionContext = {
  availableCategorySlugs: ReadonlySet<string>;
  availableProductIds: ReadonlySet<string>;
};

export type ResolvedSection = {
  id: string;
  type: string;
  settings: Record<string, unknown>;
  warnings: string[];
};
