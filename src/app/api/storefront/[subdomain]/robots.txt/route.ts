import { NextResponse } from "next/server";
import { getStoreByParam } from "@/lib/store-resolution";
import { getStorefrontUrl } from "@/lib/storefront-url";

export async function GET(
  _request: Request,
  context: { params: Promise<{ subdomain: string }> }
) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store || store.status !== "ACTIVE") {
    return new NextResponse("Not found", { status: 404 });
  }

  const baseUrl = getStorefrontUrl(store.subdomain);
  const body = `User-agent: *\nAllow: /\nDisallow: /cart\nDisallow: /checkout\nDisallow: /account\nSitemap: ${baseUrl}/sitemap.xml\n`;
  return new NextResponse(body, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
