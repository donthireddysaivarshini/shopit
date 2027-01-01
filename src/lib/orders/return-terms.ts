import { z } from "zod";
import type { ReturnSettings } from "@/lib/store-settings";

/**
 * The terms of one sold item (ADR-047). They are copied to the order when it is placed, so a later change
 * of the settings does not change what the customer agreed to. Null means: not possible.
 */
const termsSchema = z.object({ returnDays: z.number().int().positive().nullable(), exchangeDays: z.number().int().positive().nullable(), problemDays: z.number().int().positive() });
export type ReturnTerms = z.infer<typeof termsSchema>;

/** A product that cannot be returned says nothing about exchanges: the two are separate decisions of the store. */
export const termsFor = (rules: ReturnSettings, isReturnable: boolean): ReturnTerms => ({
  returnDays: rules.enabled && isReturnable ? rules.windowDays : null,
  exchangeDays: rules.exchangeEnabled ? rules.exchangeWindowDays : null,
  // Never shorter than an ordinary return: a broken item is the better reason.
  problemDays: Math.max(rules.problemDays, rules.enabled ? rules.windowDays : 0),
});

/** Orders from before the terms were kept follow the settings of today, as they always did. */
export const termsOf = (item: { returnTerms: unknown }, rules: ReturnSettings): ReturnTerms => termsSchema.safeParse(item.returnTerms).data ?? termsFor(rules, true);

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);
/** What a product page says. Only what the store really does. */
export function termsText(terms: ReturnTerms, storeTakesReturns: boolean): string[] {
  return [
    terms.returnDays ? `You can return it within ${days(terms.returnDays)} of delivery.` : storeTakesReturns ? "This product cannot be returned." : "This store does not take returns.",
    ...(terms.exchangeDays ? [`You can ask for an exchange within ${days(terms.exchangeDays)} of delivery.`] : []),
    `Arrived damaged, faulty or wrong? Report it from your order within ${days(terms.problemDays)} of delivery.`,
  ];
}
