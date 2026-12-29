import { z } from "zod";
import { DELIVERY_STATES, normalizeIndianPhone } from "@/lib/gstin";

const limited = (max: number, label: string) => z.string().trim().max(max, `${label} can have at most ${max} characters.`);
const optional = (max: number, label: string) => limited(max, label).default("").transform((v) => v || null);

export const mobileField = z.string().trim().transform((raw, ctx) => {
  const phone = normalizeIndianPhone(raw);
  if (phone) return phone;
  ctx.addIssue({ code: "custom", message: "Enter a 10-digit Indian mobile number." });
  return z.NEVER;
});

const STATE_CODE = new Map(DELIVERY_STATES.map(({ code, name }) => [name.toLowerCase(), code]));
/** The same rules for checkout, address book and manual orders. The state decides GST, so it is always chosen. */
export const addressFields = {
  addressLine: limited(300, "The address").min(3, "Enter house number and street."),
  addressLine2: optional(200, "The second line"),
  landmark: optional(120, "The landmark"),
  city: limited(100, "The city").min(1, "Enter the city."),
  state: z.string().trim().refine((v) => STATE_CODE.has(v.toLowerCase()), "Choose the state."),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode."),
};
export const stateCodeOf = (state: string): string | null => STATE_CODE.get(state.trim().toLowerCase()) ?? null;

/** States whose pincodes start with these digits. Only for a hint: a wrong hint must never block an order. */
const PIN_STATES: [RegExp, string[]][] = [
  [/^11/, ["07"]], [/^1[23]/, ["06"]], [/^1[45]/, ["03"]], [/^16/, ["04", "03", "06"]], [/^17/, ["02"]], [/^1[89]/, ["01", "38"]], [/^2/, ["09", "05"]], [/^3[0-4]/, ["08"]],
  [/^3[6-9]/, ["24", "26"]], [/^403/, ["30"]], [/^4[0-4]/, ["27"]], [/^4[5-8]/, ["23"]], [/^49/, ["22"]], [/^50/, ["36"]], [/^5[1-3]/, ["37", "34"]], [/^5[6-9]/, ["29"]],
  [/^6[0-4]/, ["33", "34"]], [/^6[7-9]/, ["32", "31", "34"]], [/^737/, ["11"]], [/^744/, ["35"]], [/^7[0-4]/, ["19"]], [/^7[5-7]/, ["21"]], [/^78/, ["18"]],
  [/^79/, ["12", "13", "14", "15", "16", "17"]], [/^8[0-5]/, ["10", "20"]],
];
export function pincodeHint(pincode: string, state: string): string | null {
  const code = stateCodeOf(state);
  if (!code || !/^[1-9]\d{5}$/.test(pincode)) return null;
  const expected = PIN_STATES.find(([start]) => start.test(pincode))?.[1];
  if (!expected || expected.includes(code)) return null;
  return `This pincode is usually in ${DELIVERY_STATES.filter((s) => expected.includes(s.code)).map((s) => s.name).join(" or ")}. Please check the state.`;
}
