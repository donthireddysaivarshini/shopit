import { NextResponse } from "next/server";
import { countBadSignature } from "@/lib/bad-signatures";
import { getRazorpayWebhookSecret, verifyRazorpaySignature } from "@/lib/billing/provider";
import { receiveBillingEvent } from "@/lib/billing/webhook";

const MAX_BYTES = 256 * 1024;

/** The signature covers the raw text. Messages Shopit does not use are answered with 200 too, or Razorpay would repeat them. */
export async function POST(request: Request) {
  const tooLarge = () => NextResponse.json({ error: "Too large" }, { status: 413 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return tooLarge();
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody) > MAX_BYTES) return tooLarge();
  const signature = request.headers.get("x-razorpay-signature");
  if (!verifyRazorpaySignature(rawBody, signature, getRazorpayWebhookSecret())) {
    await countBadSignature();
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Not JSON" }, { status: 400 });
  }
  // The same text has the same signature, so it can stand in for a missing event id.
  const result = await receiveBillingEvent(request.headers.get("x-razorpay-event-id") || `signature:${signature}`, body);
  if (result === "UNREADABLE") return NextResponse.json({ error: "Unknown form" }, { status: 400 });
  return NextResponse.json({ received: true, deduplicated: result === "KNOWN" });
}
