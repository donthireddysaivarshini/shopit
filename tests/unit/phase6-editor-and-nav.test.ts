import { afterEach, describe, expect, it, vi } from "vitest";
import { signPreviewToken, verifyPreviewToken } from "@/templates/core/preview-token";
import {
  buildMenuTree,
  detectDraftConflict,
  reorderSections,
  toggleSectionEnabled,
} from "@/templates/core/editor-state";
import type { SectionInstance } from "@/templates/core/types";

describe("Phase 6: Theme editor preview tokens, concurrency & menu tree", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("signs and verifies store-scoped preview tokens and rejects tamper/cross-store/expiry", () => {
    vi.stubEnv("NEXTAUTH_SECRET", "test-preview-signing-secret-123456");
    const token = signPreviewToken({ storeId: "store_a", revision: 4, ttlSeconds: 300, nowSeconds: 1000 });

    const valid = verifyPreviewToken(token, "store_a", 1100);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.payload.revision).toBe(4);
    }

    expect(verifyPreviewToken(token, "store_b", 1100).ok).toBe(false);
    expect(verifyPreviewToken(token, "store_a", 1400).ok).toBe(false);
    expect(verifyPreviewToken(`${token}x`, "store_a", 1100).ok).toBe(false);
  });

  it("reorders and toggles sections immutably and detects two-editor revision conflicts", () => {
    const sections: SectionInstance[] = [
      { id: "a", type: "hero-banner", enabled: true, settings: {} },
      { id: "b", type: "category-strip", enabled: true, settings: {} },
      { id: "c", type: "product-grid", enabled: true, settings: {} },
    ];

    expect(reorderSections(sections, 2, 0).map((s) => s.id)).toEqual(["c", "a", "b"]);
    expect(sections.map((s) => s.id)).toEqual(["a", "b", "c"]); // immutable

    expect(toggleSectionEnabled(sections, "b", false).find((s) => s.id === "b")?.enabled).toBe(false);
    expect(detectDraftConflict(3, 3)).toEqual({ hasConflict: false, nextRevision: 4 });
    expect(detectDraftConflict(2, 3)).toEqual({ hasConflict: true, nextRevision: 3 });
  });

  it("builds sorted nested menu trees while preventing cycles", () => {
    const tree = buildMenuTree([
      { id: "2", parentId: null, label: "Bottoms", url: "/bottoms", sortOrder: 2 },
      { id: "1", parentId: null, label: "Tops", url: "/tops", sortOrder: 1 },
      { id: "1a", parentId: "1", label: "Kurtas", url: "/kurtas", sortOrder: 0 },
      { id: "cyc-a", parentId: "cyc-b", label: "Loop A", url: "/a", sortOrder: 0 },
      { id: "cyc-b", parentId: "cyc-a", label: "Loop B", url: "/b", sortOrder: 1 },
    ]);

    expect(tree.map((n) => n.id)).toEqual(["1", "2"]);
    expect(tree[0].children.map((n) => n.id)).toEqual(["1a"]);
  });
});
