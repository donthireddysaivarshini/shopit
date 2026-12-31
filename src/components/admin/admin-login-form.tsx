"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { adminLoginAction, confirmAdminTotpAction } from "@/lib/actions/admin-actions";

export function AdminLoginForm() {
  const [state, send, busy] = useActionState(adminLoginAction, { error: null });
  return (
    <form action={send} className="space-y-4">
      <div><Label htmlFor="admin-email">Email</Label><Input id="admin-email" name="email" type="email" autoComplete="username" required /></div>
      <div><Label htmlFor="admin-password">Password</Label><Input id="admin-password" name="password" type="password" autoComplete="current-password" required /></div>
      <div>
        <Label htmlFor="admin-totp">Code of your authenticator app</Label>
        <Input id="admin-totp" name="totpCode" autoComplete="one-time-code" maxLength={30} aria-describedby="admin-totp-help" />
        <p id="admin-totp-help" className="mt-1 text-xs text-neutral-600">First time here? Leave it empty. Phone lost? Use one of your recovery codes.</p>
      </div>
      {state.error && <p role="alert" className="text-sm font-medium">{state.error}</p>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? "Signing in..." : "Sign in"}</Button>
    </form>
  );
}

export function EnrolForm({ secret, uri }: { /** Null: an app is connected already. */ secret: string | null; uri: string }) {
  const [state, send, busy] = useActionState(confirmAdminTotpAction, { error: null });
  if (state.codes) {
    return (
      <div className="space-y-4 text-sm">
        <p role="status" className="font-semibold">Your app is connected.</p>
        <p>Keep these recovery codes in a safe place, not on your phone. Each works once when you have lost it. They are shown only now.</p>
        <ul aria-label="Recovery codes" className="grid gap-1 rounded-xl bg-neutral-100 p-4 font-mono text-xs">{state.codes.map((c) => <li key={c}>{c}</li>)}</ul>
        <a href="/admin" className="inline-block font-semibold underline">I have saved them, open the admin area</a>
      </div>
    );
  }
  if (!secret) return <p className="text-sm">An app is connected already. <a href="/admin" className="font-semibold underline">Open the admin area</a></p>;
  return (
    <form action={send} className="space-y-4 text-sm">
      <ol className="list-decimal space-y-2 pl-5">
        <li>Open an authenticator app on your phone, for example Google Authenticator.</li>
        <li>Choose &quot;Enter a setup key&quot;, type a name, and this key: <code className="mt-1 block rounded bg-neutral-100 p-2 font-mono text-xs break-all">{secret.match(/.{4}/g)!.join(" ")}</code> <a href={uri} className="underline">On this phone: open the app</a></li>
        <li>Type the 6 digits it shows.</li>
      </ol>
      <div><Label htmlFor="enrol-code">6 digits</Label><Input id="enrol-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required /></div>
      {state.error && <p role="alert" className="font-medium">{state.error}</p>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? "Checking..." : "Connect the app"}</Button>
    </form>
  );
}
