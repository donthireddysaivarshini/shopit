import { NextResponse } from "next/server";
import { createImageAsset } from "@/lib/media";
import { MAX_IMAGE_BYTES, validateImageBuffer } from "@/lib/storage";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Saves one photo of a shopper. The caller has checked who sends it and how often. */
export async function takeShopperPhoto(request: Request, target: { storeId: string; folder: "returns" | "reviews"; alt: string }): Promise<NextResponse> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES + 10_000) return fail("The photo is too large.", 413);
  const file = await request.formData().then((data) => data.get("file")).catch(() => null);
  if (!(file instanceof File)) return fail("Choose a photo.", 400);
  if (file.size > MAX_IMAGE_BYTES) return fail(`The photo is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`, 413);
  const buffer = Buffer.from(await file.arrayBuffer());
  const check = validateImageBuffer(buffer);
  if (!check.ok) return fail(check.error, 400);
  try {
    const asset = await createImageAsset({ ...target, userId: null, buffer });
    return NextResponse.json({ mediaId: asset.id, url: asset.url }, { status: 201 });
  } catch (err) {
    console.error(`[${target.folder}] could not store a photo:`, err instanceof Error ? err.message : "unknown error");
    return fail("The photo could not be stored. Please try another one.", 400);
  }
}
