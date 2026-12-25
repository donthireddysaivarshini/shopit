"use client";

import { useActionState } from "react";
import Link from "next/link";
import { googleLoginAction, signupAction, type FormState } from "@/lib/actions/auth-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };

export function SignupForm({ googleEnabled = false }: { googleEnabled?: boolean }) {
  const [state, formAction, pending] = useActionState(signupAction, initialState);

  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-4">
      <div>
        <Label htmlFor="name">Full name</Label>
        <Input id="name" name="name" type="text" required autoComplete="name" />
      </div>
      <div>
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required autoComplete="email" />
      </div>
      <div>
        <Label htmlFor="phone">Mobile number (optional, +91)</Label>
        <Input id="phone" name="phone" type="tel" placeholder="9876543210" autoComplete="tel" />
      </div>
      <div>
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
      </div>
      {state.error && <p className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">{state.error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Creating account..." : "Create account"}
      </Button>
      <p className="text-center text-xs text-neutral-500">
        By creating an account you agree to our{" "}
        <Link href="/terms" className="underline hover:text-black">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="underline hover:text-black">
          Privacy Policy
        </Link>
        .
      </p>
      <p className="text-center text-sm text-neutral-500">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-black underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </form>
    {googleEnabled && (
      <div className="space-y-3">
        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-neutral-200" />
          <span className="mx-3 shrink text-xs uppercase text-neutral-400">or</span>
          <div className="flex-grow border-t border-neutral-200" />
        </div>
        <form action={googleLoginAction}>
          <Button type="submit" variant="ghost" className="w-full">
            Continue with Google
          </Button>
        </form>
      </div>
    )}
    </div>
  );
}
