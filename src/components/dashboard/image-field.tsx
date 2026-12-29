"use client";

import { useState } from "react";
import { MediaPicker, type LibraryPhoto } from "@/components/dashboard/media-picker";
import { thumbnailUrl } from "@/lib/image-sizes";

/** One photo in a form, sent as "imageMediaId". */
export function ImageField({ storeId, library, initialId }: { storeId: string; library: LibraryPhoto[]; initialId?: string | null }) {
  const [photo, setPhoto] = useState<LibraryPhoto | null>(library.find((p) => p.mediaId === initialId) ?? null);
  return (
    <div className="flex items-center gap-3">
      <input type="hidden" name="imageMediaId" value={photo?.mediaId ?? ""} />
      {photo && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host */}
          <img src={thumbnailUrl(photo.url)} alt={photo.alt} className="h-14 w-14 rounded-lg object-cover" />
          <button type="button" className="text-xs underline" onClick={() => setPhoto(null)}>
            Remove photo
          </button>
        </>
      )}
      <MediaPicker storeId={storeId} library={library} folder="general" max={1} onPick={([picked]) => setPhoto(picked)} />
    </div>
  );
}
