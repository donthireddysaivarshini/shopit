export type StoreHttpStatusInput = {
  storeName: string;
  status: string;
  maintenanceMode: boolean;
  maintenanceMessage?: string | null;
  subscriptionEntitled: boolean;
};

function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function statusPage(status: 404 | 503, title: string, text: string, retryAfter?: number): Response {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fafafa;color:#171717;font-family:system-ui,sans-serif}
main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.4rem;margin:0 0 .75rem}p{margin:0;line-height:1.5;color:#525252}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
  });
}

export function storeNotFoundResponse(): Response {
  return statusPage(404, "This store is not available", "Please check the address and try again.");
}

/**
 * Real HTTP answers for stores that cannot be shown to the public (SF-GEN-05, AC-HOST-04):
 * 404 for anything that is not live (draft, suspended), 503 with Retry-After for maintenance
 * and unpaid stores, null when the storefront may render. Members use the dashboard preview.
 */
export function buildStorefrontStatusResponse(input: StoreHttpStatusInput): Response | null {
  if (input.status.toUpperCase() !== "ACTIVE") return storeNotFoundResponse();

  if (input.maintenanceMode) {
    return statusPage(
      503,
      `${input.storeName} will be right back`,
      input.maintenanceMessage?.trim() || "We are updating our store. Please check back shortly.",
      300
    );
  }

  if (!input.subscriptionEntitled) {
    return statusPage(503, `${input.storeName} is temporarily closed`, "Please come back later.", 3600);
  }

  return null;
}
