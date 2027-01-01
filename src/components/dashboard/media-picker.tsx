"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { thumbnailUrl } from "@/lib/image-sizes";

export type LibraryPhoto = { mediaId: string; url: string; alt: string; /** Only right after an upload. */ fileName?: string };

export async function uploadPhoto(storeId: string, file: File, folder: "products" | "theme" | "general"): Promise<LibraryPhoto> {
  const body = new FormData();
  body.set("storeId", storeId);
  body.set("folder", folder);
  body.set("file", file);
  const res = await fetch("/api/uploads", { method: "POST", body }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as (Partial<LibraryPhoto> & { error?: string }) | null;
  if (!res?.ok || !data?.mediaId || !data.url) throw new Error(`${file.name}: ${data?.error ?? "the upload failed. Please try again."}`);
  return { mediaId: data.mediaId, url: data.url, alt: data.alt ?? "", fileName: file.name };
}

/** Upload new photos or choose ones the store already has. */
export function MediaPicker({
  storeId,
  library,
  folder,
  max,
  onPick,
}: {
  storeId: string;
  library: LibraryPhoto[];
  folder: "products" | "theme" | "general";
  /** How many more photos fit. */
  max: number;
  onPick: (photos: LibraryPhoto[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [uploaded, setUploaded] = useState<LibraryPhoto[]>([]);

  async function upload(files: File[]) {
    setError(null);
    setBusy(true);
    const done: LibraryPhoto[] = [];
    const failed: string[] = [];
    if (files.length > max) failed.push(`Only ${max} more photo${max === 1 ? "" : "s"} can be added here.`);
    for (const file of files.slice(0, max)) {
      try {
        done.push(await uploadPhoto(storeId, file, folder));
      } catch (err) {
        failed.push(err instanceof Error ? err.message : "The upload failed.");
      }
    }
    setBusy(false);
    setError(failed.join(" ") || null);
    setUploaded((prev) => [...done, ...prev]);
    if (done.length > 0) onPick(done);
  }

  const shown = [...uploaded, ...library].filter((p) => p.alt.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white focus-within:ring-2 focus-within:ring-neutral-500 hover:bg-neutral-800">
          {busy ? "Uploading..." : "Upload photos"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple={max > 1}
            disabled={busy || max < 1}
            className="sr-only"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void upload(files);
            }}
          />
        </label>
        {library.length > 0 && (
          <Button type="button" variant="ghost" className="px-3 py-1.5 text-xs" disabled={max < 1} onClick={() => setOpen(true)}>
            Choose from library
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-neutral-900">
          {error}
        </p>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Your photos">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Search by description"
          aria-label="Search photos by description"
          className="mb-3 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
        />
        <div className="grid max-h-80 grid-cols-4 gap-2 overflow-y-auto">
          {shown.map((photo) => (
            <button
              key={photo.mediaId}
              type="button"
              aria-label={`Use photo ${photo.alt || "without description"}`}
              className="overflow-hidden rounded-lg border border-neutral-200 hover:border-black"
              onClick={() => {
                onPick([photo]);
                setOpen(false);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host */}
              <img src={thumbnailUrl(photo.url)} alt="" loading="lazy" className="aspect-square w-full object-cover" />
            </button>
          ))}
        </div>
        {shown.length === 0 && <p className="text-sm text-neutral-500">No photo has this description.</p>}
      </Modal>
    </div>
  );
}
