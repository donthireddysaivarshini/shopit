import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const shippingWebhookSchema = z.object({
  eventId: z.string().min(1).optional(),
  awbNumber: z.string().min(1),
  status: z.enum(["MANIFESTED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "RTO", "CANCELLED"]),
  location: z.string().optional(),
  message: z.string().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string; storeId: string }> }
) {
  const { provider, storeId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = shippingWebhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid shipping webhook payload" }, { status: 400 });
  }

  const { awbNumber, status, location, message } = parsed.data;
  const eventId = parsed.data.eventId ?? `${awbNumber}:${status}`;
  const providerSlug = provider.toLowerCase();

  const shipment = await prisma.shipment.findFirst({
    where: { storeId, awbNumber },
    include: { order: true },
  });
  if (!shipment) {
    return NextResponse.json({ error: "Shipment not found" }, { status: 404 });
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const existing = await tx.webhookEventLog.findUnique({
      where: { provider_storeId_eventId: { provider: providerSlug, storeId, eventId } },
    });
    if (existing?.status === "PROCESSED") {
      return { deduplicated: true };
    }

    await tx.webhookEventLog.upsert({
      where: { provider_storeId_eventId: { provider: providerSlug, storeId, eventId } },
      create: {
        provider: providerSlug,
        storeId,
        eventId,
        eventType: `shipment.${status.toLowerCase()}`,
        status: "PROCESSED",
        payload: body as object,
        processedAt: new Date(),
      },
      update: { status: "PROCESSED", processedAt: new Date() },
    });

    await tx.shipment.update({ where: { id: shipment.id }, data: { status } });
    await tx.shipmentEvent.create({
      data: {
        shipmentId: shipment.id,
        status,
        location,
        message: message || `Shipment status updated to ${status.replace(/_/g, " ")}.`,
      },
    });

    const nextOrderStatus =
      status === "DELIVERED"
        ? "DELIVERED"
        : status === "IN_TRANSIT" || status === "OUT_FOR_DELIVERY"
          ? "SHIPPED"
          : null;

    if (nextOrderStatus && shipment.order.status !== nextOrderStatus) {
      await tx.order.update({
        where: { id: shipment.orderId },
        data: { status: nextOrderStatus },
      });
      await tx.orderEvent.create({
        data: {
          orderId: shipment.orderId,
          storeId,
          type: "STATUS_CHANGED",
          fromStatus: shipment.order.status,
          toStatus: nextOrderStatus,
          message: `Courier update (${awbNumber}): ${nextOrderStatus}`,
        },
      });
    }

    return { deduplicated: false };
  });

  return NextResponse.json({ received: true, deduplicated: outcome.deduplicated });
}
