import { isSafeHttpUrl } from "@/lib/validation";

export type ProductOptionInput = {
  name: string;
  values: string[];
};

export type GeneratedVariantCombo = {
  title: string;
  optionValues: Record<string, string>;
};

export const MAX_VARIANT_COMBINATIONS = 100;

/**
 * Generates a Cartesian product matrix from up to 3 option axes
 * (e.g., Size x Color x Material), preserving existing order and capping at 100 rows.
 */
export function generateVariantMatrixCombinations(
  rawOptions: ProductOptionInput[]
): { combos: GeneratedVariantCombo[]; error: string | null } {
  const cleanOptions = rawOptions
    .slice(0, 3)
    .map((o) => ({
      name: o.name.trim(),
      values: Array.from(new Set(o.values.map((v) => v.trim()).filter(Boolean))),
    }))
    .filter((o) => o.name.length > 0 && o.values.length > 0);

  if (cleanOptions.length === 0) {
    return { combos: [], error: null };
  }

  // Ensure option names are unique (case-insensitive)
  const seenNames = new Set<string>();
  for (const opt of cleanOptions) {
    const key = opt.name.toLowerCase();
    if (seenNames.has(key)) {
      return { combos: [], error: `Duplicate option name "${opt.name}".` };
    }
    seenNames.add(key);
  }

  let acc: Record<string, string>[] = [{}];
  for (const opt of cleanOptions) {
    const next: Record<string, string>[] = [];
    for (const prefix of acc) {
      for (const val of opt.values) {
        next.push({ ...prefix, [opt.name]: val });
        if (next.length > MAX_VARIANT_COMBINATIONS) {
          return {
            combos: [],
            error: `Variant matrix cannot exceed ${MAX_VARIANT_COMBINATIONS} combinations.`,
          };
        }
      }
    }
    acc = next;
  }

  const combos = acc.map((optionValues) => ({
    title: cleanOptions.map((o) => optionValues[o.name]).join(" / "),
    optionValues,
  }));

  return { combos, error: null };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) on CSV export.
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  let str = raw === null || raw === undefined ? "" : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function isPrivateOrLoopbackHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export type ParsedCsvProductRow = {
  lineNumber: number;
  name: string;
  description: string;
  priceInPaise: number;
  mrpInPaise: number | null;
  sku: string | null;
  hsnCode: string | null;
  gstRatePercent: number;
  inventory: number;
  categorySlug: string | null;
  images: string[];
  status: "ACTIVE" | "DRAFT";
};

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function parseProductsCsv(csvText: string): {
  validRows: ParsedCsvProductRow[];
  errors: { line: number; message: string }[];
} {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    return { validRows: [], errors: [{ line: 1, message: "CSV must include header row and at least 1 product row." }] };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (col: string) => headers.indexOf(col.toLowerCase());

  if (idx("name") === -1 || idx("priceRupees") === -1) {
    return {
      validRows: [],
      errors: [{ line: 1, message: 'CSV header must contain at least "name" and "priceRupees".' }],
    };
  }

  const validRows: ParsedCsvProductRow[] = [];
  const errors: { line: number; message: string }[] = [];

  for (let i = 1; i < lines.length; i++) {
    const lineNumber = i + 1;
    const cols = splitCsvLine(lines[i]);
    const get = (col: string) => {
      const p = idx(col);
      return p >= 0 ? (cols[p] ?? "").trim() : "";
    };

    const name = get("name");
    const description = get("description") || `${name} crafted for your everyday needs.`;
    const priceRupees = Number(get("priceRupees"));
    const mrpRaw = get("mrpRupees");
    const mrpRupees = mrpRaw ? Number(mrpRaw) : null;
    const inventory = Number(get("inventory") || "0");
    const gstRateRaw = Number(get("gstRatePercent") || "18");
    const imageUrl = get("imageUrl");
    const rawStatus = get("status").toUpperCase();

    if (!name) {
      errors.push({ line: lineNumber, message: "Product name is missing." });
      continue;
    }
    if (!Number.isFinite(priceRupees) || priceRupees <= 0) {
      errors.push({ line: lineNumber, message: `Invalid priceRupees "${get("priceRupees")}".` });
      continue;
    }
    if (mrpRupees !== null && (!Number.isFinite(mrpRupees) || mrpRupees < priceRupees)) {
      errors.push({ line: lineNumber, message: "mrpRupees must be >= priceRupees." });
      continue;
    }
    if (imageUrl) {
      if (!isSafeHttpUrl(imageUrl) || isPrivateOrLoopbackHost(imageUrl)) {
        errors.push({ line: lineNumber, message: "imageUrl must be a public http(s) URL (no localhost/private IPs)." });
        continue;
      }
    }

    const allowedGst = [0, 5, 12, 18, 28];
    const gstRatePercent = allowedGst.includes(gstRateRaw) ? gstRateRaw : 18;

    validRows.push({
      lineNumber,
      name,
      description,
      priceInPaise: Math.round(priceRupees * 100),
      mrpInPaise: mrpRupees !== null ? Math.round(mrpRupees * 100) : null,
      sku: get("sku") || null,
      hsnCode: get("hsnCode") || null,
      gstRatePercent,
      inventory: Number.isFinite(inventory) && inventory >= 0 ? Math.floor(inventory) : 0,
      categorySlug: get("categorySlug") || null,
      images: imageUrl ? [imageUrl] : [],
      status: rawStatus === "DRAFT" ? "DRAFT" : "ACTIVE",
    });
  }

  return { validRows, errors };
}

export type SmartCollectionRules = {
  maxPriceInPaise?: number;
  minPriceInPaise?: number;
  categoryId?: string;
  inStockOnly?: boolean;
};

export function buildSmartCollectionWhere(storeId: string, rules: SmartCollectionRules) {
  return {
    storeId,
    deletedAt: null,
    isActive: true,
    status: "ACTIVE" as const,
    ...(rules.categoryId ? { categoryId: rules.categoryId } : {}),
    ...(rules.inStockOnly ? { inventory: { gt: 0 } } : {}),
    ...(rules.minPriceInPaise !== undefined || rules.maxPriceInPaise !== undefined
      ? {
          priceInPaise: {
            ...(rules.minPriceInPaise !== undefined ? { gte: rules.minPriceInPaise } : {}),
            ...(rules.maxPriceInPaise !== undefined ? { lte: rules.maxPriceInPaise } : {}),
          },
        }
      : {}),
  };
}
