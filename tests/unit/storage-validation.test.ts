import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectImageMime, MAX_IMAGE_BYTES, deriveImageSizes, validateImageBuffer } from "@/lib/storage";
import { imageSrcSet, thumbnailUrl } from "@/lib/image-sizes";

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

  const photo = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: { r: 20, g: 180, b: 90 } } });

  it("accepts AVIF and refuses GIF", async () => {
    expect(detectImageMime(await photo(16, 16).avif().toBuffer())).toBe("image/avif");
    expect(validateImageBuffer(await photo(16, 16).gif().toBuffer()).ok).toBe(false);
  });

  it("stores a large photo in every size, without the place where it was taken", async () => {
    const jpeg = await photo(3000, 1500).withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "12/1 58/1 0/1" } }).jpeg().toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    const image = await deriveImageSizes(jpeg);
    expect(image.files.map((f) => f.name)).toEqual(["320.webp", "480.webp", "768.webp", "1080.webp", "1600.webp", "2400.webp"]);
    expect([image.width, image.height]).toEqual([2400, 1200]);
    expect(image.blurDataUrl.length).toBeLessThan(500);
    for (const file of image.files) {
      const meta = await sharp(file.body).metadata();
      expect([meta.format, `${meta.width}.webp`, meta.exif]).toEqual(["webp", file.name, undefined]);
    }
  });

  it("never enlarges a small photo and turns a sideways phone photo upright", async () => {
    const small = await deriveImageSizes(await photo(500, 400).withMetadata({ orientation: 6 }).jpeg().toBuffer());
    expect([small.width, small.height]).toEqual([400, 500]);
    expect(small.files.map((f) => f.name)).toEqual(["320.webp", "480.webp"]);
    expect((await sharp(small.files[1].body).metadata()).width).toBe(400);
  });

  it("explains a damaged photo in plain words", async () => {
    const broken = (await photo(400, 400).png().toBuffer()).subarray(0, 60);
    await expect(deriveImageSizes(broken)).rejects.toThrow(/cannot be read/);
  });

  it("lists the stored sizes for the browser and leaves outside photos alone", () => {
    const url = "https://cdn.example/stores/s1/media/abc-1/768.webp";
    expect(imageSrcSet(url)).toBe(
      ["320", "480", "768"].map((w) => `https://cdn.example/stores/s1/media/abc-1/${w}.webp ${w}w`).join(", ")
    );
    expect(thumbnailUrl(url)).toMatch(/\/320\.webp$/);
    expect(imageSrcSet("https://picsum.photos/800")).toBeUndefined();
    expect(thumbnailUrl("https://picsum.photos/800")).toBe("https://picsum.photos/800");
  });
});
