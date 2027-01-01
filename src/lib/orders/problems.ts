import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { ReturnedPieces } from "@/lib/orders/refund-lines";
import { termsOf } from "@/lib/orders/return-terms";
import { addOrderEventTx, lockOrderTx, ORDER_TX, OrderError, type Actor } from "@/lib/orders/service";
import { piecesSent } from "@/lib/orders/states";
import { readReturnSettings } from "@/lib/store-settings";

/**
 * Reports of damaged, faulty or wrong items (ADR-047). Possible in every store, also without returns. A
 * report is a question to the store: it never changes the order, the stock or the money by itself.
 */
export const PROBLEM_KINDS = { DAMAGED: "It arrived damaged", DEFECTIVE: "It does not work or has a fault", WRONG_ITEM: "It is not what I ordered" } as const;
export type ProblemKind = keyof typeof PROBLEM_KINDS;
export const RESOLUTIONS = { REPLACEMENT: "A replacement was sent", REFUND: "The money was sent back", REPAIR: "It was repaired", OTHER: "Solved in another way" } as const;
export type Resolution = keyof typeof RESOLUTIONS;
export const PROBLEM_STATUS: Record<string, string> = { OPEN: "the store will answer soon", ACCEPTED: "accepted, the store is working on it", REJECTED: "declined", RESOLVED: "solved" };

const DAY = 86_400_000;
const withParts = { items: { orderBy: { id: "asc" as const } }, shipments: { include: { items: true } }, problemReports: { include: { items: true } } } satisfies Prisma.OrderInclude;
type OrderParts = Prisma.OrderGetPayload<{ include: typeof withParts }>;
export type ReportableLine = { orderItemId: string; name: string; quantity: number; until: Date };
const nameOf = (i: { productNameSnapshot: string; variantLabelSnapshot: string | null }) => (i.variantLabelSnapshot ? `${i.productNameSnapshot} (${i.variantLabelSnapshot})` : i.productNameSnapshot);

/** Delivered pieces inside the days of the order that are not reported already. */
export function reportableLines(order: OrderParts, storeSettings: unknown, now = new Date()): ReportableLine[] {
  if (!["DELIVERED", "RETURN_REQUESTED"].includes(order.status)) return [];
  const rules = readReturnSettings(storeSettings);
  const reported = order.problemReports.filter((r) => r.status !== "REJECTED").flatMap((r) => r.items);
  return order.items.flatMap((item) => {
    const limit = termsOf(item, rules).problemDays * DAY;
    const open = order.shipments.filter((s) => s.status === "DELIVERED" && s.direction === "FORWARD" && s.deliveredAt && s.deliveredAt.getTime() + limit >= now.getTime() && s.items.some((i) => i.orderItemId === item.id));
    const used = reported.reduce((sum, i) => sum + (i.orderItemId === item.id ? i.quantity : 0), 0);
    const quantity = Math.min(piecesSent({ shipments: open }, item.id, "DELIVERED"), item.quantity - item.returnedQuantity - used);
    return quantity > 0 ? [{ orderItemId: item.id, name: nameOf(item), quantity, until: new Date(Math.min(...open.map((s) => s.deliveredAt!.getTime() + limit))) }] : [];
  });
}
export async function loadReportable(storeId: string, orderId: string, storeSettings: unknown): Promise<ReportableLine[]> {
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, include: withParts });
  return order ? reportableLines(order, storeSettings) : [];
}

export async function reportProblem(input: { storeId: string; storeSettings: unknown; orderId: string; items: ReturnedPieces; kind: ProblemKind; note: string | null; photoIds: string[]; actor: Actor }): Promise<string> {
  const { storeId, orderId, items, kind } = input;
  return prisma.$transaction(async (tx) => {
    await lockOrderTx(tx, storeId, orderId);
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: withParts });
    const lines = reportableLines(order, input.storeSettings);
    if (lines.length === 0) throw new OrderError("Nothing in this order can be reported now. Please contact the store.");
    if (items.length === 0 || new Set(items.map((i) => i.orderItemId)).size !== items.length || items.some((i) => i.quantity < 1 || i.quantity > (lines.find((l) => l.orderItemId === i.orderItemId)?.quantity ?? 0))) throw new OrderError("Choose the items the report is about.");
    const photos = await tx.mediaAsset.findMany({ where: { id: { in: input.photoIds }, storeId, folder: "returns", uploadedByUserId: null }, select: { id: true } });
    if (photos.length !== new Set(input.photoIds).size) throw new OrderError("A photo could not be found. Please add it again.");
    if (photos.length === 0) throw new OrderError("Please add a photo, so that the store can see the problem.");
    const report = await tx.problemReport.create({ data: { storeId, orderId, customerId: order.customerId, kind, note: input.note, photos: photos.map((p) => p.id), items: { create: items.map(({ orderItemId, quantity }) => ({ orderItemId, quantity })) } } });
    await addOrderEventTx(tx, order, { type: "PROBLEM_REPORTED", message: `Problem reported: ${PROBLEM_KINDS[kind].toLowerCase()}.`, actor: input.actor, visible: true, metadata: { problemReportId: report.id } });
    return report.id;
  }, ORDER_TX);
}

export const problemAnswer = z.discriminatedUnion("to", [
  z.object({ to: z.literal("ACCEPTED"), note: z.string().trim().max(500).default("") }),
  z.object({ to: z.literal("REJECTED"), note: z.string().trim().min(3, "Write the reason. The customer reads it.").max(500) }),
  z.object({ to: z.literal("RESOLVED"), note: z.string().trim().max(500).default(""), resolution: z.enum(["REPLACEMENT", "REFUND", "REPAIR", "OTHER"], "Choose how it was solved.") }),
]);

/** OPEN → ACCEPTED or REJECTED, ACCEPTED → RESOLVED or REJECTED. */
export async function answerProblem(input: { storeId: string; reportId: string; answer: z.infer<typeof problemAnswer>; actor: Actor }): Promise<void> {
  const { storeId, reportId, answer, actor } = input;
  const found = await prisma.problemReport.findFirst({ where: { id: reportId, storeId }, select: { orderId: true } });
  if (!found) throw new OrderError("Report not found.");
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, found.orderId);
    const report = await tx.problemReport.findUniqueOrThrow({ where: { id: reportId } });
    const possible = report.status === "OPEN" ? ["ACCEPTED", "REJECTED"] : report.status === "ACCEPTED" ? ["RESOLVED", "REJECTED"] : [];
    if (!possible.includes(answer.to)) throw new OrderError("This report was answered already. Please reload the page.");
    const resolution = answer.to === "RESOLVED" ? answer.resolution : null;
    // "The money was sent back" is a fact about money, so there has to be a refund.
    if (resolution === "REFUND" && !(await tx.refund.count({ where: { storeId, orderId: order.id, status: { in: ["PENDING", "PROCESSED"] }, createdAt: { gte: report.createdAt } } }))) {
      throw new OrderError("There is no refund in this order yet. Open the order, use Refund, and then finish the report.");
    }
    await tx.problemReport.update({ where: { id: reportId }, data: { status: answer.to, resolution, merchantNote: answer.note || report.merchantNote, handledByUserId: actor.userId ?? null, ...(answer.to === "ACCEPTED" ? {} : { resolvedAt: new Date() }) } });
    const words = answer.to === "ACCEPTED" ? "The store accepted your report." : answer.to === "REJECTED" ? "The store declined your report." : `Your report is solved. ${RESOLUTIONS[resolution!]}.`;
    await addOrderEventTx(tx, order, { type: "PROBLEM_ANSWERED", message: `${words}${answer.note ? ` ${answer.note}` : ""}`, actor, visible: true, metadata: { problemReportId: reportId, status: answer.to } });
  }, ORDER_TX);
}
