"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { confirmRazorpayPaymentAction, retryOrderPaymentAction } from "@/lib/actions/payment-actions";
import { formatPaise } from "@/lib/money";
import { accountButton } from "./account-styles";

type RazorpayAnswer = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayWindow = { open: () => void; on: (event: string, handler: () => void) => void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayWindow;
  }
}

/** Loaded only on this step, and only for stores that use Razorpay (SF-PAY-02). */
function loadRazorpay(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.head.append(script);
  });
}

export type PaymentStepProps = {
  param: string; orderId: string; storeName: string; amountInPaise: number; holdUntil: string | null;
  /** What the server knows: "waiting" for the provider, "failed", or "open" for the first try. */
  state: "open" | "waiting" | "failed" | "not-started";
  razorpay: { keyId: string; orderId: string; prefill: { name: string; email: string; contact: string } } | null;
  openNow: boolean;
  methods: { provider: string; label: string; description: string }[];
  cod: { feeInPaise: number; totalInPaise: number } | null;
};

const minutesLeft = (until: string | null) => (until ? Math.max(0, Math.floor((new Date(until).getTime() - Date.now()) / 1000)) : null);

export function PaymentStep({ param, orderId, storeName, amountInPaise, holdUntil, state, razorpay, openNow, methods, cod }: PaymentStepProps) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(state === "waiting");
  const [pending, start] = useTransition();
  const [left, setLeft] = useState<number | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    const tick = () => setLeft(minutesLeft(holdUntil));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [holdUntil]);

  const openWindow = useCallback(async () => {
    if (!razorpay) return;
    setMessage(null);
    if (!(await loadRazorpay())) {
      setMessage("The payment window could not be loaded. Please check your connection and try again.");
      return;
    }
    const seconds = minutesLeft(holdUntil);
    new window.Razorpay!({
      key: razorpay.keyId, order_id: razorpay.orderId, amount: amountInPaise, currency: "INR", name: storeName, prefill: razorpay.prefill, ...(seconds ? { timeout: Math.max(60, seconds) } : {}),
      handler: async (answer: RazorpayAnswer) => {
        setChecking(true);
        await confirmRazorpayPaymentAction(param, orderId, { razorpayOrderId: answer.razorpay_order_id, razorpayPaymentId: answer.razorpay_payment_id, razorpaySignature: answer.razorpay_signature }).catch(() => null);
        router.refresh(); // the page shows what the server knows; the poller takes over when it is still open
      },
      modal: { ondismiss: () => setMessage("Payment not completed. You can try again.") },
    }).open();
  }, [amountInPaise, holdUntil, orderId, param, razorpay, router, storeName]);

  useEffect(() => {
    if (!openNow || opened.current) return;
    opened.current = true;
    // The address no longer asks to open the window, so a reload does not open it again.
    window.history.replaceState(null, "", window.location.pathname);
    void openWindow();
  }, [openNow, openWindow]);

  const again = (provider: string) =>
    start(async () => {
      setMessage((await retryOrderPaymentAction(param, orderId, provider)).error);
      router.refresh();
    });
  const over = left === 0;

  if (checking && !message) {
    return (
      <div role="status" className="space-y-2 text-sm">
        <p className="font-medium">We&apos;re confirming your payment. You don&apos;t need to pay again.</p>
        <p>This can take a minute. You can close this page: your order is updated either way.</p>
        <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => setChecking(false)}>I did not finish paying</button>
      </div>
    );
  }
  return (
    <div className="space-y-4 text-sm">
      <div role="status">
        {state === "failed" && <p className="font-medium">Payment didn&apos;t go through.</p>}
        {state === "not-started" && <p className="font-medium">The payment page could not be opened, and nothing was charged.</p>}
        {left !== null && (over
          ? <p>The time to pay is over. We are closing this order; your bag still holds the items.</p>
          : <p>Your items are held for <span className="tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>.</p>)}
      </div>
      {message && <p role="alert" className="border-l-2 border-current pl-3">{message}</p>}
      {!over && (
        <div className="space-y-3">
          {razorpay && state !== "failed" && <button type="button" onClick={() => void openWindow()} className={`${accountButton} w-full`}>Pay {formatPaise(amountInPaise)}</button>}
          {methods.filter((m) => !(razorpay && state !== "failed" && m.provider === "RAZORPAY")).map((m) => (
            <button key={m.provider} type="button" disabled={pending} onClick={() => again(m.provider)} className={razorpay && state !== "failed" ? "min-h-11 w-full underline underline-offset-4 disabled:opacity-50" : `${accountButton} w-full`}>
              {pending ? "Please wait..." : state === "failed" || state === "not-started" ? `Try again: ${m.label}` : m.label}
            </button>
          ))}
          {cod && (
            <button type="button" disabled={pending} onClick={() => again("COD")} className="min-h-11 w-full underline underline-offset-4 disabled:opacity-50">
              Pay cash on delivery instead{cod.feeInPaise > 0 && `, total ${formatPaise(cod.totalInPaise)} with the fee of ${formatPaise(cod.feeInPaise)}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
