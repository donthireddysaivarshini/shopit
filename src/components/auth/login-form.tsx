"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import {
  googleLoginAction,
  loginAction,
  loginWithOtpAction,
  sendMobileLoginOtpAction,
  type FormState,
  type OtpSendState,
} from "@/lib/actions/auth-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };
const initialOtpState: OtpSendState = { error: null, sentTo: null, devCode: null };

export function LoginForm({
  notice = null,
  googleEnabled = false,
  smsOtpEnabled = false,
  callbackUrl = "/dashboard",
}: {
  /** Result of an earlier step, such as a finished password reset. */
  notice?: string | null;
  googleEnabled?: boolean;
  smsOtpEnabled?: boolean;
  /** Page asked for before login; checked again on the server. */
  callbackUrl?: string;
}) {
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [state, formAction, pending] = useActionState(loginAction, initialState);
  const [otpSendState, otpSendAction, sendingOtp] = useActionState(sendMobileLoginOtpAction, initialOtpState);
  const [otpLoginState, otpLoginAction, loggingInOtp] = useActionState(loginWithOtpAction, initialState);
  const [phoneInput, setPhoneInput] = useState("");

  return (
    <div className="space-y-4">
      {notice && (
        <div className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">
          {notice}
        </div>
      )}

      {smsOtpEnabled && (
        <div className="grid grid-cols-2 rounded-xl bg-neutral-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode("password")}
            className={`rounded-lg py-1.5 transition-colors ${
              mode === "password" ? "bg-white text-neutral-900 shadow-xs" : "text-neutral-500 hover:text-neutral-800"
            }`}
          >
            Email &amp; Password
          </button>
          <button
            type="button"
            onClick={() => setMode("otp")}
            className={`rounded-lg py-1.5 transition-colors ${
              mode === "otp" ? "bg-white text-neutral-900 shadow-xs" : "text-neutral-500 hover:text-neutral-800"
            }`}
          >
            Mobile OTP
          </button>
        </div>
      )}

      {!smsOtpEnabled || mode === "password" ? (
        <form action={formAction} className="space-y-4">
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required autoComplete="email" />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link href="/forgot-password" className="text-xs font-medium text-neutral-600 underline underline-offset-4 hover:text-black">
                Forgot password?
              </Link>
            </div>
            <Input id="password" name="password" type="password" required autoComplete="current-password" />
          </div>
          {state.error && <p className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">{state.error}</p>}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Signing in..." : "Sign in"}
          </Button>
        </form>
      ) : (
        <div className="space-y-4">
          <form action={otpSendAction} className="space-y-3">
            <div>
              <Label htmlFor="phone">Indian mobile number</Label>
              <Input
                id="phone"
                name="phone"
                type="tel"
                required
                placeholder="9876543210"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
              />
            </div>
            {otpSendState.error && <p className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">{otpSendState.error}</p>}
            <Button type="submit" variant="secondary" disabled={sendingOtp} className="w-full">
              {sendingOtp ? "Sending OTP..." : otpSendState.sentTo ? "Resend OTP" : "Send 6-digit OTP"}
            </Button>
          </form>

          {otpSendState.sentTo && (
            <form action={otpLoginAction} className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
              <input type="hidden" name="phone" value={otpSendState.sentTo} />
              <input type="hidden" name="callbackUrl" value={callbackUrl} />
              <p className="text-xs text-neutral-600">
                OTP sent to <span className="font-mono font-semibold">{otpSendState.sentTo}</span>.
              </p>
              {otpSendState.devCode && (
                <p className="rounded border border-neutral-300 bg-white px-2.5 py-1.5 font-mono text-xs text-black">
                  Dev OTP: {otpSendState.devCode}
                </p>
              )}
              <div>
                <Label htmlFor="otp-code">6-digit code</Label>
                <Input id="otp-code" name="code" required maxLength={6} placeholder="123456" />
              </div>
              {otpLoginState.error && <p className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">{otpLoginState.error}</p>}
              <Button type="submit" disabled={loggingInOtp} className="w-full">
                {loggingInOtp ? "Verifying..." : "Verify & sign in"}
              </Button>
            </form>
          )}
        </div>
      )}

      {googleEnabled && (
        <div className="space-y-3 pt-1">
          <div className="relative flex items-center justify-center">
            <span className="h-px w-full bg-neutral-200" />
            <span className="bg-white px-3 text-xs text-neutral-400">or</span>
            <span className="h-px w-full bg-neutral-200" />
          </div>
          <form action={googleLoginAction}>
            <input type="hidden" name="callbackUrl" value={callbackUrl} />
            <Button type="submit" variant="secondary" className="w-full">
              Continue with Google
            </Button>
          </form>
        </div>
      )}

      <p className="text-center text-sm text-neutral-500">
        No account?{" "}
        <Link
          href={callbackUrl === "/dashboard" ? "/signup" : `/signup?callbackUrl=${encodeURIComponent(callbackUrl)}`}
          className="font-medium text-neutral-900 hover:underline">
          Sign up
        </Link>
      </p>
    </div>
  );
}
