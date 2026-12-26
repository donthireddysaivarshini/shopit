import { themeTokensSchema, type ThemeTokens } from "./types";

const RADIUS_MAP: Record<ThemeTokens["radius"], string> = {
  none: "0px",
  sm: "4px",
  md: "10px",
};

const MAX_WIDTH_MAP: Record<ThemeTokens["containerMaxWidth"], string> = {
  narrow: "1080px",
  standard: "1280px",
  wide: "1440px",
};

function sanitizeFontToken(font: string): string {
  return font.replace(/[^a-zA-Z0-9\s,\-_']/g, "").trim() || "sans-serif";
}

/**
 * Emits validated CSS custom properties for a sectioned storefront theme.
 * Rejects invalid tokens so user-controlled values can never inject CSS.
 */
export function themeTokensToCssVars(tokens: ThemeTokens): Record<string, string> {
  const parsed = themeTokensSchema.safeParse(tokens);
  if (!parsed.success) {
    throw new Error(`Invalid theme tokens: ${parsed.error.issues[0]?.message ?? "validation failed"}`);
  }
  const t = parsed.data;
  return {
    "--st-bg": t.background,
    "--st-fg": t.foreground,
    "--st-surface": t.surface,
    "--st-muted": t.muted,
    "--st-accent": t.accent,
    "--st-accent-fg": t.accentForeground,
    "--st-border": t.border,
    "--st-radius": RADIUS_MAP[t.radius],
    "--st-max-w": MAX_WIDTH_MAP[t.containerMaxWidth],
    "--st-font-display": sanitizeFontToken(t.displayFont),
    "--st-font-body": sanitizeFontToken(t.bodyFont),
    "--st-font-editorial": sanitizeFontToken(t.editorialFont),
  };
}
