import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireStorePermission } from "@/lib/dal";

export const dynamic = "force-dynamic";

function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

export async function GET(
  request: Request,
  context: { params: Promise<{ storeId: string }> }
) {
  const { storeId } = await context.params;
  const { store } = await requireStorePermission(storeId, "ORDERS_READ");

  const url = new URL(request.url);
  const awb = (url.searchParams.get("awb") ?? "").trim();
  if (!awb) return NextResponse.json({ error: "Missing awb" }, { status: 400 });

  const shipment = await prisma.shipment.findFirst({
    where: { storeId, awbNumber: awb },
    include: { order: { include: { items: true } } },
  });
  if (!shipment) return NextResponse.json({ error: "Shipment not found" }, { status: 404 });

  const addr = (shipment.order.shippingAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Shipping Label ${escapeHtml(shipment.awbNumber)}</title></head>
<body style="font-family:sans-serif;padding:24px;max-width:480px;margin:0 auto;border:2px solid #111">
  <h2 style="margin:0 0 8px">${escapeHtml(store.name)}</h2>
  <p style="margin:0 0 12px;font-size:13px">Courier: <strong>${escapeHtml(shipment.courierName)}</strong> | AWB: <strong>${escapeHtml(shipment.awbNumber)}</strong></p>
  <hr/>
  <p style="font-size:13px"><strong>Ship To:</strong><br/>${escapeHtml(shipment.order.customerName)}<br/>${escapeHtml(addr.addressLine ?? "")}<br/>${escapeHtml(addr.city ?? "")} - ${escapeHtml(addr.pincode ?? "")}<br/>Ph: ${escapeHtml(shipment.order.customerPhone)}</p>
  <hr/>
  <p style="font-size:13px"><strong>Order:</strong> ${escapeHtml(shipment.order.orderNumber)} (${escapeHtml(shipment.order.paymentMethod)})</p>
  ${shipment.codAmountInPaise > 0 ? `<p style="font-size:16px;font-weight:bold">COLLECT COD: INR ${(shipment.codAmountInPaise / 100).toFixed(2)}</p>` : "<p><strong>PREPAID</strong></p>"}
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
