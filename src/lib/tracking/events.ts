/** One typed list of what a shop reports. Templates call track(); only the tag loader knows the services (IN-23). No personal details (IN-30). */
export type TrackItem = { id: string; name: string; variant?: string | null; brand?: string | null; category?: string | null; priceInPaise: number; quantity: number };
export type TrackEvent =
  | { type: "product_viewed" | "cart_item_added" | "wishlist_item_added"; item: TrackItem }
  | { type: "cart_viewed" | "checkout_started"; items: TrackItem[]; valueInPaise: number }
  | { type: "search_submitted"; term: string }
  | { type: "newsletter_subscribed" }
  | { type: "order_placed"; orderNumber: string; eventId: string; items: TrackItem[]; valueInPaise: number; taxInPaise: number; shippingInPaise: number; coupon: string | null };

const rupees = (paise: number) => Math.round(paise) / 100;
const gaItem = (i: TrackItem) => ({ item_id: i.id, item_name: i.name, ...(i.variant ? { item_variant: i.variant } : {}), ...(i.brand ? { item_brand: i.brand } : {}), ...(i.category ? { item_category: i.category } : {}), price: rupees(i.priceInPaise), quantity: i.quantity });
const sum = (items: TrackItem[]) => items.reduce((s, i) => s + i.priceInPaise * i.quantity, 0);

type Payload = { name: string; params: Record<string, unknown> };
/** Google's names, for Analytics and for the data layer of Tag Manager. */
export function toGoogle(e: TrackEvent): Payload {
  const basket = (items: TrackItem[], value = sum(items)) => ({ currency: "INR", value: rupees(value), items: items.map(gaItem) });
  switch (e.type) {
    case "product_viewed": return { name: "view_item", params: basket([e.item]) };
    case "cart_item_added": return { name: "add_to_cart", params: basket([e.item]) };
    case "wishlist_item_added": return { name: "add_to_wishlist", params: basket([e.item]) };
    case "cart_viewed": return { name: "view_cart", params: basket(e.items, e.valueInPaise) };
    case "checkout_started": return { name: "begin_checkout", params: basket(e.items, e.valueInPaise) };
    case "search_submitted": return { name: "search", params: { search_term: e.term } };
    case "newsletter_subscribed": return { name: "generate_lead", params: {} };
    case "order_placed": return { name: "purchase", params: { transaction_id: e.orderNumber, ...basket(e.items, e.valueInPaise), tax: rupees(e.taxInPaise), shipping: rupees(e.shippingInPaise), ...(e.coupon ? { coupon: e.coupon } : {}) } };
  }
}
/** Meta's standard events; null where it has none. */
export function toMeta(e: TrackEvent): (Payload & { eventId?: string }) | null {
  const basket = (items: TrackItem[], value = sum(items)) => ({ currency: "INR", value: rupees(value), content_type: "product", content_ids: items.map((i) => i.id), contents: items.map((i) => ({ id: i.id, quantity: i.quantity })) });
  switch (e.type) {
    case "product_viewed": return { name: "ViewContent", params: basket([e.item]) };
    case "cart_item_added": return { name: "AddToCart", params: basket([e.item]) };
    case "wishlist_item_added": return { name: "AddToWishlist", params: basket([e.item]) };
    case "cart_viewed": return null;
    case "checkout_started": return { name: "InitiateCheckout", params: { ...basket(e.items, e.valueInPaise), num_items: e.items.reduce((s, i) => s + i.quantity, 0) } };
    case "search_submitted": return { name: "Search", params: { search_string: e.term } };
    case "newsletter_subscribed": return { name: "Lead", params: {} };
    case "order_placed": return { name: "Purchase", params: basket(e.items, e.valueInPaise), eventId: e.eventId };
  }
}

const EVENT = "shop:track";
type Waiting = Window & { __shopEvents?: TrackEvent[] };
/** Kept until the loader is there; it throws them away when nothing is connected or the shopper said no. */
export function track(event: TrackEvent): void {
  const w = window as Waiting;
  (w.__shopEvents ??= []).push(event);
  if (w.__shopEvents.length > 30) w.__shopEvents.shift();
  window.dispatchEvent(new Event(EVENT));
}
export function onTrack(handle: (event: TrackEvent) => void): () => void {
  const drain = () => (window as Waiting).__shopEvents?.splice(0).forEach(handle);
  window.addEventListener(EVENT, drain);
  drain();
  return () => window.removeEventListener(EVENT, drain);
}
