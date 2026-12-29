import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { detectVideoMime, MAX_IMAGE_BYTES, maxVideoBytes, validateImageBuffer } from "@/lib/storage";
import { createImageAsset, createVideoAsset, isMediaFolder } from "@/lib/media";
import { hasStorePermission, type StoreRoleType } from "@/lib/rbac";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = await checkRateLimit({
    key: `upload:${session.user.id}`,
    limit: 30,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many uploads. Please wait a minute." }, { status: 429 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data." }, { status: 400 });
  }

  const storeId = String(formData.get("storeId") ?? "").trim();
  const file = formData.get("file");
  const folder = String(formData.get("folder") ?? "general");
  const alt = String(formData.get("alt") ?? "").trim();

  if (!storeId) {
    return NextResponse.json({ error: "storeId is required." }, { status: 400 });
  }
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file is required." }, { status: 400 });
  }
  if (!isMediaFolder(folder) || alt.length > 200) {
    return NextResponse.json({ error: "The folder or the description is not valid." }, { status: 400 });
  }
  const wantsVideo = file.type.startsWith("video/");
  const limit = wantsVideo ? maxVideoBytes() : MAX_IMAGE_BYTES;
  if (file.size > limit) {
    return NextResponse.json({ error: `File exceeds the ${limit / 1024 / 1024} MB limit.` }, { status: 413 });
  }

  const member = await prisma.storeMember.findUnique({
    where: { storeId_userId: { storeId, userId: session.user.id } },
    select: { role: true, isActive: true },
  });
  if (!member || !member.isActive) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const role = member.role as StoreRoleType;
  if (!hasStorePermission(role, "CATALOG_WRITE") && !hasStorePermission(role, "THEME_WRITE")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (wantsVideo) {
    const mime = detectVideoMime(buffer);
    if (!mime) return NextResponse.json({ error: "Only MP4 and WebM videos are supported. On an iPhone choose \"Most Compatible\" in the camera settings." }, { status: 400 });
    try {
      const asset = await createVideoAsset({ storeId, userId: session.user.id, buffer, mime, folder, alt });
      return NextResponse.json({ mediaId: asset.id, url: asset.url, mimeType: asset.mimeType, alt: asset.alt }, { status: 201 });
    } catch (err) {
      console.error("[uploads] could not store a video:", err instanceof Error ? err.message : "unknown error");
      return NextResponse.json({ error: "The video could not be stored. Please try again." }, { status: 503 });
    }
  }
  const check = validateImageBuffer(buffer);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  try {
    const asset = await createImageAsset({ storeId, userId: session.user.id, buffer, folder, alt });
    return NextResponse.json(
      { mediaId: asset.id, url: asset.url, width: asset.width, height: asset.height, mimeType: asset.mimeType, alt: asset.alt },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.startsWith("This image cannot be read")) return NextResponse.json({ error: message }, { status: 400 });
    console.error("[uploads] could not store an image:", message);
    return NextResponse.json({ error: "The image could not be stored. Please try again." }, { status: 503 });
  }
}
