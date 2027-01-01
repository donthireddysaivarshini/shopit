"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { removeGoogleKeysAction, saveGoogleKeysAction, saveGoogleSignInAction, type TrackingState } from "@/lib/actions/tracking-actions";

/** "Continue with Google" for the customers of one store: with its own Google client, or the shared one of Shopit. */
export function GoogleSignInPanel({ storeId, isEnabled, isShared, ownClient, callbackUrl, canEdit }: {
  storeId: string; isEnabled: boolean; /** Shopit has a client for stores without their own. */ isShared: boolean; /** The end of the own Client ID. */ ownClient: string | null; callbackUrl: string; canEdit: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<TrackingState | null>(null);
  const [keys, setKeys] = useState({ clientId: "", clientSecret: "" });
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<TrackingState>, then?: () => void) => start(async () => {
    setState(null);
    const result = await work().catch(() => ({ error: "Not saved. Check your connection." }));
    setState(result);
    if (!result.error) then?.();
    router.refresh();
  });
  const ready = Boolean(ownClient) || isShared;
  return (
    <section aria-label="Google sign-in for customers" className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">Google sign-in for customers</h2>
          <p className="mt-1 text-neutral-700"><strong>{isEnabled && ready ? "On. Customers see \"Continue with Google\"." : ready ? "Off. Customers do not see the button." : "Not set up."}</strong> {ownClient ? `Your own Google keys are saved (${ownClient}).` : isShared ? "You can use the shared keys of Shopit, or your own." : "Enter your own Google keys below."}</p>
        </div>
        {canEdit && (ready || isEnabled) && <Button type="button" variant={isEnabled ? "secondary" : "primary"} className="shrink-0" disabled={pending} onClick={() => run(() => saveGoogleSignInAction(storeId, !isEnabled))}>{isEnabled ? "Switch off" : "Switch on"}</Button>}
      </div>
      {state && <p role={state.error ? "alert" : "status"} className="rounded-lg border border-neutral-900 p-3 font-medium">{state.error ?? state.success}</p>}

      {canEdit && (
        <details open={!ready} className="rounded-lg border border-neutral-200 p-4">
          <summary className="cursor-pointer font-semibold">{ownClient ? "Change your own Google keys" : "Use your own Google keys"}</summary>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-neutral-700">
            <li>Open console.cloud.google.com, then Google Auth Platform, Clients, and create a client of the type Web application.</li>
            <li>Under &ldquo;Authorized redirect URIs&rdquo; add exactly this address and press Save:
              <span className="my-2 flex flex-wrap items-center gap-3"><code className="rounded bg-neutral-100 px-2 py-1 break-all">{callbackUrl}</code><button type="button" className="min-h-8 underline" onClick={() => void navigator.clipboard.writeText(callbackUrl).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button></span>
            </li>
            <li>Under Audience, publish the app, so that everybody can sign in.</li>
            <li>Copy the Client ID and the Client secret into the fields below.</li>
          </ol>
          <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
            e.preventDefault();
            run(() => saveGoogleKeysAction(storeId, keys), () => setKeys({ clientId: "", clientSecret: "" }));
          }}>
            <div><Label htmlFor="google-client-id">Client ID</Label><Input id="google-client-id" required autoComplete="off" value={keys.clientId} placeholder="123-abc.apps.googleusercontent.com" onChange={(e) => setKeys({ ...keys, clientId: e.target.value })} /></div>
            <div><Label htmlFor="google-client-secret">Client secret</Label><Input id="google-client-secret" type="password" required autoComplete="off" value={keys.clientSecret} onChange={(e) => setKeys({ ...keys, clientSecret: e.target.value })} /></div>
            <p className="text-xs text-neutral-600 sm:col-span-2">We check the keys at Google, store them encrypted for this store only, and never show the secret again.</p>
            <p className="flex flex-wrap items-center gap-4 sm:col-span-2"><Button type="submit" disabled={pending}>{pending ? "Checking at Google..." : "Save Google keys"}</Button>{ownClient && <button type="button" disabled={pending} className="underline" onClick={() => confirm("Remove your Google keys? The button disappears from your shop.") && run(() => removeGoogleKeysAction(storeId))}>Remove my keys</button>}</p>
          </form>
        </details>
      )}
    </section>
  );
}
