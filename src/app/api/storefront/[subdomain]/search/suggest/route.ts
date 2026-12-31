import { NextResponse } from "next/server";
import { suggest } from "@/lib/catalog/listing-data";
import { allowAttempt } from "@/lib/client-limit";
import { getStoreByParam } from "@/lib/store-resolution";
import { storefrontPath } from "@/lib/storefront-url";
import { isPreviewParam } from "@/lib/preview";
import { storeStatusResponse } from "@/lib/storefront-gate";

export const dynamic = "force-dynamic";

/** Public address: /api/search/suggest?q= on the store's own host. */
export async function GET(request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store || (!isPreviewParam(subdomain) && storeStatusResponse(store))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Without its counter store a login must stop, but a search that only reads may go on.
  const allowed = await allowAttempt("search-suggest", { limit: 60, windowSeconds: 60 }).catch(() => true);
  if (!allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const found = await suggest(store.id, subdomain, new URL(request.url).searchParams.get("q") ?? "");
  return NextResponse.json(
    { products: found.products, groups: found.groups.map((g) => ({ name: g.name, href: storefrontPath(subdomain, `/${g.kind === "category" ? "category" : "collections"}/${g.slug}`) })) },
    { headers: { "Cache-Control": "private, max-age=30" } }
  );
}
