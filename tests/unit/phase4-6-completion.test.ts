import { afterEach, describe, expect, it, vi } from "vitest";
import { validateThemeDocument } from "@/templates/core/registry";
import { themeTokensToCssVars } from "@/templates/core/css-vars";
import { buildMenuTree, detectDraftConflict } from "@/templates/core/editor-state";
import { signPreviewToken, verifyPreviewToken } from "@/templates/core/preview-token";
import { FASHION_DEFAULT_THEME_DOCUMENT } from "@/templates/fashion/preset";

describe("Phases 4–6: Theme XSS corpus, Fashion preset, editor conflicts & preview isolation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects javascript:/data: XSS hrefs and CSS injection in theme documents", () => {
    const xssHrefs = ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:msgbox(1)"];
    for (const href of xssHrefs) {
      const res = validateThemeDocument({
        ...FASHION_DEFAULT_THEME_DOCUMENT,
        sections: [{ id: "hero", type: "hero-banner", enabled: true, settings: { headline: "Test", ctaHref: href } }],
      });
      expect(res.ok, `href=${href}`).toBe(false);
    }

    expect(() =>
      themeTokensToCssVars({ ...FASHION_DEFAULT_THEME_DOCUMENT.tokens, accent: "#000000;background:url(x)" })
    ).toThrow(/Invalid theme tokens/i);
  });

  it("enforces two-editor conflict detection, cycle-safe menu trees, and cross-store preview denial", () => {
    vi.stubEnv("NEXTAUTH_SECRET", "phase46-preview-signing-secret-123456");

    expect(detectDraftConflict(5, 6)).toEqual({ hasConflict: true, nextRevision: 6 });
    expect(detectDraftConflict(6, 6)).toEqual({ hasConflict: false, nextRevision: 7 });

    const tree = buildMenuTree([
      { id: "a", parentId: "b", label: "A", url: "/a", sortOrder: 0 },
      { id: "b", parentId: "a", label: "B", url: "/b", sortOrder: 1 },
      { id: "root", parentId: null, label: "Shop", url: "/", sortOrder: 0 },
    ]);
    expect(tree.map((n) => n.id)).toEqual(["root"]);

    const tok = signPreviewToken({ storeId: "store_alpha", revision: 2, ttlSeconds: 120, nowSeconds: 1000 });
    expect(verifyPreviewToken(tok, "store_alpha", 1050).ok).toBe(true);
    expect(verifyPreviewToken(tok, "store_beta", 1050).ok).toBe(false);
  });
});
