import { describe, expect, it } from "vitest";
import { computeGstLine, getIndianFinancialYear, indianStateCodeFromPincode, serializeGstr1Csv } from "@/lib/gst/calculator";
import { renderSimplePdf } from "@/lib/gst/pdf";

describe("Phase 14 GST Calculator, FY, PDF & GSTR-1 CSV (Unit)", () => {
  it("computes intra-state CGST+SGST vs inter-state IGST and Bill of Supply accurately", () => {
    const intra = computeGstLine({
      unitPriceInPaise: 11800,
      quantity: 1,
      gstRatePercent: 18,
      pricesIncludeTax: true,
      isIntraState: true,
      isBillOfSupply: false,
    });
    expect(intra).toEqual({
      taxableInPaise: 10000,
      cgstInPaise: 900,
      sgstInPaise: 900,
      igstInPaise: 0,
      totalTaxInPaise: 1800,
      totalInPaise: 11800,
    });

    const inter = computeGstLine({
      unitPriceInPaise: 10000,
      quantity: 2,
      gstRatePercent: 18,
      pricesIncludeTax: false,
      isIntraState: false,
      isBillOfSupply: false,
    });
    expect(inter).toEqual({
      taxableInPaise: 20000,
      cgstInPaise: 0,
      sgstInPaise: 0,
      igstInPaise: 3600,
      totalTaxInPaise: 3600,
      totalInPaise: 23600,
    });

    const bos = computeGstLine({
      unitPriceInPaise: 5000,
      quantity: 1,
      gstRatePercent: 18,
      pricesIncludeTax: true,
      isIntraState: true,
      isBillOfSupply: true,
    });
    expect(bos.totalTaxInPaise).toBe(0);
    expect(bos.totalInPaise).toBe(5000);
  });

  it("computes Indian FY, state code from pincode, GSTR-1 CSV, and valid PDF buffer", () => {
    expect(getIndianFinancialYear(new Date("2026-04-15T00:00:00Z"))).toBe("2026-27");
    expect(getIndianFinancialYear(new Date("2026-02-15T00:00:00Z"))).toBe("2025-26");
    expect(indianStateCodeFromPincode("560001")).toBe("29");
    expect(indianStateCodeFromPincode("400001")).toBe("27");

    const pdf = renderSimplePdf(["TAX INVOICE - INV/2026-27/0001", "Total: INR 118.00"]);
    expect(pdf.subarray(0, 8).toString("utf8")).toBe("%PDF-1.4");

    const csv = serializeGstr1Csv([
      {
        invoiceNumber: "INV/2026-27/0001",
        issuedAt: new Date("2026-12-23T00:00:00Z"),
        buyerStateCode: "29",
        type: "TAX_INVOICE",
        taxableInPaise: 10000,
        cgstInPaise: 900,
        sgstInPaise: 900,
        igstInPaise: 0,
        totalInPaise: 11800,
      },
    ]);
    expect(csv).toContain("INV/2026-27/0001");
    expect(csv).toContain("9.00");
  });
});
