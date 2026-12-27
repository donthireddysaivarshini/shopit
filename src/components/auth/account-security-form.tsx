"use client";

import { useActionState } from "react";
import {
  changePasswordAction,
  signOutEverywhereAction,
  type FormState,
} from "@/lib/actions/auth-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };

export function AccountSecurityForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState(changePasswordAction, initialState);

  return (
    <div className="space-y-8">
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
          {state.error && (
            <p className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Updating..." : "Update password"}
          </Button>
        </form>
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
