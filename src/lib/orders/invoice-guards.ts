export function getIndianFinancialYear(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}-${endYearShort}`;
}

export function formatInvoiceNumber(input: {
  prefix: string;
  financialYear: string;
  sequence: number;
}): string {
  const safePrefix = input.prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") || "INV";
  const seq = String(Math.max(1, Math.floor(input.sequence))).padStart(5, "0");
  return `${safePrefix}/${input.financialYear}/${seq}`;
}

/**
 * Enforces AC-GST-01: unpaid or cancelled orders cannot produce a GST tax invoice.
 */
export function canIssueTaxInvoice(input: {
  paymentStatus: string;
  orderStatus: string;
}): { allowed: boolean; reason?: string } {
  const pay = input.paymentStatus.trim().toUpperCase();
  const ord = input.orderStatus.trim().toUpperCase();

  if (ord === "CANCELLED" || ord === "DRAFT") {
    return { allowed: false, reason: `Cannot issue tax invoice for ${ord} order.` };
  }
  if (pay !== "PAID" && pay !== "CAPTURED" && pay !== "PARTIALLY_REFUNDED" && pay !== "REFUNDED") {
    return { allowed: false, reason: "Unpaid orders cannot produce a GST tax invoice." };
  }
  return { allowed: true };
}

/**
 * Enforces AC-GST-01: a credit note requires an existing tax invoice, a confirmed refund,
 * and a positive amount bounded by the refundable balance.
 */
export function canIssueCreditNote(input: {
  hasOriginalInvoice: boolean;
  refundStatus: string;
  refundAmountInPaise: number;
  maxRefundableInPaise: number;
}): { allowed: boolean; reason?: string } {
  if (!input.hasOriginalInvoice) {
    return { allowed: false, reason: "Cannot issue a credit note without an original tax invoice." };
  }
  if (input.refundStatus.trim().toUpperCase() !== "SUCCEEDED") {
    return { allowed: false, reason: "Credit note requires a provider-confirmed refund." };
  }
  if (input.refundAmountInPaise <= 0 || input.refundAmountInPaise > input.maxRefundableInPaise) {
    return { allowed: false, reason: "Credit note amount exceeds refundable invoice balance." };
  }
  return { allowed: true };
}
