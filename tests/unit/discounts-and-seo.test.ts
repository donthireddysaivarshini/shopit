import { describe, expect, it } from "vitest";
import { buildProductFeedXml, buildSitemapXml, escapeXml, safeJsonLd } from "@/lib/seo";

describe("Phase 15 Discounts v2 & SEO Feeds (Unit)", () => {
  it("escapes XML and builds valid sitemap and Google/Meta product feed", () => {
    expect(escapeXml(`Coffee & "Tea" <2026>`)).toBe("Coffee &amp; &quot;Tea&quot; &lt;2026&gt;");
    const sitemap = buildSitemapXml([{ loc: "https://demo.shopit.app", lastmod: new Date("2026-12-23T00:00:00Z") }]);
    expect(sitemap).toContain("<urlset");
    expect(sitemap).toContain("<loc>https://demo.shopit.app</loc>");

    const feed = buildProductFeedXml({
      storeName: "Demo & Co",
      storeUrl: "https://demo.shopit.app",
      products: [
        {
          id: "p1",
          name: "Arabica <Reserve>",
          description: "Rich roast",
          slug: "arabica-reserve",
          priceInPaise: 49900,
          images: ["https://cdn.test/a.jpg"],
          inStock: true,
        },
      ],
    });
    expect(feed).toContain("<g:price>499.00 INR</g:price>");
    expect(feed).toContain("Arabica &lt;Reserve&gt;");
  });

  it("escapes <, >, and & inside JSON-LD to prevent script breakout (Part A S0)", () => {
    const out = safeJsonLd({ name: `Saree </script><script>alert("xss")</script> & Silk` });
    expect(out).not.toContain("</script>");
    expect(out).toContain("\\u003c/script\\u003e");
    expect(JSON.parse(out)).toEqual({ name: `Saree </script><script>alert("xss")</script> & Silk` });
  });
});
