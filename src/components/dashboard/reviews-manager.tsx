"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { moderateReviewAction, removeReviewPhotoAction, replyToReviewAction, setReviewFeaturedAction, updateReviewSettingsAction, type ReviewResult } from "@/lib/actions/review-actions";
import type { ReviewSettings } from "@/lib/store-settings";

export type ReviewRow = {
  id: string; product: string; rating: number; title: string | null; comment: string; author: string; date: string; status: "PENDING" | "APPROVED" | "REJECTED"; isFeatured: boolean;
  isVerifiedBuyer: boolean; reply: string | null; photos: { mediaId: string; url: string }[];
};

const STATE = { PENDING: "Waiting for you", APPROVED: "Public", REJECTED: "Not public" };

function useRun() {
  const router = useRouter();
  const [answer, setAnswer] = useState<ReviewResult | null>(null);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<ReviewResult>, done?: () => void) => start(async () => {
    const result = await work();
    setAnswer(result);
    if (!result.error) done?.();
    router.refresh();
  });
  return { run, answer, pending };
}

export function ReviewCard({ storeId, review: r }: { storeId: string; review: ReviewRow }) {
  const { run, answer, pending } = useRun();
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState(r.reply ?? "");
  return (
    <li className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 text-sm" aria-label={`Review of ${r.product} by ${r.author}`}>
      <div className="flex flex-wrap justify-between gap-2">
        <p className="font-semibold">{r.product}</p>
        <p className="text-xs text-neutral-600">{STATE[r.status]}{r.isFeatured && ", shown first"}</p>
      </div>
      <p><span aria-hidden>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span><span className="sr-only">{r.rating} of 5 stars</span> {r.title && <strong className="ml-2">{r.title}</strong>}</p>
      <p className="whitespace-pre-line">{r.comment}</p>
      <p className="text-xs text-neutral-600">{r.author}, {r.date}{r.isVerifiedBuyer && ", verified buyer"}</p>
      {r.photos.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {r.photos.map((p, i) => (
            <li key={p.mediaId} className="text-xs">
              <a href={p.url} target="_blank" rel="noopener">
                {/* eslint-disable-next-line @next/next/no-img-element -- a small photo from a buyer */}
                <img src={p.url} alt={`Photo ${i + 1} from ${r.author}`} className="size-20 rounded object-cover" />
              </a>
              <button type="button" disabled={pending} className="mt-1 underline" aria-label={`Remove photo ${i + 1}`} onClick={() => run(() => removeReviewPhotoAction(storeId, r.id, p.mediaId))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {r.reply && !replying && <div className="border-l-2 border-neutral-300 pl-3"><p className="text-xs font-semibold">Your answer</p><p className="whitespace-pre-line">{r.reply}</p></div>}
      {replying && (
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          run(() => replyToReviewAction(storeId, r.id, reply), () => setReplying(false));
        }}>
          <label className="block font-medium">Your answer<textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} maxLength={1000} className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 font-normal" /></label>
          <p className="text-xs text-neutral-600">Everybody can read it below the review. Leave it empty to take it away.</p>
          <p className="flex gap-2"><Button type="submit" disabled={pending}>Save answer</Button><Button variant="ghost" onClick={() => setReplying(false)} type="button">Close</Button></p>
        </form>
      )}
      {!replying && (
        <p className="flex flex-wrap gap-2">
          {r.status !== "APPROVED" && <Button type="button" disabled={pending} onClick={() => run(() => moderateReviewAction(storeId, r.id, "APPROVED"))}>Approve</Button>}
          {r.status !== "REJECTED" && <Button type="button" variant="ghost" disabled={pending} onClick={() => run(() => moderateReviewAction(storeId, r.id, "REJECTED"))}>{r.status === "APPROVED" ? "Hide" : "Reject"}</Button>}
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setReplying(true)}>{r.reply ? "Edit answer" : "Answer"}</Button>
          {r.status === "APPROVED" && <Button type="button" variant="ghost" disabled={pending} onClick={() => run(() => setReviewFeaturedAction(storeId, r.id, !r.isFeatured))}>{r.isFeatured ? "Stop showing first" : "Show first"}</Button>}
        </p>
      )}
      {answer?.error && <p role="alert" className="font-medium">{answer.error}</p>}
    </li>
  );
}

export function ReviewSettingsForm({ storeId, settings }: { storeId: string; settings: ReviewSettings }) {
  const { run, answer, pending } = useRun();
  const [value, setValue] = useState(settings);
  const box = (key: keyof ReviewSettings, label: string) => (
    <label className="flex items-center gap-2"><input type="checkbox" checked={value[key]} onChange={(e) => setValue({ ...value, [key]: e.target.checked })} /> {label}</label>
  );
  return (
    <form className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 text-sm" onSubmit={(e) => {
      e.preventDefault();
      run(() => updateReviewSettingsAction(storeId, value));
    }}>
      <h2 className="text-lg font-bold">Settings</h2>
      {box("enabled", "Show reviews and stars in my shop")}
      {box("requireApproval", "I approve each review before it is public")}
      {box("allowPhotos", "Buyers may add photos")}
      <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save"}</Button>
      {answer && <p role={answer.error ? "alert" : "status"}>{answer.error ?? answer.message}</p>}
    </form>
  );
}
