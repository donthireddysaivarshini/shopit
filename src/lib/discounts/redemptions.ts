import type { Prisma } from "@/generated/prisma/client";
import type { Bag } from "@/lib/checkout/bag";
import { customerFacts, discountLines, type AppliedDiscount, type Buyer } from "@/lib/checkout/quote";
import { evaluateDiscount } from "@/lib/discounts/evaluator";

type Tx = Prisma.TransactionClient;

/** The code was used up or changed between the quote and the order. */
export class DiscountGoneError extends Error {}

/** Looks at the discount again, with its row locked, so that the last use is given away once (AC-DISC-01). */
export async function checkDiscountTx(tx: Tx, input: { storeId: string; discount: AppliedDiscount; buyer: Buyer; bag: Bag }): Promise<void> {
  const { storeId, discount } = input;
  await tx.$executeRaw`SELECT 1 FROM "Discount" WHERE id = ${discount.id} AND "storeId" = ${storeId} FOR UPDATE`;
  const rule = await tx.discount.findFirst({ where: { id: discount.id, storeId }, include: { targets: true } });
  const result = rule && evaluateDiscount(rule, discountLines(input.bag), await customerFacts(tx, storeId, input.buyer, rule.id));
  if (!result?.valid || result.amountInPaise !== discount.amountInPaise || result.freeShipping !== discount.freeShipping) throw new DiscountGoneError();
}

export async function recordDiscountUseTx(tx: Tx, input: { storeId: string; discount: AppliedDiscount; orderId: string; customerId: string; email: string }): Promise<void> {
  const { storeId, discount, orderId, customerId, email } = input;
  await tx.discount.update({ where: { id: discount.id }, data: { usageCount: { increment: 1 } } });
  await tx.discountRedemption.create({ data: { storeId, discountId: discount.id, orderId, customerId, customerKey: email, amountInPaise: discount.amountInPaise } });
}

/** Gives the use back when an order was not paid or was cancelled (AC-DISC-02). Safe to repeat. */
export async function releaseDiscountTx(tx: Tx, orderId: string): Promise<void> {
  const row = await tx.discountRedemption.findUnique({ where: { orderId } });
  if (!row || (await tx.discountRedemption.deleteMany({ where: { id: row.id } })).count === 0) return;
  await tx.$executeRaw`UPDATE "Discount" SET "usageCount" = GREATEST(0, "usageCount" - 1) WHERE id = ${row.discountId}`;
}

/** The payment came after the use had been given back: the discount was granted, so it counts. */
export async function restoreRedemptionTx(tx: Tx, orderId: string): Promise<void> {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { storeId: true, customerId: true, customerEmail: true, discountCode: true, discountInPaise: true, discountRedemption: { select: { id: true } } } });
  if (!order?.discountCode || order.discountRedemption) return;
  const discount = await tx.discount.findUnique({ where: { storeId_code: { storeId: order.storeId, code: order.discountCode } }, select: { id: true } });
  if (!discount) return;
  await tx.discountRedemption.create({
    data: { storeId: order.storeId, discountId: discount.id, orderId, customerId: order.customerId, customerKey: order.customerEmail.trim().toLowerCase(), amountInPaise: order.discountInPaise },
  });
  await tx.discount.update({ where: { id: discount.id }, data: { usageCount: { increment: 1 } } });
}
