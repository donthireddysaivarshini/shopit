import { z } from "zod";
import { orderingSchema, type OrderingSettings } from "@/lib/ordering/hours";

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
  /** Independent of returns: a store can offer one, both or none. */
  exchangeEnabled: z.boolean().catch(false),
  exchangeWindowDays: z.number().int().min(1).max(90).optional().catch(undefined),
  /** Days to report damaged, faulty or wrong items; possible in every store. 2 is what the standard policy says. */
  problemDays: z.number().int().min(1).max(30).catch(2),
  conditions: z.string().max(1000).catch(""),
}).transform((r) => ({ ...r, exchangeWindowDays: r.exchangeWindowDays ?? r.windowDays }));
export type ReturnSettings = z.infer<typeof returnSettings>;
export const readReturnSettings = (settings: unknown): ReturnSettings => returnSettings.parse(group(settings, "returns"));

const cancelSettings = z.object({ customerCanCancelUntil: z.enum(["NEVER", "BEFORE_SHIPMENT"]).catch("BEFORE_SHIPMENT") });
export const readCancelSettings = (settings: unknown) => cancelSettings.parse(group(settings, "cancellation"));

const mail = z.union([z.literal(""), z.email().max(254)]).catch("");
/** Empty: name of the store, support email, address of the owner. */
const notificationSettings = z.object({ senderName: z.string().max(60).catch(""), replyTo: mail, alertEmail: mail });
export type NotificationSettings = z.infer<typeof notificationSettings>;
export const readNotificationSettings = (settings: unknown): NotificationSettings => notificationSettings.parse(group(settings, "notifications"));

const reviewSettings = z.object({ enabled: z.boolean().catch(true), requireApproval: z.boolean().catch(true), allowPhotos: z.boolean().catch(true) });
export type ReviewSettings = z.infer<typeof reviewSettings>;
export const readReviewSettings = (settings: unknown): ReviewSettings => reviewSettings.parse(group(settings, "reviews"));

/** "REQUIRED": no outside service before the shopper agrees. The safe choice is the default. */
const privacySettings = z.object({ cookieConsent: z.enum(["REQUIRED", "OFF"]).catch("REQUIRED") });
export type PrivacySettings = z.infer<typeof privacySettings>;
export const readPrivacySettings = (settings: unknown): PrivacySettings => privacySettings.parse(group(settings, "privacy"));

/** How prepared food is ordered. Every other shop sends parcels. */
export const readOrderingSettings = (settings: unknown): OrderingSettings => orderingSchema.parse(group(settings, "ordering"));
