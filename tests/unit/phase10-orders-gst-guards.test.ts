import { describe, expect, it } from "vitest";
import {
  canIssueCreditNote,
  canIssueTaxInvoice,
  formatInvoiceNumber,
  getIndianFinancialYear,
} from "@/lib/orders/invoice-guards";

describe("Phase 10: GST tax invoice & credit note guards", () => {
  it("computes Indian April–March financial year and sequential invoice numbers", () => {
    expect(getIndianFinancialYear(new Date("2026-03-31T00:00:00Z"))).toBe("2025-26");
    expect(getIndianFinancialYear(new Date("2026-04-01T00:00:00Z"))).toBe("2026-27");
    expect(formatInvoiceNumber({ prefix: "inv", financialYear: "2026-27", sequence: 42 })).toBe(
      "INV/2026-27/00042"
    );
  });

  it("blocks tax invoices for unpaid/cancelled orders (AC-GST-01)", () => {
    expect(canIssueTaxInvoice({ paymentStatus: "PENDING", orderStatus: "CONFIRMED" }).allowed).toBe(false);
    expect(canIssueTaxInvoice({ paymentStatus: "PAID", orderStatus: "CANCELLED" }).allowed).toBe(false);
    expect(canIssueTaxInvoice({ paymentStatus: "PAID", orderStatus: "CONFIRMED" }).allowed).toBe(true);
  });

  it("requires an original invoice, confirmed refund, and bounded amount for credit notes", () => {
    expect(
      canIssueCreditNote({
        hasOriginalInvoice: false,
        refundStatus: "SUCCEEDED",
        refundAmountInPaise: 50000,
        maxRefundableInPaise: 50000,
      }).allowed
    ).toBe(false);

    expect(
      canIssueCreditNote({
        hasOriginalInvoice: true,
        refundStatus: "PROCESSING",
        refundAmountInPaise: 50000,
        maxRefundableInPaise: 50000,
      }).allowed
    ).toBe(false);

    expect(
      canIssueCreditNote({
        hasOriginalInvoice: true,
        refundStatus: "SUCCEEDED",
        refundAmountInPaise: 60000,
        maxRefundableInPaise: 50000,
      }).allowed
    ).toBe(false);

    expect(
      canIssueCreditNote({
        hasOriginalInvoice: true,
        refundStatus: "SUCCEEDED",
        refundAmountInPaise: 50000,
        maxRefundableInPaise: 50000,
      }).allowed
    ).toBe(true);
  });
});
