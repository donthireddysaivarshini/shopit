import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { INDIAN_STATE_CODES, normalizeIndianPhone, validateGstin } from "@/lib/gstin";
import { generateDefaultPolicies } from "@/lib/policy-templates";
import { readReturnSettings } from "@/lib/store-settings";

const text = (max: number) => z.string().trim().max(max).default("");
const phone = (what: string) => text(20).transform((v, ctx) => {
  const normal = v ? normalizeIndianPhone(v) : null;
  if (v && !normal) ctx.addIssue({ code: "custom", message: `Enter the ${what} as a 10-digit Indian number.` });
  return normal;
});
const orNull = (v: string) => v || null;

/** Who sells here: what the law asks a shop to show, and what invoices need (ADR-038). */
export const sellerSchema = z
  .object({
    storeName: z.string().trim().min(2, "Enter the name of your store.").max(80, "The store name can have at most 80 letters."),
    businessCategory: text(60),
    businessLegalName: text(120).transform(orNull),
    addressLine: text(200),
    city: text(80),
    pincode: text(6).refine((v) => v === "" || /^[1-9]\d{5}$/.test(v), "Enter a 6-digit pincode."),
    stateCode: text(2).refine((v) => v === "" || v in INDIAN_STATE_CODES, "Choose your state."),
    gstRegistered: z.enum(["", "yes", "no"]).default(""),
    gstin: text(20),
    supportEmail: z.union([z.literal(""), z.email("Enter a correct email address for customers.").max(254)]).default("").transform(orNull),
    supportPhone: phone("phone number"),
    whatsappNumber: phone("WhatsApp number"),
    supportHours: text(120).transform(orNull),
    grievanceOfficerName: text(120).transform(orNull),
    grievanceOfficerContact: text(200).transform(orNull),
  })
  .transform((v, ctx) => {
    const { gstRegistered, gstin: raw, ...rest } = v;
    if (gstRegistered !== "yes") return { ...rest, gstin: null, gstAnswer: gstRegistered === "no" ? ("NOT_REGISTERED" as const) : null };
    const check = validateGstin(raw);
    if (!check.valid) ctx.addIssue({ code: "custom", message: raw ? check.error ?? "This GST number is not correct." : "Enter your GST number." });
    else if (rest.stateCode && rest.stateCode !== check.stateCode) ctx.addIssue({ code: "custom", message: `This GST number belongs to ${check.stateName}. Choose the same state.` });
    return { ...rest, gstin: check.normalized, stateCode: check.stateCode ?? rest.stateCode, gstAnswer: "REGISTERED" as const };
  });
export type SellerInput = z.output<typeof sellerSchema>;

/** The checklist remembers answers that no other record holds. */
export async function rememberTx(tx: Prisma.TransactionClient, storeId: string, answers: Record<string, unknown>): Promise<void> {
  await tx.storeProfile.upsert({ where: { storeId }, create: { storeId }, update: {} });
  const [row] = await tx.$queryRaw<{ checklistState: unknown }[]>`SELECT "checklistState" FROM "StoreProfile" WHERE "storeId" = ${storeId} FOR UPDATE`;
  await tx.storeProfile.update({ where: { storeId }, data: { checklistState: { ...(row.checklistState as object), ...answers } as Prisma.InputJsonObject } });
}

/** The only writer of these facts. The tax settings hold a copy of GST number, name and state for invoices. */
export async function saveSellerTx(tx: Prisma.TransactionClient, storeId: string, input: SellerInput): Promise<void> {
  const { storeName, addressLine, city, pincode, stateCode, gstAnswer, gstin, businessLegalName, ...rest } = input;
  const state = { stateCode: stateCode || null, stateName: stateCode ? INDIAN_STATE_CODES[stateCode] : null };
  await tx.store.update({ where: { id: storeId }, data: { name: storeName } });
  const profile = { ...rest, ...state, gstin, businessLegalName, registeredAddress: { addressLine, city, pincode } };
  await tx.storeProfile.upsert({ where: { storeId }, create: { ...profile, storeId }, update: profile });
  const tax = { ...state, gstin, legalName: businessLegalName };
  await tx.taxSettings.upsert({ where: { storeId }, create: { ...tax, storeId }, update: tax });
  await rememberTx(tx, storeId, { gstAnswer });
  await refreshStandardPoliciesTx(tx, storeId);
}

/** Standard texts state facts of the store, so they follow its settings. Texts of the merchant are never touched. */
export async function refreshStandardPoliciesTx(tx: Prisma.TransactionClient, storeId: string, create = false): Promise<number> {
  const store = await tx.store.findUniqueOrThrow({ where: { id: storeId }, include: { profile: true } });
  if (!store.profile?.supportEmail) return 0;
  const saved = await tx.policyPage.findMany({ where: { storeId }, select: { slug: true, isCustomised: true } });
  let written = 0;
  for (const { slug, type, title, contentMd } of standardPolicies(store)) {
    const known = saved.find((p) => p.slug === slug);
    if (known?.isCustomised || (!known && !create)) continue;
    const data = { policyType: type, title, contentMd };
    await tx.policyPage.upsert({ where: { storeId_slug: { storeId, slug } }, create: { ...data, storeId, slug, isPublished: true }, update: create ? { ...data, isPublished: true } : data });
    written += 1;
  }
  return written;
}

type PolicyStore = Prisma.StoreGetPayload<{ include: { profile: true } }>;
export function standardPolicies(store: Pick<PolicyStore, "name" | "settings" | "flatShippingInPaise" | "freeShippingThresholdInPaise" | "profile">) {
  const p = store.profile;
  return generateDefaultPolicies({
    storeName: store.name, businessLegalName: p?.businessLegalName, supportEmail: p?.supportEmail ?? "", supportPhone: p?.supportPhone, cityState: p?.stateName,
    returns: readReturnSettings(store.settings), shipping: { flatInPaise: store.flatShippingInPaise, freeFromInPaise: store.freeShippingThresholdInPaise },
    grievance: [p?.grievanceOfficerName, p?.grievanceOfficerContact].filter(Boolean).join(", ") || null,
  });
}
