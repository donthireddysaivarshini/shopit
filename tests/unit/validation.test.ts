import { describe, expect, it } from "vitest";
import { isSafeHttpUrl, parseIntegerInRange, safeHttpUrlSchema } from "@/lib/validation";
import { themeSchema } from "@/lib/theme";

describe("validation helpers (Phase 1)", () => {
  it("accepts only http and https URLs", () => {
    expect(isSafeHttpUrl("https://cdn.example.com/photo.jpg")).toBe(true);
    expect(isSafeHttpUrl("http://localhost:3000/img.png")).toBe(true);

    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeHttpUrl("ftp://example.com/a.jpg")).toBe(false);
    expect(isSafeHttpUrl("not a url")).toBe(false);

    expect(safeHttpUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(safeHttpUrlSchema.safeParse("https://example.com/logo.png").success).toBe(true);
  });

  it("rejects unsafe logoUrl in themeSchema", () => {
    const bad = themeSchema.safeParse({
      primaryColor: "#16a34a",
      secondaryColor: "#111827",
      logoUrl: "javascript:alert(1)",
      heroHeadline: "Hello",
      heroSubtext: "World",
    });
    expect(bad.success).toBe(false);

    const emptyLogo = themeSchema.safeParse({
      primaryColor: "#16a34a",
      secondaryColor: "#111827",
      logoUrl: "",
      heroHeadline: "Hello",
      heroSubtext: "World",
    });
    expect(emptyLogo.success).toBe(true);
  });

  it("validates integer ranges strictly", () => {
    expect(parseIntegerInRange("3", 1, 99)).toBe(3);
    expect(parseIntegerInRange(0, 0, 99)).toBe(0);
    expect(parseIntegerInRange("1.5", 1, 99)).toBeNull();
    expect(parseIntegerInRange("-1", 1, 99)).toBeNull();
    expect(parseIntegerInRange("1000", 1, 99)).toBeNull();
    expect(parseIntegerInRange(Infinity, 1, 99)).toBeNull();
  });
});
