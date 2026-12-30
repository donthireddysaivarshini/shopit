"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { saveGoogleSignInAction, type TrackingState } from "@/lib/actions/tracking-actions";

export function GoogleSignInPanel({ storeId, isEnabled, isAvailable, canEdit }: { storeId: string; isEnabled: boolean; isAvailable: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<TrackingState | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5 text-sm">
      <h2 className="text-lg font-bold">Google sign-in for customers</h2>
      <p className="text-neutral-600">{isAvailable ? "Customers can use their Google account instead of a password. You have nothing to set up at Google." : "Not available yet: Shopit is still being registered at Google."}</p>
      {canEdit && (isAvailable || isEnabled) && <Button type="button" disabled={pending} onClick={() => start(async () => {
        setState(await saveGoogleSignInAction(storeId, !isEnabled));
        router.refresh();
      })}>{isEnabled ? "Switch off" : "Switch on"}</Button>}
      {state && <p role={state.error ? "alert" : "status"}>{state.error ?? state.success}</p>}
    </section>
  );
}
