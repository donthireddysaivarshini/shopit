import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { getQueue, isWorkerAlive, SHOPIT_QUEUES } from "@/lib/queues";
import { courierSecretContext } from "@/lib/shipping/registry";
import { syncShipment } from "@/lib/shipping/tracking";

const MAX_BYTES = 64 * 1024;
const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Couriers do not sign their messages, so a message is only a hint: it is checked for the key,
 * noted, and the courier itself is asked about the parcel. Nothing it says is believed (SH-04, 05).
 */
export async function POST(request: Request, context: { params: Promise<{ webhookToken: string }> }) {
  const { webhookToken } = await context.params;
  const row = await prisma.merchantIntegration.findUnique({ where: { webhookToken } });
  if (!row || row.category !== "SHIPPING" || !row.webhookSecretEnc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const secret = decryptSecret(row.webhookSecretEnc, courierSecretContext(row.storeId, row.provider));
  if (!timingSafeEqual(digest(request.headers.get("x-api-key") ?? ""), digest(secret))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BYTES) return NextResponse.json({ error: "Too large" }, { status: 413 });
  await prisma.merchantIntegration.update({ where: { id: row.id }, data: { lastWebhookAt: new Date() } });

  let awb = "";
  try {
    const body = JSON.parse(raw) as { awb?: unknown };
    awb = typeof body.awb === "string" || typeof body.awb === "number" ? String(body.awb).slice(0, 60) : "";
  } catch {
    // The test message on saving may be empty; it is answered with "received" too.
  }
  // Only ids are kept: the message holds the name and address of the customer.
  await prisma.webhookEventLog.createMany({ data: { storeId: row.storeId, provider: row.provider.toLowerCase(), eventId: digest(raw).toString("hex"), eventType: "courier.update", status: awb ? "PROCESSED" : "IGNORED", payload: { awb }, processedAt: new Date() }, skipDuplicates: true });
  const parcel = awb ? await prisma.shipment.findFirst({ where: { storeId: row.storeId, provider: row.provider, awbNumber: awb }, select: { id: true } }) : null;
  if (parcel) {
    // An answer within 5 seconds is expected. What is not finished by then is asked again every few hours.
    const work = async () => {
      const queue = (await isWorkerAlive()) ? getQueue<{ shipmentId: string }>(SHOPIT_QUEUES.MAINTENANCE) : null;
      if (queue) await queue.add("shipment.syncTracking", { shipmentId: parcel.id });
      else await syncShipment(parcel.id);
    };
    await Promise.race([work().catch((err: unknown) => console.error("[shipping] courier message:", err instanceof Error ? err.message : "unknown error")), new Promise((resolve) => setTimeout(resolve, 3_500).unref?.())]);
  }
  return NextResponse.json({ received: true });
}
