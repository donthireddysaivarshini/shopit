import { describe, expect, it } from "vitest";
import { buildSitemapXml, escapeXml, safeJsonLd } from "@/lib/seo";

describe("Phase 15 Discounts v2 & SEO Feeds (Unit)", () => {
  it("escapes XML and builds valid sitemap", () => {
    expect(escapeXml(`Coffee & "Tea" <2026>`)).toBe("Coffee &amp; &quot;Tea&quot; &lt;2026&gt;");
    const sitemap = buildSitemapXml([{ loc: "https://demo.shopit.app", lastmod: new Date("2026-12-23T00:00:00Z") }]);
    expect(sitemap).toContain("<urlset");
    expect(sitemap).toContain("<loc>https://demo.shopit.app</loc>");
  });

  it("escapes <, >, and & inside JSON-LD to prevent script breakout (Part A S0)", () => {
    const out = safeJsonLd({ name: `Saree </script><script>alert("xss")</script> & Silk` });
    expect(out).not.toContain("</script>");
    expect(out).toContain("\\u003c/script\\u003e");
    expect(JSON.parse(out)).toEqual({ name: `Saree </script><script>alert("xss")</script> & Silk` });
  });
});
