import { NextResponse } from "next/server";
import { z } from "zod";
import { allowAttempt } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { isPreviewParam } from "@/lib/preview";
import { getStoreByParam } from "@/lib/store-resolution";
import { recordVisit } from "@/lib/visits";

const BOT = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse/i;
const bodySchema = z.object({ path: z.string().startsWith("/").max(300) });
const nothing = () => new NextResponse(null, { status: 204 });

/** Reached as /api/events on the store's own host. The browser only says which page it opened; the rest is looked up here. */
export async function POST(request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store || store.status !== "ACTIVE" || isPreviewParam(subdomain)) return NextResponse.json({ error: "Store not found" }, { status: 404 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  // Over the limit it is dropped in silence; the shopper has nothing to do with it.
  if (BOT.test(request.headers.get("user-agent") ?? "") || !(await allowAttempt("visit", { limit: 120, windowSeconds: 60 }))) return nothing();
  const { path } = parsed.data;
  const slug = path.match(/^\/products\/([a-z0-9-]+)$/)?.[1];
  const product = slug ? await prisma.product.findUnique({ where: { storeId_slug: { storeId: store.id, slug } }, select: { id: true } }) : null;
  await recordVisit(store.id, product ? "PRODUCT_VIEW" : path === "/checkout" ? "CHECKOUT_START" : "PAGE_VIEW", product?.id);
  return nothing();
}
