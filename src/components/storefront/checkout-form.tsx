"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { checkoutAction, quoteCheckoutAction, type CheckoutState } from "@/lib/actions/checkout-actions";
import { rememberedPincode, rememberPincode } from "@/components/storefront/delivery-check";
import { pincodeHint } from "@/lib/checkout/address";
import type { CheckoutQuote } from "@/lib/checkout/quote";
import { DELIVERY_STATES } from "@/lib/gstin";
import { formatPaise } from "@/lib/money";
import { Field } from "./account-forms";
import { accountButton } from "./account-styles";
import { CouponForm } from "./coupon-form";
import { OrderPhoto } from "./order-photo";
import { OrderTotals } from "./order-totals";
import { firstChoice, ReceivingFields, type ReceivingOptions } from "./receiving-choice";

export type SavedCheckoutAddress = {
  id: string; label: string; recipientName: string; phone: string; addressLine: string; addressLine2: string | null; landmark: string | null; city: string; state: string | null; pincode: string; isDefault: boolean;
};
export type CheckoutItem = { key: string; name: string; label: string | null; quantity: number; amountInPaise: number; imageUrl: string | null };

const start: CheckoutState = { error: null };
const DOMAINS = ["gmail.com", "yahoo.com", "yahoo.in", "outlook.com", "hotmail.com", "icloud.com", "rediffmail.com"];

/** A likely typing mistake in the domain gets a question, never a silent change. */
function likelyEmail(email: string): string | null {
  const [name, domain] = email.trim().toLowerCase().split("@");
  if (!name || !domain || DOMAINS.includes(domain)) return null;
  const distance = (a: string, b: string) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let diagonal = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) [diagonal, row[j]] = [row[j], Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))];
    }
    return row[b.length];
  };
  const close = DOMAINS.find((d) => distance(domain, d) <= 2);
  return close ? `${name}@${close}` : null;
}

function StateSelect({ name, value, onChange }: { name: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm">State</label>
      <select id={id} name={name} required value={value} autoComplete={name === "state" ? "address-level1" : "billing address-level1"} onChange={(e) => onChange(e.target.value)} className="h-11 w-full rounded-(--r-corner,0.5rem) border border-current/30 bg-transparent px-3 text-base">
        <option value="" disabled>Choose...</option>
        {DELIVERY_STATES.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
      </select>
    </div>
  );
}

export function CheckoutForm({ param, checkoutKey, items, initialQuote, code, customer, savedAddresses, allowNote, policies, receiving }: {
  /** Null for shops that send parcels. */
  receiving: ReceivingOptions | null;
  param: string; checkoutKey: string; items: CheckoutItem[]; initialQuote: CheckoutQuote; code: string | null; customer: { name: string; email: string; phone: string } | null; savedAddresses: SavedCheckoutAddress[]; allowNote: boolean;
  policies: { href: string; title: string }[];
}) {
  const router = useRouter();
  const first = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0];
  const [address, setAddress] = useState<SavedCheckoutAddress | undefined>(first);
  const [state, setState] = useState(first?.state ?? "");
  const [pincode, setPincode] = useState(first?.pincode ?? "");
  const [billingState, setBillingState] = useState("");
  const [email, setEmail] = useState(customer?.email ?? "");
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [billingDiffers, setBillingDiffers] = useState(false);
  const usable = initialQuote.paymentOptions.filter((o) => !o.disabled);
  const [method, setMethod] = useState(usable[0]?.provider ?? "");
  const [quote, setQuote] = useState(initialQuote);
  const [result, run, placing] = useActionState(checkoutAction.bind(null, param), start);
  const [delivery, setDelivery] = useState<{ state: string; message: string } | null>(null);
  const [wanted, setWanted] = useState(() => firstChoice(receiving));
  const pickup = wanted.fulfilment === "PICKUP";
  const [quoting, startQuote] = useTransition();
  const latest = useRef(0);

  function requote(next: { method?: string; state?: string; pincode?: string; wanted?: typeof wanted } = {}) {
    const request = ++latest.current;
    startQuote(async () => {
      const answer = await quoteCheckoutAction(param, { paymentMethod: next.method ?? method, state: next.state ?? state, pincode: next.pincode ?? pincode, ...(receiving ? (next.wanted ?? wanted) : {}) });
      if (answer.error !== null || request !== latest.current) return;
      setQuote(answer.quote);
      setDelivery(answer.delivery);
    });
  }
  // The fee of the chosen method and the state of a saved address belong to the first total too.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // The pincode checked on a product page is filled in for a new address (SF-PDP-14).
    const known = pincode || rememberedPincode();
    if (known !== pincode) setTimeout(() => setPincode(known));
    requote({ pincode: known });
  });
  useEffect(() => {
    if (!result.refresh) return;
    router.refresh();
    requote();
    // Only when an answer arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const { totals } = quote;
  const isFree = totals.totalInPaise === 0;
  const chosen = quote.paymentOptions.find((o) => o.provider === method);
  const cannotPay = !isFree && (!chosen || chosen.disabled);
  const isCod = !isFree && method === "COD";
  const hint = pincodeHint(pincode, state);
  const title = "text-lg font-medium";

  return (
    <form
      className="grid gap-10 lg:grid-cols-[1fr_22rem]"
      onSubmit={(event) => {
        event.preventDefault(); // what was typed stays in the fields after a refusal
        const data = new FormData(event.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="idempotencyKey" value={checkoutKey} />
      <input type="hidden" name="expectedTotalInPaise" value={totals.totalInPaise} />
      <div className="space-y-10">
        {receiving && <ReceivingFields options={receiving} value={wanted} onChange={(next) => {
          setWanted(next);
          requote({ wanted: next });
        }} />}
        <section className="space-y-4">
          <h2 className={title}>Contact</h2>
          <div>
            <Field label="Email" name="customerEmail" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => setSuggestion(likelyEmail(email))} />
            <p role="status" className="text-sm">
              {suggestion && <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => {
                setEmail(suggestion);
                setSuggestion(null);
              }}>Did you mean {suggestion}?</button>}
            </p>
          </div>
          <Field key={`phone-${address?.id}`} label="Phone" name="customerPhone" type="tel" autoComplete="tel" required defaultValue={address?.phone ?? customer?.phone ?? ""} hint={`10-digit Indian mobile number, for the ${pickup ? "pickup" : "delivery"}.`} />
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="acceptsMarketing" className="mt-1" /> Send me news and offers. I can stop this at any time.</label>
        </section>

        <section className="space-y-4">
          <h2 className={title}>{pickup ? "Your name" : "Delivery"}</h2>
          {!pickup && savedAddresses.length > 0 && (
            <fieldset className="space-y-2 text-sm">
              <legend className="mb-2">Your saved places</legend>
              {[...savedAddresses, undefined].map((a) => (
                <label key={a?.id ?? "new"} className="flex min-h-11 items-center gap-3 border border-current/20 px-3 py-2">
                  <input type="radio" name="savedPlace" checked={address?.id === a?.id} onChange={() => {
                    setAddress(a);
                    setState(a?.state ?? "");
                    setPincode(a?.pincode ?? "");
                    requote({ state: a?.state ?? "", pincode: a?.pincode ?? "" });
                  }} />
                  {a ? <span><strong>{a.label}</strong>: {a.recipientName}, {a.addressLine}, {a.city} {a.pincode}</span> : "Another place"}
                </label>
              ))}
            </fieldset>
          )}
          <div key={address?.id ?? "new"} className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" name="customerName" autoComplete="name" required maxLength={120} defaultValue={address?.recipientName ?? customer?.name ?? ""} className="sm:col-span-2" />
            {!pickup && <>
            <Field label="Address" name="addressLine" autoComplete="address-line1" required maxLength={300} placeholder="House number and street" defaultValue={address?.addressLine} className="sm:col-span-2" />
            <Field label="Flat, floor, area (optional)" name="addressLine2" autoComplete="address-line2" maxLength={200} defaultValue={address?.addressLine2 ?? ""} />
            <Field label="Landmark (optional)" name="landmark" maxLength={120} defaultValue={address?.landmark ?? ""} />
            <Field label="Pincode" name="pincode" inputMode="numeric" autoComplete="postal-code" pattern="[1-9][0-9]{5}" title="6 digits" maxLength={6} required value={pincode} onChange={(e) => {
              const value = e.target.value.replace(/\D/g, "");
              setPincode(value);
              if (value.length === 6) {
                rememberPincode(value);
                requote({ pincode: value });
              } else setDelivery(null);
            }} />
            <Field label="City" name="city" autoComplete="address-level2" required maxLength={100} defaultValue={address?.city} />
            <StateSelect name="state" value={state} onChange={(value) => {
              setState(value);
              requote({ state: value });
            }} />
            </>}
          </div>
          {!pickup && <p role="status" className="text-sm">{delivery && delivery.state !== "YES" ? <strong className="block font-medium">{delivery.message}</strong> : null}{hint}</p>}
          {!pickup && customer && !address && <label className="flex items-center gap-3 text-sm"><input type="checkbox" name="saveAddress" /> Save this for next time</label>}
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" name="billingDiffers" checked={billingDiffers} onChange={(e) => setBillingDiffers(e.target.checked)} /> The bill goes to somebody else or somewhere else</label>
          {billingDiffers && (
            <fieldset className="grid gap-4 border border-current/20 p-4 sm:grid-cols-2">
              <legend className="px-1 text-sm">On the bill</legend>
              <Field label="Name on the bill" name="billing_recipientName" required maxLength={120} className="sm:col-span-2" />
              <Field label="Street on the bill" name="billing_addressLine" required maxLength={300} className="sm:col-span-2" />
              <Field label="City on the bill" name="billing_city" required maxLength={100} />
              <Field label="Pincode on the bill" name="billing_pincode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required />
              <StateSelect name="billing_state" value={billingState} onChange={setBillingState} />
            </fieldset>
          )}
          {allowNote && <Field label="Note for the seller (optional)" name="customerNote" maxLength={500} />}
        </section>

        {!isFree && quote.paymentOptions.length > 0 && (
          <fieldset className="space-y-2 text-sm">
            <legend className={`${title} mb-3`}>Payment</legend>
            {quote.paymentOptions.map((o) => (
              <label key={o.provider} className={`flex items-start gap-3 border border-current/20 px-3 py-3 ${o.disabled ? "opacity-70" : ""}`}>
                <input type="radio" name="paymentMethod" value={o.provider} className="mt-1" checked={method === o.provider && !o.disabled} disabled={o.disabled} onChange={() => {
                  setMethod(o.provider);
                  requote({ method: o.provider });
                }} />
                <span><strong className="block">{o.label}</strong>{o.description}</span>
              </label>
            ))}
          </fieldset>
        )}
      </div>

      <section aria-label="Order summary" className="h-fit space-y-5 border border-current/20 p-5 lg:sticky lg:top-6">
        <ul className="space-y-2 text-sm">
          {items.map((i) => <li key={i.key} className="flex items-center gap-3"><OrderPhoto url={i.imageUrl} /><span className="min-w-0 flex-1">{i.name}{i.label && `, ${i.label}`} × {i.quantity}</span><span className="tabular-nums">{formatPaise(i.amountInPaise)}</span></li>)}
        </ul>
        <OrderTotals amounts={totals} discountName={quote.discount?.name} taxInPaise={quote.tax?.totalInPaise} split={quote.tax?.split} />
        {quote.blocked && <p role="alert" className="text-sm">{quote.blocked}</p>}
        {result.error && <p role="alert" className="border-l-2 border-current pl-3 text-sm">{result.error}</p>}
        <button type="submit" disabled={placing || quoting || cannotPay || delivery?.state === "NO" || quote.blocked !== null} className={`${accountButton} w-full`}>
          {placing ? "Placing your order..." : isFree ? "Place order" : isCod ? (receiving ? "Place order" : "Place COD order") : `Pay ${formatPaise(totals.totalInPaise)}`}
        </button>
        {policies.length > 0 && (
          <p className="text-xs">By placing this order you agree to: {policies.map((p, i) => <span key={p.href}>{i > 0 && ", "}<Link href={p.href} target="_blank" className="underline">{p.title}</Link></span>)}.</p>
        )}
        <CouponForm param={param} code={code} error={quote.couponError} note={quote.couponNote} discount={quote.discount} onChange={() => requote()} />
      </section>
    </form>
  );
}
