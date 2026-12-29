import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordForm } from "@/components/auth/one-field-form";
import { linkGoogleAction } from "@/lib/actions/auth-actions";
import { GOOGLE_LINK_COOKIE, readFlowCookie, type GoogleLinkFlow } from "@/lib/flow-cookies";

export const metadata = { title: "Connect Google — Shopit" };

export default async function LinkGooglePage() {
  const flow = await readFlowCookie<GoogleLinkFlow>(GOOGLE_LINK_COOKIE);
  if (!flow) redirect("/login");

  return (
    <AuthCard title="Connect Google" subtitle={`${flow.email} already has a Shopit account`}>
      <div className="space-y-4">
        <p className="text-sm text-neutral-600">
          Enter your Shopit password once. After that you can log in with Google.
        </p>
        <PasswordForm action={linkGoogleAction} label="Shopit password" submitLabel="Connect and log in" />
        <Link href="/forgot-password" className="block text-center text-xs underline">
          Forgot password?
        </Link>
      </div>
    </AuthCard>
  );
}
