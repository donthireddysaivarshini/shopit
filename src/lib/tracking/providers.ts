/** The outside services a merchant can connect with an id. Never code, only ids of a known shape (ADR-039, AC-INT-03). */
export const TRACKERS = {
  GA4: { name: "Google Analytics 4", field: "Measurement ID", example: "G-ABC123DEF4", pattern: /^G-[A-Z0-9]{4,18}$/, upper: true, help: "In Google Analytics: Admin, Data streams, your web stream." },
  GTM: { name: "Google Tag Manager", field: "Container ID", example: "GTM-ABC1234", pattern: /^GTM-[A-Z0-9]{4,11}$/, upper: true, help: "At the top of your container. Google Analytics is then managed there, not here." },
  META_PIXEL: { name: "Meta Pixel (Facebook, Instagram)", field: "Pixel ID", example: "123456789012345", pattern: /^\d{10,20}$/, upper: false, help: "In Meta Events Manager, under your data source. Do not add the same pixel in Tag Manager too." },
  CLARITY: { name: "Microsoft Clarity", field: "Project ID", example: "abcd1234ef", pattern: /^[a-z0-9]{6,20}$/, upper: false, help: "In Clarity: Settings, Setup. Microsoft does not allow it on shops made for people under 18." },
  SEARCH_CONSOLE: { name: "Google Search Console", field: "Verification code", example: "the content of the HTML tag", pattern: /^[A-Za-z0-9_-]{20,100}$/, upper: false, help: "Add your shop address as a URL-prefix property, choose HTML tag and paste the tag here. Then press Verify at Google and submit your sitemap." },
} as const;
export type TrackerKey = keyof typeof TRACKERS;
/** With this key purchases also go out from the server. */
export const SECRETS: Partial<Record<TrackerKey, { field: string; help: string }>> = {
  GA4: { field: "API secret (optional)", help: "Counts sales of shoppers who close the page after paying. In your web stream: Measurement Protocol API secrets." },
  META_PIXEL: { field: "Access token (optional)", help: "Counts sales that browsers hide from Meta. In Events Manager: Settings, Conversions API, Generate access token. Email and phone of the buyer are sent to Meta scrambled, with their consent only." },
};
export type TagIds = Partial<Record<Exclude<TrackerKey, "SEARCH_CONSOLE">, string>>;

/** The id in its normal form, or null. A pasted Search Console tag is accepted, only its code is kept. */
export function readTrackerId(key: TrackerKey, raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 500) return null;
  let id = raw.trim();
  if (key === "SEARCH_CONSOLE") id = id.match(/content\s*=\s*["']([^"']+)["']/i)?.[1] ?? id;
  if (TRACKERS[key].upper) id = id.toUpperCase();
  return TRACKERS[key].pattern.test(id) ? id : null;
}

/** Checkout, account, order search and orders never carry outside scripts (§16.1). */
export const isSensitivePath = (path: string): boolean => /^\/(checkout|account|track|order)(\/|$)/.test(path);
export const isConfirmationPath = (path: string): boolean => /^\/order\/[^/]+\/confirmation$/.test(path);

export const CONSENT_COOKIE = "shop_consent";
