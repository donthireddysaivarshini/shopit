/** "2026-27". The year begins on 1 April in India, which is 5:30 hours before UTC. */
export function getIndianFinancialYear(date = new Date()): string {
  const india = new Date(date.getTime() + 330 * 60_000);
  const start = india.getUTCFullYear() - (india.getUTCMonth() < 3 ? 1 : 0);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Maps first 2 digits of Indian pincodes to approximate GST state code. */
export function indianStateCodeFromPincode(pincode: string): string {
  const prefix = pincode.trim().slice(0, 2);
  const p = Number(prefix);
  if (!Number.isInteger(p)) return "29";
  if (p === 11) return "07"; // Delhi
  if (p >= 12 && p <= 13) return "06"; // Haryana
  if (p >= 14 && p <= 16) return "03"; // Punjab
  if (p === 17) return "02"; // Himachal
  if (p >= 18 && p <= 19) return "01"; // J&K
  if (p >= 20 && p <= 28) return "09"; // UP
  if (p >= 30 && p <= 34) return "08"; // Rajasthan
  if (p >= 36 && p <= 39) return "24"; // Gujarat
  if (p >= 40 && p <= 44) return "27"; // Maharashtra
  if (p >= 45 && p <= 48) return "23"; // MP
  if (p === 49) return "22"; // Chhattisgarh
  if (p === 50) return "36"; // Telangana
  if (p >= 51 && p <= 53) return "37"; // Andhra Pradesh
  if (p >= 56 && p <= 59) return "29"; // Karnataka
  if (p >= 60 && p <= 64) return "33"; // Tamil Nadu
  if (p >= 67 && p <= 69) return "32"; // Kerala
  if (p >= 70 && p <= 74) return "19"; // West Bengal
  if (p >= 75 && p <= 77) return "21"; // Odisha
  if (p === 78) return "18"; // Assam
  if (p >= 80 && p <= 85) return "10"; // Bihar
  return "29";
}

export type GstLineInput = {
  unitPriceInPaise: number;
  quantity: number;
  gstRatePercent: number;
  pricesIncludeTax: boolean;
  isIntraState: boolean;
  isBillOfSupply: boolean;
};

export type GstLineBreakdown = {
  taxableInPaise: number;
  cgstInPaise: number;
  sgstInPaise: number;
  igstInPaise: number;
  totalTaxInPaise: number;
  totalInPaise: number;
};

export function computeGstLine(input: GstLineInput): GstLineBreakdown {
  const gross = Math.max(0, Math.round(input.unitPriceInPaise) * Math.max(1, Math.round(input.quantity)));
  if (input.isBillOfSupply || input.gstRatePercent <= 0) {
    return {
      taxableInPaise: gross,
      cgstInPaise: 0,
      sgstInPaise: 0,
      igstInPaise: 0,
      totalTaxInPaise: 0,
      totalInPaise: gross,
    };
  }

  let taxableInPaise: number;
  let totalTaxInPaise: number;
  let totalInPaise: number;

  if (input.pricesIncludeTax) {
    taxableInPaise = Math.round((gross * 100) / (100 + input.gstRatePercent));
    totalTaxInPaise = gross - taxableInPaise;
    totalInPaise = gross;
  } else {
    taxableInPaise = gross;
    totalTaxInPaise = Math.round((gross * input.gstRatePercent) / 100);
    totalInPaise = taxableInPaise + totalTaxInPaise;
  }

  const cgstInPaise = input.isIntraState ? Math.floor(totalTaxInPaise / 2) : 0;
  const sgstInPaise = input.isIntraState ? totalTaxInPaise - cgstInPaise : 0;
  const igstInPaise = input.isIntraState ? 0 : totalTaxInPaise;

  return {
    taxableInPaise,
    cgstInPaise,
    sgstInPaise,
    igstInPaise,
    totalTaxInPaise,
    totalInPaise,
  };
}
