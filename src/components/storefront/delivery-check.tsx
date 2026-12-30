"use client";

import { useEffect, useId, useState } from "react";

/** Remembered in this browser only, and offered again at the checkout (SF-PDP-14). */
const KEY = "shopit-pincode";
export const rememberedPincode = (): string => {
  try {
    const value = window.localStorage.getItem(KEY) ?? "";
    return /^[1-9]\d{5}$/.test(value) ? value : "";
  } catch {
    return "";
  }
};
export const rememberPincode = (value: string) => {
  try {
    window.localStorage.setItem(KEY, value);
  } catch {
    // Private windows may refuse to store.
  }
};

type Answer = { state: "YES" | "NO" | "UNKNOWN"; codAvailable: boolean; estimatedDays: number | null };

export function DeliveryCheck({ url }: { url: string }) {
  const id = useId();
  const [pincode, setPincode] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // Only the browser knows the last pincode, so it is filled in after the first paint.
  useEffect(() => {
    const timer = setTimeout(() => setPincode((now) => now || rememberedPincode()));
    return () => clearTimeout(timer);
  }, []);

  async function check() {
    if (!/^[1-9]\d{5}$/.test(pincode)) return setText("Enter a valid 6-digit pincode.");
    setBusy(true);
    const res = await fetch(`${url}?code=${pincode}`).catch(() => null);
    const answer = (await res?.json().catch(() => null)) as (Answer & { error?: string }) | null;
    setBusy(false);
    if (!answer || answer.error || !answer.state) return setText(answer?.error ?? "We couldn't check right now. You can still place your order.");
    if (answer.state === "NO") return setText(`We don't deliver to ${pincode} yet.`);
    if (answer.state === "UNKNOWN") return setText("We couldn't check right now. You can still place your order.");
    rememberPincode(pincode);
    const by = answer.estimatedDays && new Date(Date.now() + answer.estimatedDays * 86_400_000).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
    setText(`Delivery available to ${pincode}${by ? `, usually by ${by}` : ""}. Cash on delivery ${answer.codAvailable ? "available" : "not available"}.`);
  }

  return (
    <form className="space-y-2 text-sm" onSubmit={(e) => {
      e.preventDefault();
      void check();
    }}>
      <label htmlFor={id} className="block text-xs font-medium">Check delivery to your pincode</label>
      <div className="flex max-w-xs gap-2">
        <input id={id} inputMode="numeric" autoComplete="postal-code" maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))} className="min-h-11 w-full min-w-0 border border-current/40 bg-transparent px-3" />
        <button type="submit" disabled={busy} className="min-h-11 px-3 underline underline-offset-4 disabled:opacity-50">{busy ? "Checking..." : "Check"}</button>
      </div>
      <p role="status">{text}</p>
    </form>
  );
}
