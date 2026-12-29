"use client";

import { useState } from "react";
import { MediaPicker, uploadPhoto, type LibraryPhoto } from "@/components/dashboard/media-picker";
import { MAX_PRODUCT_PHOTOS } from "@/lib/catalog/limits";
import { thumbnailUrl } from "@/lib/image-sizes";

export type ProductPhotoDraft = LibraryPhoto & { optionName?: string; optionValue?: string };

/** One video, shown after the photos. */
export function ProductVideo({ storeId, initial }: { storeId: string; initial: { mediaId: string; url: string } | null }) {
  const [video, setVideo] = useState(initial);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  return (
    <fieldset className="space-y-3 rounded-xl border border-neutral-200 p-4">
      <legend className="px-1 text-sm font-medium text-neutral-700">Video (optional)</legend>
      <input type="hidden" name="videoMediaId" value={video?.mediaId ?? ""} />
      {video && <video src={video.url} controls preload="metadata" className="max-h-64 rounded-lg" />}
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 font-semibold focus-within:ring-2 focus-within:ring-neutral-500">
          {state.busy ? "Uploading..." : video ? "Replace video" : "Upload video"}
          <input type="file" accept="video/mp4,video/webm" disabled={state.busy} className="sr-only" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setState({ busy: true, error: null });
            try {
              setVideo(await uploadPhoto(storeId, file, "products"));
              setState({ busy: false, error: null });
            } catch (err) {
              setState({ busy: false, error: err instanceof Error ? err.message : "The upload failed." });
            }
          }} />
        </label>
        {video && <button type="button" className="underline" onClick={() => setVideo(null)}>Take the video off this product</button>}
      </div>
      <p className="text-xs text-neutral-600">MP4 or WebM. Keep it short: shoppers watch it on their phones.</p>
      {state.error && <p role="alert" className="text-xs">{state.error}</p>}
    </fieldset>
  );
}

/** Photos of a product in order. The first is the main one; a photo can belong to one colour. */
export function ProductPhotos({
  storeId,
  library,
  photos,
  onChange,
  options,
}: {
  storeId: string;
  library: LibraryPhoto[];
  photos: ProductPhotoDraft[];
  onChange: (update: (prev: ProductPhotoDraft[]) => ProductPhotoDraft[]) => void;
  options: { name: string; values: string[] }[];
}) {
  const [dragged, setDragged] = useState<number | null>(null);

  function move(from: number, to: number) {
    if (to < 0 || to >= photos.length || from === to) return;
    onChange((prev) => {
      const next = [...prev];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  }
  const patch = (index: number, change: Partial<ProductPhotoDraft>) =>
    onChange((prev) => prev.map((p, i) => (i === index ? { ...p, ...change } : p)));

  return (
    <fieldset className="space-y-3 rounded-xl border border-neutral-200 p-4">
      <legend className="px-1 text-sm font-medium text-neutral-700">Photos ({photos.length} of {MAX_PRODUCT_PHOTOS})</legend>
      <MediaPicker
        storeId={storeId}
        library={library.filter((l) => !photos.some((p) => p.mediaId === l.mediaId))}
        folder="products"
        max={MAX_PRODUCT_PHOTOS - photos.length}
        onPick={(picked) => onChange((prev) => [...prev, ...picked.filter((n) => !prev.some((p) => p.mediaId === n.mediaId))])}
      />
      <p className="text-xs text-neutral-500">JPEG, PNG, WebP or AVIF, up to 5 MB. The first photo is the main one.</p>
      <ol className="space-y-2">
        {photos.map((photo, i) => (
          <li
            key={photo.mediaId}
            draggable
            onDragStart={() => setDragged(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== null) move(dragged, i);
              setDragged(null);
            }}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 p-2"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host */}
            <img src={thumbnailUrl(photo.url)} alt="" className="h-14 w-14 rounded object-cover" />
            <input
              value={photo.alt}
              maxLength={200}
              onChange={(e) => patch(i, { alt: e.target.value })}
              placeholder="Describe the photo for shoppers who cannot see it"
              aria-label={`Description of photo ${i + 1}`}
              className="min-w-40 flex-1 rounded-lg border border-neutral-300 px-2 py-1.5 text-xs"
            />
            {options.length > 0 && (
              <select
                aria-label={`Photo ${i + 1} is shown for`}
                className="rounded-lg border border-neutral-300 px-2 py-1.5 text-xs"
                value={photo.optionValue ? JSON.stringify([photo.optionName, photo.optionValue]) : ""}
                onChange={(e) => {
                  const [optionName, optionValue] = e.target.value ? (JSON.parse(e.target.value) as [string, string]) : [];
                  patch(i, { optionName, optionValue });
                }}
              >
                <option value="">All variants</option>
                {options.map((option) => (
                  <optgroup key={option.name} label={option.name}>
                    {option.values.map((value) => (
                      <option key={value} value={JSON.stringify([option.name, value])}>
                        {value}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
            <span className="flex gap-1">
              <button type="button" aria-label={`Move photo ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30">
                ↑
              </button>
              <button type="button" aria-label={`Move photo ${i + 1} down`} disabled={i === photos.length - 1} onClick={() => move(i, i + 1)} className="rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30">
                ↓
              </button>
              <button type="button" aria-label={`Take photo ${i + 1} off this product`} onClick={() => onChange((prev) => prev.filter((_, n) => n !== i))} className="px-2 py-1 text-xs underline">
                Remove
              </button>
            </span>
          </li>
        ))}
      </ol>
      <input
        type="hidden"
        name="mediaJson"
        value={JSON.stringify(photos.map(({ mediaId, alt, optionName, optionValue }) => ({ mediaId, alt, optionName, optionValue })))}
      />
    </fieldset>
  );
}
