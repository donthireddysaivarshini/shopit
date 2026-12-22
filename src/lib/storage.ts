import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ImageMime = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/**
 * Verifies actual file magic bytes rather than trusting browser-supplied Content-Type.
 */
export function detectImageMime(buf: Buffer): ImageMime | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // GIF: GIF87a or GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return "image/gif";
  }
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }

  return null;
}

export function validateImageBuffer(buf: Buffer, maxBytes = MAX_IMAGE_BYTES): { ok: true; mime: ImageMime } | { ok: false; error: string } {
  if (buf.length === 0) {
    return { ok: false, error: "File is empty." };
  }
  if (buf.length > maxBytes) {
    return { ok: false, error: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.` };
  }
  const mime = detectImageMime(buf);
  if (!mime) {
    return { ok: false, error: "Only JPEG, PNG, WebP, and GIF images are supported." };
  }
  return { ok: true, mime };
}

/**
 * Normalizes orientation, resizes oversized uploads, converts to WebP, and strips EXIF metadata.
 */
export async function optimizeImageToWebp(buf: Buffer): Promise<Buffer> {
  return sharp(buf)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

export type UploadResult = {
  key: string;
  url: string;
  sizeBytes: number;
  contentType: "image/webp";
};

function getS3Config() {
  const bucket = process.env.B2_BUCKET?.trim();
  const endpoint = process.env.B2_ENDPOINT?.trim();
  const region = process.env.B2_REGION?.trim() || "us-west-004";
  const accessKeyId = process.env.B2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.B2_SECRET_ACCESS_KEY?.trim();
  const cdnBaseUrl = process.env.CDN_BASE_URL?.trim();

  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return { bucket, endpoint, region, accessKeyId, secretAccessKey, cdnBaseUrl };
}

export async function uploadOptimizedStoreImage(storeId: string, rawBuffer: Buffer): Promise<UploadResult> {
  const validation = validateImageBuffer(rawBuffer);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const webpBuffer = await optimizeImageToWebp(rawBuffer);
  const safeStoreId = storeId.replace(/[^a-zA-Z0-9_-]/g, "");
  const key = `stores/${safeStoreId}/${randomUUID()}.webp`;

  const s3Cfg = getS3Config();
  if (s3Cfg) {
    const client = new S3Client({
      region: s3Cfg.region,
      endpoint: s3Cfg.endpoint,
      credentials: {
        accessKeyId: s3Cfg.accessKeyId,
        secretAccessKey: s3Cfg.secretAccessKey,
      },
    });

    await client.send(
      new PutObjectCommand({
        Bucket: s3Cfg.bucket,
        Key: key,
        Body: webpBuffer,
        ContentType: "image/webp",
        CacheControl: "public, max-age=31536000, immutable",
      })
    );

    const base = (s3Cfg.cdnBaseUrl || `${s3Cfg.endpoint.replace(/\/$/, "")}/${s3Cfg.bucket}`).replace(/\/$/, "");
    return { key, url: `${base}/${key}`, sizeBytes: webpBuffer.length, contentType: "image/webp" };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Object storage (B2_BUCKET / B2_ENDPOINT) must be configured in production.");
  }

  // Local dev fallback: write to public/uploads/
  const relativePath = path.join("uploads", safeStoreId, path.basename(key));
  const fullPath = path.join(process.cwd(), "public", relativePath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, webpBuffer);

  return {
    key,
    url: `/${relativePath.replace(/\\/g, "/")}`,
    sizeBytes: webpBuffer.length,
    contentType: "image/webp",
  };
}
