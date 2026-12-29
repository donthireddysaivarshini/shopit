"use client";

import { useActionState } from "react";
import {
  changePasswordAction,
  confirmEmailChangeAction,
  requestEmailChangeAction,
  signOutEverywhereAction,
  type AccountFormState,
  type EmailChangeState,
} from "@/lib/actions/auth-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: AccountFormState = { error: null };
const initialEmail: EmailChangeState = { error: null, sentTo: null };

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">
      {children}
    </p>
  );
}

export function AccountSecurityForm({ email, passwordChanged = false }: { email: string; passwordChanged?: boolean }) {
  const [state, formAction, pending] = useActionState(changePasswordAction, initialState);
  const [emailState, emailAction, sendingCode] = useActionState(requestEmailChangeAction, initialEmail);
  const [confirmState, confirmAction, confirming] = useActionState(confirmEmailChangeAction, initialState);

  return (
    <div className="space-y-8">
      {passwordChanged && <Message>Password changed. All other devices were signed out.</Message>}
      <section className="rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="text-base font-semibold text-black">Change password</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Updating your password for <span className="font-mono text-neutral-800">{email}</span> will sign out all other active sessions.
        </p>

        <form action={formAction} className="mt-5 max-w-md space-y-4">
          <div>
            <Label htmlFor="currentPassword">Current password</Label>
            <Input
              id="currentPassword"
              name="currentPassword"
              type="password"
              required
              autoComplete="current-password"
            />
          </div>
          <div>
            <Label htmlFor="newPassword">New password</Label>
            <Input
              id="newPassword"
              name="newPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
            />
          </div>
          <div>
            <Label htmlFor="confirmPassword">Confirm new password</Label>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
            />
          </div>
          {state.error && <Message>{state.error}</Message>}
          <Button type="submit" disabled={pending}>
            {pending ? "Updating..." : "Update password"}
          </Button>
        </form>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="text-base font-semibold text-black">Change email address</h2>
        <p className="mt-1 text-xs text-neutral-500">
          We send a code to the new address. It is used only after you enter the code; then log in again with it.
        </p>
        <form action={emailAction} className="mt-5 max-w-md space-y-4">
          <div>
            <Label htmlFor="newEmail">New email address</Label>
            <Input id="newEmail" name="newEmail" type="email" required autoComplete="email" />
          </div>
          <div>
            <Label htmlFor="emailPassword">Your password</Label>
            <Input id="emailPassword" name="currentPassword" type="password" required autoComplete="current-password" />
          </div>
          {emailState.error && <Message>{emailState.error}</Message>}
          <Button type="submit" variant="secondary" disabled={sendingCode}>
            {sendingCode ? "Sending..." : "Send code"}
          </Button>
        </form>
        {emailState.sentTo && (
          <form action={confirmAction} className="mt-5 max-w-md space-y-4 border-t border-neutral-100 pt-5">
            <Message>If {emailState.sentTo} can be used, a code is on its way.</Message>
            {emailState.devCode && <p className="font-mono text-xs">Dev OTP: {emailState.devCode}</p>}
            <div>
              <Label htmlFor="emailCode">6-digit code</Label>
              <Input id="emailCode" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
            </div>
            {confirmState.error && <Message>{confirmState.error}</Message>}
            <Button type="submit" disabled={confirming}>
              {confirming ? "Checking..." : "Change email"}
            </Button>
          </form>
        )}
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="text-base font-semibold text-black">Sign out everywhere</h2>
        <p className="mt-1 text-xs text-neutral-500">
          Immediately invalidate all active sessions on every browser and device.
        </p>
        <form action={signOutEverywhereAction} className="mt-4">
          <Button type="submit" variant="secondary">
            Sign out of all devices
          </Button>
        </form>
      </section>
    </div>
  );
}
