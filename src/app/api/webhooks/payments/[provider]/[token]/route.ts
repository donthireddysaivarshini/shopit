import { NextResponse } from "next/server";
import { countBadSignature } from "@/lib/bad-signatures";
import { prisma } from "@/lib/db";
import { loadGateway } from "@/lib/payments/attempts";
import { processWebhookSoon, saveWebhookEvent } from "@/lib/payments/webhooks";

const PROVIDERS = new Set(["razorpay", "phonepe", "mock"]);
const MAX_BYTES = 256 * 1024;

/** Checks the signature on the raw text, saves the event once and answers; the work is done later (§8.1). */
export async function POST(request: Request, context: { params: Promise<{ provider: string; token: string }> }) {
  const { provider: slug, token } = await context.params;
  const provider = slug.toUpperCase();
  const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!PROVIDERS.has(slug)) return missing();
  // The random part of the address names the connection. Addresses with the store id were given out before.
  const row = (await prisma.merchantIntegration.findUnique({ where: { webhookToken: token } })) ?? (await prisma.merchantIntegration.findUnique({ where: { storeId_provider: { storeId: token, provider } } }));
  const gateway = row?.provider === provider ? await loadGateway(row.storeId, provider).catch(() => null) : null;
  if (!row || !gateway) return missing();

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody) > MAX_BYTES) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const event = await gateway.adapter.verifyWebhook({ rawBody, headers: request.headers, webhookSecret: gateway.webhookSecret });
  if (!event) {
    await countBadSignature();
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  await prisma.merchantIntegration.update({ where: { id: row.id }, data: { lastWebhookAt: new Date() } });
  const logId = await saveWebhookEvent(row.storeId, provider, event);
  if (logId) await processWebhookSoon(logId).catch((err) => console.error(`[payments] webhook ${logId}:`, err instanceof Error ? err.message : "unknown error"));
  return NextResponse.json({ received: true, deduplicated: logId === null });
}
