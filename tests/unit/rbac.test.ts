import { describe, expect, it } from "vitest";
import {
  getRoleLabel,
  hasStorePermission,
  type StorePermission,
  type StoreRoleType,
} from "@/lib/rbac";

const ALL_PERMISSIONS: StorePermission[] = [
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
];

describe("RBAC permissions matrix (UT-02)", () => {
  it("grants OWNER every permission", () => {
    for (const perm of ALL_PERMISSIONS) {
      expect(hasStorePermission("OWNER", perm)).toBe(true);
    }
  });

  it("restricts MANAGER from owner-only controls (BILLING, STAFF, DOMAINS_WRITE, INTEGRATIONS_WRITE, STORE_DELETE)", () => {
    const forbiddenForManager: StorePermission[] = [
      "BILLING_MANAGE",
      "STAFF_MANAGE",
      "DOMAINS_WRITE",
      "INTEGRATIONS_WRITE",
      "STORE_DELETE",
    ];
    for (const perm of ALL_PERMISSIONS) {
      expect(hasStorePermission("MANAGER", perm)).toBe(!forbiddenForManager.includes(perm));
    }
  });

  it("restricts ORDER_STAFF strictly to dashboard, catalog read, orders read/fulfill, and customer read", () => {
    const allowed = new Set<StorePermission>([
      "DASHBOARD_VIEW",
      "CATALOG_READ",
      "ORDERS_READ",
      "ORDERS_FULFILL",
      "CUSTOMERS_READ",
    ]);
    for (const perm of ALL_PERMISSIONS) {
      expect(hasStorePermission("ORDER_STAFF", perm)).toBe(allowed.has(perm));
    }
  });

  it("restricts CATALOG_STAFF strictly to dashboard, catalog read, and catalog write", () => {
    const allowed = new Set<StorePermission>([
      "DASHBOARD_VIEW",
      "CATALOG_READ",
      "CATALOG_WRITE",
    ]);
    for (const perm of ALL_PERMISSIONS) {
      expect(hasStorePermission("CATALOG_STAFF", perm)).toBe(allowed.has(perm));
    }
  });

  it("returns readable labels for every role", () => {
    const roles: StoreRoleType[] = ["OWNER", "MANAGER", "ORDER_STAFF", "CATALOG_STAFF"];
    for (const role of roles) {
      expect(getRoleLabel(role).length).toBeGreaterThan(2);
    }
  });
});
