import { prisma } from "@/lib/db";
import { FEED_PROVIDER, feedSettingsSchema, feedXml } from "@/lib/feed/google";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin } from "@/lib/storefront-seo";

export const dynamic = "force-dynamic";

/** /feeds/google.xml on the store's own host. Off: 404. */
export async function GET(_request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const store = await getStoreByParam((await context.params).subdomain);
  const row = store?.status === "ACTIVE" ? await prisma.merchantIntegration.findUnique({ where: { storeId_provider: { storeId: store.id, provider: FEED_PROVIDER } } }) : null;
  if (!store || !row?.isEnabled) return new Response("Not found", { status: 404 });
  const source = feedXml({ id: store.id, name: store.name, origin: await getCanonicalOrigin(store) }, feedSettingsSchema.parse(row.settings));
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await source.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=3600" } });
}
