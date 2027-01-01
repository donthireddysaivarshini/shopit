"use client";

import { useState } from "react";
import { MediaPicker, uploadPhoto, type LibraryPhoto } from "@/components/dashboard/media-picker";
import { MAX_PRODUCT_PHOTOS } from "@/lib/catalog/limits";
import { choicesInFileName } from "@/lib/catalog/variant-draft";
import { thumbnailUrl } from "@/lib/image-sizes";

/** What a photo shows, for example { Colour: "Red" }. Empty: it fits every choice. */
export type ProductPhotoDraft = LibraryPhoto & { shownFor: Record<string, string> };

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

const small = "min-h-9 rounded-lg border border-neutral-300 bg-white px-2 text-sm";
const isSize = (name: string) => /size/i.test(name);

/** Photos of a product in order. The first is the main one; a photo can belong to a colour, a type or both. */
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
  const [withSizes, setWithSizes] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [many, setMany] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  // Photos rarely depend on the size, so sizes are only offered when somebody asks for them.
  const sizesShown = withSizes || photos.some((p) => Object.keys(p.shownFor).some(isSize));
  const mapped = options.filter((o) => !isSize(o.name) || sizesShown);
  const chosen = photos.filter((p) => ticked.includes(p.mediaId));
  /** A choice that was taken off the product. The photo fits everything then, and we say so. */
  const lost = (photo: ProductPhotoDraft) => Object.entries(photo.shownFor).find(([name, value]) => !options.some((o) => o.name === name && o.values.includes(value)))?.[1];
  const matching = photos.flatMap((p) => {
    const found = p.fileName && Object.keys(p.shownFor).length === 0 ? choicesInFileName(p.fileName, options) : {};
    return Object.keys(found).length > 0 ? [{ mediaId: p.mediaId, found }] : [];
  });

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
  const withChoice = (photo: ProductPhotoDraft, name: string, value: string) => {
    const rest = lost(photo) ? {} : Object.fromEntries(Object.entries(photo.shownFor).filter(([n]) => n !== name));
    return value ? { ...rest, [name]: value } : rest;
  };
  const told = (count: number) => setNotice(`${count === 1 ? "1 photo was" : `${count} photos were`} matched by the file name. Please check.`);

  function pick(picked: LibraryPhoto[]) {
    const fresh = picked.filter((n) => !photos.some((p) => p.mediaId === n.mediaId)).map((n) => ({ ...n, shownFor: n.fileName ? choicesInFileName(n.fileName, options) : {} }));
    onChange((prev) => [...prev, ...fresh.filter((n) => !prev.some((p) => p.mediaId === n.mediaId))]);
    const count = fresh.filter((n) => Object.keys(n.shownFor).length > 0).length;
    if (count > 0) told(count);
  }

  return (
    <fieldset className="space-y-3 rounded-xl border border-neutral-200 p-4">
      <legend className="px-1 text-sm font-medium text-neutral-700">Photos ({photos.length} of {MAX_PRODUCT_PHOTOS})</legend>
      <MediaPicker
        storeId={storeId}
        library={library.filter((l) => !photos.some((p) => p.mediaId === l.mediaId))}
        folder="products"
        max={MAX_PRODUCT_PHOTOS - photos.length}
        onPick={pick}
      />
      <p className="text-xs text-neutral-600">JPEG, PNG, WebP or AVIF, up to 5 MB. The first photo is the main one.</p>
      {photos.length > 0 && options.length === 0 && <p className="text-xs text-neutral-600">Different colours? Add them in part 4. Then you can say here which photo shows which colour.</p>}

      {photos.length > 0 && mapped.length > 0 && (
        <div className="space-y-3 rounded-xl bg-neutral-50 p-3 text-sm">
          <p>Say what each photo shows. When a shopper chooses it, they see those photos. A photo that is left on “Any” is shown when a choice has no photo of its own.</p>
          {mapped.map((o) => (
            <p key={o.name} className="text-xs text-neutral-700">
              <strong>{o.name}:</strong>{" "}
              {o.values.map((value) => {
                const count = photos.filter((p) => !lost(p) && p.shownFor[o.name] === value).length;
                return `${value} ${count === 0 ? "none yet" : count}`;
              }).join(" · ")}
            </p>
          ))}
          {matching.length > 0 && (
            <button type="button" className={`${small} px-3 font-medium`} onClick={() => {
              onChange((prev) => prev.map((p) => ({ ...p, shownFor: matching.find((m) => m.mediaId === p.mediaId)?.found ?? p.shownFor })));
              told(matching.length);
            }}>Match {matching.length === 1 ? "1 photo" : `${matching.length} photos`} by file name</button>
          )}
          {photos.length > 1 && (
            <div role="group" aria-label="Change many photos at once" className="flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-3">
              <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={chosen.length === photos.length} onChange={(e) => setTicked(e.target.checked ? photos.map((p) => p.mediaId) : [])} /> All photos</label>
              {chosen.length > 0 && (
                <>
                  <span className="text-neutral-700">{chosen.length} ticked:</span>
                  {mapped.map((o) => (
                    <select key={o.name} aria-label={`${o.name} of the ticked photos`} className={small} value={many[o.name] ?? ""} onChange={(e) => setMany({ ...many, [o.name]: e.target.value })}>
                      <option value="">Any {o.name.toLowerCase()}</option>
                      {o.values.map((value) => <option key={value}>{value}</option>)}
                    </select>
                  ))}
                  <button type="button" className={`${small} px-3 font-medium`} onClick={() => {
                    const shownFor = Object.fromEntries(mapped.flatMap((o) => (many[o.name] && o.values.includes(many[o.name]) ? [[o.name, many[o.name]]] : [])));
                    onChange((prev) => prev.map((p) => (ticked.includes(p.mediaId) ? { ...p, shownFor } : p)));
                    setTicked([]);
                    setNotice(null);
                  }}>Use for {chosen.length === 1 ? "this photo" : "these photos"}</button>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {photos.length > 0 && options.some((o) => isSize(o.name)) && !sizesShown && <button type="button" className="text-xs text-neutral-700 underline" onClick={() => setWithSizes(true)}>A photo shows only one size? Choose sizes too</button>}
      <p role="status" className="text-xs text-neutral-800">{notice}</p>

      <ol className="space-y-2">
        {photos.map((photo, i) => (
          <li
            key={photo.mediaId}
            aria-label={`Photo ${i + 1}`}
            draggable
            onDragStart={() => setDragged(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== null) move(dragged, i);
              setDragged(null);
            }}
            className="flex flex-wrap items-start gap-3 rounded-lg border border-neutral-200 p-3"
          >
            {mapped.length > 0 && photos.length > 1 && <input type="checkbox" className="mt-1 h-4 w-4" aria-label={`Tick photo ${i + 1}`} checked={ticked.includes(photo.mediaId)} onChange={(e) => setTicked((now) => (e.target.checked ? [...now, photo.mediaId] : now.filter((id) => id !== photo.mediaId)))} />}
            {/* eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host */}
            <img src={thumbnailUrl(photo.url)} alt="" className="h-24 w-20 rounded object-cover" />
            <div className="min-w-48 flex-1 space-y-2">
              <p className="text-sm"><strong>Photo {i + 1}</strong>{i === 0 && ", the main one"}{photo.fileName && <span className="break-all text-neutral-600">, {photo.fileName}</span>}</p>
              {mapped.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {mapped.map((o) => (
                    <label key={o.name} className="text-xs text-neutral-700">{o.name}
                      <select aria-label={`${o.name} of photo ${i + 1}`} className={`${small} mt-0.5 block`} value={lost(photo) ? "" : (photo.shownFor[o.name] ?? "")} onChange={(e) => patch(i, { shownFor: withChoice(photo, o.name, e.target.value) })}>
                        <option value="">Any</option>
                        {o.values.map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              )}
              {lost(photo) && <p className="text-xs text-neutral-800">“{lost(photo)}” is not a choice any more, so this photo now fits all choices. Remove it if it should not.</p>}
              <input
                value={photo.alt}
                maxLength={200}
                onChange={(e) => patch(i, { alt: e.target.value })}
                placeholder="Describe the photo for shoppers who cannot see it"
                aria-label={`Description of photo ${i + 1}`}
                className={`${small} w-full`}
              />
            </div>
            <span className="flex gap-1">
              <button type="button" aria-label={`Move photo ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="h-9 w-9 rounded border border-neutral-300 text-xs disabled:opacity-30">↑</button>
              <button type="button" aria-label={`Move photo ${i + 1} down`} disabled={i === photos.length - 1} onClick={() => move(i, i + 1)} className="h-9 w-9 rounded border border-neutral-300 text-xs disabled:opacity-30">↓</button>
              <button type="button" aria-label={`Take photo ${i + 1} off this product`} onClick={() => onChange((prev) => prev.filter((_, n) => n !== i))} className="h-9 px-2 text-xs underline">Remove</button>
            </span>
          </li>
        ))}
      </ol>
      <input type="hidden" name="mediaJson" value={JSON.stringify(photos.map((p) => ({ mediaId: p.mediaId, alt: p.alt, shownFor: lost(p) ? {} : p.shownFor })))} />
    </fieldset>
  );
}
