import { cache } from "react";
import { getCart } from "@/lib/cart";
import { prisma } from "@/lib/db";
import { isSubscriptionEntitledNow, parseEntitlements } from "@/lib/entitlements";
import { isPreviewParam } from "@/lib/preview";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStorePromises } from "@/lib/store-promises";
import { getStoreByParam } from "@/lib/store-resolution";
import { storefrontPath } from "@/lib/storefront-url";
import { resolvePlaces, type RenderedSection } from "@/lib/themes/resolve";
import { toOrderingInfo } from "@/lib/themes/section-data";
import { readOrderingSettings } from "@/lib/store-settings";
import { getThemeDocument } from "@/lib/themes/store-themes";
import { getWishlist } from "@/lib/wishlist";
import type { PageTemplateKey } from "@/templates/core/define";
import type { ThemeGlobals } from "@/templates/shared/globals";
import type { FrameData } from "@/templates/shared/layout";
import { getManifest } from "@/templates/registry";

type Store = NonNullable<Awaited<ReturnType<typeof getStoreByParam>>>;

/** One read of the document per request; the frame and the page both use it. */
const documentFor = cache((storeId: string, templateKey: string, role: "DRAFT" | "PUBLISHED") => getThemeDocument(storeId, templateKey, role));

export const isSectioned = (store: Pick<Store, "template">) => getManifest(store.template.key) !== null;

/** Metadata and page ask for the same sections in one request; the work is done once. */
async function load<P extends PageTemplateKey | "header" | "footer">(store: Store, param: string, places: readonly P[]) {
  const preview = isPreviewParam(param);
  const document = await documentFor(store.id, store.template.key, preview ? "DRAFT" : "PUBLISHED");
  const resolved = await resolvePlaces(getManifest(store.template.key)!, document, places, { store, subdomainParam: param, preview });
  return { preview, sections: resolved.sections as Record<P, RenderedSection[]>, globals: resolved.globals as unknown as ThemeGlobals };
}

/** The sections of one page. */
export const loadThemePage = cache(async (store: Store, param: string, page: PageTemplateKey) => {
  const [{ preview, sections, globals }, promises] = await Promise.all([load(store, param, [page] as const), getStorePromises(store)]);
  return { preview, sections: sections[page], globals, promises };
});

function addressText(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const { addressLine, city, pincode } = raw as Record<string, unknown>;
  const text = [addressLine, [city, pincode].filter(Boolean).join(" ")].filter(Boolean).join("\n");
  return text || null;
}

const PAYMENT_NAMES: Record<string, string> = { RAZORPAY: "UPI, cards and netbanking", PHONEPE: "UPI, cards and netbanking", COD: "cash on delivery" };

/** Header, footer and what they show about the store and the shopper. */
export async function loadThemeFrame(store: Store, param: string) {
  const [theme, cart, wishlist, session, policies, profile, payments] = await Promise.all([
    load(store, param, ["header", "footer"] as const),
    getCart(store.id),
    getWishlist(store.id),
    getAuthenticatedShopper(store.id),
    prisma.policyPage.findMany({ where: { storeId: store.id, isPublished: true }, select: { slug: true, title: true }, orderBy: { slug: "asc" } }),
    prisma.storeProfile.findUnique({ where: { storeId: store.id } }),
    prisma.merchantIntegration.findMany({ where: { storeId: store.id, category: "PAYMENT", isEnabled: true, OR: [{ lastTestStatus: null }, { lastTestStatus: "OK" }] }, select: { provider: true } }),
  ]);
  const path = (to: string) => storefrontPath(param, to);
  const plan = store.subscription;
  const frame: FrameData = {
    storeId: store.id,
    storeName: store.name,
    paths: { home: path("/"), search: path("/search"), suggest: path("/api/search/suggest"), account: path("/account"), wishlist: path("/wishlist"), cart: path("/cart"), track: path("/track"), contact: path("/contact"), compare: path("/compare") },
    signedIn: Boolean(session),
    cartCount: cart.reduce((sum, item) => sum + item.quantity, 0),
    wishlistCount: wishlist.length,
    policies: policies.map((p) => ({ title: p.title, href: path(`/policies/${p.slug}`) })),
    contact: { email: profile?.supportEmail ?? null, phone: profile?.supportPhone ?? null, address: addressText(profile?.registeredAddress) },
    seller: { legalName: profile?.businessLegalName ?? null, gstin: profile?.gstin ?? null },
    whatsappNumber: profile?.whatsappNumber ?? null,
    paymentMethods: [...new Set(payments.flatMap((p) => PAYMENT_NAMES[p.provider] ?? []))],
    ordering: store.template.key === "food" ? toOrderingInfo(readOrderingSettings(store.settings), profile) : null,
    mustShowPoweredBy: !(plan && isSubscriptionEntitledNow(plan) && parseEntitlements(plan.plan.entitlements).removePoweredBy),
  };
  return { ...theme, frame, wishlist };
}
