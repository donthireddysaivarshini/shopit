import { NextResponse } from "next/server";

export async function POST(
  _request: Request,
  _context: { params: Promise<{ provider: string; storeId: string }> }
) {
  void _request;
  void _context;
  return NextResponse.json(
    { error: "Shipping webhooks are disabled until Phase 11 authentication is enabled." },
    { status: 410 }
  );
}
