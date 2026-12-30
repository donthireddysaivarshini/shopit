"use client";

import { useState } from "react";

export type SentPhoto = { mediaId: string; url: string };

/** Sends up to four photos of a shopper to the store and shows them. */
export function PhotoPicker({ uploadUrl, photos, onChange, onError, onBusy }: { uploadUrl: string; photos: SentPhoto[]; onChange: (photos: SentPhoto[]) => void; onError: (message: string | null) => void; onBusy: (busy: boolean) => void }) {
  const [uploading, setUploading] = useState(false);
  async function upload(files: File[]) {
    setUploading(true);
    onBusy(true);
    onError(null);
    let all = photos;
    for (const file of files.slice(0, 4 - photos.length)) {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch(uploadUrl, { method: "POST", body }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { mediaId?: string; url?: string; error?: string } | null;
      if (data?.mediaId && data.url) onChange((all = [...all, { mediaId: data.mediaId, url: data.url }]));
      else onError(data?.error ?? "The photo could not be sent. Please try again.");
    }
    setUploading(false);
    onBusy(false);
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      {photos.map((p, i) => (
        <span key={p.mediaId} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small picture the shopper just sent */}
          <img src={p.url} alt={`Your photo ${i + 1}`} className="size-20 object-cover" />
          <button type="button" disabled={uploading} className="underline" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(photos.filter((x) => x.mediaId !== p.mediaId))}>Remove</button>
        </span>
      ))}
      {photos.length < 4 && (
        <label className="inline-flex min-h-11 cursor-pointer items-center border border-current/40 px-4 focus-within:outline-2">
          {uploading ? "Sending..." : "Add photos"}
          <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} className="sr-only" onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void upload(files);
          }} />
        </label>
      )}
    </div>
  );
}
