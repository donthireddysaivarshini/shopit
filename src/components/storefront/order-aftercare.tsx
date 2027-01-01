"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buyAgainAction, cancelMyOrderAction, reportProblemAction, requestOrderReturnAction, type ShopperResult } from "@/lib/actions/shopper-order-actions";
import { storefrontPath } from "@/lib/storefront-url";
import { accountButton, accountLink } from "./account-styles";
import { PhotoPicker, type SentPhoto } from "./photo-picker";

const CANCEL_REASONS = ["Ordered by mistake", "Found it cheaper", "Delivery takes too long", "Want to change the order", "Other"];
/** Damaged and wrong items have their own form: they can be reported in every store. */
const RETURN_REASONS = ["Size or fit", "Not as described", "Changed my mind", "Other"] as const;
const KINDS = [["DAMAGED", "It arrived damaged"], ["DEFECTIVE", "It does not work or has a fault"], ["WRONG_ITEM", "It is not what I ordered"]] as const;
const field = "mt-1 block w-full rounded-(--r-input,0.5rem) border border-current/40 bg-transparent px-3 py-2.5 text-sm";

export type AftercareProps = {
  param: string; orderId: string; canCancel: boolean; paid: boolean; canBuyAgain: boolean;
  returnable: { orderItemId: string; name: string; quantity: number; until: string; canReturn: boolean; canExchange: boolean }[];
  reportable: { orderItemId: string; name: string; quantity: number; until: string }[];
  /** Agreed when the order was placed. */
  conditions: string | null; notReturnable: string[];
  returnsClosedOn: string | null; policyHref: string | null; cashOrder: boolean;
};

/** What a shopper can do with an order: cancel, return, buy again (SF-ORD-05, 07, 08). */
export function OrderAftercare({ param, orderId, canCancel, paid, canBuyAgain, returnable, reportable, conditions, notReturnable, returnsClosedOn, policyHref, cashOrder }: AftercareProps) {
  const router = useRouter();
  const [open, setOpen] = useState<"cancel" | "return" | "problem" | null>(null);
  const [answer, setAnswer] = useState<ShopperResult | null>(null);
  const [pending, start] = useTransition();
  const [pieces, setPieces] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [type, setType] = useState<"RETURN" | "EXCHANGE">(returnable.some((l) => l.canReturn) ? "RETURN" : "EXCHANGE");
  const [kind, setKind] = useState("");
  const canReturn = returnable.some((l) => l.canReturn);
  const exchange = returnable.some((l) => l.canExchange);
  const offered = returnable.filter((l) => (type === "EXCHANGE" ? l.canExchange : l.canReturn));
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<SentPhoto[]>([]);
  const [uploading, setUploading] = useState(false);

  const run = (work: () => Promise<ShopperResult>) =>
    start(async () => {
      setAnswer(null);
      const result = await work();
      setAnswer(result);
      if (!result.error) setOpen(null);
      router.refresh();
    });
  const show = (what: "cancel" | "return" | "problem") => {
    setAnswer(null);
    setReason("");
    setPieces({});
    setPhotos([]);
    setNote("");
    setOpen(open === what ? null : what);
  };

  if (!canCancel && !canBuyAgain && returnable.length === 0 && reportable.length === 0 && !returnsClosedOn && !answer) return null;
  return (
    <section aria-label="Do more with this order" className="space-y-5 text-left text-sm">
      {answer && <p role={answer.error ? "alert" : "status"} className="border-l-2 border-current pl-3 font-medium">{answer.error ?? answer.message}</p>}
      <p className="flex flex-wrap gap-x-6">
        {returnable.length > 0 && <button type="button" aria-expanded={open === "return"} className={accountLink} onClick={() => show("return")}>{!canReturn ? "Exchange items" : exchange ? "Return or exchange" : "Return items"}</button>}
        {reportable.length > 0 && <button type="button" aria-expanded={open === "problem"} className={accountLink} onClick={() => show("problem")}>Report a damaged or wrong item</button>}
        {canCancel && <button type="button" aria-expanded={open === "cancel"} className={accountLink} onClick={() => show("cancel")}>Cancel order</button>}
        {canBuyAgain && <button type="button" disabled={pending} className={accountLink} onClick={() => run(() => buyAgainAction(param, orderId))}>Buy again</button>}
      </p>
      {notReturnable.length > 0 && returnable.length + reportable.length > 0 && <p>Cannot be returned: {notReturnable.join(", ")}.</p>}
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
          <h2 className="text-base font-semibold">{canReturn ? "What do you want to return?" : "What do you want to exchange?"}</h2>
          <ul className="space-y-3">
            {offered.map((l) => (
              <li key={l.orderItemId} className="flex items-center justify-between gap-4">
                <span>{l.name}<span className="block">Until {l.until}</span></span>
                <select aria-label={`How many of ${l.name}`} value={pieces[l.orderItemId] ?? 0} onChange={(e) => setPieces({ ...pieces, [l.orderItemId]: Number(e.target.value) })} className={`${field} w-20`}>{Array.from({ length: l.quantity + 1 }, (_, i) => <option key={i}>{i}</option>)}</select>
              </li>
            ))}
          </ul>
          {exchange && canReturn && (
            <fieldset className="flex flex-wrap gap-6"><legend className="mb-2">You would like</legend>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="return-type" checked={type === "RETURN"} onChange={() => {
                setType("RETURN");
                setPieces({});
              }} /> My money back</label>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="return-type" checked={type === "EXCHANGE"} onChange={() => {
                setType("EXCHANGE");
                setPieces({});
              }} /> Another size or colour</label>
            </fieldset>
          )}
          <label className="block">Reason<select required value={reason} onChange={(e) => setReason(e.target.value)} className={field}><option value="" disabled>Choose...</option>{RETURN_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
          <label className="block">{type === "EXCHANGE" ? "Which size or colour do you want?" : reason === "Other" ? "What is wrong?" : "Anything to add? (optional)"}<textarea rows={3} maxLength={500} value={note} required={type === "EXCHANGE" || reason === "Other"} onChange={(e) => setNote(e.target.value)} className={field} /></label>
          <div>
            <p>Photos (optional)</p>
            <PhotoPicker uploadUrl={storefrontPath(param, `/order/${orderId}/return-photo`)} photos={photos} onChange={setPhotos} onError={(error) => setAnswer(error ? { error } : null)} onBusy={setUploading} />
          </div>
          {cashOrder && type === "RETURN" && <p>You paid in cash. The store will contact you to arrange your refund.</p>}
          {conditions && <p className="whitespace-pre-line">Conditions of your order: {conditions}</p>}
          {policyHref && <p><a href={policyHref} className="underline underline-offset-4">Read the return rules of the store</a></p>}
          <p className="flex flex-wrap items-center gap-6"><button type="submit" disabled={pending || uploading} className={accountButton}>{pending ? "Please wait..." : type === "EXCHANGE" ? "Ask for an exchange" : "Ask for a return"}</button><button type="button" className={accountLink} onClick={() => setOpen(null)}>Close</button></p>
        </form>
      )}

      {open === "problem" && (
        <form className="space-y-5 border border-current/20 p-5" onSubmit={(e) => {
          e.preventDefault();
          run(() => reportProblemAction(param, orderId, { items: Object.entries(pieces).filter(([, q]) => q > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity })), kind: kind as "DAMAGED", note, photoMediaIds: photos.map((p) => p.mediaId) }));
        }}>
          <h2 className="text-base font-semibold">What is wrong?</h2>
          <ul className="space-y-3">
            {reportable.map((l) => (
              <li key={l.orderItemId} className="flex items-center justify-between gap-4">
                <span>{l.name}<span className="block">Until {l.until}</span></span>
                <select aria-label={`How many of ${l.name}`} value={pieces[l.orderItemId] ?? 0} onChange={(e) => setPieces({ ...pieces, [l.orderItemId]: Number(e.target.value) })} className={`${field} w-20`}>{Array.from({ length: l.quantity + 1 }, (_, i) => <option key={i}>{i}</option>)}</select>
              </li>
            ))}
          </ul>
          <label className="block">Problem<select required value={kind} onChange={(e) => setKind(e.target.value)} className={field}><option value="" disabled>Choose...</option>{KINDS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>
          <label className="block">Tell the store more (optional)<textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={field} /></label>
          <div>
            <p>Please add 1 to 4 photos.</p>
            <PhotoPicker uploadUrl={storefrontPath(param, `/order/${orderId}/return-photo`)} photos={photos} onChange={setPhotos} onError={(error) => setAnswer(error ? { error } : null)} onBusy={setUploading} />
          </div>
          <p>The store looks at your report and answers here. Keep the item and its packaging until then.</p>
          <p className="flex flex-wrap items-center gap-6"><button type="submit" disabled={pending || uploading} className={accountButton}>{pending ? "Please wait..." : "Send the report"}</button><button type="button" className={accountLink} onClick={() => setOpen(null)}>Close</button></p>
        </form>
      )}
    </section>
  );
}
