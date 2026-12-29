import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";

/**
 * The next number of one series of a store, without gaps: the row stays locked until the
 * transaction ends, and a failed transaction gives its number back.
 */
export async function nextNumberTx(tx: Prisma.TransactionClient, storeId: string, financialYear: string, docType: "INVOICE" | "CREDIT_NOTE" | "ORDER", start = 1): Promise<number> {
  const [row] = await tx.$queryRaw<{ lastNumber: number }[]>`
    INSERT INTO "InvoiceSequence" ("id", "storeId", "financialYear", "docType", "lastNumber")
    VALUES (${`seq_${randomBytes(8).toString("hex")}`}, ${storeId}, ${financialYear}, ${docType}, ${start})
    ON CONFLICT ("storeId", "financialYear", "docType") DO UPDATE SET "lastNumber" = "InvoiceSequence"."lastNumber" + 1
    RETURNING "lastNumber"`;
  return row.lastNumber;
}

/** SC-10001, SC-10002, ... One series per store that never starts again (ADR-037). */
export const nextOrderNumberTx = async (tx: Prisma.TransactionClient, storeId: string, prefix: string): Promise<string> => `${prefix}${await nextNumberTx(tx, storeId, "ALL", "ORDER", 10001)}`;
