export function escapeXml(raw: string): string {
  return raw.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      case '"':
        return "&quot;";
      default:
        return c;
    }
  });
}

export function buildSitemapXml(urls: Array<{ loc: string; lastmod?: Date }>): string {
  const entries = urls
    .map(
      (u) =>
        `<url><loc>${escapeXml(u.loc)}</loc>${
          u.lastmod ? `<lastmod>${u.lastmod.toISOString().slice(0, 10)}</lastmod>` : ""
        }</url>`
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</urlset>`;
}

export function buildProductFeedXml(input: {
  storeName: string;
  storeUrl: string;
  products: Array<{
    id: string;
    name: string;
    description: string;
    slug: string;
    priceInPaise: number;
    images: string[];
    inventory: number;
    trackInventory: boolean;
  }>;
}): string {
  const items = input.products
    .map((p) => {
      const link = `${input.storeUrl}/products/${p.slug}`;
      const availability = !p.trackInventory || p.inventory > 0 ? "in stock" : "out of stock";
      const image = p.images[0] ?? "";
      return `<item>
  <g:id>${escapeXml(p.id)}</g:id>
  <g:title>${escapeXml(p.name)}</g:title>
  <g:description>${escapeXml(p.description.slice(0, 500))}</g:description>
  <g:link>${escapeXml(link)}</g:link>
  ${image ? `<g:image_link>${escapeXml(image)}</g:image_link>` : ""}
  <g:availability>${availability}</g:availability>
  <g:price>${(p.priceInPaise / 100).toFixed(2)} INR</g:price>
</item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
  <title>${escapeXml(input.storeName)}</title>
  <link>${escapeXml(input.storeUrl)}</link>
  ${items}
</channel>
</rss>`;
}

export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}
