import { NextResponse } from "next/server";
import { getStoreByParam } from "@/lib/store-resolution";
import { getStoreShippingAdapter } from "@/lib/shipping/registry";

export async function GET(
  request: Request,
  context: { params: Promise<{ subdomain: string }> }
) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store) {
    return NextResponse.json({ error: "Store not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const code = (url.searchParams.get("code") ?? "").trim();
  const adapter = await getStoreShippingAdapter(store.id);
  const result = await adapter.checkServiceability(code);
  return NextResponse.json(result);
}
