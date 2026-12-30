import { NextResponse } from "next/server";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { createImageAsset } from "@/lib/media";
import { canAccessOrder } from "@/lib/order-access";
import { MAX_IMAGE_BYTES, validateImageBuffer } from "@/lib/storage";
import { getStoreByParam } from "@/lib/store-resolution";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** One photo for a return, from the shopper who may open this order (SF-RET-07). */
export async function POST(request: Request, context: { params: Promise<{ subdomain: string; orderId: string }> }) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  const order = store && (await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, select: { id: true, storeId: true, customerId: true, orderNumber: true } }));
  if (!store || !order || !(await canAccessOrder(order))) return fail("Not found", 404);
  if (!(await allowAttempt("return-photo", { limit: 20, windowSeconds: 3600 }, { key: order.id, limit: 20, windowSeconds: 86_400 }))) return fail(TOO_MANY, 429);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES + 10_000) return fail("The photo is too large.", 413);
  const file = await request.formData().then((data) => data.get("file")).catch(() => null);
  if (!(file instanceof File)) return fail("Choose a photo.", 400);
  if (file.size > MAX_IMAGE_BYTES) return fail(`The photo is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`, 413);
  const buffer = Buffer.from(await file.arrayBuffer());
  const check = validateImageBuffer(buffer);
  if (!check.ok) return fail(check.error, 400);
  try {
    const asset = await createImageAsset({ storeId: store.id, userId: null, buffer, folder: "returns", alt: `Photo for the return of order ${order.orderNumber}` });
    return NextResponse.json({ mediaId: asset.id, url: asset.url }, { status: 201 });
  } catch (err) {
    console.error("[returns] could not store a photo:", err instanceof Error ? err.message : "unknown error");
    return fail("The photo could not be stored. Please try another one.", 400);
  }
}
