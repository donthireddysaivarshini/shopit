/** Colour codes as people type them. One form is stored: "#rrggbb" in small letters. */
export function parseHex(text: string): string | null {
  const code = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(code)) return `#${code}`;
  return /^[0-9a-f]{3}$/.test(code) ? `#${[...code].map((c) => c + c).join("")}` : null;
}

/** "114, 47, 55", "114 47 55" or "rgb(114, 47, 55)". */
export function parseRgb(text: string): string | null {
  const inside = text.trim().replace(/^rgb\s*\((.*)\)$/i, "$1").trim();
  const parts = inside.split(/\s*,\s*|\s+/);
  if (parts.length !== 3 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return null;
  return `#${parts.map((p) => Number(p).toString(16).padStart(2, "0")).join("")}`;
}

export const toRgb = (hex: string): string => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ");
