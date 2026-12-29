import type { CSSProperties } from "react";
import type { ColorScheme, FontKey } from "../core/settings";
import type { FashionGlobals } from "./manifest";

const SERIF: readonly FontKey[] = ["playfair-display", "cormorant-garamond", "lora", "libre-baskerville", "marcellus"];
const family = (key: FontKey) => `var(--f-${key}), ${SERIF.includes(key) ? "Georgia, serif" : "system-ui, sans-serif"}`;

const CORNERS = { square: "0px", soft: "6px", rounded: "12px" } as const;
const BUTTON_CORNERS = { square: "0px", rounded: "8px", pill: "999px" } as const;
const CONTAINER = { narrow: "1100px", default: "1280px", wide: "1600px", full: "100%" } as const;
const SPACING = { compact: 0.6, comfortable: 1, spacious: 1.5 } as const;
const SCALE = { compact: 0.85, default: 1, large: 1.2 } as const;

/** Store-wide settings as CSS variables. Every value comes from a checked setting, never from free text. */
export function globalStyle(g: FashionGlobals): CSSProperties {
  const { colors: c, typography: t, buttons: b, layout: l } = g;
  return {
    "--c-bg": c.background, "--c-text": c.text, "--c-primary": c.primary, "--c-primary-text": c.primaryText, "--c-accent": c.accent, "--c-accent-text": c.accentText,
    "--c-surface": c.surface, "--c-muted": c.mutedText, "--c-border": c.border, "--c-sale": c.sale,
    "--font-heading": family(t.headingFont), "--font-body": family(t.bodyFont), "--font-logo": family(t.logoFont), "--font-quote": family(t.quoteFont),
    "--fs-base": `${t.baseSize}px`, "--fs-scale": SCALE[t.scale], "--heading-case": t.headingCase === "uppercase" ? "uppercase" : "none",
    "--heading-spacing": t.letterSpacing === "wide" ? "0.12em" : "0", "--button-case": b.textCase === "uppercase" ? "uppercase" : "none",
    "--button-spacing": b.textCase === "uppercase" ? "0.15em" : "0.01em",
    "--r-button": BUTTON_CORNERS[b.shape], "--r-corner": CORNERS[g.shape.corners],
    "--container": CONTAINER[l.containerWidth], "--gap-section": SPACING[l.sectionSpacing], "--gap-grid": l.productGridGap === "tight" ? "2px" : "16px",
    // Cart, checkout and account pages are shared by all templates and read these names.
    "--store-primary": c.primary, "--store-secondary": c.text, "--store-glow": "none", "--store-primary-soft": c.surface,
  } as CSSProperties;
}

/** Colours of one band. Everything inside uses --bg, --fg, --quiet, --line and --mark. */
export function schemeStyle(scheme: ColorScheme): CSSProperties {
  const [bg, fg, quiet, line, mark] = {
    default: ["--c-bg", "--c-text", "--c-muted", "--c-border", "--c-accent"],
    muted: ["--c-surface", "--c-text", "--c-muted", "--c-border", "--c-accent"],
    inverse: ["--c-primary", "--c-primary-text", "", "", "--c-accent"],
    accent: ["--c-accent", "--c-accent-text", "", "", "--c-primary"],
  }[scheme];
  const soft = (percent: number) => `color-mix(in srgb, var(${fg}) ${percent}%, var(${bg}))`;
  return {
    "--bg": `var(${bg})`, "--fg": `var(${fg})`, "--quiet": quiet ? `var(${quiet})` : soft(80), "--line": line ? `var(${line})` : soft(25), "--mark": `var(${mark})`,
    background: `var(${bg})`, color: `var(${fg})`,
  } as CSSProperties;
}
