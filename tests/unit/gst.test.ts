import { describe, expect, it } from "vitest";
import { computeGstLine, getIndianFinancialYear, indianStateCodeFromPincode } from "@/lib/gst/calculator";
import { amountInWords, PdfPage } from "@/lib/gst/pdf";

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

  it("computes Indian FY, state code from pincode, and the year in India", () => {
    expect(getIndianFinancialYear(new Date("2026-04-15T00:00:00Z"))).toBe("2026-27");
    expect(getIndianFinancialYear(new Date("2026-02-15T00:00:00Z"))).toBe("2025-26");
    expect(indianStateCodeFromPincode("560001")).toBe("29");
    expect(indianStateCodeFromPincode("400001")).toBe("27");

    // 1 April begins in India while it is still 31 March in UTC.
    expect(getIndianFinancialYear(new Date("2026-03-31T18:29:59Z"))).toBe("2025-26");
    expect(getIndianFinancialYear(new Date("2026-03-31T18:30:00Z"))).toBe("2026-27");
  });

  it("writes amounts in Indian words", () => {
    expect(amountInWords(12_345_050)).toBe("Rupees One Lakh Twenty Three Thousand Four Hundred Fifty and Fifty Paise Only");
    expect(amountInWords(1_500_000_000)).toBe("Rupees One Crore Fifty Lakh Only");
    expect(amountInWords(5)).toBe("Rupees Zero and Five Paise Only");
  });

  it("makes a PDF whose table of contents is right, with several pages, and no broken signs", () => {
    const p = new PdfPage();
    for (let i = 0; i < 90; i += 1) {
      p.need(12);
      p.text(p.left, `Row ${i} (₹5) “ok” \\ ज`).down(12);
    }
    const pdf = p.toBuffer().toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("Page 2 of 2");
    expect(pdf).toContain("Row 0 \\(Rs. 5\\) \"ok\"");
    const at = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(at, at + 4)).toBe("xref");
    [...pdf.slice(at).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => expect(pdf.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true));
    expect(p.wrap("a".repeat(400), 100).every((line) => line.length < 40)).toBe(true);
  });
});
