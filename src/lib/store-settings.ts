import { z } from "zod";

/** Low-risk switches of a store, kept in Store.settings (schema §5.13). Broken values fall back alone. */
const checkoutSettings = z.object({
  /** "SC-" gives order numbers such as SC-10042. */
  orderPrefix: z.string().regex(/^[A-Z0-9]{1,6}-?$/).catch("SO-"),
  orderNotes: z.boolean().catch(false),
  minOrderInPaise: z.number().int().min(0).catch(0),
  maxPerItem: z.number().int().min(1).max(99).catch(10),
});
export type CheckoutSettings = z.infer<typeof checkoutSettings>;

export function readCheckoutSettings(settings: unknown): CheckoutSettings {
  return checkoutSettings.parse(group(settings, "checkout"));
}

const group = (settings: unknown, key: string): unknown => {
  const raw = settings && typeof settings === "object" ? (settings as Record<string, unknown>)[key] : undefined;
  return raw && typeof raw === "object" ? raw : {};
};

const returnSettings = z.object({
  enabled: z.boolean().catch(true),
  windowDays: z.number().int().min(1).max(90).catch(7),
  exchangeEnabled: z.boolean().catch(false),
});
export type ReturnSettings = z.infer<typeof returnSettings>;
export const readReturnSettings = (settings: unknown): ReturnSettings => returnSettings.parse(group(settings, "returns"));

const cancelSettings = z.object({ customerCanCancelUntil: z.enum(["NEVER", "BEFORE_SHIPMENT"]).catch("BEFORE_SHIPMENT") });
export const readCancelSettings = (settings: unknown) => cancelSettings.parse(group(settings, "cancellation"));
