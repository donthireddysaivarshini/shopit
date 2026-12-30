/**
 * The official demo shops, one for each template. They are made by scripts/install-demo-stores.ts and hold
 * exactly the starter content a new store gets. Nobody can register these names, and they take no orders.
 */
export const DEMO_STORES: Record<string, string> = {
  fashion: "demo-fashion",
  classic: "demo-classic",
  minimal: "demo-minimal",
  bold: "demo-bold",
  food: "demo-food",
  electronics: "demo-electronics",
};

export const DEMO_SUBDOMAINS = Object.values(DEMO_STORES);
export const isDemoStore = (subdomain: string): boolean => DEMO_SUBDOMAINS.includes(subdomain);

/** Fashion is the most complete template and comes first everywhere. */
export const TEMPLATE_ORDER = Object.keys(DEMO_STORES);
export const inTemplateOrder = <T extends { key: string }>(templates: T[]): T[] =>
  [...templates].sort((a, b) => (TEMPLATE_ORDER.indexOf(a.key) + 1 || 99) - (TEMPLATE_ORDER.indexOf(b.key) + 1 || 99));
