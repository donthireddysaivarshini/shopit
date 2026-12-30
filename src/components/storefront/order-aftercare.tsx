"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buyAgainAction, cancelMyOrderAction, requestOrderReturnAction, type ShopperResult } from "@/lib/actions/shopper-order-actions";
import { storefrontPath } from "@/lib/storefront-url";
import { accountButton, accountLink } from "./account-styles";

const CANCEL_REASONS = ["Ordered by mistake", "Found it cheaper", "Delivery takes too long", "Want to change the order", "Other"];
const RETURN_REASONS = ["Size or fit", "Damaged or defective", "Wrong item received", "Not as described", "Changed my mind", "Other"] as const;
const WITH_PHOTO = ["Damaged or defective", "Wrong item received"];
const field = "mt-1 block w-full rounded-(--r-input,0.5rem) border border-current/40 bg-transparent px-3 py-2.5 text-sm";

export type AftercareProps = {
  param: string; orderId: string; canCancel: boolean; paid: boolean; canBuyAgain: boolean;
  returnable: { orderItemId: string; name: string; quantity: number; until: string }[];
  exchange: boolean; returnsClosedOn: string | null; policyHref: string | null; cashOrder: boolean;
};

/** What a shopper can do with an order: cancel, return, buy again (SF-ORD-05, 07, 08). */
export function OrderAftercare({ param, orderId, canCancel, paid, canBuyAgain, returnable, exchange, returnsClosedOn, policyHref, cashOrder }: AftercareProps) {
  const router = useRouter();
  const [open, setOpen] = useState<"cancel" | "return" | null>(null);
  const [answer, setAnswer] = useState<ShopperResult | null>(null);
  const [pending, start] = useTransition();
  const [pieces, setPieces] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [type, setType] = useState<"RETURN" | "EXCHANGE">("RETURN");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<{ mediaId: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);

  const run = (work: () => Promise<ShopperResult>) =>
    start(async () => {
      setAnswer(null);
      const result = await work();
      setAnswer(result);
      if (!result.error) setOpen(null);
      router.refresh();
    });
  const show = (what: "cancel" | "return") => {
    setAnswer(null);
    setReason("");
    setOpen(open === what ? null : what);
  };
  async function upload(files: File[]) {
    setUploading(true);
    setAnswer(null);
    for (const file of files.slice(0, 4 - photos.length)) {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch(storefrontPath(param, `/order/${orderId}/return-photo`), { method: "POST", body }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { mediaId?: string; url?: string; error?: string } | null;
      if (data?.mediaId && data.url) setPhotos((all) => [...all, { mediaId: data.mediaId!, url: data.url! }]);
      else setAnswer({ error: data?.error ?? "The photo could not be sent. Please try again." });
    }
    setUploading(false);
  }

  if (!canCancel && !canBuyAgain && returnable.length === 0 && !returnsClosedOn && !answer) return null;
  return (
    <section aria-label="Do more with this order" className="space-y-5 text-left text-sm">
      {answer && <p role={answer.error ? "alert" : "status"} className="border-l-2 border-current pl-3 font-medium">{answer.error ?? answer.message}</p>}
      <p className="flex flex-wrap gap-x-6">
        {returnable.length > 0 && <button type="button" aria-expanded={open === "return"} className={accountLink} onClick={() => show("return")}>Return {exchange ? "or exchange" : "items"}</button>}
        {canCancel && <button type="button" aria-expanded={open === "cancel"} className={accountLink} onClick={() => show("cancel")}>Cancel order</button>}
        {canBuyAgain && <button type="button" disabled={pending} className={accountLink} onClick={() => run(() => buyAgainAction(param, orderId))}>Buy again</button>}
      </p>
      {returnsClosedOn && <p>The return window for this order closed on {returnsClosedOn}.</p>}

      {open === "cancel" && (
        <form className="space-y-4 border border-current/20 p-5" onSubmit={(e) => {
          e.preventDefault();
          run(() => cancelMyOrderAction(param, orderId, { reason, note }));
        }}>
          <h2 className="text-base font-semibold">Cancel this order?</h2>
          {paid && <p>We send your money back the way you paid.</p>}
          <label className="block">Reason<select required value={reason} onChange={(e) => setReason(e.target.value)} className={field}><option value="" disabled>Choose...</option>{CANCEL_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
          <label className="block">Anything to add? (optional)<input value={note} maxLength={250} onChange={(e) => setNote(e.target.value)} className={field} /></label>
          <p className="flex flex-wrap items-center gap-6"><button type="submit" disabled={pending} className={accountButton}>{pending ? "Please wait..." : "Yes, cancel it"}</button><button type="button" className={accountLink} onClick={() => setOpen(null)}>Keep my order</button></p>
        </form>
      )}

      {open === "return" && (
        <form className="space-y-5 border border-current/20 p-5" onSubmit={(e) => {
          e.preventDefault();
          run(() => requestOrderReturnAction(param, orderId, { items: Object.entries(pieces).filter(([, q]) => q > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity })), type, reason: reason as (typeof RETURN_REASONS)[number], note, photoMediaIds: photos.map((p) => p.mediaId) }));
        }}>
          <h2 className="text-base font-semibold">What do you want to return?</h2>
          <ul className="space-y-3">
            {returnable.map((l) => (
              <li key={l.orderItemId} className="flex items-center justify-between gap-4">
                <span>{l.name}<span className="block">Until {l.until}</span></span>
                <select aria-label={`How many of ${l.name}`} value={pieces[l.orderItemId] ?? 0} onChange={(e) => setPieces({ ...pieces, [l.orderItemId]: Number(e.target.value) })} className={`${field} w-20`}>{Array.from({ length: l.quantity + 1 }, (_, i) => <option key={i}>{i}</option>)}</select>
              </li>
            ))}
          </ul>
          {exchange && (
            <fieldset className="flex flex-wrap gap-6"><legend className="mb-2">You would like</legend>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="return-type" checked={type === "RETURN"} onChange={() => setType("RETURN")} /> My money back</label>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="return-type" checked={type === "EXCHANGE"} onChange={() => setType("EXCHANGE")} /> Another size or colour</label>
            </fieldset>
          )}
          <label className="block">Reason<select required value={reason} onChange={(e) => setReason(e.target.value)} className={field}><option value="" disabled>Choose...</option>{RETURN_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
          <label className="block">{type === "EXCHANGE" ? "Which size or colour do you want?" : reason === "Other" ? "What is wrong?" : "Anything to add? (optional)"}<textarea rows={3} maxLength={500} value={note} required={type === "EXCHANGE" || reason === "Other"} onChange={(e) => setNote(e.target.value)} className={field} /></label>
          <div>
            <p>{WITH_PHOTO.includes(reason) ? "Please add 1 to 4 photos." : "Photos (optional)"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {photos.map((p, i) => (
                <span key={p.mediaId} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small picture the shopper just sent */}
                  <img src={p.url} alt={`Your photo ${i + 1}`} className="size-20 object-cover" />
                  <button type="button" className="underline" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((x) => x.mediaId !== p.mediaId))}>Remove</button>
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
          </div>
          {cashOrder && type === "RETURN" && <p>You paid in cash. The store will contact you to arrange your refund.</p>}
          {policyHref && <p><a href={policyHref} className="underline underline-offset-4">Read the return rules of the store</a></p>}
          <p className="flex flex-wrap items-center gap-6"><button type="submit" disabled={pending || uploading} className={accountButton}>{pending ? "Please wait..." : "Ask for a return"}</button><button type="button" className={accountLink} onClick={() => setOpen(null)}>Close</button></p>
        </form>
      )}
    </section>
  );
}
