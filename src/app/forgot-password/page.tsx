"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { requestPasswordResetAction, type ResetRequestState } from "@/lib/actions/auth-actions";

const initialState: ResetRequestState = { error: null, submitted: false, devResetUrl: null };

export default function ForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(requestPasswordResetAction, initialState);

  return (
    <AuthCard title="Reset your password" subtitle="Enter your account email and we will send a reset link">
      {state.submitted ? (
        <div className="space-y-4">
          <p className="rounded-lg border border-black bg-neutral-50 p-4 text-sm text-neutral-900">
            If an account exists for that email, a password reset link has been generated (valid for 30 minutes).
          </p>
          {state.devResetUrl && (
            <div className="rounded-lg border border-neutral-300 bg-white p-3 text-xs text-neutral-900">
              <p className="font-medium uppercase tracking-wider text-neutral-500">Dev reset link</p>
              <Link href={state.devResetUrl} className="mt-1 block break-all font-mono underline">
                {state.devResetUrl}
              </Link>
            </div>
          )}
          <Link href="/login" className="block text-center text-sm font-medium text-black underline underline-offset-4">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form action={formAction} className="space-y-4">
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required autoComplete="email" />
          </div>
          {state.error && <p className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">{state.error}</p>}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Sending..." : "Send reset link"}
          </Button>
          <p className="text-center text-sm text-neutral-500">
            Remembered it?{" "}
            <Link href="/login" className="font-medium text-black underline underline-offset-4">
              Sign in
            </Link>
          </p>
        </form>
      )}
    </AuthCard>
  );
}
