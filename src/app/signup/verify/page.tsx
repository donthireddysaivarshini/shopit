import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { CodeForm } from "@/components/auth/one-field-form";
import { Button } from "@/components/ui/button";
import { resendSignupCodeAction, verifySignupAction } from "@/lib/actions/auth-actions";
import { readFlowCookie, SIGNUP_COOKIE, type SignupFlow } from "@/lib/flow-cookies";

export const metadata = { title: "Check your email — Shopit" };

/** Looks the same for new and existing addresses (AC-AUTH-02); only the email differs. */
export default async function VerifySignupPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const flow = await readFlowCookie<SignupFlow>(SIGNUP_COOKIE);
  if (!flow) redirect("/signup");
  const { sent } = await searchParams;

  return (
    <AuthCard title="Check your email" subtitle={`We sent a message to ${flow.email}`}>
      <div className="space-y-4">
        {sent && <p className="text-xs text-neutral-600">We sent a new message.</p>}
        {process.env.DEV_EXPOSE_TOKENS === "true" && flow.devCode && (
          <p className="rounded border border-neutral-300 px-2.5 py-1.5 font-mono text-xs">Dev OTP: {flow.devCode}</p>
        )}
        <CodeForm action={verifySignupAction} label="6-digit code" submitLabel="Continue" />
        <form action={resendSignupCodeAction}>
          <Button type="submit" variant="ghost" className="w-full">
            Send again
          </Button>
        </form>
        <p className="text-center text-sm text-neutral-500">
          Wrong address?{" "}
          <Link href="/signup" className="font-medium text-black underline underline-offset-4">
            Start again
          </Link>
        </p>
      </div>
    </AuthCard>
  );
}
