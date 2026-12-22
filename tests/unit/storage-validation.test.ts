import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectImageMime, MAX_IMAGE_BYTES, optimizeImageToWebp, validateImageBuffer } from "@/lib/storage";

describe("image validation & sharp optimization (Phase 2)", () => {
  it("detects valid image magic bytes and rejects disguised HTML/scripts", async () => {
    const pngBuf = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 147, g: 51, b: 234 } },
    })
      .png()
      .toBuffer();

    expect(detectImageMime(pngBuf)).toBe("image/png");
    expect(validateImageBuffer(pngBuf)).toEqual({ ok: true, mime: "image/png" });

    const htmlPolyglot = Buffer.from("<html><script>alert(1)</script></html>", "utf8");
    expect(detectImageMime(htmlPolyglot)).toBeNull();
    expect(validateImageBuffer(htmlPolyglot).ok).toBe(false);
  });

  it("rejects empty and oversized buffers", () => {
    expect(validateImageBuffer(Buffer.alloc(0)).ok).toBe(false);
    const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 1, 0xff);
    oversized[0] = 0xff;
    oversized[1] = 0xd8;
    oversized[2] = 0xff;
    expect(validateImageBuffer(oversized).ok).toBe(false);
  });

  it("converts uploaded images to stripped WebP buffers", async () => {
    const jpegBuf = await sharp({
      create: { width: 2000, height: 1000, channels: 3, background: { r: 20, g: 180, b: 90 } },
    })
      .jpeg()
      .toBuffer();

    const webp = await optimizeImageToWebp(jpegBuf);
    const meta = await sharp(webp).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(1600);
    expect(meta.exif).toBeUndefined();
  });
});
