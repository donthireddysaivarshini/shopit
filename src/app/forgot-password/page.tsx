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
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            If an account exists for that email, a password reset link has been generated (valid for 30 minutes).
          </p>
          {state.devResetUrl && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-semibold">Dev reset link:</p>
              <Link href={state.devResetUrl} className="mt-1 block break-all underline">
                {state.devResetUrl}
              </Link>
            </div>
          )}
          <Link href="/login" className="block text-center text-sm font-medium text-brand-700 hover:underline">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form action={formAction} className="space-y-4">
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required autoComplete="email" />
          </div>
          {state.error && <p className="text-sm text-red-600">{state.error}</p>}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Sending..." : "Send reset link"}
          </Button>
          <p className="text-center text-sm text-neutral-500">
            Remembered it?{" "}
            <Link href="/login" className="font-medium text-emerald-600 hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      )}
    </AuthCard>
  );
}
