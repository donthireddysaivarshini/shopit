export type CustomerPiiRecord = {
  id: string;
  storeId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  addresses?: Array<{ addressLine: string; city: string; pincode: string }>;
};

export type AnonymizedCustomerRecord = {
  id: string;
  storeId: string;
  name: string;
  email: string;
  phone: null;
  addresses: [];
  erasedAt: string;
};

/**
 * DPDP Act right-to-erasure helper (Phase 17): scrubs direct personal identifiers
 * while preserving the row ID and storeId so GST/tax ledgers remain consistent.
 */
export function redactCustomerPii(
  record: CustomerPiiRecord,
  erasedAt = new Date()
): AnonymizedCustomerRecord {
  const shortId = record.id.slice(-8) || "redacted";
  return {
    id: record.id,
    storeId: record.storeId,
    name: "Deleted Customer",
    email: `erased+${shortId}@redacted.invalid`,
    phone: null,
    addresses: [],
    erasedAt: erasedAt.toISOString(),
  };
}

/**
 * Builds a portable, store-scoped DPDP customer data export object.
 * Rejects mismatched storeId so Store A can never export Store B customer data.
 */
export function buildCustomerExportPayload(input: {
  expectedStoreId: string;
  customer: CustomerPiiRecord;
  orderNumbers: string[];
  exportedAt?: Date;
}): {
  storeId: string;
  exportedAt: string;
  customer: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    addresses: Array<{ addressLine: string; city: string; pincode: string }>;
  };
  orderNumbers: string[];
} {
  if (input.customer.storeId !== input.expectedStoreId) {
    throw new Error("Cross-tenant export blocked: customer does not belong to this store.");
  }
  return {
    storeId: input.expectedStoreId,
    exportedAt: (input.exportedAt ?? new Date()).toISOString(),
    customer: {
      id: input.customer.id,
      name: input.customer.name,
      email: input.customer.email,
      phone: input.customer.phone,
      addresses: input.customer.addresses ?? [],
    },
    orderNumbers: input.orderNumbers,
  };
}
