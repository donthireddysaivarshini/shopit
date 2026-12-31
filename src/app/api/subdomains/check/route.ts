import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isReservedSubdomain, slugify } from "@/lib/store-resolution";
import { getStoreRootDomain } from "@/lib/hosts";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("q") ?? "";
  const normalized = slugify(raw);

  if (normalized.length < 3) {
    return NextResponse.json({
      available: false,
      normalized,
      reason: "Subdomain must be at least 3 characters (letters, numbers, hyphens).",
    });
  }

  if (isReservedSubdomain(normalized)) {
    return NextResponse.json({
      available: false,
      normalized,
      reason: `"${normalized}" is reserved by Shopit.`,
    });
  }

  const existing = await prisma.store.findUnique({
    where: { subdomain: normalized },
    select: { id: true },
  });

  if (existing) {
    return NextResponse.json({
      available: false,
      normalized,
      reason: `${normalized}.${getStoreRootDomain()} is already taken.`,
    });
  }

  return NextResponse.json({ available: true, normalized, reason: null });
}
