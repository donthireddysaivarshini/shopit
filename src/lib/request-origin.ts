import { headers } from "next/headers";

export async function getOrigin(): Promise<string> {
  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const hostname = host.split(":")[0];
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");
  const protocol = isLocal ? "http" : "https";
  return `${protocol}://${host}`;
}

/**
 * Origin for server-to-server callbacks (PhonePe webhooks). Always the
 * stable root domain, never a per-request tenant subdomain — webhook routes
 * don't depend on Host for tenant resolution, and *.localhost subdomains
 * aren't reliably resolvable by Node's own DNS lookup (only by browsers).
 */
export function getWebhookOrigin(): string {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000";
  const hostname = rootDomain.split(":")[0];
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const protocol = isLocal ? "http" : "https";
  return `${protocol}://${rootDomain}`;
}
