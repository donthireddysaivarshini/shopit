import { readableOn } from "@/templates/core/colors";
import { z } from "zod";
import { isSafeMediaUrl } from "@/lib/validation";

export const themeSchema = z.object({
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #16a34a"),
  secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #111827"),
  logoUrl: z
    .string()
    .trim()
    .refine((v) => v === "" || isSafeMediaUrl(v), "Logo URL must be http://, https://, or /uploads/...")
    .optional()
    .default(""),
  heroHeadline: z.string().min(1).max(80),
  heroSubtext: z.string().min(1).max(200),
});

export type StoreTheme = z.infer<typeof themeSchema>;

export const DEFAULT_THEME: StoreTheme = {
  primaryColor: "#16a34a",
  secondaryColor: "#111827",
  logoUrl: "",
  heroHeadline: "Welcome to our store.",
  heroSubtext: "Have a look around.",
};

export function themeCssVars(theme: StoreTheme): React.CSSProperties {
  return {
    "--store-primary": theme.primaryColor,
    // Text on buttons in the main colour: black or white, whichever is easier to read.
    "--c-primary-text": readableOn(theme.primaryColor),
    "--store-secondary": theme.secondaryColor,
    "--store-glow": `0 8px 30px -6px color-mix(in srgb, ${theme.primaryColor} 45%, transparent)`,
    "--store-primary-soft": `color-mix(in srgb, ${theme.primaryColor} 12%, transparent)`,
  } as React.CSSProperties;
}

export function parseStoreTheme(json: unknown): StoreTheme {
  const result = themeSchema.safeParse(json);
  return result.success ? result.data : DEFAULT_THEME;
}
