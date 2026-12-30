"use client";

import { useState, useTransition } from "react";
import { submitReviewAction, type ReviewResult } from "@/lib/actions/review-actions";
import { storefrontPath } from "@/lib/storefront-url";
import { accountButton } from "./account-styles";
import { PhotoPicker, type SentPhoto } from "./photo-picker";

const field = "mt-1 block w-full rounded-(--r-input,0.5rem) border border-current/40 bg-transparent px-3 py-2.5 text-sm";

/** The opinion of a buyer about one delivered item (SF-REV-03). */
export function ReviewForm({ param, orderItemId, name, allowPhotos }: { param: string; orderItemId: string; name: string; allowPhotos: boolean }) {
  const [rating, setRating] = useState(0);
  const [photos, setPhotos] = useState<SentPhoto[]>([]);
  const [uploading, setUploading] = useState(false);
  const [answer, setAnswer] = useState<ReviewResult | null>(null);
  const [pending, start] = useTransition();
  if (answer?.message) return <p role="status" className="border-l-2 border-current pl-3 font-medium">{answer.message}</p>;
  return (
    <form className="max-w-xl space-y-5" onSubmit={(e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const text = (key: string) => String(data.get(key) ?? "");
      start(async () => setAnswer(await submitReviewAction(param, { orderItemId, rating, title: text("title"), comment: text("comment"), authorName: text("authorName"), authorLocation: text("authorLocation"), photoMediaIds: photos.map((p) => p.mediaId) })));
    }}>
      <fieldset>
        <legend>Your rating</legend>
        <div className="mt-1 flex">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="flex size-11 cursor-pointer items-center justify-center text-2xl focus-within:outline-2">
              <input type="radio" name="rating" value={n} required checked={rating === n} onChange={() => setRating(n)} className="sr-only" aria-label={`${n} ${n === 1 ? "star" : "stars"}`} />
              <span aria-hidden>{n <= rating ? "★" : "☆"}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">Title (optional)<input name="title" maxLength={80} className={field} /></label>
      <label className="block">Your review<textarea name="comment" required minLength={10} maxLength={2000} rows={5} className={field} /></label>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">Name to show<input name="authorName" required maxLength={80} defaultValue={name} className={field} /></label>
        <label className="block">City (optional)<input name="authorLocation" maxLength={80} className={field} /></label>
      </div>
      {allowPhotos && (
        <div>
          <p>Photos (optional, up to 4)</p>
          <PhotoPicker uploadUrl={storefrontPath(param, "/api/review-media")} photos={photos} onChange={setPhotos} onError={(error) => setAnswer(error ? { error } : null)} onBusy={setUploading} />
        </div>
      )}
      {answer?.error && <p role="alert" className="border-l-2 border-current pl-3 font-medium">{answer.error}</p>}
      <button type="submit" disabled={pending || uploading} className={accountButton}>{pending ? "Please wait..." : "Send review"}</button>
    </form>
  );
}
