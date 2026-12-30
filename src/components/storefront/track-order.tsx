"use client";

import { startTransition, useActionState } from "react";
import { lookupOrderAction, type LookupState } from "@/lib/actions/shopper-order-actions";
import { accountButton, accountLink } from "./account-styles";
import { OrderProgress } from "./order-progress";

const field = "mt-1 block w-full rounded-(--r-input,0.5rem) border border-current/40 bg-transparent px-3 py-2.5 text-sm";
const start: LookupState = { error: null };

export function TrackOrder({ param }: { param: string }) {
  const [state, run, pending] = useActionState(lookupOrderAction.bind(null, param), start);
  const { view } = state;
  return (
    <form className="space-y-8 text-sm" onSubmit={(e) => {
      e.preventDefault(); // what was typed stays, and nothing personal gets into the address
      const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const data = new FormData(e.currentTarget);
      data.set("intent", button?.value ?? "show");
      startTransition(() => run(data));
    }}>
      <div className="space-y-4">
        <label className="block">Order number<input name="orderNumber" required maxLength={40} autoComplete="off" className={field} /></label>
        <label className="block">Email or phone number of the order<input name="contact" required maxLength={254} className={field} /></label>
        <button type="submit" value="show" disabled={pending} className={`${accountButton} w-full`}>{pending ? "Please wait..." : "Track order"}</button>
      </div>
      {state.error && <p role="alert" className="border-l-2 border-current pl-3">{state.error}</p>}
      {view && (
        <div className="space-y-6 border-t border-current/20 pt-6">
          <div role="status"><h2 className="text-lg font-semibold">Order {view.orderNumber}: {view.status}</h2><p>Placed on {new Date(view.placedAt).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })}</p></div>
          <ul>{view.items.map((i, n) => <li key={n}>{i.quantity} × {i.name}</li>)}</ul>
          <OrderProgress view={view} shipped={/Cancelled|failed|Returned|Refunded/.test(view.status)} />
          <div>
            <p>Address, invoice, returns: open the full order with a private link.</p>
            <button type="submit" value="link" disabled={pending} className={accountLink}>Email me a private link</button>
            {state.message && <p role="status" className="font-medium">{state.message}</p>}
          </div>
        </div>
      )}
    </form>
  );
}
