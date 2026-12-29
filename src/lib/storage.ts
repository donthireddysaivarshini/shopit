import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import sharp, { type Metadata, type Sharp } from "sharp";
import { IMAGE_WIDTHS } from "@/lib/image-sizes";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
/** A small file can unpack into a huge picture; this stops it before it fills the memory. */
const MAX_PIXELS = 60_000_000;

export type ImageMime = "image/jpeg" | "image/png" | "image/webp" | "image/avif";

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
  // AVIF: an ISO media file whose brand is avif or avis
  if (buf.subarray(4, 8).toString("ascii") === "ftyp" && ["avif", "avis"].includes(buf.subarray(8, 12).toString("ascii"))) {
    return "image/avif";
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
    return { ok: false, error: "Only JPEG, PNG, WebP and AVIF images are supported." };
  }
  return { ok: true, mime };
}

export const VIDEO_FILES = { "video/mp4": "video.mp4", "video/webm": "video.webm" } as const;
export type VideoMime = keyof typeof VIDEO_FILES;
/** MAX_VIDEO_MB in the environment; 30 MB is about a minute of a phone video made for the web. */
export const maxVideoBytes = () => Math.min(200, Math.max(1, Number(process.env.MAX_VIDEO_MB) || 30)) * 1024 * 1024;

/** Looks at the file itself, as for photos. Phone videos in "QuickTime" format do not play everywhere. */
export function detectVideoMime(buf: Buffer): VideoMime | null {
  if (buf.length < 12) return null;
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return "video/webm";
  const brand = buf.subarray(8, 12).toString("ascii");
  return buf.subarray(4, 8).toString("ascii") === "ftyp" && !["qt  ", "avif", "avis", "heic", "heix", "mif1", "msf1"].includes(brand) ? "video/mp4" : null;
}

/** Phones write the place of the recording into the file. The box is marked as empty, sizes stay the same. */
export function removeVideoPlace(buf: Buffer): Buffer {
  const clean = Buffer.from(buf);
  for (const marker of [Buffer.from([0xa9, 0x78, 0x79, 0x7a]), Buffer.from("loci")]) {
    for (let at = clean.indexOf(marker); at !== -1; at = clean.indexOf(marker, at + 4)) clean.write("free", at, "ascii");
  }
  // "+12.9716+077.5946/", as iPhones also store it in a list of values.
  const text = clean.toString("latin1");
  for (const found of text.matchAll(/[+-]\d{2}\.\d{3,}[+-]\d{3}\.\d{3,}/g)) clean.fill("0", found.index, found.index + found[0].length, "ascii");
  return clean;
}

export type DerivedImage = {
  width: number;
  height: number;
  blurDataUrl: string;
  /** Smallest first. The last one is the full picture. */
  files: { name: string; body: Buffer }[];
};

/**
 * Turns an upload into WebP files of the standard widths. Re-encoding also removes hidden data such
 * as the place where the photo was taken, which is why the original file is not kept.
 */
export async function deriveImageSizes(buf: Buffer): Promise<DerivedImage> {
  let source: Sharp;
  let meta: Metadata;
  try {
    source = sharp(buf, { limitInputPixels: MAX_PIXELS }).rotate();
    meta = await sharp(buf, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new Error("This image cannot be read. It may be damaged or too large.");
  }
  const sideways = (meta.orientation ?? 1) >= 5;
  const fullWidth = (sideways ? meta.height : meta.width) ?? 0;
  const fullHeight = (sideways ? meta.width : meta.height) ?? 0;
  if (!fullWidth || !fullHeight) throw new Error("This image cannot be read. It may be damaged.");

  const enough = IMAGE_WIDTHS.findIndex((w) => w >= fullWidth);
  const widths = enough === -1 ? [...IMAGE_WIDTHS] : IMAGE_WIDTHS.slice(0, enough + 1);
  try {
    const [blur, ...bodies] = await Promise.all([
      source.clone().resize({ width: 16 }).webp({ quality: 40 }).toBuffer(),
      ...widths.map((width) => source.clone().resize({ width, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer()),
    ]);
    const width = Math.min(fullWidth, widths[widths.length - 1]);
    return {
      width,
      height: Math.max(1, Math.round((fullHeight * width) / fullWidth)),
      blurDataUrl: `data:image/webp;base64,${blur.toString("base64")}`,
      files: bodies.map((body, i) => ({ name: `${widths[i]}.webp`, body })),
    };
  } catch {
    throw new Error("This image cannot be read. It may be damaged or too large.");
  }
}

function getS3Config() {
  const bucket = process.env.B2_BUCKET?.trim();
  const endpoint = process.env.B2_ENDPOINT?.trim();
  const region = process.env.B2_REGION?.trim() || "us-west-004";
  const accessKeyId = process.env.B2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.B2_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;
  const base = process.env.CDN_BASE_URL?.trim() || `${endpoint.replace(/\/$/, "")}/${bucket}`;
  const client = new S3Client({ region, endpoint, credentials: { accessKeyId, secretAccessKey } });
  return { bucket, client, base: base.replace(/\/$/, "") };
}

/** Development only: files go to public/uploads. */
function localFolder(storageKey: string): string {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Object storage (B2_BUCKET / B2_ENDPOINT) must be configured in production.");
  }
  if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)+$/.test(storageKey)) throw new Error("Invalid storage key.");
  return path.join(process.cwd(), "public", "uploads", ...storageKey.split("/"));
}

/** Stores the files under one folder and returns the public address of that folder. */
export async function storeFiles(storageKey: string, files: { name: string; body: Buffer }[], contentType = "image/webp"): Promise<string> {
  const s3 = getS3Config();
  if (s3) {
    await Promise.all(
      files.map((file) =>
        s3.client.send(
          new PutObjectCommand({
            Bucket: s3.bucket,
            Key: `${storageKey}/${file.name}`,
            Body: file.body,
            ContentType: contentType,
            CacheControl: "public, max-age=31536000, immutable",
          })
        )
      )
    );
    return `${s3.base}/${storageKey}`;
  }
  const folder = localFolder(storageKey);
  await mkdir(folder, { recursive: true });
  await Promise.all(files.map((file) => writeFile(path.join(folder, file.name), file.body)));
  return `/uploads/${storageKey}`;
}

export async function deleteStoredImage(storageKey: string): Promise<void> {
  const s3 = getS3Config();
  if (s3) {
    const names = [...IMAGE_WIDTHS.map((w) => `${w}.webp`), ...Object.values(VIDEO_FILES)];
    await Promise.all(names.map((name) => s3.client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: `${storageKey}/${name}` }))));
    return;
  }
  await rm(localFolder(storageKey), { recursive: true, force: true });
}
