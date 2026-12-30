import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

const STATUS: Record<string, string> = { "email.delivered": "DELIVERED", "email.bounced": "BOUNCED", "email.complained": "COMPLAINED" };
const FIVE_MINUTES = 300;

/** Resend signs "id.time.body" with HMAC-SHA256 (Svix format); the secret starts with "whsec_". */
function isSigned(headers: Headers, body: string, secret: string): boolean {
  const [id, time, signatures] = ["svix-id", "svix-timestamp", "svix-signature"].map((h) => headers.get(h) ?? "");
  if (!id || !signatures || !(Math.abs(Date.now() / 1000 - Number(time)) <= FIVE_MINUTES)) return false;
  const expected = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${time}.${body}`).digest();
  return signatures.split(" ").some((entry) => {
    const given = Buffer.from(entry.replace(/^v1,/, ""), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** What happened to an email after the provider took it. */
export async function POST(request: Request, context: { params: Promise<{ provider: string }> }) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if ((await context.params).provider !== "resend" || !secret) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await request.text();
  if (body.length > 100_000 || !isSigned(request.headers, body, secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const event = JSON.parse(body) as { type?: string; data?: { email_id?: string } };
  const status = STATUS[event.type ?? ""];
  // "Delivered" can arrive after a complaint and must not hide it.
  if (status && event.data?.email_id) await prisma.notificationLog.updateMany({ where: { provider: "RESEND", providerMessageId: event.data.email_id, status: { in: status === "DELIVERED" ? ["SENT"] : ["SENT", "DELIVERED"] } }, data: { status } });
  return NextResponse.json({ received: true });
}
