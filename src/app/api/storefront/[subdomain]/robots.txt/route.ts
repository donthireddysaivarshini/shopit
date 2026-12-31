import { NextResponse } from "next/server";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin } from "@/lib/storefront-seo";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ subdomain: string }> }
) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store || store.status !== "ACTIVE") {
    return new NextResponse("Not found", { status: 404 });
  }

  const baseUrl = await getCanonicalOrigin(store);
  const hidden = ["/cart", "/checkout", "/account", "/wishlist", "/order", "/track", "/preview", "/api", "/search"];
  const body = `User-agent: *\nAllow: /\n${hidden.map((p) => `Disallow: ${p}\n`).join("")}Sitemap: ${baseUrl}/sitemap.xml\n`;
  return new NextResponse(body, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
