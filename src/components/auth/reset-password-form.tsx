"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { resetPasswordAction, type FormState } from "@/lib/actions/auth-actions";

const initialState: FormState = { error: null };

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(resetPasswordAction, initialState);

  if (!token) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm font-medium text-black">Reset token is missing from the link.</p>
        <Link href="/forgot-password" className="text-sm font-medium text-black underline">
          Request a new reset link
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <div>
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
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
      {state.error && <p className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">{state.error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Updating password..." : "Save new password"}
      </Button>
    </form>
  );
}
