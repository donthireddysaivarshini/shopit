const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const INDIAN_STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};

/** For addresses: without codes that are only left for old GST numbers. */
export const DELIVERY_STATES = Object.entries(INDIAN_STATE_CODES)
  .filter(([code]) => code !== "28" && code !== "97")
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));

export type GstinValidationResult = {
  valid: boolean;
  normalized: string;
  stateCode: string | null;
  stateName: string | null;
  error: string | null;
};

/**
 * Computes the official 15th GSTIN check digit using weighted Mod-36
 * (alternating weights 1 and 2 over base-36 character values).
 */
export function computeGstinCheckDigit(first14Chars: string): string | null {
  if (first14Chars.length !== 14) return null;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const codePoint = GSTIN_ALPHABET.indexOf(first14Chars[i]);
    if (codePoint === -1) return null;
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const checkCode = (36 - (sum % 36)) % 36;
  return GSTIN_ALPHABET[checkCode] ?? null;
}

export function validateGstin(rawGstin: string): GstinValidationResult {
  const normalized = rawGstin.trim().toUpperCase();
  if (!normalized) {
    return { valid: false, normalized, stateCode: null, stateName: null, error: "GSTIN cannot be empty." };
  }
  if (!GSTIN_FORMAT_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      stateName: null,
      error: "GSTIN must be 15 alphanumeric characters (e.g. 27AAACP1234A1Z5).",
    };
  }

  const stateCode = normalized.slice(0, 2);
  const stateName = INDIAN_STATE_CODES[stateCode] ?? null;
  if (!stateName) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      stateName: null,
      error: `Invalid GST state code "${stateCode}".`,
    };
  }

  const expectedCheck = computeGstinCheckDigit(normalized.slice(0, 14));
  if (!expectedCheck || normalized[14] !== expectedCheck) {
    return {
      valid: false,
      normalized,
      stateCode,
      stateName,
      error: "Invalid GSTIN checksum character.",
    };
  }

  return { valid: true, normalized, stateCode, stateName, error: null };
}

/**
 * Normalizes Indian 10-digit mobile numbers into E.164 (`+91XXXXXXXXXX`).
 */
export function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, "");
  if (/^\+91[6-9]\d{9}$/.test(digits)) return digits;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  return null;
}
