"use client";

import { useActionState, useState } from "react";
import { submitReviewAction, type ReviewFormState } from "@/lib/actions/review-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initialState: ReviewFormState = { error: null };

export function ReviewForm({
  productId,
  subdomainParam,
  productSlug,
}: {
  productId: string;
  subdomainParam: string;
  productSlug: string;
}) {
  const boundAction = submitReviewAction.bind(null, productId, subdomainParam, productSlug);
  const [state, formAction, pending] = useActionState(boundAction, initialState);
  const [rating, setRating] = useState(5);

  return (
    <form action={formAction} className="mt-4 space-y-3 rounded-lg border border-current/10 p-4">
      <p className="text-sm font-semibold">Write a review</p>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setRating(n)}
            className="text-lg leading-none"
            style={{ color: n <= rating ? "var(--store-primary)" : undefined }}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
          >
            {n <= rating ? "★" : <span className="opacity-25">★</span>}
          </button>
        ))}
        <input type="hidden" name="rating" value={rating} />
      </div>
      <Input name="authorName" placeholder="Your name" required className="bg-white text-neutral-900" />
      <textarea
        name="comment"
        placeholder="What did you think?"
        required
        rows={3}
        className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
      />
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Submitting..." : "Submit review"}
      </Button>
    </form>
  );
}
