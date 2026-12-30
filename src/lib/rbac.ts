/** SUPPORT is not a role of the store: it is the Shopit team in the read-only view (lib/support-view.ts). */
export type StoreRoleType = "OWNER" | "MANAGER" | "ORDER_STAFF" | "CATALOG_STAFF" | "SUPPORT";

export type StorePermission =
  | "DASHBOARD_VIEW"
  | "ANALYTICS_VIEW"
  | "CATALOG_READ"
  | "CATALOG_WRITE"
  | "ORDERS_READ"
  | "ORDERS_FULFILL"
  | "ORDERS_CANCEL_REFUND"
  | "CUSTOMERS_READ"
  | "CUSTOMERS_WRITE"
  | "DISCOUNTS_WRITE"
  | "THEME_WRITE"
  | "SETTINGS_WRITE"
  | "INTEGRATIONS_READ"
  | "INTEGRATIONS_WRITE"
  | "DOMAINS_READ"
  | "DOMAINS_WRITE"
  | "BILLING_MANAGE"
  | "STAFF_MANAGE"
  | "ACTIVITY_VIEW"
  | "STORE_DELETE";

const ROLE_PERMISSIONS: Record<StoreRoleType, ReadonlySet<StorePermission>> = {
  OWNER: new Set<StorePermission>([
    "DASHBOARD_VIEW",
    "ANALYTICS_VIEW",
    "CATALOG_READ",
    "CATALOG_WRITE",
    "ORDERS_READ",
    "ORDERS_FULFILL",
    "ORDERS_CANCEL_REFUND",
    "CUSTOMERS_READ",
    "CUSTOMERS_WRITE",
    "DISCOUNTS_WRITE",
    "THEME_WRITE",
    "SETTINGS_WRITE",
    "INTEGRATIONS_READ",
    "INTEGRATIONS_WRITE",
    "DOMAINS_READ",
    "DOMAINS_WRITE",
    "BILLING_MANAGE",
    "STAFF_MANAGE",
    "ACTIVITY_VIEW",
    "STORE_DELETE",
  ]),
  MANAGER: new Set<StorePermission>([
    "DASHBOARD_VIEW",
    "ANALYTICS_VIEW",
    "CATALOG_READ",
    "CATALOG_WRITE",
    "ORDERS_READ",
    "ORDERS_FULFILL",
    "ORDERS_CANCEL_REFUND",
    "CUSTOMERS_READ",
    "CUSTOMERS_WRITE",
    "DISCOUNTS_WRITE",
    "THEME_WRITE",
    "SETTINGS_WRITE",
    "INTEGRATIONS_READ",
    "DOMAINS_READ",
    "ACTIVITY_VIEW",
  ]),
  ORDER_STAFF: new Set<StorePermission>([
    "DASHBOARD_VIEW",
    "CATALOG_READ",
    "ORDERS_READ",
    "ORDERS_FULFILL",
    "CUSTOMERS_READ",
  ]),
  CATALOG_STAFF: new Set<StorePermission>([
    "DASHBOARD_VIEW",
    "CATALOG_READ",
    "CATALOG_WRITE",
  ]),
  SUPPORT: new Set<StorePermission>(["DASHBOARD_VIEW", "ANALYTICS_VIEW", "CATALOG_READ", "ORDERS_READ", "CUSTOMERS_READ", "DOMAINS_READ", "ACTIVITY_VIEW"]),
};

/** What stays possible in a store the platform has suspended: looking, paying and closing it. */
const WHILE_SUSPENDED = new Set<StorePermission>(["DASHBOARD_VIEW", "ANALYTICS_VIEW", "CATALOG_READ", "ORDERS_READ", "CUSTOMERS_READ", "INTEGRATIONS_READ", "DOMAINS_READ", "ACTIVITY_VIEW", "BILLING_MANAGE", "STORE_DELETE"]);
export const possibleWhileSuspended = (permission: StorePermission): boolean => WHILE_SUSPENDED.has(permission);

export function hasStorePermission(role: StoreRoleType, permission: StorePermission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function getRoleLabel(role: StoreRoleType): string {
  switch (role) {
    case "OWNER":
      return "Owner";
    case "MANAGER":
      return "Manager";
    case "ORDER_STAFF":
      return "Order staff";
    case "CATALOG_STAFF":
      return "Catalog staff";
    case "SUPPORT":
      return "Shopit support";
  }
}
