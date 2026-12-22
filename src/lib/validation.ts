import { z } from "zod";

/**
 * Allows only standard HTTP(S) URLs to prevent stored XSS (javascript:, data:, vbscript:)
 * when rendering merchant-provided image or logo URLs.
 */
export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isSafeMediaUrl(raw: string): boolean {
  if (raw.startsWith("/uploads/") && !raw.includes("..")) {
    return true;
  }
  return isSafeHttpUrl(raw);
}

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .url("Enter a valid URL starting with http:// or https://.")
  .refine(isSafeHttpUrl, "Only http:// and https:// URLs are allowed.");

export function parseIntegerInRange(raw: unknown, min: number, max: number): number | null {
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < min || raw > max) return null;
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) return null;
    return parsed;
  }
  return null;
}

export const checkoutInputSchema = z.object({
  customerName: z.string().trim().min(1, "Full name is required.").max(120),
  customerEmail: z.string().trim().email("Enter a valid email address.").max(254),
  customerPhone: z
    .string()
    .trim()
    .regex(/^[+\d\s()-]{7,20}$/, "Enter a valid phone number."),
  addressLine: z.string().trim().min(3, "Address is required.").max(300),
  city: z.string().trim().min(1, "City is required.").max(100),
  pincode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a valid 6-digit pincode."),
  discountCode: z.string().trim().max(50).optional().default(""),
});
