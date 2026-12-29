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
  const raw = settings && typeof settings === "object" ? (settings as { checkout?: unknown }).checkout : undefined;
  return checkoutSettings.parse(raw && typeof raw === "object" ? raw : {});
}
