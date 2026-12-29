"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MediaPicker, type LibraryPhoto } from "@/components/dashboard/media-picker";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { deleteMediaAssetAction, updateMediaAssetAction, type MediaActionResult } from "@/lib/actions/media-actions";
import { thumbnailUrl } from "@/lib/image-sizes";

type Photo = LibraryPhoto & { width: number | null; height: number | null; bytes: number; kind: string };

function PhotoCard({ storeId, photo, canWrite }: { storeId: string; photo: Photo; canWrite: boolean }) {
  const router = useRouter();
  const [alt, setAlt] = useState(photo.alt);
  const [savedAlt, setSavedAlt] = useState(photo.alt);
  const [result, setResult] = useState<MediaActionResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const name = savedAlt || "photo without description";

  return (
    <li className="space-y-2 rounded-xl border border-neutral-200 bg-white p-3">
      {photo.kind === "VIDEO" ? (
        <video src={photo.url} controls preload="metadata" className="aspect-square w-full rounded-lg bg-neutral-50 object-contain" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host
        <img src={thumbnailUrl(photo.url)} alt={savedAlt} loading="lazy" className="aspect-square w-full rounded-lg bg-neutral-50 object-contain" />
      )}
      <p className="text-xs text-neutral-500">
        {photo.width && photo.height ? `${photo.width} × ${photo.height}` : photo.kind === "VIDEO" ? "Video" : "From another website"}
      </p>
      {canWrite && (
        <>
          <input
            value={alt}
            maxLength={200}
            onChange={(e) => setAlt(e.target.value)}
            aria-label={`Description of ${name}`}
            placeholder="Describe this photo"
            className="w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-xs"
          />
          <div className="flex gap-3 text-xs">
            {alt.trim() !== savedAlt && (
              <button
                type="button"
                disabled={pending}
                className="font-semibold underline"
                onClick={() =>
                  start(async () => {
                    const res = await updateMediaAssetAction(storeId, photo.mediaId, alt);
                    setResult(res);
                    if (res.ok) setSavedAlt(alt.trim());
                  })
                }
              >
                Save
              </button>
            )}
            <button type="button" disabled={pending} aria-label={`Delete ${name}`} className="underline" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
        </>
      )}
      {result && !result.ok && (
        <div role="alert" className="text-xs text-neutral-900">
          <p>{result.error}</p>
          <ul className="mt-1 list-disc pl-4">
            {result.usedIn?.map((use, i) => (
              <li key={i}>
                <Link href={use.href} className="underline">
                  {use.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Modal open={confirming} onClose={() => setConfirming(false)} title="Delete this photo?">
        <p className="mb-4 text-sm text-neutral-600">It is removed for good. A photo that is in use is never deleted; you will see where it is used.</p>
        <Button
          type="button"
          onClick={() => {
            setConfirming(false);
            start(async () => {
              const res = await deleteMediaAssetAction(storeId, photo.mediaId);
              setResult(res);
              if (res.ok) router.refresh();
            });
          }}
        >
          Delete photo
        </Button>
      </Modal>
    </li>
  );
}

export function MediaLibrary({ storeId, photos, canWrite, searching }: { storeId: string; photos: Photo[]; canWrite: boolean; searching: boolean }) {
  const router = useRouter();
  return (
    <div className="space-y-4">
      {canWrite && <MediaPicker storeId={storeId} library={[]} folder="general" max={20} onPick={() => router.refresh()} />}
      {photos.length === 0 ? (
        <p className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-sm text-neutral-500">
          {searching ? "No photo matches your search." : "No photos yet. Photos you add to products appear here too."}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {photos.map((photo) => (
            <PhotoCard key={photo.mediaId} storeId={storeId} photo={photo} canWrite={canWrite} />
          ))}
        </ul>
      )}
    </div>
  );
}
